/* foods.barcode: a saved food first, then Open Food Facts through an injected fetch. */
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { harness, FOODS } from './nutrition-helpers.mjs';

const h = await harness();
after(() => h.cleanup());
const { call, fail } = h;
const { _clearBarcodeCache, USER_AGENT } = await import('../nutrition/barcode.js');

const PRODUCT = {
  status: 1,
  product: {
    code: '5000000000017', product_name: 'Choco bar', brands: 'Acme, Other', quantity: '45 g', product_quantity: '45',
    serving_size: '1 bar (45 g)', serving_quantity: '45', categories_tags: ['en:snacks'],
    nutriments: { 'energy-kcal_100g': 480, proteins_100g: 6, carbohydrates_100g: 55, sugars_100g: 40, fat_100g: 26, 'saturated-fat_100g': 15, fiber_100g: 2, salt_100g: 0.2 }
  }
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function net(responder) {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init }); return responder(url, init); };
  return { fetch, calls };
}
beforeEach(() => { _clearBarcodeCache(); delete process.env.NUTRITION_OFF; });

test('a saved food with that barcode wins and nothing goes out', async () => {
  const f = await call('b1', 'foods.save', { food: { ...FOODS.chicken, barcode: '5000000000017' } });
  const n = net(() => { throw new Error('must not be called'); });
  const r = await call('b1', 'foods.barcode', { code: '5000000000017' }, { fetch: n.fetch });
  assert.equal(r.local.id, f.id); assert.equal(r.external, null); assert.equal(n.calls.length, 0);
  const spaced = await call('b1', 'foods.barcode', { code: '5000 0000 00017' }, { fetch: n.fetch });
  assert.equal(spaced.local.id, f.id, 'spaces typed or scanned are ignored');
});

test('Open Food Facts: a found product comes back as a draft with its gaps and no personal data in the request', async () => {
  const n = net(() => json(PRODUCT));
  const r = await call('b2', 'foods.barcode', { code: '5000000000017' }, { fetch: n.fetch });
  assert.equal(r.local, null); assert.equal(r.error, undefined);
  const d = r.external;
  assert.equal(d.name, 'Choco bar'); assert.equal(d.brand, 'Acme'); assert.equal(d.barcode, '5000000000017'); assert.equal(d.source, 'barcode');
  assert.equal(d.per100.kcal, 480); assert.equal(d.per100.satFat, 15); assert.equal(d.basis, 'g'); assert.equal(d.verified, false);
  assert.equal(d.packageSize, 45); assert.deepEqual(d.servings.map(s => s.amount), [45]);
  assert.deepEqual(d.warnings, []); assert.equal(d.id, undefined, 'a draft has no id until it is saved');
  assert.equal(n.calls.length, 1);
  const { url, init } = n.calls[0];
  assert.ok(url.startsWith('https://world.openfoodfacts.org/api/v2/product/5000000000017.json?fields='), url);
  assert.equal(init.headers['User-Agent'], USER_AGENT); assert.match(USER_AGENT, /^openGym-nutrition\/1\.0 \(self-hosted\)$/);
  assert.equal(Object.keys(init.headers).some(k => /cookie|authorization/i.test(k)), false);
  // The draft can be saved as it is.
  const saved = await call('b2', 'foods.save', { food: { ...d, servings: d.servings } });
  assert.equal(saved.per100.protein, 6); assert.equal(saved.servings[0].amount, 45);
});

test('Open Food Facts: not found (404, or status 0), unreadable and network failures are answers, not throws', async () => {
  assert.deepEqual(await call('b3', 'foods.barcode', { code: '12345670' }, { fetch: net(() => json({}, 404)).fetch }),
    { local: null, external: null, error: 'Open Food Facts does not know this barcode.' });
  _clearBarcodeCache();
  assert.equal((await call('b3', 'foods.barcode', { code: '12345670' }, { fetch: net(() => json({ status: 0, status_verbose: 'product not found' })).fetch })).external, null);
  _clearBarcodeCache();
  const down = await call('b3', 'foods.barcode', { code: '12345670' }, { fetch: net(() => { throw new TypeError('fetch failed'); }).fetch });
  assert.equal(down.external, null); assert.match(down.error, /Could not reach Open Food Facts/);
  const busy = await call('b3', 'foods.barcode', { code: '12345670' }, { fetch: net(() => json({}, 503)).fetch });
  assert.match(busy.error, /could not answer/);
  const junk = await call('b3', 'foods.barcode', { code: '12345670' }, { fetch: net(() => new Response('<html>', { status: 200 })).fetch });
  assert.match(junk.error, /could not be read/);
  const empty = await call('b3', 'foods.barcode', { code: '99999994' }, { fetch: net(() => json({ status: 1, product: { code: '99999994', product_name: 'No numbers' } })).fetch });
  assert.equal(empty.external.missing.length, 8); assert.ok(empty.external.warnings.some(w => /no nutrition values/.test(w)));
});

test('answers are remembered for a day, misses too, but a failed lookup is retried', async () => {
  const n = net(() => json(PRODUCT));
  await call('b4', 'foods.barcode', { code: '5000000000017' }, { fetch: n.fetch, now: 1000 });
  await call('b4', 'foods.barcode', { code: '5000000000017' }, { fetch: n.fetch, now: 1000 + 3600e3 });
  assert.equal(n.calls.length, 1);
  await call('b4', 'foods.barcode', { code: '5000000000017' }, { fetch: n.fetch, now: 1000 + 25 * 3600e3 });
  assert.equal(n.calls.length, 2, 'a day later it asks again');

  const miss = net(() => json({}, 404));
  await call('b4', 'foods.barcode', { code: '11111113' }, { fetch: miss.fetch });
  const again = await call('b4', 'foods.barcode', { code: '11111113' }, { fetch: miss.fetch });
  assert.equal(miss.calls.length, 1); assert.equal(again.external, null); assert.match(again.error, /does not know/);

  let up = false;
  const flaky = net(() => { if (!up) throw new TypeError('offline'); return json(PRODUCT); });
  assert.equal((await call('b4', 'foods.barcode', { code: '22222226' }, { fetch: flaky.fetch })).external, null);
  up = true;
  assert.ok((await call('b4', 'foods.barcode', { code: '22222226' }, { fetch: flaky.fetch })).external, 'the outage was not cached');
});

test('the code is checked before anything goes out; NUTRITION_OFF=off keeps the lookup local', async () => {
  const n = net(() => json(PRODUCT));
  for (const code of ['', '123', 'abcdefgh', '1234567890123456', '../../etc', null, undefined, '12345678 && rm']) {
    assert.equal((await fail('b5', 'foods.barcode', { code }, { fetch: n.fetch })).code, 'bad-args', String(code));
  }
  assert.equal(n.calls.length, 0);
  process.env.NUTRITION_OFF = 'off';
  const r = await call('b5', 'foods.barcode', { code: '5000000000017' }, { fetch: n.fetch });
  assert.equal(r.external, null); assert.match(r.error, /turned off/);
  assert.equal(n.calls.length, 0);
  await call('b5', 'foods.save', { food: { ...FOODS.chicken, barcode: '5000000000017' } });
  assert.ok((await call('b5', 'foods.barcode', { code: '5000000000017' }, { fetch: n.fetch })).local, 'saved foods still resolve');
});
