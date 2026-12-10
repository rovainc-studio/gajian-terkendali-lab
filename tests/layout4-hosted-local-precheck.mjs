import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const origin = 'https://gt2-connected-alpha.pages.dev';
const accessHost = 'gt2-native-alpha-pages.cloudflareaccess.com';
const candidate = 'c9a1a6b72591152b6acd2d73b2d7e0f2ced67c92';
const manifest = 'fc3dc768069e080956e9a281a982dabf4b3c2beba4127d071b6dd22ff28d4829';
const postflight = '48603457328';

if (process.argv.includes('--help')) {
  console.log('Set GT_ACCEPTANCE_BUNDLE ke build PR #116. Gunakan --artifact-only untuk memeriksa manifest tanpa jaringan. Untuk readback, jalankan pada perangkat yang dapat membuka GT2 privat dan selesaikan Cloudflare Access di browser yang dibuka. Runner memblokir panggilan Drive dan Sheets.');
  process.exit(0);
}
assert(process.env.GT_ACCEPTANCE_BUNDLE, 'Set GT_ACCEPTANCE_BUNDLE ke direktori build exact PR #116.');
const bundle = resolve(process.env.GT_ACCEPTANCE_BUNDLE);
const python = process.env.GT_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
assert.equal(execFileSync(python, ['-B', 'ops/layout4-delivery/hosted_connected_release.py', 'manifest', bundle],
  { encoding: 'utf8', timeout: 15_000 }).trim(), manifest, 'Build lokal berbeda dari manifest PR #116.');
if (process.argv.includes('--artifact-only')) {
  console.log(JSON.stringify({ candidate, manifest, localArtifact: 'pass' }));
  process.exit(0);
}

const release = JSON.parse(execFileSync('gh', ['run', 'view', postflight,
  '-R', 'rovainc-studio/gajian-terkendali-lab', '--json', 'headSha,conclusion,jobs'],
{ encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] }));
assert.equal(release.headSha, candidate, 'SHA postflight berbeda.');
assert(release.conclusion === 'success' && release.jobs.some(job =>
  job.name === 'Update Hosted Connected Drive budget' && job.conclusion === 'success'), 'Postflight PR #116 belum terbukti.');

const { chromium } = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'))('playwright-core');
const browser = await chromium.launch({ headless: false,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } :
    process.platform === 'win32' ? { channel: 'msedge' } : { channel: 'chrome' }),
});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route(/https:\/\/(?:www\.googleapis\.com\/drive\/|sheets\.googleapis\.com\/|accounts\.google\.com\/gsi\/)/,
    route => route.abort());
  const page = await context.newPage();
  const root = page.waitForResponse(response => response.url() === origin + '/' && response.status() === 200,
    { timeout: 180_000 });
  root.catch(() => undefined);
  const initial = await page.goto(origin + '/', { waitUntil: 'domcontentloaded', timeout: 25_000 });
  const landed = new URL(page.url());
  assert(landed.origin === origin && initial?.status() === 200 ||
    landed.origin === 'https://' + accessHost && landed.pathname.startsWith('/cdn-cgi/access/login/'),
  'Origin privat atau halaman Cloudflare Access yang dikenal tidak tercapai.');
  if (landed.origin !== origin) process.stdout.write('Selesaikan Cloudflare Access di jendela uji dalam tiga menit.\n');

  const homepage = await root;
  assert.equal(hash(await homepage.body()), hash(await readFile(join(bundle, 'index.html'))), 'Halaman aktif berbeda dari PR #116.');
  const files = ['licenses/THIRD-PARTY.txt', ...(await readdir(join(bundle, 'assets'))).map(name => 'assets/' + name)];
  for (const file of files) {
    const response = await context.request.get(origin + '/' + file, { maxRedirects: 0, timeout: 12_000 });
    assert.equal(response.status(), 200, 'Aset privat tidak dapat dibaca.');
    assert.equal(hash(await response.body()), hash(await readFile(join(bundle, file))), 'Aset aktif berbeda dari manifest.');
  }
  process.stdout.write(JSON.stringify({ candidate, manifest, accessReadback: 'pass', assets: files.length + 1,
    googleDriveAndSheets: 'blocked' }) + '\n');
} catch (error) {
  // Navigation errors can contain login URL query parameters. Never echo those URLs.
  process.stderr.write(error instanceof assert.AssertionError ? error.message + '\n' :
    'Readback lokal tidak selesai. Periksa jangkauan origin privat dan login Cloudflare Access.\n');
  process.exitCode = 1;
} finally {
  await browser.close();
}
