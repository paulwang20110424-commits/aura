import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MainApp } from './windows/MainApp';
import { ErrorBoundary } from './components/shell/ErrorBoundary';
import './styles/globals.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  </StrictMode>,
);
