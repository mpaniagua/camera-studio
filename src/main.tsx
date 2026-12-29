/// <reference types="vite-plugin-pwa/client" />

import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';

/**
 * Punto de entrada de Camera Studio: registra el Service Worker en modo
 * offline-first y monta el árbol raíz de React en `#root`.
 *
 * @see NFR-001, NFR-008
 */
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error(
    'No se encontró el elemento raíz "#root" para iniciar Camera Studio.',
  );
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
