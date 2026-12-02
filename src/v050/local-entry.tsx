import { createRoot } from 'react-dom/client';
import { App } from './main';

if (import.meta.env.DEV && import.meta.env.MODE === 'connected-alpha' &&
  location.origin === 'http://127.0.0.1:5179' && location.pathname === '/v050.html') {
  createRoot(document.getElementById('root')!).render(<App />);
}
