import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const vite = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  resolve: { alias: { 'node:crypto': resolve('layout4-review/browser-crypto.ts') } },
  plugins: [{
    name: 'layout4-browser-test-page',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url !== '/layout4-indexed-fixture') return next();
        res.setHeader('Content-Type', 'text/html');
        res.end('<!doctype html><html lang="id"><title>Checkpoint sintetis uji</title>');
      });
    },
  }],
});
await vite.listen();
const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });

try {
  const { binding, opening, at, expense } = await vite.ssrLoadModule('/tests/layout4/fixtures.ts');
  const { MockWorkbook } = await vite.ssrLoadModule('/engineering/layout4/mock.ts');
  const { DenseSheetsGrid } = await vite.ssrLoadModule('/engineering/layout4/sheets-grid.ts');
  const { bootstrap } = await vite.ssrLoadModule('/engineering/layout4/journal.ts');
  const { decode } = await vite.ssrLoadModule('/engineering/layout4/wire.ts');
  const original = bootstrap(binding, opening).proof;
  const draft = expense('1');

  async function scenario(exercise) {
    const context = await browser.newContext();
    const workbook = new MockWorkbook(binding, opening, undefined, new DenseSheetsGrid());
    const failures = { read: 0, failAt: 0, writes: 0, outbound: [] };
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      failures.outbound.push(route.request().url());
      return route.abort();
    });
    await context.exposeFunction('fixtureRead', plan => {
      if (++failures.read === failures.failAt) throw new Error('Fixture interrupted read');
      return workbook.read(plan);
    });
    await context.exposeFunction('fixtureWrite', (raw, fault) => {
      failures.writes++;
      return workbook.atomic(raw, fault);
    });
    await context.exposeFunction('fixtureArchive', () => workbook.exportRaw());
    const initialize = async (page, reload = false) => {
      if (reload) await page.reload();
      else await page.goto(origin + '/layout4-indexed-fixture');
      await page.evaluate(async ({ binding, at, draft }) => {
        const { openIndexedDevice } = await import('/engineering/layout4/indexed-device.ts');
        const { Layout4, verifyArchive } = await import('/engineering/layout4/client.ts');
        window.fixture = { openIndexedDevice, verifyArchive, binding };
        const device = await openIndexedDevice(binding, true);
        const client = new Layout4({ binding, read: fixtureRead, atomic: fixtureWrite, exportRaw: fixtureArchive }, device,
          () => new Date(at));
        Object.assign(window.fixture, { device, client, post: (id, fault) => client.commit({ ...client.stamp(id), kind: 'post', payload: draft }, fault) });
      }, { binding, at, draft });
    };
    const page = await context.newPage();
    try {
      await initialize(page);
      await page.evaluate(proof => fixture.client.pair(proof), original);
      await exercise({ context, page, workbook, failures, initialize });
      assert.deepEqual(failures.outbound, []);
    } finally {
      await context.close();
    }
  }

  for (const stage of ['read', 'before', 'after', 'readback', 'pending-put', 'accept-put', 'confirmed']) {
    await scenario(async ({ page, workbook, failures, initialize }) => {
      if (stage === 'read') failures.failAt = failures.read + 1;
      if (stage === 'readback') failures.failAt = failures.read + 2;
      if (stage.endsWith('-put')) await page.evaluate(stage => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
          if ((stage === 'pending-put') === Boolean(args[0].state.pending)) {
            throw new DOMException('Fixture storage quota', 'QuotaExceededError');
          }
          return put.apply(this, args);
        };
      }, stage);
      const attempt = page.evaluate(stage => fixture.post('belanja-uji', ['before', 'after'].includes(stage) ? stage : undefined), stage);
      if (stage === 'confirmed') await attempt;
      else await assert.rejects(attempt);
      if (stage.endsWith('-put')) {
        await assert.rejects(page.evaluate(() => fixture.client.open()), /Checkpoint sintetis/);
      }
      const before = decode(workbook.exportRaw()).records.length;
      assert.equal(before, ['after', 'readback', 'accept-put', 'confirmed'].includes(stage) ? 1 : 0, stage);
      await initialize(page, true);
      if (['before', 'after', 'readback', 'accept-put'].includes(stage)) {
        await assert.rejects(page.evaluate(() => fixture.client.open()), /pending/);
        await page.evaluate(() => fixture.client.retry());
      } else if (stage !== 'confirmed') {
        await page.evaluate(() => fixture.post('belanja-uji'));
      }
      const projected = await page.evaluate(() => fixture.client.open());
      assert.equal(projected.difference, '0');
      assert.equal(decode(workbook.exportRaw()).records.length, 1, stage);
      console.log('Chromium IndexedDB reload', stage, 'lulus');
    });
  }

  await scenario(async ({ context, page, failures, initialize }) => {
    const tab = await context.newPage();
    await initialize(tab);
    const race = await Promise.allSettled([page.evaluate(() => fixture.post('tab-satu')), tab.evaluate(() => fixture.post('tab-dua'))]);
    assert.equal(race.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(failures.writes, 1);
    assert.equal((await tab.evaluate(() => fixture.client.open())).difference, '0');

    const witness = await page.evaluate(() => fixture.client.currentWitness());
    const archive = await page.evaluate(() => fixture.client.exportArchive());
    await page.evaluate(() => fixture.device.close());
    await tab.evaluate(() => fixture.device.close());
    await page.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase('gt2-layout4-synthetic-checkpoints-v1');
        request.onsuccess = resolve;
        request.onerror = reject;
        request.onblocked = reject;
      });
    });
    await initialize(page, true);
    await assert.rejects(page.evaluate(witness => fixture.client.pair(witness), original), /Head atau guard/);
    await assert.rejects(page.evaluate(() => fixture.openIndexedDevice(fixture.binding, false)), /opt-in/);
    await assert.rejects(page.evaluate(() => fixture.openIndexedDevice({ ...fixture.binding, fileId: 'real-file' }, true)), /khusus dummy/);
    await assert.rejects(page.evaluate(({ archive, original }) => fixture.verifyArchive(fixture.binding, archive, original), { archive, original }),
      /sumber tepercaya/);
    await page.evaluate(({ archive, witness }) => {
      fixture.verifyArchive(fixture.binding, archive, witness);
      return fixture.client.pair(witness);
    }, { archive, witness });
    assert.equal((await page.evaluate(() => fixture.client.witness())).digest, witness.digest);
    console.log('Chromium IndexedDB konflik lintas-tab, opt-in, pairing, bukti lama dan pemulihan lulus');
  });
} finally {
  await browser.close();
  await vite.close();
}
