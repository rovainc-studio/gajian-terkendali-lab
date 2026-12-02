import { mountConnectedV050 } from './main';

if (import.meta.env.MODE === 'connected-alpha' &&
  location.origin === 'http://localhost:5173' && location.pathname === '/v050-connected.html') {
  mountConnectedV050(document.getElementById('root')!);
}
