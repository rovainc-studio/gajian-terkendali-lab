import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const origin = 'https://layout4.test';
const directory = resolve('dist-layout4-private');
const lines = (await readFile(resolve(directory, '_headers'), 'utf8')).trimEnd().split('\n').slice(1);
const headers = Object.fromEntries(lines.map(line => line.trim().split(/: (.*)/).slice(0, 2)));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
try {
  for (const [width, colorScheme] of [[320, 'light'], [390, 'dark'], [768, 'light'], [1440, 'light'], [1440, 'dark']]) {
    const context = await browser.newContext({ viewport: { width, height: 720 }, colorScheme, reducedMotion: 'reduce' });
    const outbound = [], errors = [];
    await context.addInitScript(() => {
      for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
        Object.defineProperty(window, name, { get() { throw Error('Storage accessed: ' + name); } });
      }
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        outbound.push(url.href);
        return route.abort();
      }
      const path = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (path !== 'index.html' && !/^assets\/index-[A-Za-z0-9_-]+\.(css|js)$/.test(path)) {
        return route.fulfill({ status: 404, path: resolve(directory, '404.html'), headers });
      }
      return route.fulfill({ path: resolve(directory, path), headers });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    const status = page.getByRole('status');
    const text = async (selector, expected) => page.locator(selector, { hasText: expected }).waitFor();
    await status.filter({ hasText: 'Jurnal sintetis siap' }).waitFor();
    await text('#tracked', '980.000');
    await page.getByRole('button', { name: 'Catat belanja Rp12.500' }).click();
    await text('#tracked', '967.500');
    await page.getByRole('button', { name: 'Simulasikan timeout simpan' }).click();
    await status.filter({ hasText: 'Simpan tertunda' }).waitFor();
    assert.match(await page.locator('#tracked').textContent(), /967\.500/);
    assert.equal(await page.locator('#version').textContent(), '1');
    assert(await page.locator('#post').isDisabled());
    await page.getByRole('button', { name: 'Periksa ulang simpan' }).click();
    await text('#tracked', '955.000');
    assert.equal(await page.locator('#version').textContent(), '2');
    if (width === 390) {
      await page.getByRole('button', { name: 'Uji rotasi segmen' }).click();
      await status.filter({ hasText: 'Rotasi terverifikasi' }).waitFor({ timeout: 45_000 });
      assert.equal(await page.locator('#segment').textContent(), '2');
      assert.equal(await page.locator('#version').textContent(), '251');
      await page.getByRole('button', { name: 'Uji pemulihan arsip' }).click();
      await status.filter({ hasText: 'Arsip terpulihkan' }).waitFor({ timeout: 45_000 });
      await text('#tracked', '954.751');
      await text('#difference', /Rp\s*0/);
    }
    const violations = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(violations.violations.map(row => row.id), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(outbound, []);
    assert.deepEqual(errors, []);
    if (process.env.GT_SCREENSHOTS) {
      await page.screenshot({ path: resolve(process.env.GT_SCREENSHOTS, `layout4-${width}-${colorScheme}.png`), fullPage: true, animations: 'disabled' });
    }
    console.log(`Layout 4 Chromium ${width}px ${colorScheme} lulus`);
    await context.close();
  }
} finally {
  await browser.close();
}
