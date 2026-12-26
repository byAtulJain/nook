import React, { useEffect, useState } from 'react';
import { trackDownloadClick } from '../lib/analytics';
import { NOOK_LINKS, NOOK_STORE } from '../lib/links';

interface MsStoreBadgeAttributes extends React.HTMLAttributes<HTMLElement> {
  productid: string;
  productname: string;
  'window-mode'?: 'direct' | 'full';
  theme?: 'dark' | 'light' | 'auto';
  size?: 'small' | 'large';
  language?: string;
  animation?: 'on' | 'off';
  cid?: string;
  'data-cursor-primary'?: string;
}

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'ms-store-badge': React.DetailedHTMLProps<MsStoreBadgeAttributes, HTMLElement>;
    }
  }
}

export interface MicrosoftStoreBadgeProps {
  cid?: string;
  theme?: 'dark' | 'light' | 'auto';
  fallbackLabel?: string;
  analyticsLocation?: 'hero_badge' | 'footer_badge';
}

export const MicrosoftStoreBadge: React.FC<MicrosoftStoreBadgeProps> = ({
  cid = 'nooknotch-site',
  theme = 'dark',
  fallbackLabel = 'Get on Microsoft Store',
  analyticsLocation = 'hero_badge',
}) => {
  const [badgeReady, setBadgeReady] = useState<boolean>(
    () => typeof window !== 'undefined' && Boolean(window.customElements?.get('ms-store-badge')),
  );

  useEffect(() => {
    if (badgeReady || typeof window === 'undefined' || !window.customElements) {
      return;
    }

    let cancelled = false;
    void window.customElements.whenDefined('ms-store-badge').then(() => {
      if (!cancelled) {
        setBadgeReady(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [badgeReady]);

  if (!badgeReady) {
    const href = cid
      ? `${NOOK_LINKS.microsoftStore}?cid=${encodeURIComponent(cid)}`
      : NOOK_LINKS.microsoftStore;
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-primary ms-badge-fallback"
        onClick={() => trackDownloadClick(analyticsLocation, 'microsoft_store')}
      >
        {fallbackLabel}
      </a>
    );
  }

  return (
    <ms-store-badge
      className="ms-store-badge-el"
      productid={NOOK_STORE.productId}
      productname={NOOK_STORE.productName}
      window-mode="direct"
      theme={theme}
      size="small"
      language="en-us"
      animation="off"
      cid={cid}
      data-cursor-primary="true"
      onClick={() => trackDownloadClick(analyticsLocation, 'microsoft_store')}
    />
  );
};
