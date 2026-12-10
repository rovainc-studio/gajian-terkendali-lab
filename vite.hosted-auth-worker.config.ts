import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { alphaBuildConfig } from './alpha/config.ts';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const origin = 'https://gt2-connected-alpha.pages.dev';

export default defineConfig(({ command, mode }) => {
  if (command !== 'build' || mode !== 'hosted-session' || process.env.GT_ALPHA_ORIGIN !== origin) {
    throw new Error('Worker autentikasi hanya untuk artefak Hosted Session terisolasi.');
  }
  const { clientId } = alphaBuildConfig(origin, process.env.GT_ALPHA_GOOGLE_CLIENT_ID);
  const outDir = at('./dist-layout4-hosted-session');
  return {
    publicDir: false,
    envDir: false,
    envPrefix: [],
    define: { __GT2_SESSION_GOOGLE_CLIENT_ID__: JSON.stringify(clientId) },
    build: {
      outDir, emptyOutDir: false, sourcemap: false, minify: true,
      lib: { entry: at('./engineering/hosted-auth/worker.ts'), formats: ['es'], fileName: () => '_worker.js' },
    },
    plugins: [{
      name: 'session-only-worker-routes',
      async closeBundle() {
        await writeFile(outDir + '/_routes.json', JSON.stringify({ version: 1, include: ['/auth/*'], exclude: [] }) + '\n');
      },
    }],
  };
});
