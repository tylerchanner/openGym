/* The response shapes the app depends on, one test each, so a change on either side shows up here.
 * The frontend's tests (frontend/src/nutrition) mock rpc with copies of these shapes. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { harness, FOODS } from './nutrition-helpers.mjs';

const h = await harness();
after(() => h.cleanup());
const { call, fail } = h;
const DAY = '2026-03-10';

const food = (uid, k, extra = {}) => call(uid, 'foods.save', { food: { ...FOODS[k], ...extra } });
const recipe = (uid, items, extra = {}) => call(uid, 'recipes.save', { recipe: { name: 'Chicken pasta', servings: 2, items, ...extra } });
const qty = async (uid, id) => (await call(uid, 'pantry.list', {})).items.find(i => i.id === id).quantity;

test('stock lines name the food and say how much in g/ml: recipes.prepare (auto, ask, shortfall)', async () => {
  const chicken = await food('a1', 'chicken', { name: 'Chicken breast fillets' });
  const c = await call('a1', 'pantry.save', { item: { foodId: chicken.id, quantity: 400, unit: 'g' } });
  const r = await recipe('a1', [{ foodId: chicken.id, quantity: 600, unit: 'g' }]);

  const ask = await call('a1', 'recipes.prepare', { id: r.id, stock: 'ask' });
  assert.deepEqual(ask.stock.proposed, [{
    preparedId: ask.prepared.id, foodId: chicken.id, name: 'Chicken breast fillets', basis: 'g', amount: 400,
    deductions: [{ pantryId: c.id, delta: -400, unit: 'g' }], shortfall: 200
  }]);
  assert.deepEqual(ask.stock.shortfall, [{ foodId: chicken.id, name: 'Chicken breast fillets', short: 200, unit: 'g' }]);

  const auto = await call('a1', 'recipes.prepare', { id: r.id, stock: 'auto' });
  assert.deepEqual(auto.stock.applied, [{ preparedId: auto.prepared.id, pantryId: c.id, delta: -400, unit: 'g', foodId: chicken.id, name: 'Chicken breast fillets', basis: 'g', amount: 400 }]);
});

test('stock lines in packs still say the g/ml', async () => {
  const chicken = await food('a2', 'chicken');   // 650 g a pack
  await call('a2', 'pantry.save', { item: { foodId: chicken.id, quantity: 2, unit: 'package' } });
  await call('a2', 'settings.set', { patch: { stock: { mode: 'auto' } } });
  const add = await call('a2', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: chicken.id, quantity: 325, unit: 'g' }] });
  assert.deepEqual(add.stock.applied.map(({ diaryId, ...l }) => l), [{ pantryId: add.stock.applied[0].pantryId, delta: -0.5, unit: 'package', foodId: chicken.id, name: 'Chicken breast', basis: 'g', amount: 325 }]);
  assert.equal(add.stock.applied[0].diaryId, add.entries[0].id);
});

test('diary.add proposals are one line per food: name, amount and the pantry rows to take it from, applied by diaryId', async () => {
  const chicken = await food('a3', 'chicken');
  const c = await call('a3', 'pantry.save', { item: { foodId: chicken.id, quantity: 1000, unit: 'g' } });
  await call('a3', 'settings.set', { patch: { stock: { mode: 'ask' } } });
  const add = await call('a3', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: chicken.id, quantity: 150, unit: 'g' }] });
  assert.deepEqual(add.stock.proposed, [{
    diaryId: add.entries[0].id, foodId: chicken.id, name: 'Chicken breast', basis: 'g', amount: 150,
    deductions: [{ pantryId: c.id, delta: -150, unit: 'g' }], shortfall: 0, untracked: false
  }]);
  const ok = await call('a3', 'stock.apply', { diaryId: add.entries[0].id, deductions: add.stock.proposed[0].deductions.map(({ pantryId, delta }) => ({ pantryId, delta })) });
  assert.deepEqual(ok, { applied: [{ pantryId: c.id, delta: -150, unit: 'g' }] });
  assert.equal(await qty('a3', c.id), 850);
});

test('a recipe serving takes its share of the ingredients (ask: proposed; auto: taken, and put back on delete); a prepared portion never does', async () => {
  const chicken = await food('a4', 'chicken'), pasta = await food('a4', 'pasta');
  const c = await call('a4', 'pantry.save', { item: { foodId: chicken.id, quantity: 1000, unit: 'g' } });
  const p = await call('a4', 'pantry.save', { item: { foodId: pasta.id, quantity: 500, unit: 'g' } });
  const r = await recipe('a4', [{ foodId: chicken.id, quantity: 600, unit: 'g' }, { foodId: pasta.id, quantity: 400, unit: 'g' }], { cookedWeight: 1000 });

  const off = await call('a4', 'diary.add', { date: DAY, meal: 'dinner', items: [{ recipeId: r.id, servings: 1 }] });
  assert.deepEqual(off.stock, { applied: [], proposed: [] }, 'stock mode off touches nothing');

  const ask = await call('a4', 'diary.add', { date: DAY, meal: 'dinner', stock: 'ask', items: [{ recipeId: r.id, servings: 1 }] });
  assert.deepEqual(ask.stock.proposed.map(l => [l.name, l.amount, l.diaryId === ask.entries[0].id]), [['Chicken breast', 300, true], ['Fusilli pasta (dry)', 200, true]]);
  assert.equal(await qty('a4', c.id), 1000);
  await call('a4', 'stock.apply', { diaryId: ask.entries[0].id, deductions: ask.stock.proposed.flatMap(l => l.deductions) });
  assert.equal(await qty('a4', c.id), 700); assert.equal(await qty('a4', p.id), 300);

  const byWeight = await call('a4', 'diary.add', { date: DAY, meal: 'dinner', stock: 'auto', items: [{ recipeId: r.id, grams: 250 }] });   // a quarter of the 1000 g batch
  assert.deepEqual(byWeight.stock.applied.map(l => [l.name, l.amount]), [['Chicken breast', 150], ['Fusilli pasta (dry)', 100]]);
  assert.equal(await qty('a4', c.id), 550);
  const del = await call('a4', 'diary.delete', { id: byWeight.entries[0].id });
  assert.equal(del.restored, 2); assert.equal(await qty('a4', c.id), 700);

  const batch = await call('a4', 'recipes.prepare', { id: r.id, stock: 'off' });
  const portion = await call('a4', 'diary.add', { date: DAY, meal: 'dinner', stock: 'ask', items: [{ preparedId: batch.prepared.id, portions: 1 }] });
  assert.deepEqual(portion.stock, { applied: [], proposed: [] });

  // With a cooked batch still in the fridge, the recipe logged by name is that batch: its ingredients
  // already left the pantry when it was cooked, so nothing is taken (or proposed) a second time.
  const again = await call('a4', 'diary.add', { date: DAY, meal: 'dinner', stock: 'auto', items: [{ recipeId: r.id, servings: 1 }] });
  assert.deepEqual(again.stock, { applied: [], proposed: [] });
  assert.equal(await qty('a4', c.id), 700);
});

test('suggest filters: every filter the app sends changes the answer', async () => {
  const chicken = await food('b1', 'chicken'), pasta = await food('b1', 'pasta');
  const quick = await recipe('b1', [{ foodId: chicken.id, quantity: 200, unit: 'g' }], { name: 'Quick chicken', prepMin: 5, cookMin: 10, servings: 1 });
  const lean = await recipe('b1', [{ foodId: chicken.id, quantity: 400, unit: 'g' }], { name: 'Big chicken pot', prepMin: 20, cookMin: 60, servings: 4, reheatable: true, tags: ['lunchbox'] });
  const carby = await recipe('b1', [{ foodId: pasta.id, quantity: 300, unit: 'g' }], { name: 'Plain pasta', prepMin: 5, cookMin: 10, servings: 1 });
  await call('b1', 'pantry.save', { item: { foodId: chicken.id, quantity: 1000, unit: 'g' } });
  const ids = async filters => (await call('b1', 'suggest', { date: DAY, filters })).results.map(r => r.name);

  assert.deepEqual((await ids({})).sort(), ['Big chicken pot', 'Plain pasta', 'Quick chicken']);
  assert.deepEqual((await ids({ maxMinutes: 20 })).sort(), ['Plain pasta', 'Quick chicken']);
  assert.deepEqual((await ids({ exclude: ['pasta'] })).sort(), ['Big chicken pot', 'Quick chicken']);
  assert.deepEqual((await ids({ readyNow: true })).sort(), ['Big chicken pot', 'Quick chicken']);
  assert.deepEqual(await ids({ portable: true }), ['Big chicken pot']);
  assert.deepEqual(await ids({ batchDays: 3 }), ['Big chicken pot']);
  const plain = await call('b1', 'suggest', { date: DAY, filters: {} });
  const hp = await call('b1', 'suggest', { date: DAY, filters: { highProtein: true } });
  assert.equal(hp.filters.highProtein, true);
  assert.equal(hp.results[0].name !== 'Plain pasta', true);
  assert.ok(hp.results.find(r => r.name === 'Quick chicken').score > plain.results.find(r => r.name === 'Quick chicken').score, 'high protein lifts a protein-rich meal');
  assert.equal(quick.id !== lean.id && carby.id !== lean.id, true);
  assert.equal((await fail('b1', 'suggest', { date: DAY, filters: { exclude: 'onion' } })).code, 'bad-args');
});

test('analytics.days is { days, planned }; pantry.list alerts are pantry rows; shopping.lists counts items', async () => {
  const chicken = await food('c1', 'chicken');
  const item = await call('c1', 'pantry.save', { item: { foodId: chicken.id, quantity: 100, unit: 'g', expires: '2026-03-09' } });
  await call('c1', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: chicken.id, quantity: 100, unit: 'g' }] });
  const a = await call('c1', 'analytics.days', { from: '2026-03-09', to: '2026-03-10' });
  assert.deepEqual(Object.keys(a), ['days', 'planned']);
  assert.deepEqual(a.days.map(d => [d.date, d.count]), [['2026-03-09', 0], ['2026-03-10', 1]]);
  assert.deepEqual(a.planned.map(d => d.date), ['2026-03-09', '2026-03-10']);
  assert.equal(a.days[1].totals.kcal, 106);

  const alerts = (await call('c1', 'pantry.list', {})).alerts;
  assert.deepEqual(Object.keys(alerts), ['low', 'expiring', 'expired']);
  assert.equal(alerts.expired[0].id, item.id); assert.equal(alerts.expired[0].food.name, 'Chicken breast');

  const l = await call('c1', 'shopping.save', { list: { name: 'Weekly' } });
  await call('c1', 'shopping.item', { item: { listId: l.id, name: 'Milk', packs: 1 } });
  assert.deepEqual(await call('c1', 'shopping.lists', {}), [{ id: l.id, name: 'Weekly', reusable: false, createdAt: l.createdAt, updatedAt: (await call('c1', 'shopping.get', { id: l.id })).updatedAt, itemCount: 1, checkedCount: 0 }]);
});

test('shopping: a list can be renamed and made reusable; items carry the pack size and "maybe have"', async () => {
  const pasta = await food('c2', 'pasta');
  const vague = await food('c2', 'chicken');
  await call('c2', 'pantry.save', { item: { foodId: vague.id, quantity: null, unit: 'g', state: 'ok' } });
  const r = await recipe('c2', [{ foodId: pasta.id, quantity: 600, unit: 'g' }, { foodId: vague.id, quantity: 300, unit: 'g' }], { servings: 2 });
  await call('c2', 'plan.save', { entry: { date: '2026-03-12', meal: 'dinner', recipeId: r.id, quantity: 2 } });
  const gen = await call('c2', 'shopping.generate', { from: '2026-03-12', to: '2026-03-12' });
  const pastaRow = gen.list.items.find(i => i.foodId === pasta.id), chickenRow = gen.list.items.find(i => i.foodId === vague.id);
  assert.equal(pastaRow.packageSize, 500); assert.equal(pastaRow.packs, 2); assert.equal(pastaRow.maybeHave, false);
  assert.equal(chickenRow.maybeHave, true);
  assert.deepEqual(Object.keys(gen.covered), []);   // an array: nothing covered
  assert.ok(Array.isArray(gen.covered) && Array.isArray(gen.problems));

  const renamed = await call('c2', 'shopping.save', { list: { id: gen.list.id, name: 'Sunday shop', reusable: true } });
  assert.equal(renamed.name, 'Sunday shop'); assert.equal(renamed.reusable, true); assert.equal(renamed.items.length, 2);
  const kept = await call('c2', 'shopping.save', { list: { id: gen.list.id, reusable: false } });
  assert.equal(kept.name, 'Sunday shop'); assert.equal(kept.reusable, false);

  // A new item the way the app adds one, and the whole row sent back to tick it.
  const added = await call('c2', 'shopping.item', { item: { listId: gen.list.id, name: 'Pasta', foodId: pasta.id, packs: 1, category: 'Dry', retailer: 'Aldi', price: 0.75 } });
  assert.equal(added.packageSize, 500); assert.equal(added.source, 'manual');
  const ticked = await call('c2', 'shopping.item', { item: { ...added, checked: true } });
  assert.equal(ticked.checked, true); assert.equal(ticked.name, 'Pasta');
});

test('plan entries as the app sends them: a recipe, a prepared portion, a food; leftovers are a flag on one of those', async () => {
  const chicken = await food('d1', 'chicken');
  const r = await recipe('d1', [{ foodId: chicken.id, quantity: 400, unit: 'g' }], { servings: 2 });
  const batch = await call('d1', 'recipes.prepare', { id: r.id, stock: 'off' });
  const day = '2026-03-12';
  const rec = await call('d1', 'plan.save', { entry: { date: day, meal: 'dinner', recipeId: r.id, quantity: 1.5, unit: 'serving' } });
  assert.equal(rec.name, 'Chicken pasta'); assert.equal(rec.totals.kcal, 318);
  const prep = await call('d1', 'plan.save', { entry: { date: day, meal: 'lunch', preparedId: batch.prepared.id, quantity: 1, unit: 'portion' } });
  assert.equal(prep.totals.kcal, 212);
  assert.equal((await fail('d1', 'plan.save', { entry: { date: day, meal: 'lunch', preparedId: batch.prepared.id, quantity: 1, unit: 'serving' } })).code, 'bad-args', 'a batch is planned in portions or grams');
  assert.equal((await fail('d1', 'plan.save', { entry: { date: day, meal: 'lunch', leftover: true, note: 'Leftover pasta' } })).code, 'bad-args', 'a leftover still points at what it is');
  const left = await call('d1', 'plan.save', { entry: { date: day, meal: 'lunch', recipeId: r.id, quantity: 1, unit: 'serving', leftover: true, note: 'from Sunday' } });
  assert.equal(left.leftover, true); assert.equal(left.note, 'from Sunday');
  const range = await call('d1', 'plan.range', { from: day, to: day });
  assert.deepEqual(Object.keys(range), ['entries', 'days']);
  assert.equal(range.days[0].totals.kcal, 318 + 212 + 212);
});

test('diary entries remember the serving they were logged by; update and copy keep it in step', async () => {
  const whey = await food('e1', 'whey', { servings: [{ name: 'scoop', amount: 30 }, { name: 'big scoop', amount: 45 }] });
  const [scoop, big] = whey.servings;
  const add = await call('e1', 'diary.add', { date: DAY, meal: 'snacks', items: [{ foodId: whey.id, quantity: 1, unit: 'serving', servingId: big.id }, { foodId: whey.id, quantity: 50, unit: 'g' }, { foodId: whey.id, quantity: 1, unit: 'serving' }] });
  assert.deepEqual(add.entries.map(e => e.servingId), [big.id, null, scoop.id], 'by serving: that serving (the first when none is named); by weight: none');
  const upd = await call('e1', 'diary.update', { id: add.entries[0].id, quantity: 2, unit: 'serving', servingId: scoop.id });
  assert.equal(upd.servingId, scoop.id); assert.equal(upd.amount, 60); assert.match(upd.portionLabel, /scoop/);
  const grams = await call('e1', 'diary.update', { id: add.entries[0].id, quantity: 90, unit: 'g' });
  assert.equal(grams.servingId, null);
  const more = await call('e1', 'diary.update', { id: add.entries[2].id, quantity: 3 });
  assert.equal(more.servingId, scoop.id, 'changing only the amount keeps the serving');
  const copy = await call('e1', 'diary.copy', { fromDate: DAY, toDate: '2026-03-11' });
  assert.deepEqual(copy.entries.map(e => e.servingId), [null, null, scoop.id]);
});

test('templates.save takes LogItems, as built from diary entries', async () => {
  const whey = await food('f1', 'whey');
  const t = await call('f1', 'templates.save', { template: { name: 'Shake', items: [
    { foodId: whey.id, quantity: 30, unit: 'g' }, { quick: { name: 'Flapjack', kcal: 250, protein: 3 } },
    { estimate: { name: 'Pasta', grams: 200, per100: { kcal: 150, protein: 5, carbs: 30, fat: 1, satFat: null, fibre: null, sugars: null, salt: null } } }
  ] } });
  assert.equal(t.items.length, 3);
  const log = await call('f1', 'templates.log', { id: t.id, date: DAY, meal: 'snacks' });
  assert.equal(log.entries.length, 3);
});

test('a Draft (foods.barcode, ai.label) is a Food without an id, with its servings as a list and the three doubt lists', async () => {
  const PRODUCT = { status: 1, product: { code: '5000000000017', product_name: 'Choco bar', brands: 'Acme', quantity: '45 g', product_quantity: '45', serving_size: '1 bar (45 g)', serving_quantity: '45',
    nutriments: { 'energy-kcal_100g': 480, proteins_100g: 6, carbohydrates_100g: 55, sugars_100g: 40, fat_100g: 26, 'saturated-fat_100g': 15, fiber_100g: 2, salt_100g: 0.2 } } };
  const fetch = async () => new Response(JSON.stringify(PRODUCT), { status: 200, headers: { 'content-type': 'application/json' } });
  const r = await call('g1', 'foods.barcode', { code: '5000000000017' }, { fetch });
  assert.deepEqual(Object.keys(r), ['local', 'external']);
  assert.deepEqual(Object.keys(r.external).sort(), ['aliases', 'archived', 'barcode', 'basis', 'brand', 'category', 'estimated', 'favourite', 'kind', 'labelPhoto', 'missing', 'name', 'notes', 'packageSize', 'per100', 'price', 'productPhoto', 'retailer', 'servings', 'source', 'verified', 'warnings']);
  assert.ok(Array.isArray(r.external.servings)); assert.deepEqual(Object.keys(r.external.servings[0]), ['id', 'name', 'amount', 'variable']);
  assert.equal(r.external.servings[0].id, null);
});

test('settings.set takes the whole patch the settings screen sends, and returns the settings', async () => {
  const patch = {
    targets: { mode: 'split', rest: { kcal: 2200, protein: 150, carbs: 250, fat: 70, fibre: 30 }, training: { kcal: 2500, protein: 160, carbs: null, fat: null, fibre: null }, exerciseCalories: false },
    meals: [{ id: 'breakfast', name: 'Breakfast', on: false }, { id: 'pre', name: 'Pre-workout', on: true }],
    preferences: { goals: ['cut'], likes: [], dislikes: ['mushrooms'], avoid: [], notes: '', mealsPerDay: null, highProtein: true },
    ai: { instantLog: false, keepPhotos: false }, stock: { mode: 'ask' }, currency: 'gbp'
  };
  const s = await call('h1', 'settings.set', { patch });
  assert.equal(s.currency, 'GBP'); assert.equal(s.stock.mode, 'ask'); assert.deepEqual(s.meals.map(m => m.on), [false, true]);
  assert.equal(s.targets.training.kcal, 2500); assert.equal(s.targets.rest.protein, 150); assert.equal(s.preferences.highProtein, true);
  assert.deepEqual(await call('h1', 'settings.get', {}), s);
});
