import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

export async function startSandboxServer() {
  const root = resolve('dist-sandbox');
  const contract = await readFile('docs/audit/M3_1_TECHNICAL_CONTRACT.md', 'utf8');
  const approved = contract.match(/dist-sandbox\/_headers[^\n]*\n\n```text\n([\s\S]*?)```/)?.[1];
  const rules = await readFile(resolve(root, '_headers'), 'utf8');
  assert.ok(approved);
  assert.equal(rules, approved, 'Cloudflare headers must match the approved contract');
  const headers = Object.fromEntries(rules.trimEnd().split('\n').slice(1).map(line => {
    const colon = line.indexOf(':');
    return [line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()];
  }));
  const files = new Map();
  for (const name of await readdir(root, { recursive: true })) {
    if (extname(name) in types) files.set('/' + name, await readFile(resolve(root, name)));
  }

  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    const filename = path === '/' ? '/index.html' : path;
    const matched = files.has(filename);
    const asset = matched ? filename : '/404.html';
    response.writeHead(matched ? 200 : 404, { ...headers, 'content-type': types[extname(asset)] });
    response.end(request.method === 'HEAD' ? undefined : files.get(asset));
  });
  await new Promise((ready, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', ready);
  });
  return { server, headers, origin: 'http://127.0.0.1:' + server.address().port,
    paths: new Set(['/', ...files.keys()]) };
}
