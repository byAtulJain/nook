import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

export const ADMIN_COOKIE_NAME = 'nook_admin_session';
const SESSION_TTL_SEC = 24 * 60 * 60; // 24 hours

export interface AdminAuthConfig {
  username?: string;
  password?: string;
  sessionSecret?: string;
  secureCookie?: boolean;
}

function sha256Buf(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const mod = padded.length % 4;
  const suffix = mod === 0 ? '' : '='.repeat(4 - mod);
  return Buffer.from(padded + suffix, 'base64').toString('utf8');
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export class AdminAuthService {
  private readonly username: string;
  private readonly password: string;
  private readonly signingKey: Buffer;
  private readonly secureCookie: boolean;

  constructor(config: AdminAuthConfig = {}) {
    const envUsername =
      typeof config.username === 'string'
        ? config.username
        : process.env.ADMIN_USERNAME || '';
    this.username = envUsername.trim();

    const envPassword =
      typeof config.password === 'string'
        ? config.password
        : process.env.ADMIN_PASSWORD || '';
    this.password = envPassword.trim();

    const envSecret =
      typeof config.sessionSecret === 'string'
        ? config.sessionSecret.trim()
        : (process.env.ADMIN_SESSION_SECRET || '').trim();
    const seed =
      envSecret ||
      (this.username && this.password
        ? `nook-admin-hmac::${this.username.toLowerCase()}::${this.password}`
        : '');
    this.signingKey = sha256Buf(seed || 'nook-unconfigured-disabled');
    this.secureCookie =
      typeof config.secureCookie === 'boolean'
        ? config.secureCookie
        : process.env.USE_HTTPS === 'true';
  }

  isConfigured(): boolean {
    return this.username.length >= 2 && this.password.length >= 6;
  }

  getUsername(): string {
    return this.username;
  }

  verifyCredentials(candidateUsername: string, candidatePassword: string): boolean {
    if (
      !this.isConfigured() ||
      typeof candidateUsername !== 'string' ||
      typeof candidatePassword !== 'string'
    ) {
      return false;
    }
    const normalizedUser = candidateUsername.trim().toLowerCase();
    if (normalizedUser.length === 0 || candidatePassword.length === 0) {
      return false;
    }

    const userMatch = timingSafeEqual(
      sha256Buf(this.username.toLowerCase()),
      sha256Buf(normalizedUser),
    );
    const passMatch = timingSafeEqual(
      sha256Buf(this.password),
      sha256Buf(candidatePassword),
    );
    return (Number(userMatch) & Number(passMatch)) === 1;
  }

  createSessionToken(nowSec = Math.floor(Date.now() / 1000)): string {
    const payload = JSON.stringify({
      sub: 'admin',
      usr: this.username.toLowerCase(),
      iat: nowSec,
      exp: nowSec + SESSION_TTL_SEC,
    });
    const encodedPayload = base64UrlEncode(payload);
    const sig = createHmac('sha256', this.signingKey).update(encodedPayload).digest();
    return `${encodedPayload}.${base64UrlEncode(sig)}`;
  }

  verifySessionToken(token: string | undefined, nowSec = Math.floor(Date.now() / 1000)): boolean {
    if (!this.isConfigured() || !token) return false;
    const dot = token.indexOf('.');
    if (dot <= 0 || dot === token.length - 1) return false;

    const encodedPayload = token.slice(0, dot);
    const providedSig = token.slice(dot + 1);
    const expectedSig = base64UrlEncode(
      createHmac('sha256', this.signingKey).update(encodedPayload).digest(),
    );

    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return false;
    }

    try {
      const parsed = JSON.parse(base64UrlDecode(encodedPayload)) as {
        sub?: string;
        usr?: string;
        exp?: number;
      };
      return (
        parsed.sub === 'admin' &&
        parsed.usr === this.username.toLowerCase() &&
        typeof parsed.exp === 'number' &&
        parsed.exp > nowSec
      );
    } catch {
      return false;
    }
  }

  isAuthenticatedRequest(req: Request): boolean {
    const cookies = parseCookieHeader(req.headers.cookie);
    return this.verifySessionToken(cookies[ADMIN_COOKIE_NAME]);
  }

  setSessionCookie(res: Response): void {
    const token = this.createSessionToken();
    const parts = [
      `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Strict',
      `Max-Age=${SESSION_TTL_SEC}`,
    ];
    if (this.secureCookie) {
      parts.push('Secure');
    }
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  clearSessionCookie(res: Response): void {
    const parts = [
      `${ADMIN_COOKIE_NAME}=`,
      'Path=/',
      'HttpOnly',
      'SameSite=Strict',
      'Max-Age=0',
    ];
    if (this.secureCookie) {
      parts.push('Secure');
    }
    res.setHeader('Set-Cookie', parts.join('; '));
  }
}
