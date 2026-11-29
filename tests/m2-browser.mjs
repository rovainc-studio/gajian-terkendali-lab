import assert from 'node:assert/strict';
import { mkdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const origin = 'https://gt-lab.test';
const output = resolve(process.env.GT_SCREENSHOTS ?? 'docs/m2-9-evidence');
const dist = resolve('dist');
const viewportCases = [
  [320, 640], [360, 780], [390, 844], [430, 932], [768, 1024],
  [1024, 768], [1280, 800], [1440, 1000], [1920, 1080],
];
const shots = { 390: 'mobile', 768: 'tablet', 1440: 'desktop' };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
await mkdir(output, { recursive: true });

async function testPage(viewport, options = {}) {
  const context = await browser.newContext({ viewport, locale: 'id-ID', ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort('blockedbyclient');
    const filename = resolve(dist, url.pathname === '/' ? 'index.html' : '.' + url.pathname);
    if (!filename.startsWith(dist + '/') || !(await stat(filename).catch(() => null))?.isFile()) {
      return route.fulfill({ status: 404 });
    }
    return route.fulfill({ path: filename });
  });
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Ringkasan', exact: true }).waitFor();
  return { context, page, errors };
}

async function geometry(page, scope = 'main') {
  const geometry = await page.locator(scope).evaluate(element => {
    const root = document.documentElement;
    const clipping = [...element.querySelectorAll('.metric-value, .numeric, .bars, .button, input, select')]
      .filter(item => item.getClientRects().length && item.clientWidth)
      .filter(item => !item.closest('.table-scroll') && !item.matches('input')
        && item.scrollWidth > item.clientWidth + 1)
      .map(item => item.textContent?.trim() || item.className);
    return { overflow: root.scrollWidth - root.clientWidth, clipping };
  });
  assert.equal(geometry.overflow, 0);
  assert.deepEqual(geometry.clipping, []);
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true, level: 1 });
const entry = page => page.getByRole('button', { name: 'Catat', exact: true });
const dialog = page => page.getByRole('dialog');
const submit = page => dialog(page).getByRole('button', { name: 'Simpan demo', exact: true });
const amount = page => dialog(page).getByLabel('Nominal (Rp)');
const saved = page => page.getByText('Transaksi demo tersimpan di tab ini.', { exact: true });
const nav = (page, width) => page.getByRole('navigation', {
  name: width >= 992 ? 'Navigasi utama' : 'Navigasi seluler',
});
async function navigate(page, width, name) {
  if (width < 992 && !['Ringkasan', 'Transaksi', 'Rencana'].includes(name)) {
    await nav(page, width).getByRole('button', { name: 'Lainnya' }).click();
    await dialog(page).getByRole('link', { name, exact: true }).click();
  } else {
    await nav(page, width).getByRole('link', { name, exact: true }).click();
  }
  await heading(page, name).waitFor();
}

async function axe(page, label) {
  const { violations } = await new AxeBuilder({ page }).withTags([
    'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa',
  ]).analyze();
  assert.deepEqual(violations.map(v => [v.id, v.nodes.map(node => node.target)]), [], label);
}

async function contrast(page, theme) {
  const pairs = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const color = token => {
      const hex = root.getPropertyValue('--' + token).trim();
      return hex.length === 4 ? hex.replace(/[\da-f]/gi, digit => digit.repeat(2)) : hex;
    };
    const luminance = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
      .reduce((output, value, index) => output + [.2126, .7152, .0722][index] *
        (value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4), 0);
    const checks = [
      ['text', 'surface'], ['muted', 'surface'], ['muted', 'canvas'], ['on-primary', 'primary'],
      ['hero-text', 'hero'], ['hero-muted', 'hero'], ['hero-accent', 'hero'], ['success-fg', 'tint'],
      ['muted', 'track'], ['processing-fg', 'processing-bg'], ['success-fg', 'success-bg'],
      ['pending-fg', 'pending-bg'], ['error-fg', 'error-bg'], ['clay-fg', 'clay-bg'], ['lilac-fg', 'lilac-bg'],
    ].map(pair => [...pair, 4.5]);
    const edges = [
      ['focus', 'canvas'], ['focus', 'surface'], ['control', 'surface'], ['control', 'track'],
      ...['sage', 'clay', 'lilac', 'sand', 'gray'].flatMap(name => [
        [name + '-chart', 'surface'], [name + '-chart', 'track'],
      ]),
    ].map(pair => [...pair, 3]);
    return [...checks, ...edges].map(([foreground, background, min]) => {
      const [lower, higher] = [luminance(color(foreground)), luminance(color(background))].sort((a, b) => a - b);
      return { foreground, background, min, ratio: (higher + .05) / (lower + .05) };
    });
  });
  for (const { foreground, background, min, ratio } of pairs) {
    assert.ok(ratio >= min, theme + ' ' + foreground + ' / ' + background + ' ' + ratio.toFixed(2) + ' < ' + min);
  }
  console.log(theme + ' contrast · ' + pairs.length + ' text, status, focus and chart pairs meet 4.5:1 or 3:1');
}

const cashFigure = page => page.locator('.cash-metric .metric-figure');
const digits = text => Number(text.replace(/[^0-9]/g, ''));

async function safeArea(page, context) {
  const cdp = await context.newCDPSession(page);
  const insets = { top: 23, bottom: 27, left: 19, right: 20 };
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  assert.equal(await page.locator('.bottom-nav').evaluate(el => getComputedStyle(el).paddingBottom), '27px');
  await entry(page).click();
  const padding = await dialog(page).evaluate(el => {
    const style = getComputedStyle(el);
    return [style.paddingTop, style.paddingBottom, style.paddingLeft, style.paddingRight];
  });
  assert.deepEqual(padding, ['23px', '27px', '19px', '20px']);
  await geometry(page, 'dialog[open]');
  await page.keyboard.press('Escape');
  await dialog(page).waitFor({ state: 'hidden' });
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 0, left: 0, right: 0 } });
  await cdp.detach();
  console.log('simulated safe-area top 23, bottom 27, left 19, right 20 px OK');
}

async function dateGeometry(page) {
  const dimensions = await dialog(page).locator('input[name="date"]').evaluate(input => {
    const field = input.closest('.field');
    const fee = field.nextElementSibling?.querySelector('input[name="fee"]');
    const date = input.getBoundingClientRect();
    const column = field.getBoundingClientRect();
    const adjacent = fee?.getBoundingClientRect();
    return {
      native: input.type === 'date',
      contained: date.left >= column.left - 1 && date.right <= column.right + 1
        && date.top >= column.top && date.bottom <= column.bottom + 1,
      distinct: !adjacent || date.right <= adjacent.left || date.bottom <= adjacent.top,
    };
  });
  assert.deepEqual(dimensions, { native: true, contained: true, distinct: true });
}

async function verifyCurrencyAndViewport(theme) {
  const { page, context, errors } = await testPage({ width: 320, height: 720 }, {
    colorScheme: theme, reducedMotion: 'reduce', isMobile: true, hasTouch: true,
  });
  try {
    const nominal = amount(page);
    const fee = dialog(page).getByLabel('Biaya aktual (opsional)');
    const date = dialog(page).locator('input[name="date"]');
    const note = dialog(page).getByLabel('Catatan (opsional)');
    const select = (input, start, end = start) => input.evaluate((el, range) => {
      el.focus();
      el.setSelectionRange(...range);
    }, [start, end]);
    const expectEdit = async (input, value, caret) => {
      assert.equal(await input.inputValue(), value);
      assert.deepEqual(await input.evaluate(el => [el.selectionStart, el.selectionEnd]), [caret, caret]);
    };
    const paste = (input, value) => input.evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    }, value);

    await entry(page).click();
    await dialog(page).getByRole('radio', { name: 'Transfer' }).check();
    for (const input of [nominal, fee]) {
      assert.equal(await input.getAttribute('inputmode'), 'numeric');
      await input.pressSequentially('58000');
      await expectEdit(input, '58.000', 6);
      await select(input, 1, 2);
      await input.press('7');
      await expectEdit(input, '57.000', 2);
      await select(input, 3);
      await input.press('Backspace');
      await expectEdit(input, '5.000', 1);
      await input.press('Delete');
      await expectEdit(input, '500', 1);
      await select(input, 1);
      await paste(input, 'Rp 1.234');
      await expectEdit(input, '5.123.400', 7);
      await select(input, 0, 9);
      await input.press('Backspace');
      await expectEdit(input, '', 0);
    }
    await submit(page).click();
    assert.equal(await nominal.getAttribute('aria-invalid'), 'true');
    await nominal.fill('0');
    await submit(page).click();
    assert.equal(await nominal.getAttribute('aria-invalid'), 'true');
    await nominal.fill('9007199254740992');
    assert.equal(await nominal.inputValue(), '9.007.199.254.740.992');
    await submit(page).click();
    assert.equal(await nominal.getAttribute('aria-invalid'), 'true');
    await select(nominal, 0, 21);
    await paste(nominal, 'Rp 58.000');
    await expectEdit(nominal, '58.000', 6);
    await select(fee, 0);
    await paste(fee, '2.500,50');
    await submit(page).click();
    assert.equal(await fee.getAttribute('aria-invalid'), 'true');
    assert.equal(await fee.inputValue(), '2.500,50');
    await select(fee, 0, 8);
    await paste(fee, '2500');
    await expectEdit(fee, '2.500', 5);

    await date.fill('');
    await submit(page).click();
    assert.equal(await date.getAttribute('aria-invalid'), 'true');
    await date.fill('2026-11-27');
    for (const width of [320, 500, 780, 320]) {
      await page.setViewportSize({ width, height: 720 });
      await dateGeometry(page);
    }

    await note.fill('Draf saat keyboard muncul');
    await page.evaluate(() => {
      // Simulate an iOS-style visual viewport resize without changing the layout viewport.
      Object.defineProperties(window.visualViewport, {
        height: { configurable: true, value: 280 },
        offsetTop: { configurable: true, value: 88 },
      });
      window.visualViewport.dispatchEvent(new Event('resize'));
    });
    assert.equal(await note.evaluate(el => document.activeElement === el), true);
    assert.equal(await note.inputValue(), 'Draf saat keyboard muncul');
    const noteBounds = await note.boundingBox();
    const sheetBounds = await dialog(page).boundingBox();
    assert.ok(noteBounds && sheetBounds && noteBounds.y >= 88
      && noteBounds.y + noteBounds.height <= sheetBounds.y + sheetBounds.height + 1);
    assert.ok(sheetBounds.y >= 88 && Math.abs(sheetBounds.y + sheetBounds.height - 368) <= 1);
    await submit(page).click();
    await saved(page).waitFor();
    const savedRow = await page.evaluate(() => JSON.parse(sessionStorage.getItem('gt-lab-m2-demo-v1')).at(-1));
    assert.deepEqual([savedRow.amount, savedRow.fee, savedRow.date, savedRow.note],
      [58000, 2500, '2026-11-27', 'Draf saat keyboard muncul']);
    assert.deepEqual(errors, []);
    console.log(theme + ' currency amount/fee, caret, paste, deletion, validation, integer storage, date geometry and simulated visual viewport OK');
  } finally {
    await context.close();
  }
}

async function saveDuringMotion(page, amountValue) {
  return page.evaluate(async value => {
    // Interact with the same controls without waiting for the drawer to stop moving.
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const readCash = () => Number(document.querySelector('.cash-metric .metric-figure').textContent.replace(/[^0-9]/g, ''));
    const trigger = [...document.querySelectorAll('.desktop-entry, .mobile-entry')].find(button => button.getClientRects().length);
    trigger.click();
    await frame();
    const input = document.querySelector('dialog[open] input[name="amount"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await frame();
    const before = readCash();
    document.querySelector('dialog[open] form').requestSubmit();
    await frame();
    const after = readCash();
    const checked = JSON.parse(sessionStorage.getItem('gt-lab-m2-demo-v1')).at(-1).amount;
    return { before, after, checked };
  }, amountValue);
}

async function verifyMotion(theme, reduced) {
  const width = theme === 'light' ? 390 : 1440;
  const { page, context, errors } = await testPage({ width, height: 850 }, {
    colorScheme: theme, reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  try {
    const trigger = entry(page);
    const triggerBox = await trigger.boundingBox();
    const entryDrawer = page.locator('.modal.drawer').filter({ has: page.locator('form.entry-form') });
    const hasTransition = (locator, property) => locator.evaluate((el, name) =>
      el.getAnimations().some(animation => animation.transitionProperty === name && animation.playState === 'running'), property);

    await page.mouse.move(triggerBox.x + triggerBox.width / 2, triggerBox.y + triggerBox.height / 2);
    await page.mouse.down();
    assert.equal(await hasTransition(trigger, 'transform'), !reduced, 'press feedback');
    await page.mouse.up();
    await dialog(page).waitFor();
    assert.equal(await hasTransition(entryDrawer, 'translate'), !reduced, 'drawer entry');
    await entryDrawer.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    await page.keyboard.press('Escape');
    assert.equal(await hasTransition(entryDrawer, 'translate'), !reduced, 'drawer exit');
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true, 'focus restored during exit');

    await navigate(page, width, 'Transaksi');
    const navigationMotion = await page.locator('.page-view').evaluate(el =>
      el.getAnimations().some(animation => animation.animationName === 'page-enter'));
    assert.equal(navigationMotion, !reduced, 'navigation transition');
    await navigate(page, width, 'Ringkasan');
    const range = page.getByRole('button', { name: /^8–14 Nov/ });
    await range.click();
    assert.equal(await hasTransition(range, 'background-color'), !reduced, 'range selection feedback');

    await trigger.click();
    await amount(page).fill('21');
    await dialog(page).getByText('Skenario uji demo').click();
    await dialog(page).getByLabel('Hasil percobaan pertama').selectOption('error');
    await submit(page).click();
    const skeleton = page.locator('.skeleton i').first();
    await skeleton.waitFor();
    assert.equal(await skeleton.evaluate(el => el.getAnimations().length > 0), !reduced, 'processing indicator');
    assert.equal(await saved(page).count(), 0);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('gt-lab-m2-demo-v1')), null);
    await dialog(page).getByRole('alert').getByText(/Simulasi gagal/).waitFor();
    assert.equal(await skeleton.count(), 0);
    assert.equal(await dialog(page).getByRole('button', { name: 'Coba simpan lokal' }).isEnabled(), true);
    await dialog(page).getByRole('button', { name: 'Coba simpan lokal' }).click();
    await saved(page).waitFor();
    assert.equal(await page.locator('.toast .success .icon').evaluate(el =>
      el.getAnimations().some(animation => animation.animationName === 'confirm-check')), !reduced, 'confirmed success');
    await page.waitForFunction(() => document.querySelector('.cash-metric .metric-figure').textContent.includes('1.499.979'));
    await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();

    const first = await saveDuringMotion(page, '600000');
    assert.equal(first.checked, 600000);
    const bar = page.locator('.bar-pair .expense-key').last();
    assert.equal(await hasTransition(bar, 'transform'), !reduced, 'bar data transition');
    assert.equal(await hasTransition(page.locator('.ring circle').first(), 'stroke-dasharray'), !reduced, 'ring data transition');
    const second = await saveDuringMotion(page, '100000');
    assert.match(await page.locator('.cash-metric').ariaSnapshot(), /Rp\s*799\.979/);
    assert.equal(second.checked, 100000);
    assert.equal(first.before, 1499979);
    if (reduced) {
      assert.equal(first.after, 899979);
      assert.equal(second.before, 899979);
      assert.equal(second.after, 799979);
    } else {
      assert.ok(second.before > 899979 && second.before < 1499979, 'first counter must be interrupted at an intermediate value');
      assert.ok(second.after >= 799979 && second.after <= second.before, 'second counter starts from the displayed value');
    }

    await page.waitForFunction(() => document.querySelector('.cash-metric .metric-figure').textContent.includes('799.979'));
    assert.equal(digits(await cashFigure(page).textContent()), 799979);
    const endpoint = await bar.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).d);
    assert.ok(Math.abs(endpoint - 2310021 / 5000000) < 0.000001, 'real November expense bar endpoint');
    const categoryShare = await page.locator('.ring circle').first().evaluate(el => parseFloat(getComputedStyle(el).strokeDasharray));
    assert.ok(Math.abs(categoryShare - 2800021 / 4200021 * 100) < 0.0001, 'category share endpoint');
    const third = await saveDuringMotion(page, '200000');
    assert.equal(third.checked, 200000);
    const masked = await page.evaluate(async () => {
      const button = document.querySelector('button[aria-label="Sembunyikan nominal"]');
      button.click();
      await new Promise(resolve => requestAnimationFrame(resolve));
      const dashboard = document.querySelector('.page-view');
      return {
        lastValue: dashboard.querySelector('.cash-metric .metric-figure').textContent,
        hiddenAmounts: dashboard.querySelectorAll('.metric-target, .chart-axis, .bar-pair, .ring svg').length,
        digitsInChartLabels: [...dashboard.querySelectorAll('.bars button[aria-label]')].some(el => /Rp/.test(el.getAttribute('aria-label'))),
      };
    });
    assert.deepEqual(masked, { lastValue: '••••', hiddenAmounts: 0, digitsInChartLabels: false });
    await page.getByRole('button', { name: 'Tampilkan nominal' }).click();
    assert.equal(digits(await cashFigure(page).textContent()), 599979);
    if (!reduced) {
      await saveDuringMotion(page, '100000');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.waitForFunction(() => document.querySelector('.cash-metric .metric-figure').textContent.includes('499.979'));
      assert.equal(await page.locator('.toast').evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    }

    assert.deepEqual(errors, []);
    console.log(theme + ' ' + (reduced ? 'reduced' : 'normal') + ' motion · navigation, press, selection, drawer enter/exit, ' +
      'processing, check, bar/ring endpoints, cash interruption, exact totals, masked values OK' +
      ' · ' + first.before + ' → ' + second.before + ' → ' + second.after + ' → 799979');
  } finally {
    await context.close();
  }
}

try {
  console.log('Chromium ' + browser.version() + ' · build dist · outbound requests blocked');
  for (const theme of ['light', 'dark']) await verifyCurrencyAndViewport(theme);
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of viewportCases) {
      const { context, page, errors } = await testPage({ width, height }, { colorScheme: theme, reducedMotion: 'reduce' });
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      assert.equal(await page.locator('.metric-figure').allTextContents().then(values => values.join('|').replace(/\s/g, '')),
        'Rp0|Rp1.500.000|Rp5.000.000|Rp3.500.000');
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => [...document.fonts].some(font => font.family.includes('Google Sans Flex') && font.status === 'loaded')), true);
      await geometry(page);
      for (const box of await nav(page, width).locator('a, button').all()) {
        const rect = await box.boundingBox();
        assert.ok(rect && rect.height >= 44 && rect.width >= 44);
      }
      if (shots[width]) await page.screenshot({ path: resolve(output, shots[width] + '-' + theme + '.png'), fullPage: width >= 992 });
      if ([320, 1440].includes(width)) await axe(page, 'Dashboard ' + width + ' ' + theme);
      if (width === 390) await contrast(page, theme);
      await page.getByRole('button', { name: /^8–14 Nov/ }).click();
      assert.equal(await page.getByRole('button', { name: /^8–14 Nov/ }).getAttribute('aria-pressed'), 'true');
      await page.getByRole('button', { name: /^Tagihan rumah/ }).click();
      assert.equal(await page.getByRole('button', { name: /^Tagihan rumah/ }).getAttribute('aria-pressed'), 'true');
      assert.match(await page.locator('.ring-detail strong').textContent(), /^30/);
      await page.getByRole('button', { name: 'Sembunyikan nominal' }).click();
      assert.ok((await page.locator('.metric-figure').allTextContents()).every(text => text === '••••'));
      await page.getByRole('button', { name: 'Tampilkan nominal' }).click();

      for (const name of ['Transaksi', 'Rekening', 'Rencana', 'Panduan pengguna', 'Pengaturan']) {
        await navigate(page, width, name);
        await geometry(page);
        if (width === 390 && name === 'Transaksi') await page.screenshot({ path: resolve(output, 'transaksi-mobile-' + theme + '.png') });
      }
      await page.getByText('Lisensi & Atribusi', { exact: true }).click();
      assert.equal(await page.evaluate(async () => (await fetch('/licenses/THIRD_PARTY_NOTICES.txt')).status), 200);
      await navigate(page, width, 'Ringkasan');
      await entry(page).click();
      await geometry(page, 'dialog[open]');
      await dateGeometry(page);
      assert.equal(await amount(page).evaluate(el => document.activeElement === el), true);
      if (shots[width]) await page.screenshot({ path: resolve(output, 'catat-' + shots[width] + '-' + theme + '.png') });
      assert.equal(await dialog(page).evaluate(el => getComputedStyle(el).animationName), 'none');
      await submit(page).click();
      await dialog(page).getByRole('alert').waitFor();
      assert.equal(await amount(page).evaluate(el => document.activeElement === el), true);
      await amount(page).fill('12500');
      await dialog(page).getByLabel('Catatan (opsional)').fill('Draf aman saat layar berubah');
      await page.keyboard.press('Tab');
      assert.ok(await dialog(page).evaluate(el => el.contains(document.activeElement)));
      if ([320, 768, 1024, 1440].includes(width)) {
        await page.setViewportSize({ width: height, height: Math.min(width, 900) });
        await geometry(page, 'dialog[open]');
        assert.equal(await amount(page).inputValue(), '12.500');
        assert.equal(await dialog(page).getByLabel('Catatan (opsional)').inputValue(), 'Draf aman saat layar berubah');
        await page.setViewportSize({ width, height });
        await page.setViewportSize({ width, height: 340 });
        const note = dialog(page).getByLabel('Catatan (opsional)');
        await note.focus();
        await note.scrollIntoViewIfNeeded();
        const bounds = await note.boundingBox();
        assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 341);
        await geometry(page, 'dialog[open]');
        await page.setViewportSize({ width, height });
      }
      if ([320, 1440].includes(width)) await axe(page, 'Form ' + width + ' ' + theme);
      await page.keyboard.press('Escape');
      await dialog(page).waitFor({ state: 'hidden' });
      assert.equal(await entry(page).evaluate(el => document.activeElement === el), true);
      await entry(page).click();
      assert.equal(await amount(page).inputValue(), '12.500');
      await dialog(page).getByRole('button', { name: 'Tutup', exact: true }).click();
      if (width === 390) await safeArea(page, context);
      assert.deepEqual(errors, []);
      console.log(theme + ' ' + width + 'x' + height + ' layout, nav, chart, entry, keyboard OK');
      await context.close();
    }
  }

  for (const [width, theme] of [[390, 'light'], [768, 'dark'], [1440, 'dark']]) {
    const { context, page, errors } = await testPage({ width, height: 820 }, { colorScheme: theme });
    for (const [kind, value] of [['Pemasukan', '100000'], ['Pengeluaran', '125000'], ['Transfer', '70000']]) {
      await entry(page).click();
      await dialog(page).getByRole('radio', { name: kind }).check();
      await amount(page).fill(value);
      await dialog(page).getByLabel('Catatan (opsional)').fill('Uji ' + kind);
      if (kind === 'Transfer') {
        await dialog(page).getByLabel('Rekening tujuan').selectOption('Dompet uji');
        await submit(page).click();
        await dialog(page).getByText('Pilih rekening tujuan yang berbeda.').waitFor();
        await dialog(page).getByLabel('Rekening tujuan').selectOption('Tabungan uji');
        await dialog(page).getByLabel('Biaya aktual (opsional)').fill('2500');
      }
      await submit(page).click();
      await saved(page).waitFor();
      assert.ok(await page.evaluate(label => JSON.parse(sessionStorage.getItem('gt-lab-m2-demo-v1')).some(row => row.note === label), 'Uji ' + kind));
      await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();
    }
    await page.waitForFunction(() => document.querySelector('.cash-metric .metric-figure').textContent.includes('1.472.500'));
    for (const scenario of ['pending', 'error', 'conflict']) {
      await entry(page).click();
      await amount(page).fill('900');
      if (await dialog(page).locator('.scenario').getAttribute('open') === null) await dialog(page).getByText('Skenario uji demo').click();
      await dialog(page).getByLabel('Hasil percobaan pertama').selectOption(scenario);
      await submit(page).click();
      await dialog(page).getByText('Memeriksa penyimpanan demo…').waitFor();
      assert.equal(await saved(page).count(), 0);
      const text = { pending: 'Simulasi tertunda.', error: 'Simulasi gagal.', conflict: 'Simulasi konflik ID.' }[scenario];
      await dialog(page).getByText(new RegExp('^' + text)).waitFor();
      assert.equal(await saved(page).count(), 0);
      await dialog(page).getByRole('button', { name: 'Tutup dan simpan draf' }).click();
      await entry(page).click();
      assert.equal(await amount(page).inputValue(), '900');
      if (scenario === 'conflict') {
        await dialog(page).getByRole('button', { name: 'Tinjau draf' }).click();
        await dialog(page).getByText('Draf siap diperiksa.', { exact: false }).waitFor();
        await submit(page).click();
      } else await dialog(page).getByRole('button', { name: 'Coba simpan lokal' }).click();
      await saved(page).waitFor();
      await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();
    }

    await entry(page).click();
    await dialog(page).getByRole('radio', { name: 'Pengeluaran' }).check();
    await amount(page).fill('9999999999999');
    await dialog(page).getByLabel('Catatan (opsional)').fill('TransaksiDenganNamaPanjang'.repeat(4));
    await submit(page).click();
    await saved(page).waitFor();
    await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();
    await page.setViewportSize({ width: 320, height: 680 });
    await page.waitForFunction(() => /-Rp\s*9\.999\.998\.530\.199/.test(document.querySelector('.cash-metric .metric-figure').textContent));
    await geometry(page);
    await page.getByText('Kas demo belum mencukupi seluruh alokasi.', { exact: false }).waitFor();
    await page.setViewportSize({ width, height: 820 });

    await navigate(page, width, 'Pengaturan');
    const preference = theme === 'dark' ? 'light' : 'dark';
    await page.getByLabel('Tema').selectOption(preference);
    await page.reload();
    await heading(page, 'Pengaturan').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'), preference);
    await page.getByLabel('Tema').selectOption('system');
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    await navigate(page, width, 'Transaksi');
    const transfer = page.getByText('Uji Transfer', { exact: true }).filter({ visible: true });
    assert.equal(await transfer.count(), 1);
    const transferRow = transfer.locator('xpath=ancestor::*[self::li or self::tr][1]');
    assert.match(await transferRow.textContent(), /Transfer.*Mutasi internal/);
    assert.match(await transferRow.textContent(), /Rekening utama → Tabungan/);
    assert.match(await transferRow.textContent(), /Biaya Rp\s*2\.500/);
    if (width < 704) assert.equal(await page.locator('.transaction-day').filter({ has: transfer }).getByRole('heading').count(), 1);
    await page.getByLabel('Saring transaksi').fill('tak ada transaksi ini');
    await page.getByText('Transaksi tidak ditemukan').waitFor();
    await page.getByRole('button', { name: 'Cari transaksi' }).click();
    await dialog(page).getByLabel('Cari nama, jenis, atau rekening').fill('Uji Transfer');
    await dialog(page).getByText('Uji Transfer', { exact: true }).filter({ visible: true }).waitFor();
    await dialog(page).getByRole('link', { name: 'Buka daftar transaksi' }).click();
    await navigate(page, width, 'Panduan pengguna');
    await page.getByLabel('Cari panduan').fill('tidak ada');
    await page.getByText('Panduan tidak ditemukan').waitFor();
    await page.getByRole('button', { name: 'Buka tur singkat' }).click();
    await dialog(page).getByRole('button', { name: 'Lanjut' }).click();
    await dialog(page).getByRole('button', { name: 'Lewati' }).click();
    if (width < 992) {
      await nav(page, width).getByRole('button', { name: 'Lainnya' }).click();
      await dialog(page).getByRole('link', { name: 'Diagnostik M1' }).click();
    } else await page.getByRole('link', { name: 'Diagnostik M1', exact: true }).click();
    await heading(page, 'Diagnostik Google Sheets').waitFor();
    await geometry(page);
    await page.getByRole('link', { name: 'Panduan uji' }).click();
    assert.equal(await page.locator('#panduan').getAttribute('open') !== null, true);
    assert.equal(await page.getByRole('button', { name: 'Hubungkan Google' }).isDisabled(), true);
    await page.getByRole('link', { name: 'Ruang demo' }).click();
    await heading(page, 'Ringkasan').waitFor();
    assert.deepEqual(errors, []);
    console.log(theme + ' ' + width + ' saves, validation, recovery, large negative balance, theme, search, guide and M1 entry OK');
    await context.close();
  }
  for (const theme of ['light', 'dark']) {
    for (const reduced of [false, true]) await verifyMotion(theme, reduced);
  }
} finally {
  await browser.close();
}
