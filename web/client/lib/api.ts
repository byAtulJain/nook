export type WishlistCategory =
  | 'notch-ui'
  | 'clipboard'
  | 'capture'
  | 'focus-media'
  | 'tasks';

export type WishlistStatus =
  | 'planned'
  | 'in-progress'
  | 'exploring'
  | 'shipped';

export type FeedbackTopic = 'general' | 'bug' | 'praise' | 'enterprise';

export interface WishlistItem {
  id: number;
  title: string;
  description: string;
  category: WishlistCategory;
  status: WishlistStatus;
  authorName: string;
  votes: number;
  voted: boolean;
  createdAt: string;
}

export interface WishlistListResponse {
  items: WishlistItem[];
  total: number;
}

export interface WishlistCreatePayload {
  title: string;
  description: string;
  category: WishlistCategory;
  authorName?: string;
}

export interface WishlistCreateResponse {
  item: WishlistItem;
}

export interface WishlistUpvoteResponse {
  item: WishlistItem;
  toggled: 'added' | 'removed';
}

export interface WaitlistResponse {
  ok: true;
  alreadySubscribed: boolean;
  message: string;
}

export interface FeedbackPayload {
  name?: string;
  email?: string;
  topic: FeedbackTopic;
  message: string;
}

export interface FeedbackResponse {
  ok: true;
  id: number;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const VOTER_STORAGE_KEY = 'nook_voter_id';

let fallbackVoterId: string | null = null;

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getVoterToken(): string {
  if (typeof window === 'undefined') {
    if (!fallbackVoterId) fallbackVoterId = generateUuid();
    return fallbackVoterId;
  }
  try {
    const existing = window.localStorage.getItem(VOTER_STORAGE_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
    const created = generateUuid();
    window.localStorage.setItem(VOTER_STORAGE_KEY, created);
    return created;
  } catch {
    if (!fallbackVoterId) fallbackVoterId = generateUuid();
    return fallbackVoterId;
  }
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  includeVoterHeader = false,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (includeVoterHeader) {
    headers.set('x-nook-voter', getVoterToken());
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : null;

  if (!res.ok) {
    const message =
      (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : null) || `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }

  return data as T;
}

export function fetchWishlist(
  category: WishlistCategory | 'all' = 'all',
): Promise<WishlistListResponse> {
  const query = encodeURIComponent(category);
  return requestJson<WishlistListResponse>(
    `/api/wishlist?category=${query}`,
    { method: 'GET' },
    true,
  );
}

export function createWishlistItem(
  payload: WishlistCreatePayload,
): Promise<WishlistCreateResponse> {
  return requestJson<WishlistCreateResponse>(
    '/api/wishlist',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export function toggleWishlistUpvote(
  id: number,
): Promise<WishlistUpvoteResponse> {
  return requestJson<WishlistUpvoteResponse>(
    `/api/wishlist/${encodeURIComponent(String(id))}/upvote`,
    { method: 'POST' },
    true,
  );
}

export function subscribeWaitlist(email: string): Promise<WaitlistResponse> {
  return requestJson<WaitlistResponse>(
    '/api/waitlist',
    {
      method: 'POST',
      body: JSON.stringify({ email }),
    },
    false,
  );
}

export function submitFeedback(
  payload: FeedbackPayload,
): Promise<FeedbackResponse> {
  return requestJson<FeedbackResponse>(
    '/api/feedback',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    false,
  );
}
