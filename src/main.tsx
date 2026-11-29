import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';

const diagnostics = new URLSearchParams(location.search).get('diagnostik') === 'm1';
const Screen = diagnostics
  ? lazy(async () => {
    const [{ App }] = await Promise.all([import('./App'), import('./style.css')]);
    return { default: App };
  })
  : lazy(async () => {
    const [{ Shell }] = await Promise.all([import('./m2/Shell'), import('./m2/shell.css')]);
    return { default: Shell };
  });

if (diagnostics) document.title = 'Gajian Terkendali Lab · Diagnostik M1';
createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<p role="status">Memuat Gajian Terkendali Lab…</p>}><Screen /></Suspense>,
);
