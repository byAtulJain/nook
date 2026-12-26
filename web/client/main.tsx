import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/premium.css';
import './styles/admin.css';
import { AdminApp } from './admin/AdminApp';
import { App } from './App';
import { initAnalytics } from './lib/analytics';

const isAdminRoute =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/'));

if (isAdminRoute) {
  document.title = 'Admin — Nook Notch';
  let robotsMeta = document.querySelector('meta[name="robots"]');
  if (!robotsMeta) {
    robotsMeta = document.createElement('meta');
    robotsMeta.setAttribute('name', 'robots');
    document.head.appendChild(robotsMeta);
  }
  robotsMeta.setAttribute('content', 'noindex, nofollow');
} else {
  initAnalytics();
}

const rootEl = document.getElementById('root');

if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>{isAdminRoute ? <AdminApp /> : <App />}</React.StrictMode>,
  );
}
