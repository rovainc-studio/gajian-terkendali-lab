import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const require = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = require('playwright-core');
const { AxeBuilder } = require('@axe-core/playwright');
const origin = 'https://gt2-connected-alpha.pages.dev';
const at = '2026-12-12T05:00:00.000Z';
const screenshots = process.env.GT_SCREENSHOTS;
const click = (target, name) => target.getByRole('button', { name, exact: true }).click();
const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });

try {
  const { SheetsProvider, OWNER } = await vite.ssrLoadModule('/layout4-daily-rest/provider-fixture.ts');
  const { fileCreate } = await vite.ssrLoadModule('/engineering/layout4/sheets-proof/protocol.ts');
  const { hash } = await vite.ssrLoadModule('/engineering/layout4/wire.ts');
  const { Layout4, MemoryDevice } = await vite.ssrLoadModule('/engineering/layout4/client.ts');
  const { RestProofWorkbook } = await vite.ssrLoadModule('/engineering/layout4/sheets-proof/workbook.ts');
  const { opening, expense, income, transfer } = await vite.ssrLoadModule('/tests/layout4/fixtures.ts');
  const identity = hash('gt2-hosted-alpha:' + new SheetsProvider().principal);
  const run = [identity.slice(0, 8), identity.slice(8, 12), identity.slice(12, 16),
    identity.slice(16, 20), identity.slice(20, 32)].join('-');

  function provider() { return new SheetsProvider('hosted-alpha', run); }
  const fixture = provider();
  const setup = { ...opening, recordedAt: at, opening: { ...opening.opening,
    balances: [{ accountId: 'ops', amount: '100000' }, { accountId: 'save', amount: '0' }] } };
  const { workbook, invitation } = await RestProofWorkbook.create(run, setup, fixture.send, OWNER,
    undefined, undefined, 'hosted-alpha');
  const client = new Layout4(workbook, new MemoryDevice(), () => new Date(at));
  await client.pair(invitation.witness);
  const drafts = [
    expense('25000', '2026-12-07'), income('5000000', '2026-12-08'),
    { ...expense('500000', '2026-12-09'), categoryId: 'expense-household' },
    expense('75000', '2026-12-10'), transfer('500000', '2026-12-11'), transfer('150000', '2026-12-12'),
  ];
  for (const [index, draft] of drafts.entries()) {
    await client.commit({ ...client.stamp('hosted-qc-' + index), kind: 'post',
      payload: draft.kind === 'income' ? draft : { ...draft, fee: index === 5 ? '2500' : '0' } });
  }
  await client.commit({ ...client.stamp('hosted-cycle'), kind: 'cycle', payload: { day: 1, estimate: '5000000' } });
  await client.commit({ ...client.stamp('hosted-plan'), kind: 'budget', payload: {
    start: '2026-12-01', preset: '70/20/10', shares: ['3500000', '1000000', '500000'],
    basis: { origin: 'salary', salary: '5000000', extra: '0', total: '5000000' },
    includeExtra: false, overageAcknowledged: false,
  } });
  await client.commit({ ...client.stamp('hosted-debt'), kind: 'debt-open', payload: {
    label: 'Cicilan perangkat fiktif', obligation: '4000000', dueOn: '2026-12-31', monthlyPayment: '1000000',
  } });
  fixture.calls.length = 0;

  const problems = [];
  async function open(book, width, colorScheme = 'light', height = width > 700 ? 900 : 844) {
    const context = await browser.newContext({ viewport: { width, height },
      hasTouch: width <= 430, colorScheme, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.on('pageerror', error => problems.push(error.message));
    await page.clock.setFixedTime(new Date(at));
    await page.addInitScript(() => {
      window.google = { accounts: { oauth2: { initTokenClient: ({ callback, scope, login_hint: hint }) => ({
        requestAccessToken: ({ prompt }) => {
          window.fixtureGrant = { scope, hint, prompt };
          callback({ access_token: 'fixture-token', expires_in: 900, scope });
        },
      }) } } };
    });
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin) {
        const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        return route.fulfill({ path: resolve('dist-layout4-hosted-connected', name) });
      }
      if (['www.googleapis.com', 'sheets.googleapis.com'].includes(url.hostname)) {
        const channel = url.hostname === 'www.googleapis.com' ? 'drive' : url.pathname.endsWith(':batchUpdate') ? 'writes' : 'reads';
        try {
          const json = await book.send({ channel, url: url.href, body: request.postData() ?? undefined });
          return route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': origin } });
        } catch (error) {
          problems.push(error.message);
          return route.fulfill({ status: 400, json: {}, headers: { 'Access-Control-Allow-Origin': origin } });
        }
      }
      problems.push('Permintaan di luar fixture: ' + url.hostname);
      return route.abort();
    });
    await page.goto(origin);
    return page;
  }

  async function capture(page, label) {
    const dimensions = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth,
    }));
    assert(dimensions.content <= dimensions.viewport + 1, label + ' melampaui viewport');
    if (screenshots) {
      await mkdir(screenshots, { recursive: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: resolve(screenshots, label + '.png'), fullPage: true, animations: 'disabled' });
    }
  }
  async function checkAuthAccessibility(page) {
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })), []);
  }
  const summary = page => page.locator('.product-metrics');
  const journal = page => page.getByRole('region', { name: 'Catat transaksi', exact: true });
  const appReady = async page => {
    await page.locator('.product-shell').waitFor({ timeout: 50_000 });
    await page.getByRole('navigation').getByRole('button', { name: 'Ringkasan', exact: true }).waitFor();
  };

  for (const [width, theme, height] of [[375, 'light', 667], [390, 'light'], [430, 'dark'], [768, 'light'], [1440, 'dark']]) {
    const page = await open(fixture, width, theme, height);
    try {
      const auth = page.locator('.gt-auth');
      await auth.getByRole('heading', { name: /Gaji lebih terarah/ }).waitFor();
      await page.waitForFunction(() => {
        const img = document.querySelector('.gt-auth-google-mark');
        return img?.complete && img.naturalWidth > 0;
      });
      if (width === 390 || width === 430 || width === 1440) await checkAuthAccessibility(page);
      await auth.getByText('Early Access · v1.0', { exact: true }).waitFor();
      assert.equal(await auth.getByText(/data fiktif/).count(), 0);
      const geometry = await auth.evaluate(node => {
        const bounds = selector => node.querySelector(selector).getBoundingClientRect();
        const copy = bounds('.gt-auth-copy');
        const preview = bounds('.gt-auth-visual');
        const button = bounds('.gt-auth-google');
        return { width: copy.width, preview: preview.width, visualBeforeButton: preview.bottom < button.top,
          textAlignment: getComputedStyle(node.querySelector('.gt-auth-copy')).textAlign,
          centerX: copy.left + copy.width / 2, centerY: copy.top + copy.height / 2,
          viewportWidth: innerWidth, viewportHeight: innerHeight, bottom: copy.bottom };
      });
      assert(geometry.width <= 400 && geometry.preview <= 260 && geometry.visualBeforeButton);
      assert.equal(geometry.textAlignment, 'center');
      assert(Math.abs(geometry.centerX - geometry.viewportWidth / 2) <= 1);
      assert(Math.abs(geometry.centerY - geometry.viewportHeight / 2) <= 1);
      assert(geometry.bottom <= geometry.viewportHeight);
      await capture(page, 'login-' + width + '-' + theme);
      await click(page, 'Lanjutkan dengan Google');
      await auth.getByRole('status').filter({ hasText: 'Memverifikasi koneksi Google' }).waitFor();
      await appReady(page);
      await page.locator('.product-header').getByText('Early Access', { exact: true }).waitFor();
      assert(await page.locator('.product-nav .button[aria-current] svg').first().evaluate(icon => {
        const href = icon.querySelector('use')?.getAttribute('href');
        return href === '#home-2-bold-duotone' && !!document.getElementById(href.slice(1)) && icon.getBBox().width > 0;
      }));
      for (const figure of ['Rp3.847.500', 'Rp650.000', 'Rp4.497.500', 'Rp602.500']) {
        await summary(page).getByText(figure, { exact: true }).waitFor();
      }
      await summary(page).getByText('Tersinkron', { exact: true }).waitFor();
      assert.equal(await summary(page).getByText(/versi/).count(), 0);
      const incomeCard = page.getByRole('region', { name: 'Arus kas', exact: true });
      await incomeCard.getByText('Rp4.397.500', { exact: true }).waitFor();
      const accountCard = page.locator('.product-accounts');
      const rowsAligned = await accountCard.evaluate(node => {
        const groups = Array.from(node.querySelectorAll('.product-account-group'), item => item.getBoundingClientRect());
        const row = node.querySelector('.product-reconciliation > div');
        const [label, amount] = Array.from(row.children, item => item.getBoundingClientRect());
        return groups.length === 2 && groups[1].top - groups[0].bottom === 20 &&
          Math.abs(label.top - amount.top) < 4 && label.right <= amount.left &&
          getComputedStyle(node).paddingLeft === '16px' && getComputedStyle(node).borderRadius === '16px';
      });
      assert(rowsAligned, 'Alignment atau spacing rekening berubah');
      const budget = page.locator('.product-budget-card');
      const budgetAligned = await budget.evaluate(node => {
        const heading = node.querySelector('h3').getBoundingClientRect();
        const firstRow = node.querySelector('.product-budget-bars li').getBoundingClientRect();
        return Math.abs(heading.left - firstRow.left) <= 1;
      });
      assert(budgetAligned, 'Baris anggaran tidak sejajar dengan judul');
      const amountsFit = await incomeCard.locator('.product-balance-ends dd').evaluateAll(amounts =>
        amounts.every(amount => {
          const range = document.createRange();
          range.selectNodeContents(amount);
          return new Set(Array.from(range.getClientRects(), rect => Math.round(rect.top))).size === 1;
        }));
      assert(amountsFit, 'Nominal ringkasan periode terpecah di tengah angka');
      await capture(page, 'ringkasan-' + width + '-' + theme);
      if (width !== 390) continue;

      await click(page, 'Siklus gajian, buka Rencana');
      const planCard = page.locator('.product-plan-payday');
      await planCard.waitFor();
      const planSpacing = await planCard.evaluate(node =>
        node.nextElementSibling.getBoundingClientRect().top - node.getBoundingClientRect().bottom);
      assert.equal(planSpacing, 20);
      await click(planCard, 'Ubah jadwal');
      const sheet = page.getByRole('dialog');
      await sheet.getByRole('heading', { name: 'Ubah jadwal gajian' }).waitFor();
      assert.equal(await sheet.evaluate(node => getComputedStyle(node).paddingLeft), '16px');
      await capture(page, 'bottom-sheet-390');
      await click(sheet, 'Tutup');
      await click(page.getByRole('navigation'), 'Riwayat');
      await page.locator('.product-history').waitFor();
      await capture(page, 'riwayat-390');
      const [download] = await Promise.all([page.waitForEvent('download'), click(page, 'Unduh rekap transaksi')]);
      const { readFile } = await import('node:fs/promises');
      const csv = await readFile(await download.path(), 'utf8');
      const [columns, ...lines] = csv.trimEnd().split('\r\n');
      assert.equal(columns, '\uFEFFTanggal,Jenis transaksi,Kategori,Rekening transaksi,Rekening tujuan transfer,Nominal transaksi (Rp),Nominal diterima (Rp),Biaya tambahan (Rp),Debit teramati (Rp),Pokok cicilan (Rp),Biaya pembiayaan (Rp),Belum terklasifikasi (Rp),Catatan,Anggaran pengeluaran,Perubahan total kas (Rp),Pengeluaran transaksi (Rp),Biaya transaksi (Rp)');
      assert.equal(lines.length, 6);
      assert(lines.some(row => row.includes(',25000,"",0,"",')));
      await click(page.getByRole('navigation'), 'Ringkasan');

      const graph = page.getByRole('group', { name: 'Grafik arus kas' });
      await graph.getByRole('button').first().tap();
      await page.locator('.product-balance-selection').getByText(/7 Des/).waitFor();
      await incomeCard.getByText('Distribusi kas keluar', { exact: true }).click();
      const legend = incomeCard.getByRole('button', { name: /Kebutuhan Rumah.*Rp500.000/ });
      await legend.tap();
      assert.equal(await legend.getAttribute('aria-pressed'), 'true');

      await click(page.getByRole('group', { name: 'Catat cepat' }), 'Pindah');
      const form = journal(page);
      const sent = form.getByLabel('Nominal kirim (Rp)', { exact: true });
      assert(await sent.evaluate(input => input === document.activeElement));
      await sent.fill('150000');
      const received = form.getByLabel('Nominal diterima (Rp)', { exact: true });
      assert.equal(await received.count(), 0);
      await form.getByText('Rp150.000', { exact: true }).first().waitFor();
      const fee = form.getByLabel('Biaya admin (Rp)', { exact: true });
      assert.equal(await fee.inputValue(), '0');
      await fee.fill('2500');
      assert.equal(await fee.inputValue(), '2.500');
      await form.getByLabel('Rekening tujuan').selectOption('save');
      await click(form, 'Ubah nominal diterima');
      await received.fill('149000');
      const transaction = form.locator('.product-transfer-summary');
      for (const figure of ['Rp152.500', 'Rp149.000', 'Rp3.500']) await transaction.getByText(figure, { exact: true }).waitFor();
      const save = form.getByRole('button', { name: 'Simpan transaksi', exact: true });
      await save.scrollIntoViewIfNeeded();
      const usable = await save.evaluate(button => {
        const bounds = button.getBoundingClientRect();
        const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        return hit === button || button.contains(hit);
      });
      assert(usable, 'Navigasi bawah menutupi tombol Simpan');
      await capture(page, 'transfer-390');

      await click(page.getByRole('navigation'), 'Rencana');
      const plan = page.getByRole('region', { name: 'Anggaran gajian', exact: true });
      for (const figure of ['Rp2.500.000', 'Rp1.000.000', 'Rp500.000']) {
        await plan.getByRole('button', { name: new RegExp(figure.replaceAll('.', '\\.')) }).first().waitFor();
      }
      await plan.getByText('Rp602.500 / Rp2.500.000', { exact: true }).waitFor();
      assert.equal(await plan.getByText(/Belum dipetakan/).count(), 0);
      await capture(page, 'anggaran-390');

      await click(page.getByRole('navigation'), 'Utang');
      const debts = page.getByRole('form', { name: 'Daftarkan utang baru', exact: true });
      await debts.getByLabel('Cicilan bulanan (Rp, opsional)').waitFor();
      await debts.getByLabel('Tanggal mulai utang').waitFor();
      await debts.getByLabel('Tanggal jatuh tempo').waitFor();
      const debtGap = await debts.evaluate(form => {
        const checkbox = form.querySelector('.product-debt-checkbox').getBoundingClientRect();
        const submit = form.querySelector('button[type=submit]').getBoundingClientRect();
        return submit.top - checkbox.bottom;
      });
      assert(debtGap >= 12, 'Checkbox utang terlalu dekat dengan tombol daftar');
      await capture(page, 'utang-390');

      await click(page, 'Pengaturan');
      const account = page.getByRole('region', { name: 'Akun', exact: true });
      await account.getByText(fixture.email, { exact: true }).waitFor();
      const dataLink = page.getByRole('link', { name: 'Buka penyimpanan data', exact: true });
      assert.match(await dataLink.getAttribute('href'), /^https:\/\/docs\.google\.com\/spreadsheets\/d\//);
      await page.getByText('Jurnal pribadi di Google Drive dikelola otomatis oleh GT2.').waitFor();
      await page.getByLabel('Tema', { exact: true }).selectOption('dark');
      await capture(page, 'pengaturan-390-gelap');
      await page.reload();
      await page.locator('.gt-auth').getByRole('heading', { name: /Gaji lebih terarah/ }).waitFor();
      await capture(page, 'reconnect-390');
      await click(page, 'Hubungkan ulang Google');
      await appReady(page);
      assert.deepEqual(await page.evaluate(() => window.fixtureGrant), {
        scope: 'https://www.googleapis.com/auth/drive.file', hint: fixture.email, prompt: '',
      });
      await click(page, 'Pengaturan');
      assert.equal(await page.getByLabel('Tema', { exact: true }).inputValue(), 'dark');
      await click(account, 'Logout');
      await page.getByRole('button', { name: 'Lanjutkan dengan Google', exact: true }).waitFor();
      assert.equal(await page.evaluate(() => sessionStorage.getItem('gt2-hosted-tab-google-hint')), null);
    } finally { await page.context().close(); }
  }
  assert.equal(fixture.calls.filter(call => call.channel === 'writes' || call.channel === 'drive' && call.body).length, 0);

  const unprovisioned = provider();
  await unprovisioned.send(fileCreate(run, 'hosted-alpha'));
  unprovisioned.calls.length = 0;
  const legacy = await open(unprovisioned, 390);
  await click(legacy, 'Lanjutkan dengan Google');
  await legacy.getByRole('status').filter({ hasText: 'Nama tab jurnal berbeda' }).waitFor();
  const help = legacy.locator('details.gt-auth-help');
  await help.getByText('GT2-TAB-NAMA', { exact: true }).waitFor();
  await help.getByText(/Sheet1/).waitFor();
  await help.getByText('Tidak terlihat dari akun dan aplikasi ini', { exact: true }).waitFor();
  assert.match(await help.getByRole('link', { name: 'Buka workbook di Google Sheets' }).getAttribute('href'),
    /^https:\/\/docs\.google\.com\/spreadsheets\/d\//);
  assert.equal(await legacy.getByRole('status').getByText('GT2-TAB-NAMA').count(), 0);
  await checkAuthAccessibility(legacy);
  await capture(legacy, 'bantuan-workbook-390');
  assert.equal(await legacy.getByRole('button', { name: 'Mulai Mengatur Keuangan' }).count(), 0);
  assert.equal(unprovisioned.calls.filter(call => call.body).length, 0);
  await legacy.context().close();

  const newBook = provider();
  const newcomer = await open(newBook, 390);
  await click(newcomer, 'Lanjutkan dengan Google');
  await newcomer.getByText('Gunakan data fiktif selama Early Access.', { exact: true }).waitFor();
  await newcomer.getByLabel('Estimasi gaji bulanan (Rp)').fill('5000000');
  await newcomer.getByLabel('Hari gajian tiap bulan').fill('25');
  await newcomer.getByLabel('Saldo operasional (Rp)', { exact: true }).fill('100000');
  await newcomer.getByLabel('Pembagian anggaran').selectOption('60/25/15');
  await capture(newcomer, 'onboarding-390');
  await click(newcomer, 'Mulai Mengatur Keuangan');
  await appReady(newcomer);
  await summary(newcomer).getByText('Rp100.000', { exact: true }).first().waitFor();
  await click(newcomer.getByRole('navigation'), 'Rencana');
  await newcomer.getByText('60/25/15', { exact: true }).waitFor();
  await newcomer.reload();
  await click(newcomer, 'Hubungkan ulang Google');
  await appReady(newcomer);
  assert.equal(newBook.calls.filter(call => call.channel === 'drive' && call.body).length, 1);
  assert.equal(newBook.calls.filter(call => call.channel === 'writes').length, 3);
  assert.deepEqual(problems, []);
  console.log('Hosted refinement: QC cash oracle, 375/390/430/768/1440, charts, transfer, debt, budget, account, reconnect, logout, one onboarding, no replacement.');
} finally {
  await browser.close();
  await vite.close();
}
