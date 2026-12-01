import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const host = '127.0.0.1';
const port = 5179;
const entry = '/v050.html';
const headers = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

export default defineConfig(({ command, mode, isPreview }) => {
  if (command !== 'serve' || isPreview || mode !== 'connected-alpha') throw new Error('Gunakan npm run dev:v050.');
  return {
    appType: 'mpa',
    plugins: [{
      name: 'v050-local-review',
      configureServer(server) {
        if (server.config.server.host !== host || server.config.server.port !== port) {
          throw new Error('Pratinjau v0.5.0 memerlukan loopback 127.0.0.1:5179.');
        }
        server.middlewares.use((request, response, next) => {
          const path = request.url?.split('?')[0];
          if (request.headers.host !== host + ':' + port ||
            (request.headers.accept?.includes('text/html') && path !== entry)) {
            response.statusCode = 404;
            response.end('Gunakan http://127.0.0.1:5179/v050.html');
            return;
          }
          if (path !== entry) return next();
          // Serve it directly without the Vite HMR client.
          for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          void readFile(resolve(server.config.root, 'v050.html')).then(html => response.end(html), next);
        });
      },
    }],
    envDir: false,
    envPrefix: [],
    server: { host, port, strictPort: true, hmr: false, ws: false, cors: false, forwardConsole: false, headers },
  };
});
