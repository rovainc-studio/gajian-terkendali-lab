import { createRoot } from 'react-dom/client';
import { App } from './main';
import { DailyEntry } from './daily-entry';

if (import.meta.env.DEV && import.meta.env.MODE === 'connected-alpha' &&
  location.origin === 'http://127.0.0.1:5179' && location.pathname === '/v050.html') {
  const daily = new URLSearchParams(location.search).get('harian') === '1';
  createRoot(document.getElementById('root')!).render(daily ? <DailyEntry /> : <App />);
}
