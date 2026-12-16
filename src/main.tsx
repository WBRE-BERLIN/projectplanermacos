import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './styles.css';

// In the Mac app the title bar is drawn under the window buttons, so leave room for them.
if ('__TAURI_INTERNALS__' in window && /Mac/i.test(navigator.userAgent)) document.body.classList.add('mac-app');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
