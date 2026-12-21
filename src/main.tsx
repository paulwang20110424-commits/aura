import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MainApp } from './windows/MainApp';
import './styles/globals.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MainApp />
  </StrictMode>,
);
