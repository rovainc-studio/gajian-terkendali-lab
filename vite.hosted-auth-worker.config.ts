import { writeFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';
import { esmExternalRequirePlugin } from 'rolldown/plugins';
import { defineConfig } from 'vite';
import { hostedBuild } from './engineering/hosted-auth/build.ts';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ command, mode }) => {
  if (command !== 'build' || !['hosted-session', 'hosted-commercial'].includes(mode)) {
    throw new Error('Worker autentikasi hanya untuk artefak Hosted Session terisolasi.');
  }
  const { origin, clientId, commercial, output } = hostedBuild(mode);
  const outDir = at('./' + output);
  return {
    publicDir: false,
    envDir: false,
    envPrefix: [],
    define: { __GT2_SESSION_GOOGLE_CLIENT_ID__: JSON.stringify(clientId), __GT2_CUSTOMER_ORIGIN__: JSON.stringify(origin) },
    build: {
      outDir, emptyOutDir: false, sourcemap: false, minify: true,
      lib: { entry: at(commercial ? './engineering/hosted-auth/customer-worker.ts' : './engineering/hosted-auth/worker.ts'), formats: ['es'], fileName: () => '_worker.js' },
    },
    plugins: [
      ...(commercial ? [
        {
          name: 'mailauth-workerd-rsa-digest',
          transform(source: string, id: string) {
            if (!id.replaceAll('\\', '/').endsWith('/mailauth/dist/esm/dkim/dkim-verifier.js')) return;
            // Workerd accepts the digest name, while Node also accepts the RSA-prefixed alias.
            const original = "crypto.verify(signatureHeader.signAlgo === 'rsa' ? signatureHeader.algorithm : null,";
            if (!source.includes(original)) throw new Error('Review the Workerd compatibility of the pinned Mailauth release.');
            return source.replace(original, original.replace('signatureHeader.algorithm', "signatureHeader.algorithm.replace(/^rsa-/, '')"));
          },
        },
        esmExternalRequirePlugin({ external: [/^node:/, ...builtinModules] }),
      ] : []),
      {
        name: 'session-only-worker-routes',
        async closeBundle() {
          await writeFile(outDir + '/_routes.json', JSON.stringify({ version: 1, include: ['/auth/*'], exclude: [] }) + '\n');
        },
      },
    ],
  };
});
