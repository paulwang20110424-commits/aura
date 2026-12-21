import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { OrbApp } from './windows/OrbApp';
import './styles/globals.css';

createRoot(document.getElementById('orb-root')!).render(
  <StrictMode>
    <OrbApp />
  </StrictMode>,
);
