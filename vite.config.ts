import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ command, mode, isPreview }) => {
  const enabled = command === 'serve' && !isPreview && mode === 'native-preview';
  const connected = command === 'serve' && !isPreview && mode === 'connected-alpha';
  return {
    server: enabled || connected ? {
      host: connected ? 'localhost' : '127.0.0.1', port: connected ? 5173 : undefined, hmr: false, ws: false, cors: false, forwardConsole: false, headers: { 'Cache-Control': 'no-store' },
    } : undefined,
    plugins: [{
      name: 'native-preview-loopback',
      configureServer(server) {
        if (enabled && server.config.server.host !== '127.0.0.1') {
          throw new Error('Native Finance Preview requires a 127.0.0.1 bind.');
        }
        if (connected && (server.config.server.host !== 'localhost' || server.config.server.port !== 5173)) {
          throw new Error('Connected dummy memerlukan origin M1 http://localhost:5173.');
        }
        server.middlewares.use((request, response, next) => {
          let path: string;
          try {
            path = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
          } catch {
            return next();
          }
          if (path === '/v050.html' || path === '/v050-connected.html') {
            response.statusCode = 404;
            response.end('Pratinjau v0.5.0 tidak aktif.');
            return;
          }
          if (path === '/connected-alpha.html') {
            if (!connected || request.headers.host !== 'localhost:5173') {
              response.statusCode = 404;
              response.end('Connected dummy tidak aktif.');
              return;
            }
            response.setHeader('Content-Security-Policy', [
              "default-src 'self'", "script-src 'self' https://accounts.google.com/gsi/client",
              "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
              "frame-src https://accounts.google.com/gsi/", "img-src 'self' data: https://accounts.google.com",
              "connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://sheets.googleapis.com",
              "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'",
            ].join('; '));
            response.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
            response.setHeader('Referrer-Policy', 'no-referrer');
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.setHeader('Cache-Control', 'no-store');
            void readFile(resolve(server.config.root, 'connected-alpha.html')).then(html => response.end(html), next);
            return;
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
