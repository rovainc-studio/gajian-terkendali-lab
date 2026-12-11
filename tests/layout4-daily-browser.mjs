import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { preview } from 'vite';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const hostedQc = process.argv.includes('--hosted-qc');
const hosted = hostedQc || process.argv.includes('--hosted');
const rest = process.argv.includes('--rest');
assert(!(hosted && rest));
const restServer = rest ? await preview({ configFile: resolve('vite.layout4-daily-rest.config.ts') }) : undefined;
const origin = restServer ? 'http://127.0.0.1:' + restServer.httpServer.address().port : 'https://layout4-daily.test';
const directory = resolve(hostedQc ? 'dist-layout4-hosted-product-qc' : hosted ? 'dist-layout4-hosted' : 'dist-layout4-daily');
const headers = hosted ? Object.fromEntries((await readFile(resolve(directory, '_headers'), 'utf8'))
  .trimEnd().split('\n').slice(1).map(line => line.trim().split(/: (.*)/).slice(0, 2))) : undefined;
const assets = hosted ? await readdir(resolve(directory, 'assets')) : [];
if (hosted) {
  assert.equal(assets.length, 2);
  assert.deepEqual(assets.map(file => file.split('.').at(-1)).sort(), ['css', 'js']);
  const js = await readFile(resolve(directory, 'assets', assets.find(file => file.endsWith('.js'))), 'utf8');
  assert.doesNotMatch(js, /indexedDB|localStorage|sessionStorage|_layout4_synthetic|localhost|127[.]0[.]0[.]1|\bfetch\(|accounts[.]google[.]com|googleapis[.]com|sourceMappingURL|Pulihkan dari arsip|Lanjutkan sesi tersimpan/);
  assert.match(headers['Content-Security-Policy'], /(?:^|; )connect-src 'none'(?:;|$)/);
  if (hostedQc) {
    assert.deepEqual((await readdir(directory)).sort(), ['404.html', '_headers', 'assets', 'index.html', 'licenses']);
    assert.match(headers['Content-Security-Policy'], /form-action 'none'; frame-ancestors 'none'/);
    assert.equal(headers['Cache-Control'], 'no-store');
    assert.equal(headers['Referrer-Policy'], 'no-referrer');
    assert.match(headers['X-Robots-Tag'], /noindex/);
  }
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });

try {
  const sizes = [[320, 'light'], [390, 'dark'], [768, 'light'], [1440, 'dark']];
  if (hostedQc) sizes.push([375, 'dark'], [430, 'light'], [390, 'light'], [768, 'dark'], [1440, 'light']);
  const visualEvidence = hostedQc && process.argv.includes('--visual-evidence');
  for (const [width, colorScheme] of sizes.filter(([width]) => !visualEvidence || [390, 768, 1440].includes(width))) {
    const context = await browser.newContext({ viewport: { width, height: width >= 1120 ? 1000 : 844 }, locale: 'id-ID', colorScheme, reducedMotion: 'reduce', hasTouch: width <= 390 });
    const outbound = [], errors = [], paths = [];
    await context.addInitScript(() => {
      for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
        Object.defineProperty(window, name, { get() { throw Error('Storage accessed: ' + name); } });
      }
    });
    if (hostedQc) await context.addInitScript(() => {
      for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']) {
        window[name] = () => { throw new Error('Network accessed: ' + name); };
      }
      navigator.sendBeacon = () => { throw new Error('Network accessed: sendBeacon'); };
    });
    await context.route('**/*', route => {
      const request = new URL(route.request().url());
      if (request.origin !== origin) {
        outbound.push(request.href);
        return route.abort();
      }
      paths.push(request.pathname);
      if (hostedQc) assert.equal(route.request().method(), 'GET');
      if (rest) {
        assert.match(request.pathname, /^\/$|^\/assets\/(?:index|session)-[A-Za-z0-9_-]+\.(?:css|js)$/);
        assert.equal(route.request().method(), 'GET');
        return route.continue();
      }
      const path = request.pathname === '/' ? 'index.html' : request.pathname.slice(1);
      if (path !== 'index.html' && !/^assets\/index-[A-Za-z0-9_-]+\.(css|js)$/.test(path) &&
          !(hosted && path === 'licenses/THIRD-PARTY.txt')) {
        return route.fulfill(hosted ? { status: 404, path: resolve(directory, '404.html'), headers } : { status: 404, body: 'Fixture unavailable' });
      }
      return route.fulfill({ path: resolve(directory, path), headers });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    if (rest) await context.addInitScript(() => {
      window.fetch = () => { throw new Error('Kandidat REST mencoba memakai fetch jaringan.'); };
    });
    const root = await page.goto(origin);
    if (rest) {
      assert.match(root.headers()['content-security-policy'], /connect-src 'none'/);
      assert.equal(root.headers()['cache-control'], 'no-store');
      await page.getByText(/Kandidat REST dummy memakai respons Drive dan Sheets dari fixture lokal/).waitFor();
      assert.equal(await page.getByRole('checkbox', { name: 'Simpan checkpoint latihan di browser ini' }).count(), 0);
    }
    if (hosted) {
      assert.equal(root.headers()['content-security-policy'], headers['Content-Security-Policy']);
      await page.getByText(hostedQc ? /Perubahan hanya ada di tab ini/ : /Sesi direset saat halaman dimuat ulang atau ditutup/).waitFor();
      assert.equal(await page.getByRole('checkbox', { name: 'Simpan checkpoint latihan di browser ini' }).count(), 0);
    }
    const accessible = async () => {
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      assert.deepEqual(result.violations.map(row => ({ id: row.id, targets: row.nodes.map(node => node.target) })), []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    };
    const report = page.getByRole('region', { name: 'Laporan terverifikasi', includeHidden: hostedQc });
    const reportState = hostedQc ? 'attached' : 'visible';
    const cash = async amount => report.locator('dd', { hasText: amount }).first().waitFor({ state: reportState });
    const version = async number => report.getByText('Sampai 1 Desember 2026 · versi ' + number, { exact: true }).waitFor({ state: reportState });
    const choose = (label, value) => page.getByLabel(label, { exact: true }).selectOption(value);
    const fill = (label, value) => page.getByLabel(label, { exact: true }).fill(value);
    const activate = name => page.getByRole('button', { name, exact: true }).click();

    await accessible();
    await activate('Mulai sesi latihan');
    await version(0);
    await cash('Rp980.000');
    if (hostedQc) {
      await page.waitForFunction(() => document.activeElement?.id === 'report');
      const journal = page.locator('section[aria-labelledby="transaction"]');
      const trial = page.getByRole('navigation', { name: 'Bagian jurnal harian' });
      assert.equal(await trial.evaluate(nav => getComputedStyle(nav).display), 'flex');
      assert.equal(await trial.evaluate(nav => getComputedStyle(nav).flexDirection), width < 768 ? 'row' : 'column');
      // Dashboard and Catat share a single form. Desktop exposes it inline; mobile uses the dedicated view.
      assert.equal(await journal.count(), 1);
      assert.equal(await journal.isVisible(), width >= 1120);
      assert.equal(await page.locator('.product-metrics > .product-metric').count(), 3);
      if (width < 1120) {
        // The group is a layout container; use scoped selectors rather than duplicate global labels.
        const actions = page.locator('.product-quick-actions');
        await actions.getByRole('button', { name: 'Masuk', exact: true }).click();
        assert(await journal.getByRole('radio', { name: 'Masuk' }).isChecked());
        await trial.getByRole('button', { name: 'Ringkasan', exact: true }).click();
        await actions.getByRole('button', { name: 'Keluar', exact: true }).click();
        assert(await journal.getByRole('radio', { name: 'Keluar' }).isChecked());
      }
      const go = async name => {
        if (width < 768 && ['Kelola', 'Laporan'].includes(name)) {
          await activate('Pengaturan');
          await page.getByRole('region', { name: 'Pengelolaan dan laporan' }).getByRole('button', { name, exact: true }).click();
        } else if (width < 768 && name === 'Pengaturan') await activate(name);
        else await trial.getByRole('button', { name, exact: true }).click();
      };
      if (width < 768) {
        assert.deepEqual(await trial.getByRole('button').allTextContents(), ['Ringkasan', 'Riwayat', 'Catat', 'Rencana', 'Utang']);
      }
      await trial.getByRole('button', { name: 'Catat', exact: true }).focus();
      await page.keyboard.press('Enter');
      assert.equal(await trial.getByRole('button', { name: 'Catat', exact: true }).getAttribute('aria-current'), 'page');
      await page.waitForFunction(() => document.activeElement?.textContent === 'Catat');
      assert.equal(await journal.getByLabel('Rekening asal').inputValue(), 'ops');
      const submit = journal.getByRole('button', { name: 'Simpan transaksi', exact: true });
      const opening = page.getByRole('region', { name: 'Saldo awal dan histori lama' });
      let current = 0;
      if (width === 390) {
        await go('Kelola');
        await opening.getByText('Revisi saldo awal', { exact: true }).click();
        await opening.getByLabel('Rekening saldo awal').selectOption('ops');
        const openingAmount = opening.getByLabel('Saldo awal yang benar (Rp)', { exact: true });
        await openingAmount.pressSequentially('1000000');
        assert.equal(await openingAmount.inputValue(), '1.000.000');
        assert.equal(await openingAmount.evaluate(input => input.selectionStart), 9);
        await openingAmount.fill('');
        await openingAmount.pressSequentially('899990');
        assert.equal(await openingAmount.getAttribute('inputmode'), 'numeric');
        assert.equal(await openingAmount.inputValue(), '899.990');
        await opening.getByLabel('Alasan revisi saldo awal').fill('Uji saldo awal');
        await activate('Simpan revisi saldo awal');
        await version(++current);
        await cash('Rp979.990');
        await go('Catat');
      }
      const nominal = journal.getByLabel('Nominal (Rp)', { exact: true });
      const amountCard = journal.locator('.product-entry-amount');
      await amountCard.click({ position: { x: 6, y: 6 } });
      assert(await nominal.evaluate(input => input === document.activeElement));
      assert.equal(await nominal.getAttribute('placeholder'), 'Contoh 150.000');
      assert(await nominal.evaluate(input => {
        const size = parseFloat(getComputedStyle(input).fontSize);
        return size >= 36 && size <= 44;
      }));
      await nominal.pressSequentially('1000000');
      assert.equal(await nominal.getAttribute('inputmode'), 'numeric');
      assert.equal(await nominal.inputValue(), '1.000.000');
      await nominal.fill('');
      await page.keyboard.insertText('1000000');
      assert.equal(await nominal.inputValue(), '1.000.000');
      await nominal.fill('0');
      assert.equal(await nominal.getAttribute('aria-invalid'), 'true');
      assert(await submit.isDisabled());
      await nominal.fill('400');
      await journal.getByText('Biaya tambahan', { exact: true }).click();
      await journal.getByLabel('Biaya (Rp)', { exact: true }).fill('20');
      await journal.locator('.product-entry-total').getByText('Rp420', { exact: true }).waitFor();
      await journal.locator('.product-entry-total').getByText('Termasuk biaya Rp20', { exact: true }).waitFor();
      await submit.click();
      await version(++current);
      await page.waitForFunction(() => document.activeElement?.matches('section[aria-labelledby="transaction"] form input[name="amount"]'));
      await journal.getByRole('radio', { name: 'Pindah' }).check();
      await journal.getByLabel('Rekening tujuan').selectOption('save');
      await journal.getByLabel('Nominal (Rp)', { exact: true }).fill('250');
      const received = journal.getByLabel('Nominal diterima (Rp)');
      await received.fill('251');
      await journal.getByText('Nominal diterima tidak boleh melebihi nominal kirim.').waitFor();
      assert.equal(await received.getAttribute('aria-invalid'), 'true');
      assert(await submit.isDisabled());
      assert.equal(await journal.getByText(/Kredit Rp251/).count(), 0);
      await received.fill('230');
      await journal.getByText('Debit Rp250 · Kredit Rp230 · Biaya Rp20').waitFor();
      await journal.getByText('Biaya tambahan', { exact: true }).click();
      await journal.getByLabel('Biaya (Rp)', { exact: true }).fill('10');
      if (width === 390) {
        await nominal.fill('9007199254740991');
        await journal.getByText('Jumlah nominal dan biaya melampaui batas rupiah.').waitFor();
        assert(await submit.isDisabled());
        await nominal.fill('250');
        await received.fill('0');
        await journal.getByText(/Biaya yang dimasukkan sebelumnya tidak ikut dicatat/).waitFor();
        assert(await submit.isDisabled());
        await received.fill('230');
      }
      await journal.getByText('Debit Rp260 · Kredit Rp230 · Biaya Rp30').waitFor();
      await submit.click();
      await version(++current);
      await cash(width === 390 ? 'Rp979.540' : 'Rp979.550');
      await cash('Rp80.230');
      await page.locator('.product-metrics').getByText('Rp450', { exact: true }).waitFor({ state: 'attached' });
      if (width === 390) {
        await go('Pengaturan');
        await page.getByText('Periksa atau pulihkan sesi', { exact: true }).click();
        await activate('Siapkan simulasi simpan tertunda');
        await go('Catat');
        await journal.getByLabel('Nominal (Rp)', { exact: true }).fill('100');
        await submit.click();
        await page.getByRole('status').getByText(/Simpan tertunda/).waitFor();
        await cash('Rp979.540');
        await activate('Periksa ulang simpan');
        await version(++current);
        await page.waitForFunction(() => document.activeElement?.matches('section[aria-labelledby="transaction"] form input[name="amount"]'));
        await cash('Rp979.440');
        await go('Kelola');
        await opening.getByText(/Saldo awal terkunci/).waitFor();
        await go('Rencana');
        await activate('Ubah jadwal');
        await page.getByLabel('Hari gajian', { exact: true }).fill('1');
        await page.getByLabel('Perkiraan gaji (Rp)', { exact: true }).fill('800');
        await activate('Simpan jadwal gajian');
        await version(++current);
        await activate('Susun anggaran');
        await page.getByLabel('Pembagian anggaran', { exact: true }).selectOption('70/20/10');
        const budgetSheet = page.getByRole('dialog', { name: 'Sunting anggaran' });
        assert.deepEqual(await budgetSheet.locator('.product-allocation-track span').evaluateAll(nodes => nodes.map(node => node.style.flexGrow)),
          ['7000', '2000', '1000']);
        assert.equal(await budgetSheet.locator('.product-sheet-toolbar').evaluate(node => getComputedStyle(node).position), 'sticky');
        await activate('Simpan rencana anggaran');
        await version(++current);
        await page.getByText('Preset tersimpan', { exact: false }).getByText('70/20/10').waitFor();
        const allocationChart = page.locator('.product-plan-budget .product-donut');
        const allocationBounds = await allocationChart.locator('svg').boundingBox();
        assert(allocationBounds.width >= 160 && allocationBounds.height >= 160);
        const paydayBounds = await page.locator('.product-plan-payday').boundingBox();
        const budgetBounds = await page.locator('.product-plan-budget').boundingBox();
        assert(budgetBounds.y - paydayBounds.y - paydayBounds.height >= 12);
        await allocationChart.getByText('Rp800', { exact: true }).waitFor();
        const actual = page.getByRole('region', { name: 'Realisasi anggaran' });
        await actual.getByText('Rp230 / Rp80', { exact: true }).waitFor();
        await actual.getByText('Melebihi target Rp150').waitFor();
        assert.equal(await actual.getByRole('progressbar', { name: 'Simpanan' }).getAttribute('data-over'), null);
        await actual.getByText(/Belum dipetakan ke anggaran Rp/).waitFor();
        await activate('Ubah anggaran');
        assert.equal(await page.getByLabel('Pembagian anggaran', { exact: true }).inputValue(), '70/20/10');
        await page.keyboard.press('Escape');
        await go('Utang');
        const loans = page.getByRole('region', { name: 'Daftar utang' });
        await loans.getByText('Daftarkan utang baru', { exact: true }).click();
        await loans.getByLabel('Nama utang').fill('Utang fiktif');
        const principal = loans.getByLabel('Pokok terdaftar (Rp)');
        await principal.fill('2000000');
        assert.equal(await principal.getAttribute('inputmode'), 'numeric');
        assert.equal(await principal.inputValue(), '2.000.000');
        await principal.fill('400');
        await loans.getByText('Tanggal mulai, cicilan bulanan, dan tampilan', { exact: true }).click();
        await loans.getByLabel('Cicilan bulanan (Rp, opsional)').fill('200');
        await activate('Daftarkan utang');
        await version(++current);
        await loans.getByText(/Beban tinggi.*25,00%/).waitFor();
        await go('Kelola');
        const installmentCategory = page.getByText('Cicilan · Pengeluaran', { exact: true });
        await installmentCategory.click();
        await installmentCategory.locator('..').getByRole('button', { name: 'Arsipkan kategori', exact: true }).click();
        await version(++current);
        await go('Catat');
        assert.equal(await journal.getByRole('option', { name: 'Cicilan', exact: true }).count(), 0);
        await journal.getByLabel('Nominal (Rp)', { exact: true }).fill('100');
        await journal.getByRole('button', { name: 'Bayar cicilan', exact: true }).click();
        assert.equal(await journal.getByLabel('Total terdebit (Rp)', { exact: true }).inputValue(), '100');
        const pay = journal.getByRole('button', { name: 'Simpan pembayaran', exact: true });
        assert(await pay.isDisabled());
        await journal.getByLabel('Utang aktif', { exact: true }).selectOption({ label: 'Utang fiktif · Rp400' });
        assert(await pay.isEnabled());
        const paymentSummary = journal.locator('.product-payment-summary');
        await paymentSummary.getByText('Pengurangan pokok').locator('..').getByText('Rp100', { exact: true }).waitFor();
        await journal.getByText('Opsi jika rincian belum diketahui', { exact: true }).click();
        await journal.getByLabel('Konfirmasi pokok dan biaya nanti').check();
        await pay.click();
        await version(++current);
        await go('Utang');
        await loans.locator('summary').filter({ hasText: /^Utang fiktif/ }).click();
        const allocation = loans.locator('form').filter({ has: page.getByRole('button', { name: 'Konfirmasi pokok dan biaya', exact: true }) });
        await allocation.getByLabel('Pokok (Rp)').fill('80');
        await allocation.getByLabel('Bunga (Rp)').fill('20');
        await allocation.getByLabel('Rujukan pembagian').fill('Bukti fiktif');
        await activate('Konfirmasi pokok dan biaya');
        await version(++current);
        await cash('Rp979.340');
        await go('Laporan');
        const period = page.getByRole('region', { name: 'Laporan periode' });
        const installmentCost = period.locator('figure').getByRole('listitem').filter({ hasText: 'Biaya utang' });
        await installmentCost.getByText('Rp20', { exact: true }).waitFor();
        const cashDistribution = period.locator('figure');
        await cashDistribution.getByRole('listitem').filter({ hasText: 'Pokok cicilan' }).getByText('Rp80').waitFor();
        await cashDistribution.getByRole('listitem').filter({ hasText: 'Biaya transfer' }).getByText('Rp30').waitFor();
        const checkPeriodCsv = async expected => {
          const [csv] = await Promise.all([page.waitForEvent('download'), period.getByRole('button', { name: 'Unduh CSV laporan' }).click()]);
          const [header, row] = (await readFile(await csv.path(), 'utf8')).trimEnd().replace(/^\uFEFF/, '').split('\r\n').map(line => line.split(','));
          for (const [name, value] of Object.entries(expected)) assert.equal(row[header.indexOf(name)], value);
        };
        const cashSummary = period.getByText('Total kas keluar', { exact: true }).filter({ visible: true }).first().locator('..');
        await cashSummary.getByText('Rp650', { exact: true }).waitFor();
        await cashDistribution.locator('.product-donut-total').getByText('Rp650', { exact: true }).waitFor();
        await checkPeriodCsv({ principal_idr: '80', cash_out_idr: '650', net_cash_flow_idr: '-650', akhir_tercakup: '2026-12-01' });
        await period.getByText('Bandingkan dengan 1 hari sebelumnya').click();
        assert.deepEqual(await period.getByRole('row').filter({ hasText: 'Pokok terbayar' }).getByRole('cell').allTextContents(), ['Rp0', 'Rp80']);
        await period.getByLabel('Periode laporan').selectOption('calendar');
        await period.getByLabel('Bulan laporan').selectOption('11');
        await period.getByText('Mulai 2026-11-01', { exact: true }).waitFor();
        await cashSummary.getByText('Rp0', { exact: true }).waitFor();
        await checkPeriodCsv({ awal_periode: '2026-11-01', akhir_tercakup: '2026-11-30', cash_out_idr: '0' });
        await period.getByLabel('Periode laporan').selectOption('year');
        await period.getByRole('heading', { name: 'Kas keluar per bulan' }).waitFor();
        await checkPeriodCsv({ awal_periode: '2026-11-01', akhir_tercakup: '2026-12-01', cash_out_idr: '650' });
        await go('Ringkasan');
        await page.getByRole('radio', { name: 'Bulan', exact: true }).check();
        await page.getByRole('group', { name: 'Grafik arus kas' }).getByRole('button', { name: /Kas keluar Rp650/ }).waitFor();
        await activate('Buka Laporan');
        assert.equal(await period.getByLabel('Periode laporan').inputValue(), 'calendar');
        await go('Kelola');
        await page.getByText('Buka rekening baru', { exact: true }).click();
        await page.getByLabel('Nama rekening baru').fill('Kas baru hari ini');
        await activate('Buka rekening');
        await version(++current);
        await go('Catat');
        const source = journal.getByLabel('Rekening asal');
        await source.selectOption({ label: 'Kas baru hari ini' });
        await journal.getByLabel('Tanggal transaksi').fill('2026-11-30');
        assert.equal(await source.inputValue(), '');
        await journal.getByLabel('Tanggal transaksi').fill('2026-12-01');
        assert.equal(await source.inputValue(), '');
      }
      await go('Riwayat');
      const historyPanel = page.getByRole('region', { name: 'Riwayat transaksi aktif' });
      const filter = historyPanel.getByRole('group', { name: 'Saring jenis transaksi' });
      assert(await filter.locator('label > span').evaluateAll(chips => chips.every(chip => chip.getBoundingClientRect().height >= 44)));
      const filterBy = kind => filter.getByRole('radio', { name: kind, exact: true }).check();
      await filter.getByRole('radio', { name: 'Semua', exact: true }).focus();
      await page.keyboard.press('ArrowRight');
      assert(await filter.getByRole('radio', { name: 'Pemasukan', exact: true }).isChecked());
      await historyPanel.getByText('Tidak ada transaksi dengan jenis ini.').waitFor();
      await filterBy('Transfer');
      assert.equal(await historyPanel.getByRole('button', { name: /Rp400/ }).count(), 0);
      await historyPanel.getByRole('heading', { name: '1 Desember 2026' }).waitFor();
      await historyPanel.locator('dl').getByText('Rp30', { exact: true }).waitFor();
      await historyPanel.getByRole('button', { name: /Rp250.*Biaya Rp30/ }).waitFor();
      if (width === 390) {
        const [exported] = await Promise.all([page.waitForEvent('download'),
          historyPanel.getByRole('button', { name: 'Unduh rekap transaksi' }).click()]);
        const csv = (await readFile(await exported.path(), 'utf8')).trimEnd().split('\r\n');
        assert.equal(csv.length, 2);
        assert.match(csv[1], /"Transfer"/);
      }
      await historyPanel.getByRole('button', { name: /Rp250/ }).click();
      const detail = page.getByRole('dialog');
      await detail.getByText('Rp250', { exact: true }).waitFor();
      await detail.getByText('Total debit rekening asal').locator('..').getByText('Rp260', { exact: true }).waitFor();
      await detail.getByText('Diterima', { exact: true }).locator('..').getByText('Rp230', { exact: true }).waitFor();
      await detail.getByText('Total biaya transfer').locator('..').getByText('Rp30', { exact: true }).waitFor();
      await accessible();
      await page.keyboard.press('Escape');
      assert.equal(await detail.count(), 0);
      assert(await historyPanel.getByRole('button', { name: /Rp250/ }).evaluate(button => button === document.activeElement));
      if (width === 390) {
        await historyPanel.getByRole('button', { name: /Rp250/ }).click();
        const handle = await detail.locator('.product-sheet-grip').boundingBox();
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 80, { steps: 5 });
        await page.mouse.up();
        assert.equal(await detail.count(), 0);
      }
      await filterBy('Semua');
      if (width === 390) {
        await historyPanel.getByRole('button', { name: /Rp400/ }).click();
        await detail.getByRole('button', { name: 'Tinjau untuk koreksi' }).click();
        await journal.getByLabel('Alasan koreksi').fill('Koreksi contoh');
        assert.equal(await nominal.inputValue(), '400');
        await nominal.fill('300');
        await journal.getByRole('button', { name: 'Simpan koreksi', exact: true }).click();
        await version(++current);
        await cash('Rp979.440');
        await go('Riwayat');
        await historyPanel.getByRole('button', { name: /Rp300/ }).click();
        const cancelToggle = detail.getByText('Batalkan transaksi', { exact: true }).filter({ visible: true });
        await cancelToggle.click();
        await detail.getByLabel('Alasan pembatalan').fill('Pembatalan contoh');
        await detail.getByRole('button', { name: 'Batalkan transaksi', exact: true }).click();
        await version(++current);
        await cash('Rp979.760');
        await historyPanel.getByText('Jejak perubahan transaksi', { exact: true }).click();
        await historyPanel.getByText(/Pembatalan contoh/).waitFor();
      }
      await go('Utang');
      const dateLoan = page.getByRole('region', { name: 'Daftar utang' });
      const loanOpening = dateLoan.getByText('Daftarkan utang baru', { exact: true });
      if (!(await loanOpening.evaluate(summary => summary.parentElement.open))) await loanOpening.click();
      await dateLoan.getByText('Utang dari sebelum saldo awal', { exact: true }).click();
      for (const name of ['Jatuh tempo', 'Tanggal mulai utang lama']) {
        const input = dateLoan.getByLabel(name, { exact: true });
        assert.equal(await input.getAttribute('type'), 'date');
        const date = name === 'Jatuh tempo' ? '2026-12-15' : '2026-10-31';
        if (name === 'Tanggal mulai utang lama') assert.equal(await input.inputValue(), '');
        const contained = () => input.evaluate(element => {
          const field = element.closest('.field').getBoundingClientRect();
          const card = element.closest('section').getBoundingClientRect();
          const control = element.getBoundingClientRect();
          return control.height >= 44 && control.width > 0 && control.left >= field.left - 1 &&
            control.right <= field.right + 1 && control.left >= card.left && control.right <= card.right &&
            control.left >= 0 && control.right <= document.documentElement.clientWidth;
        });
        assert(await contained(), name + ' melampaui field sebelum pemilihan pada ' + width);
        await input.fill(date);
        assert.equal(await input.inputValue(), date);
        assert(await contained(), name + ' melampaui field setelah pemilihan pada ' + width);
      }
      if (width === 390) {
        const debtTitle = dateLoan.locator('summary').filter({ hasText: /^Utang fiktif · .*Sisa pokok/ });
        await debtTitle.waitFor();
        if (!await debtTitle.evaluate(summary => summary.parentElement.open)) await debtTitle.click();
        const debt = debtTitle.locator('..');
        const paymentTitle = debt.locator('summary').filter({ hasText: /^Bayar cicilan$/ });
        if (!await paymentTitle.evaluate(summary => summary.parentElement.open)) await paymentTitle.click();
        const payment = paymentTitle.locator('..').locator('form');
        await payment.getByLabel('Rekening kas').selectOption('ops');
        await payment.getByLabel('Debit cicilan aktual (Rp)').fill('50');
        await payment.getByText('Seluruh pembayaran mengurangi pokok utang. Biaya Rp0.').waitFor();
        await payment.getByRole('button', { name: 'Catat pembayaran', exact: true }).click();
        await version(++current);
        await cash('Rp979.710');
        await debt.getByText(/Sisa pokok Rp270/).waitFor();
        assert.equal(await debt.getByRole('button', { name: 'Hapus utang salah input' }).count(), 0);
        await debt.getByRole('button', { name: 'Arsipkan dari Ringkasan' }).click();
        await version(++current);
        await debt.getByText(/Sisa pokok Rp270 · Diarsipkan dari Ringkasan/).waitFor();
        await cash('Rp979.710');
        await go('Riwayat');
        await filterBy('Cicilan');
        await historyPanel.getByRole('button', { name: /Cicilan.*Rp50/ }).waitFor();
        assert.equal(await historyPanel.getByRole('button', { name: /Rp250/ }).count(), 0);
        await filterBy('Semua');
        await go('Utang');
        const register = dateLoan.getByText('Daftarkan utang baru', { exact: true });
        if (!(await register.evaluate(summary => summary.parentElement.open))) await register.click();
        await dateLoan.getByLabel('Nama utang').fill('Utang salah input');
        await dateLoan.getByLabel('Pokok terdaftar (Rp)').fill('700');
        await activate('Daftarkan utang');
        await version(++current);
        const mistaken = dateLoan.locator('summary').filter({ hasText: /^Utang salah input/ });
        await mistaken.click();
        const card = mistaken.locator('..');
        await card.getByRole('button', { name: 'Hapus utang salah input' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Periksa histori dan hapus' }).click();
        await version(++current);
        assert.equal(await mistaken.count(), 0);
        await cash('Rp979.710');
        await go('Kelola');
        const savingsAccount = page.getByText('Dana simpanan · Aktif', { exact: true }).locator('..');
        await savingsAccount.locator('summary').click();
        await savingsAccount.getByRole('button', { name: 'Sembunyikan', exact: true }).click();
        await version(++current);
        await go('Ringkasan');
        const accounts = page.locator('.product-accounts');
        assert.equal(await accounts.getByText('Dana simpanan', { exact: true }).count(), 0);
        await accounts.getByText('Total kas tetap mencakup rekening tersembunyi.').waitFor();
        await cash('Rp979.710');
        await go('Kelola');
        const hiddenAccount = page.getByText('Dana simpanan · Disembunyikan', { exact: true }).locator('..');
        if (!(await hiddenAccount.evaluate(node => node.open))) await hiddenAccount.locator('summary').click();
        await hiddenAccount.getByRole('button', { name: 'Tampilkan', exact: true }).click();
        await version(++current);
      }
      await accessible();
      await go('Ringkasan');
      await report.getByText('Selisih', { exact: true }).locator('..').getByText('Rp0', { exact: true }).waitFor();
      await accessible();
      const dashboard = page.locator('.product-overview');
      const distribution = dashboard.locator('.product-expense-detail');
      await distribution.getByText('Distribusi kas keluar', { exact: true }).click();
      await distribution.getByText('Kas keluar per kategori', { exact: true }).waitFor();
      const distributionBounds = await distribution.locator('.product-donut svg').boundingBox();
      assert(distributionBounds.width >= 160 && distributionBounds.height >= 160);
      await accessible();
      await distribution.getByText('Distribusi kas keluar', { exact: true }).click();
      for (const area of ['metrics', 'income-card', 'debt-card', 'recent']) {
        assert(await dashboard.locator('.product-' + area).evaluate(node => {
          const rect = node.getBoundingClientRect();
          return rect.width > 0 && rect.left >= 0 && rect.right <= document.documentElement.clientWidth + 1;
        }), area + ' melampaui viewport');
      }
      if (width >= 1120) {
        const metrics = await dashboard.locator('.product-metrics').boundingBox();
        const debt = await dashboard.locator('.product-debt-card').boundingBox();
        const recent = await dashboard.locator('.product-recent').boundingBox();
        const compose = await journal.boundingBox();
        assert(Math.abs(metrics.y - compose.y) <= 1, 'Catat tidak sejajar dengan KPI');
        assert(compose.x >= metrics.x + metrics.width, 'Catat tidak berada di kolom kanan');
        assert(Math.abs(debt.y + debt.height - recent.y - recent.height) <= 1, 'Utang dan transaksi tidak sejajar');
        assert(Math.abs(debt.y + debt.height - compose.y - compose.height) <= 1, 'Catat tidak sejajar dengan baris utang dan transaksi');
      }
      if (process.env.GT_SCREENSHOTS && [390, 768, 1440].includes(width)) {
        // Enter fictional examples through the same screens used in the regression above.
        if (width !== 390) {
          await go('Catat');
          await journal.getByRole('radio', { name: 'Masuk' }).check();
          await journal.getByLabel('Nominal (Rp)', { exact: true }).fill('250000');
          await submit.click();
          await version(++current);
          await go('Utang');
          const debts = page.getByRole('region', { name: 'Daftar utang' });
          const registration = debts.getByText('Daftarkan utang baru', { exact: true });
          if (!(await registration.evaluate(summary => summary.parentElement.open))) await registration.click();
          const oldOpening = debts.getByLabel('Tanggal mulai utang lama', { exact: true });
          if (await oldOpening.isVisible()) await oldOpening.fill('');
          await debts.getByLabel('Nama utang').fill('Cicilan perangkat');
          await debts.getByLabel('Pokok terdaftar (Rp)').fill('400000');
          await debts.getByRole('button', { name: 'Daftarkan utang', exact: true }).click();
          await version(++current);
          await go('Catat');
          await journal.getByRole('radio', { name: 'Keluar' }).check();
        }
        await page.getByLabel('Tema', { exact: true }).selectOption(colorScheme);
        await go('Ringkasan');
        await accessible();
        const capture = async (name, resizeTarget) => {
          await page.evaluate(() => window.scrollTo(0, 0));
          if (resizeTarget) {
            const bounds = await resizeTarget.boundingBox();
            await page.setViewportSize({ width, height: Math.max(page.viewportSize().height, Math.ceil(bounds.y + bounds.height + 80)) });
          }
          await page.screenshot({ path: resolve(process.env.GT_SCREENSHOTS, `${name}-${width}-${colorScheme}.png`), animations: 'disabled' });
        };
        const lowerPanel = width >= 1120 ? journal : width >= 768 ? dashboard.locator('.product-debt-card') : undefined;
        await capture('dashboard', lowerPanel);
        await distribution.getByText('Distribusi kas keluar', { exact: true }).click();
        await distribution.locator('.product-distribution').screenshot({ path: resolve(process.env.GT_SCREENSHOTS,
          `donut-${width}-${colorScheme}.png`), animations: 'disabled' });
        await distribution.getByText('Distribusi kas keluar', { exact: true }).click();
        if (width === 390) {
          await go('Catat');
          await capture('catat', journal);
          await go('Riwayat');
          await capture('riwayat', historyPanel);
          await go('Utang');
          await capture('utang', page.getByRole('region', { name: 'Daftar utang' }));
          await go('Rencana');
          await capture('rencana', page.getByRole('region', { name: 'Anggaran gajian' }));
          await activate('Ubah anggaran');
          await page.getByRole('dialog', { name: 'Sunting anggaran' }).screenshot({
            path: resolve(process.env.GT_SCREENSHOTS, `anggaran-${width}-${colorScheme}.png`), animations: 'disabled',
          });
          await page.keyboard.press('Escape');
        }
        await go('Ringkasan');
      }
      assert.equal(await page.getByRole('button', { name: /Unduh arsip|Pulihkan dari arsip|Simpan checkpoint/ }).count(), 0);
      const other = await context.newPage();
      await other.goto(origin);
      await other.getByRole('button', { name: 'Mulai sesi latihan' }).click();
      await other.getByRole('region', { name: 'Laporan terverifikasi' }).getByText('Total kas', { exact: true })
        .locator('..').getByText('Rp980.000', { exact: true }).waitFor();
      if (width === 390 && colorScheme === 'light') {
        const otherClick = name => other.getByRole('button', { name, exact: true }).click();
        await otherClick('Rencana');
        await otherClick('Ubah jadwal');
        await other.getByLabel('Hari gajian', { exact: true }).fill('1');
        await other.getByLabel('Perkiraan gaji (Rp)', { exact: true }).fill('800');
        await otherClick('Simpan jadwal gajian');
        await otherClick('Susun anggaran');
        await other.getByLabel('Pembagian anggaran', { exact: true }).selectOption('70/20/10');
        await otherClick('Simpan rencana anggaran');
        await otherClick('Ringkasan');
        await other.getByText('Aman dibelanjakan (perkiraan) · Rp160', { exact: true }).waitFor();
      }
      await page.reload();
      await page.getByRole('button', { name: 'Mulai sesi latihan' }).waitFor();
      assert.equal(await report.count(), 0);
      assert.deepEqual(await context.cookies(), []);
      assert.deepEqual(outbound, []);
      assert.deepEqual(errors, []);
      assert(paths.every(path => path === '/' || /^\/assets\/index-[A-Za-z0-9_-]+\.(css|js)$/.test(path)));
      await context.close();
      console.log(`GT2 hosted Product QC Chromium ${width}px ${colorScheme} lulus`);
      continue;
    }
    if (hosted) {
      assert.equal(await page.getByLabel('Nominal (Rp)', { exact: true }).getAttribute('inputmode'), 'numeric');
      assert.equal(await page.getByLabel('Tanggal transaksi', { exact: true }).getAttribute('type'), 'date');
    }
    const post = async (kind, amount, fee, next) => {
      await choose('Jenis transaksi', kind);
      await choose('Rekening asal', 'ops');
      if (kind === 'transfer') await choose('Rekening tujuan', 'save');
      await fill('Nominal (Rp)', amount);
      if (fee !== undefined) await fill('Biaya (Rp)', fee);
      await activate('Simpan transaksi');
      await version(next);
      assert.equal(await page.getByLabel('Nominal (Rp)', { exact: true }).inputValue(), '');
    };
    await post('income', '1000', undefined, 1);
    await cash('Rp981.000');
    await post('expense', '400', '20', 2);
    await cash('Rp980.580');
    await post('transfer', '250', '10', 3);
    await cash('Rp980.570');
    await cash('Rp80.250');

    if (width === 390) {
      const original = page.locator('details').filter({ has: page.getByText('Pengeluaran · 2026-12-01 · Rp400', { exact: true }) });
      await original.locator('summary').click();
      await original.getByRole('button', { name: 'Tinjau untuk koreksi' }).click();
      await page.getByRole('heading', { name: 'Koreksi transaksi' }).waitFor();
      await fill('Nominal (Rp)', '300');
      await fill('Alasan koreksi', 'Nominal latihan keliru');
      await activate('Simpan koreksi');
      await version(4);
      await cash('Rp980.670');

      const transfer = page.locator('details').filter({ has: page.getByText('Transfer · 2026-12-01 · Rp250', { exact: true }) });
      await transfer.locator('summary').click();
      await transfer.getByLabel('Alasan pembatalan').fill('Batalkan contoh');
      await transfer.getByRole('button', { name: 'Batalkan transaksi' }).click();
      await version(5);
      await cash('Rp980.680');
      await report.getByText('Rp80.000', { exact: true }).waitFor();
      await report.getByText('Rp0', { exact: true }).waitFor();

      await fill('Nama rekening baru', 'Kas latihan');
      await activate('Buka rekening');
      await version(6);
      const account = page.locator('details').filter({ has: page.getByText('Kas latihan · Aktif', { exact: true }) });
      await account.locator('summary').click();
      await account.getByLabel('Nama rekening', { exact: true }).fill('Kas proyek');
      await account.getByRole('button', { name: 'Ubah nama' }).click();
      await version(7);
      await activate('Sembunyikan');
      await version(8);
      await page.getByText('Kas proyek · Disembunyikan', { exact: true }).waitFor();

      await fill('Nama kategori baru', 'Bahan latihan');
      await activate('Buat kategori');
      await version(9);
      const category = page.locator('details').filter({ has: page.getByText('Bahan latihan · Pengeluaran', { exact: true }) });
      await category.locator('summary').click();
      await category.getByLabel('Nama kategori', { exact: true }).fill('Alat latihan');
      await category.getByRole('button', { name: 'Ubah nama kategori' }).click();
      await version(10);
      await activate('Arsipkan kategori');
      await version(11);
      await activate('Pulihkan kategori');
      await version(12);

      await fill('Hari gajian', '28');
      await fill('Perkiraan gaji (Rp)', '1500000');
      await activate('Simpan jadwal gajian');
      await version(13);
      await page.getByText('Hari ke-28 mulai 2026-11-01', { exact: true }).waitFor();
      await cash('Rp980.680');
      if (hosted || rest) {
        await choose('Rekening asal', 'ops');
        await fill('Nominal (Rp)', '0');
        await activate('Simpan transaksi');
        await page.getByRole('status').filter({ hasText: 'Aturan finansial' }).waitFor();
        await version(13);
        const keypad = page.getByLabel('Nominal (Rp)', { exact: true });
        await keypad.fill('');
        await keypad.pressSequentially('1200');
        assert.equal(await keypad.inputValue(), '1.200');
        await page.getByText('Latihan memulihkan simpan', { exact: true }).click();
        await activate('Siapkan simulasi simpan tertunda');
        await activate('Simpan transaksi');
        await page.getByRole('status').filter({ hasText: 'Simpan tertunda' }).waitFor();
        await version(13);
        await cash('Rp980.680');
        assert(await page.getByRole('button', { name: 'Simpan transaksi' }).isDisabled());
        await activate('Periksa ulang simpan');
        await version(14);
        await cash('Rp979.480');
        assert.equal(await page.getByText('Pengeluaran · 2026-12-01 · Rp1.200', { exact: true }).count(), 1);
        if (rest) {
          const downloadJson = async name => {
            const [download] = await Promise.all([page.waitForEvent('download'), activate(name)]);
            return JSON.parse(await readFile(await download.path(), 'utf8'));
          };
          const archive = await downloadJson('Unduh arsip');
          const witness = await downloadJson('Unduh bukti terpisah');
          assert.deepEqual(JSON.parse(archive.proof), witness);
          assert.equal(witness.head.version, 14);
          assert.equal(archive.records.length, 14);
          assert.match(archive.binding.fileId, /^dummy-file-[a-f0-9]{64}$/);
          await report.getByText('Selisih', { exact: true }).locator('..')
            .getByText('Rp0', { exact: true }).waitFor();
        }
      }
    }
    await accessible();
    if (hosted && process.env.GT_SCREENSHOTS) await page.screenshot({
      path: resolve(process.env.GT_SCREENSHOTS, `daily-${width}-${colorScheme}.png`), animations: 'disabled',
    });
    await page.reload();
    await page.getByRole('button', { name: 'Mulai sesi latihan' }).waitFor();
    assert.deepEqual(outbound, []);
    assert.deepEqual(errors, []);
    if (hosted) {
      assert.deepEqual([...new Set(paths)].sort(), ['/', ...assets.map(file => '/assets/' + file)].sort());
      const direct = await context.newPage();
      for (const [path, expected] of [['/_headers', 404], ['/missing', 404], ['/licenses/THIRD-PARTY.txt', 200],
        ...assets.map(file => ['/assets/' + file, 200])]) {
        const response = await direct.goto(origin + path);
        assert.equal(response.status(), expected, path);
        assert.equal(response.headers()['content-security-policy'], headers['Content-Security-Policy'], path);
        assert.equal(response.headers()['cache-control'], 'no-store', path);
      }
    }
    await context.close();
    console.log(`Layout 4 daily-use${rest ? ' REST fixture' : ''} Chromium ${width}px ${colorScheme} lulus`);
  }

  if (!hosted && !rest) await testDurable();
} finally {
  await browser.close();
  if (restServer) await new Promise((resolve, reject) => restServer.httpServer.close(error => error ? reject(error) : resolve()));
}

async function testDurable() {
  const configFile = resolve('vite.layout4-daily.config.ts');
  const firstServer = await preview({ configFile, preview: { port: 0 } });
  let server = firstServer;
  const port = server.httpServer.address().port;
  const loopback = 'http://127.0.0.1:' + port;
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: 'dark' });
  const outside = [];
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === loopback) return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });

  try {
    const page = await context.newPage();
    const activate = name => page.getByRole('button', { name, exact: true }).click();
    const version = number => page.getByText('Sampai 1 Desember 2026 · versi ' + number, { exact: true }).waitFor();
    const optIn = () => page.getByRole('checkbox', { name: 'Simpan checkpoint latihan di browser ini' }).check();
    const root = await fetch(loopback + '/_layout4_synthetic/archive', {
      method: 'POST', headers: { Origin: 'https://outside.test', 'Content-Type': 'application/json' }, body: 'null',
    });
    assert.equal(root.status, 403);

    await page.goto(loopback);
    await optIn();
    await activate('Mulai sesi latihan');
    await version(0);
    await page.getByLabel('Rekening asal', { exact: true }).selectOption('ops');
    await page.getByLabel('Nominal (Rp)', { exact: true }).fill('1200');
    await page.route('**/_layout4_synthetic/atomic', route => route.abort(), { times: 1 });
    await activate('Simpan transaksi');
    await page.getByRole('status').filter({ hasText: 'Simpan tertunda' }).waitFor();
    await version(0);

    await page.reload();
    await optIn();
    await activate('Lanjutkan sesi tersimpan');
    await page.getByRole('status').filter({ hasText: 'Simpan tertunda' }).waitFor();
    await activate('Periksa ulang simpan');
    await version(1);
    await page.getByText('Pengeluaran · 2026-12-01 · Rp1.200', { exact: true }).waitFor();
    await page.getByText('Rp978.800', { exact: true }).waitFor();

    await page.getByLabel('Rekening asal', { exact: true }).selectOption('ops');
    await page.getByLabel('Nominal (Rp)', { exact: true }).fill('300');
    await page.route('**/_layout4_synthetic/atomic', async route => {
      const result = await route.fetch();
      assert.equal(result.status(), 200);
      await route.abort();
    }, { times: 1 });
    await activate('Simpan transaksi');
    await page.getByRole('status').filter({ hasText: 'Simpan tertunda' }).waitFor();
    await page.reload();
    await optIn();
    await activate('Lanjutkan sesi tersimpan');
    await activate('Periksa ulang simpan');
    await version(2);
    await page.getByText('Rp978.500', { exact: true }).waitFor();
    assert.equal(await page.getByRole('region', { name: 'Transaksi aktif sesi ini' }).locator('details').count(), 2);

    const other = await context.newPage();
    await other.goto(loopback);
    await other.getByRole('checkbox', { name: 'Simpan checkpoint latihan di browser ini' }).check();
    const otherButton = (name) => other.getByRole('button', { name, exact: true });
    const otherVersion = (n) => other.getByText('Sampai 1 Desember 2026 · versi ' + n, { exact: true }).waitFor();
    await otherButton('Lanjutkan sesi tersimpan').click();
    await otherVersion(2);

    await page.getByLabel('Hari gajian', { exact: true }).fill('28');
    await activate('Simpan jadwal gajian');
    await version(3);
    const fillExpense = async (tab, amount) => {
      await tab.getByLabel('Rekening asal', { exact: true }).selectOption('ops');
      await tab.getByLabel('Nominal (Rp)', { exact: true }).fill(amount);
    };
    await fillExpense(page, '400');
    await activate('Simpan transaksi');
    await version(4);

    await fillExpense(other, '50');
    await otherButton('Simpan transaksi').click();
    await other.getByRole('status').filter({ hasText: 'Versi berubah pada tab lain' }).waitFor();
    await otherVersion(2);
    assert(await otherButton('Simpan transaksi').isDisabled());
    await otherButton('Perbarui sesi tersimpan').click();
    await otherVersion(4);
    assert.equal(await other.getByLabel('Hari gajian', { exact: true }).inputValue(), '28');
    await other.getByText('Pengeluaran · 2026-12-01 · Rp400', { exact: true }).waitFor();
    await fillExpense(other, '50');
    await otherButton('Simpan transaksi').click();
    await otherVersion(5);
    assert.equal(await other.getByRole('region', { name: 'Transaksi aktif sesi ini' }).locator('details').count(), 4);

    await activate('Perbarui sesi tersimpan');
    await version(5);
    await fillExpense(page, '75');
    await page.route('**/_layout4_synthetic/atomic', route => route.abort(), { times: 1 });
    await activate('Simpan transaksi');
    await page.getByRole('status').filter({ hasText: 'Simpan tertunda' }).waitFor();
    await otherButton('Perbarui sesi tersimpan').click();
    await other.getByRole('status').filter({ hasText: 'Simpan tertunda' }).waitFor();
    await activate('Periksa ulang simpan');
    await version(6);
    await otherButton('Periksa ulang simpan').click();
    await otherVersion(6);
    await other.getByText('Rp977.975', { exact: true }).waitFor();
    assert.equal(await other.getByRole('region', { name: 'Transaksi aktif sesi ini' }).locator('details').count(), 5);
    await fillExpense(page, '25');
    await page.route('**/_layout4_synthetic/atomic', route => route.abort(), { times: 1 });
    await activate('Simpan transaksi');
    await page.getByRole('status').filter({ hasText: 'Simpan tertunda' }).waitFor();
    await fillExpense(other, '800');
    await otherButton('Simpan transaksi').click();
    await other.getByRole('status').filter({ hasText: 'Simpan tertunda' }).waitFor();
    await otherButton('Periksa ulang simpan').click();
    await otherVersion(7);
    await other.getByText('Pengeluaran · 2026-12-01 · Rp25', { exact: true }).waitFor();
    assert.equal(await other.getByText('Pengeluaran · 2026-12-01 · Rp800', { exact: true }).count(), 0);
    assert.equal(await other.getByRole('region', { name: 'Transaksi aktif sesi ini' }).locator('details').count(), 6);
    await activate('Periksa ulang simpan');
    await version(7);
    await other.close();

    const download = async label => {
      const event = page.waitForEvent('download');
      await activate(label);
      return readFile(await (await event).path());
    };
    const archive = await download('Unduh arsip');
    const witness = await download('Unduh bukti terpisah');
    await server.close();
    server = await preview({ configFile, preview: { port, strictPort: true } });
    await page.reload();
    await optIn();
    await activate('Lanjutkan sesi tersimpan');
    await page.getByRole('status').filter({ hasText: 'Workbook sintetis lokal belum tersedia' }).waitFor();
    await page.getByText('Pulihkan dari arsip', { exact: true }).click();
    await page.getByLabel('Arsip sintetis', { exact: true }).setInputFiles({ name: 'archive.json', mimeType: 'application/json', buffer: archive });
    await page.getByLabel('Bukti tepercaya dari sumber terpisah', { exact: true }).setInputFiles({
      name: 'proof.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...JSON.parse(witness.toString('utf8')), digest: '0'.repeat(64) })),
    });
    await activate('Verifikasi dan pulihkan');
    await page.getByRole('status').filter({ hasText: 'Bukti head Layout 4 tidak sah' }).waitFor();
    await page.getByLabel('Bukti tepercaya dari sumber terpisah', { exact: true }).setInputFiles({
      name: 'proof.json', mimeType: 'application/json', buffer: witness,
    });
    await activate('Verifikasi dan pulihkan');
    await version(7);
    await page.getByText('Rp977.950', { exact: true }).waitFor();
    const violations = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(violations.violations.map(row => row.id), []);
    assert.deepEqual(outside, []);
    console.log('Layout 4 daily-use Chromium loopback recovery, browser opt-in and retry lulus');
  } finally {
    await context.close();
    await server.close();
  }
}
