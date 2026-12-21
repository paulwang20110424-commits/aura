import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { OrbApp } from './windows/OrbApp';
import { ErrorBoundary } from './components/shell/ErrorBoundary';
import './styles/globals.css';

createRoot(document.getElementById('orb-root')!).render(
  <StrictMode>
    <ErrorBoundary compact>
      <OrbApp />
    </ErrorBoundary>
  </StrictMode>,
);
