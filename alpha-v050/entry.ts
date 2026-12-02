import { mountConnectedV050 } from '../src/v050/connected/main';
import { protectedOrigin } from './config';
import '../src/m2/shell.css';
import '../src/native-preview/preview.css';
import '../src/v050/style.css';

const root = document.getElementById('root')!;
if (import.meta.env.PROD && import.meta.env.MODE === 'connected-alpha' &&
  location.origin === protectedOrigin && location.pathname === '/') {
  mountConnectedV050(root);
} else {
  root.textContent = 'Connected v0.5.0 tidak tersedia pada alamat ini.';
}
