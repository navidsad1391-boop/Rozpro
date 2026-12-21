import React from 'react';
import { createRoot } from 'react-dom/client';
import PumpApp from './PumpApp';
import './pump.css';

createRoot(document.getElementById('pump-root')!).render(
  <React.StrictMode>
    <PumpApp />
  </React.StrictMode>,
);
