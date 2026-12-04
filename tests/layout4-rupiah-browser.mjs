import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'vite';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium, webkit } = tools('playwright-core');
const browserName = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
const entry = resolve('tests/rupiah-browser-fixture.tsx');
const origin = 'https://rupiah-fixture.test';

const artifact = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: { write: false, modulePreload: false, rolldownOptions: { input: entry } },
  plugins: [{
    name: 'rupiah-input-fixture',
    resolveId(id) { if (id === entry) return id; },
    load(id) {
      if (id !== entry) return;
      return `
        import { useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { RupiahField } from '../layout4-daily/rupiah-field';

        function Fixture() {
          const [result, setResult] = useState('');
          return <form onSubmit={event => {
            event.preventDefault();
            setResult(JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))));
          }}>
            <RupiahField name="nominal" label="Nominal" required />
            <RupiahField name="saldo" label="Saldo awal" signed required defaultValue="-9007199254740991" />
            <RupiahField name="biaya" label="Biaya" required defaultValue="0" />
            <button type="submit">Simpan</button>
            <output>{result}</output>
          </form>;
        }

        createRoot(document.querySelector('main')).render(<Fixture />);
      `;
    },
  }],
});
const script = artifact.output.find(item => item.type === 'chunk').code;
const browser = browserName === 'webkit' ? await webkit.launch()
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({
      contentType: 'text/html', body: '<html lang="id"><main></main><script type="module" src="/fixture.js"></script></html>',
    });
    if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    return route.abort();
  });
  await page.goto(origin);
  const nominal = page.getByLabel('Nominal', { exact: true });
  const saldo = page.getByLabel('Saldo awal', { exact: true });
  const biaya = page.getByLabel('Biaya', { exact: true });
  const sign = page.getByRole('button', { name: 'Saldo awal · Negatif' });
  const select = (field, start, end = start) => field.evaluate((el, range) => {
    el.focus();
    el.setSelectionRange(...range);
  }, [start, end]);
  const paste = (field, value) => field.evaluate((el, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  }, value);
  const formValues = () => page.locator('form').evaluate(el => Object.fromEntries(new FormData(el)));
  const validForm = () => page.locator('form').evaluate(el => el.checkValidity());
  const expectEdit = async (field, value, caret) => {
    assert.equal(await field.inputValue(), value);
    assert.deepEqual(await field.evaluate(el => [el.selectionStart, el.selectionEnd]), [caret, caret]);
  };

  for (const field of [nominal, saldo, biaya]) assert.equal(await field.getAttribute('inputmode'), 'numeric');
  assert.equal(await saldo.inputValue(), '9.007.199.254.740.991');
  assert.equal(await sign.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await formValues(), { nominal: '', saldo: '-9007199254740991', biaya: '0' });
  assert.equal(await validForm(), false);

  await nominal.pressSequentially('1000000');
  await expectEdit(nominal, '1.000.000', 9);
  await select(nominal, 2);
  await nominal.press('Backspace');
  await expectEdit(nominal, '000.000', 0);
  assert.equal(await nominal.getAttribute('aria-invalid'), 'true');

  await select(nominal, 0, 7);
  await paste(nominal, 'Rp 58.000');
  await expectEdit(nominal, '58.000', 6);
  await select(nominal, 2);
  await nominal.press('Delete');
  await expectEdit(nominal, '5.800', 3);
  assert.deepEqual(await formValues(), { nominal: '5800', saldo: '-9007199254740991', biaya: '0' });

  for (const invalid of ['2.500,50', '1e3', '0.5', '-1200']) {
    await biaya.selectText();
    await paste(biaya, invalid);
    assert.equal(await biaya.inputValue(), invalid);
    assert.equal(await biaya.getAttribute('aria-invalid'), 'true');
    assert.equal(await validForm(), false);
  }
  await biaya.fill('9007199254740992');
  assert.equal(await biaya.inputValue(), '9.007.199.254.740.992');
  await page.getByText('Nominal melampaui batas rupiah.').waitFor();
  assert.equal(await validForm(), false);
  await biaya.fill('0');

  await saldo.selectText();
  await paste(saldo, '−Rp 1.000.000');
  assert.equal(await saldo.inputValue(), '1.000.000');
  assert.equal(await sign.getAttribute('aria-pressed'), 'true');
  assert.equal((await formValues()).saldo, '-1000000');
  await sign.click();
  assert.equal((await formValues()).saldo, '1000000');
  await saldo.fill('');
  await sign.click();
  await saldo.fill('0');
  assert.equal(await validForm(), false);
  await saldo.fill('');
  await saldo.pressSequentially('2500');
  assert.equal(await saldo.inputValue(), '2.500');
  assert.equal(await validForm(), true);
  await page.getByRole('button', { name: 'Simpan', exact: true }).click();
  assert.deepEqual(JSON.parse(await page.locator('output').innerText()), { nominal: '5800', saldo: '-2500', biaya: '0' });
  assert.deepEqual(errors, []);
  console.log(`Layout 4 integer rupiah · ${browserName}: input, caret, paste, sign, form values lulus.`);
} finally {
  await browser.close();
}
