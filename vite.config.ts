import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ command, mode, isPreview }) => {
  const enabled = command === 'serve' && !isPreview && mode === 'native-preview';
  return {
    server: enabled ? {
      host: '127.0.0.1', hmr: false, ws: false, cors: false, forwardConsole: false, headers: { 'Cache-Control': 'no-store' },
    } : undefined,
    plugins: [{
      name: 'native-preview-loopback',
      configureServer(server) {
        if (enabled && server.config.server.host !== '127.0.0.1') {
          throw new Error('Native Finance Preview requires a 127.0.0.1 bind.');
        }
        server.middlewares.use((request, response, next) => {
          let path: string;
          try {
            path = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
          } catch {
            return next();
          }
          if (path !== '/native-preview.html') return next();
          if (enabled && /^127\.0\.0\.1(?::\d+)?$/.test(request.headers.host ?? '')) {
            response.setHeader('Content-Security-Policy',
              "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
            // Serve this entry directly so Vite does not inject its HMR client.
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.setHeader('Cache-Control', 'no-store');
            void readFile(resolve(server.config.root, 'native-preview.html')).then(
              html => response.end(html), next,
            );
            return;
          }
          response.statusCode = 404;
          response.end('Pratinjau lokal tidak aktif.');
        });
      },
    }],
  };
});
