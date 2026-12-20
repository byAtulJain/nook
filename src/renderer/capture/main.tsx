import React from 'react';
import { createRoot } from 'react-dom/client';
import './capture.css';
import CaptureOverlay from './CaptureOverlay';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <CaptureOverlay />
  </React.StrictMode>,
);
