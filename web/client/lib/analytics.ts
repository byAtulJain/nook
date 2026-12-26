export const GA_MEASUREMENT_ID = 'G-28HFKKCZS6';

type AnalyticsParamValue = string | number | boolean | undefined;
type AnalyticsParams = Record<string, AnalyticsParamValue>;

type GtagCommand =
  | ['js', Date]
  | ['config', string, AnalyticsParams?]
  | ['event', string, AnalyticsParams?];

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: GtagCommand) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

let analyticsInitialized = false;

function isLocalDevHost(): boolean {
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname;
  const params = new URLSearchParams(window.location.search);
  if (params.get('ga_debug') === '1') {
    return false;
  }
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function getGtag(): (...args: GtagCommand) => void {
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    // Google gtag.js strictly checks for `[object Arguments]` in `window.dataLayer`
    // and silently ignores plain JS Arrays produced by `...args` rest parameters.
    const gtagFn = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments);
    };
    window.gtag = gtagFn as (...args: GtagCommand) => void;
  }
  return window.gtag;
}

/**
 * Initializes Google Analytics 4 (`G-28HFKKCZS6`) without requiring inline scripts
 * so Helmet's strict `script-src` CSP remains intact. Automatically suppresses live
 * network beacons on localhost/127.0.0.1 unless `?ga_debug=1` is present.
 */
export function initAnalytics(): void {
  if (analyticsInitialized || typeof window === 'undefined') {
    return;
  }
  analyticsInitialized = true;

  if (isLocalDevHost()) {
    window[`ga-disable-${GA_MEASUREMENT_ID}`] = true;
  }

  const gtag = getGtag();
  gtag('js', new Date());
  gtag('config', GA_MEASUREMENT_ID, {
    send_page_view: true,
    anonymize_ip: true,
    transport_type: 'beacon',
  });
}

export function trackEvent(eventName: string, params?: AnalyticsParams): void {
  if (typeof window === 'undefined') return;
  if (!analyticsInitialized) {
    initAnalytics();
  }

  const cleaned: AnalyticsParams = {};
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        cleaned[key] = value;
      }
    }
  }

  getGtag()('event', eventName, cleaned);
}

export function trackDownloadClick(
  location:
    | 'topbar'
    | 'hero_badge'
    | 'highlights'
    | 'footer_badge'
    | 'footer_releases'
    | 'footer_link',
  destination: 'microsoft_store' | 'github_releases',
): void {
  trackEvent('download_click', {
    location,
    destination,
    product_id: '9NHWCJW7F17T',
  });
}

export function trackOutboundClick(
  location: 'hero' | 'footer',
  target: 'github' | 'privacy' | 'security' | 'author',
): void {
  trackEvent('outbound_click', { location, target });
}

export function trackNavClick(section: 'top' | 'modes' | 'shortcuts'): void {
  trackEvent('nav_click', { section });
}

export function trackSectionView(section: string): void {
  trackEvent('section_view', { section });
}
