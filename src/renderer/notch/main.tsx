import React from 'react';
import { createRoot } from 'react-dom/client';
import './notch.css';
import NotchApp from './NotchApp';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NotchApp />
  </React.StrictMode>,
);
