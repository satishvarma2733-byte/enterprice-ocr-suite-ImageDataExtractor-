import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  // Gracefully suppress benign Vite development WebSocket / HMR connection rejections
  // which are expected due to port/websocket isolation in sandboxed development proxy containers.
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason?.message || String(event.reason);
    if (
      reason.includes('WebSocket') || 
      reason.includes('vite') || 
      reason.includes('hmr') ||
      reason.includes('HMR')
    ) {
      event.preventDefault();
      console.debug('[Sandbox HMR Suppressed]:', reason);
    }
  });

  window.addEventListener('error', (event) => {
    const msg = event.message || '';
    if (
      msg.includes('WebSocket') || 
      msg.includes('vite') || 
      msg.includes('hmr') ||
      msg.includes('HMR')
    ) {
      event.preventDefault();
      console.debug('[Sandbox HMR Suppressed]:', msg);
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

