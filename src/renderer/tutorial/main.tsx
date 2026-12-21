import React from 'react';
import { createRoot } from 'react-dom/client';
import './tutorial.css';
import TutorialOverlay from './TutorialOverlay';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TutorialOverlay />
  </React.StrictMode>,
);
