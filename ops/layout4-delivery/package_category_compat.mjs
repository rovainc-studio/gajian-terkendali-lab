import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

// Preserve the active Customer Alpha path allowlist and the exact production Worker.
const [builtPath, activePath, outputPath] = process.argv.slice(2);
assert(builtPath && activePath && outputPath, 'Usage: node package_category_compat.mjs <build> <active-artifact> <new-output>');
const built = resolve(builtPath), active = resolve(activePath), output = resolve(outputPath);
const files = ['_headers', '_routes.json', '404.html', 'licenses/THIRD-PARTY.txt'];
const fixed = await Promise.all(files.map(async file => {
  const data = await readFile(join(active, file));
  const normalized = (value) => value.toString().replace(/\r\n/g, '\n');
  assert(normalized(await readFile(join(built, file))) === normalized(data), file + ' differs from production');
  return data;
}));
const worker = await readFile(join(active, '_worker.js'));
assert.equal(createHash('sha256').update(worker).digest('hex'),
  '37b560860b7d4cf32a4f729a232c89260bc60d4ba12f70a9f933bfe43f9271be');

const assets = async dir => {
  const names = await readdir(join(dir, 'assets'));
  assert.equal(names.length, 4);
  const result = new Map();
  for (const name of names) {
    const match = /^(index|hosted-app)-[\w-]+\.(js|css)$/.exec(name);
    assert(match, 'Unexpected asset: ' + name);
    result.set(match[1] + '.' + match[2], name);
  }
  assert.equal(result.size, 4);
  return result;
};
const current = await assets(active), next = await assets(built);
const aliases = new Map([...next].map(([key, name]) => [name, current.get(key)]));
const rewrite = raw => raw.replace(/(?:index|hosted-app)-[\w-]+\.(?:js|css)/g, name => {
  assert(aliases.has(name), 'Unknown asset reference: ' + name);
  return aliases.get(name);
});
const html = rewrite(await readFile(join(built, 'index.html'), 'utf8'));
for (const key of ['index.js', 'index.css']) assert(html.includes('/assets/' + current.get(key)));
const rewritten = await Promise.all([...aliases].map(async ([file, alias]) =>
  [alias, rewrite(await readFile(join(built, 'assets', file), 'utf8'))]));

await mkdir(output);
await mkdir(join(output, 'assets'));
await mkdir(join(output, 'licenses'));
await Promise.all([
  ...files.map((file, i) => writeFile(join(output, file), fixed[i])),
  copyFile(join(active, '_worker.js'), join(output, '_worker.js')),
  writeFile(join(output, 'index.html'), html),
  ...rewritten.map(([file, raw]) => writeFile(join(output, 'assets', file), raw)),
]);
