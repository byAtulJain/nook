import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/premium.css';
import { App } from './App';
import { initAnalytics } from './lib/analytics';

initAnalytics();

const rootEl = document.getElementById('root');

if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
