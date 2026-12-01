import { mountConnected } from '../src/native-preview/alpha/connected/main';

declare const __GT_ALPHA_HTTPS_ORIGIN__: string;

const root = document.getElementById('root')!;
if (import.meta.env.PROD && location.origin === __GT_ALPHA_HTTPS_ORIGIN__ && location.pathname === '/') {
  mountConnected(root);
} else {
  root.textContent = 'Connected Alpha tidak tersedia pada alamat ini.';
}
