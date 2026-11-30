/* The nutrition operations against real per-profile SQLite files: foods, the diary and its
 * snapshots, stock, recipes and prepared batches, the plan, shopping, photos, isolation. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { harness, dataUrl, PNG, JPEG, WEBP, FOODS } from './nutrition-helpers.mjs';

const h = await harness();
after(() => h.cleanup());
const { call, fail } = h;
const DAY = '2026-03-10';

const food = (uid, k, extra = {}) => call(uid, 'foods.save', { food: { ...FOODS[k], ...extra } });
async function recipe(uid, items, extra = {}) {
  return call(uid, 'recipes.save', { recipe: { name: 'Chicken pasta', servings: 2, items, ...extra } });
}

test('foods: create, update, search by alias, duplicate, archive, favourite', async () => {
  const w = await food('u1', 'whey');
  assert.match(w.id, /^f_/);
  assert.equal(w.servings[0].amount, 30);
  assert.equal(w.verified, true);
  const again = await call('u1', 'foods.save', { food: { id: w.id, notes: 'tub of 1 kg' } });
  assert.equal(again.name, 'Whey protein', 'a partial update keeps the other fields');
  assert.equal(again.createdAt, w.createdAt);
  assert.equal(again.servings[0].id, w.servings[0].id, 'serving ids are stable');

  assert.equal((await call('u1', 'foods.search', { q: 'my whey' }))[0].id, w.id);
  const copy = await call('u1', 'foods.duplicate', { id: w.id });
  assert.notEqual(copy.id, w.id);
  assert.equal(copy.name, 'Whey protein (copy)');
  assert.equal(copy.per100.protein, 75);

  await call('u1', 'foods.archive', { id: copy.id, archived: true });
  assert.ok(!(await call('u1', 'foods.search', { q: 'whey copy' })).some(f => f.id === copy.id));
  assert.ok((await call('u1', 'foods.search', { q: 'whey copy', includeArchived: true })).some(f => f.id === copy.id));

  await call('u1', 'foods.favourite', { id: w.id, favourite: true });
  const quick = await call('u1', 'foods.quick', {});
  assert.deepEqual(quick.favourites.map(f => f.id), [w.id]);
  assert.deepEqual(Object.keys(quick).sort(), ['favourites', 'frequent', 'prepared', 'recent', 'recipes', 'templates']);
});

test('foods: bad input is a plain 400 with a code, and an unknown id is not-found', async () => {
  const long = await fail('u1', 'foods.save', { food: { name: 'x'.repeat(121) } });
  assert.equal(long.status, 400); assert.equal(long.code, 'bad-args'); assert.match(long.message, /too long/);
  assert.equal((await fail('u1', 'foods.save', { food: { name: 'Bad', per100: { kcal: -5 } } })).code, 'bad-args');
  assert.match((await fail('u1', 'foods.save', { food: { name: 'Bad', per100: { protein: 150 } } })).message, /protein per 100/);
  assert.equal((await fail('u1', 'foods.save', { food: { name: 'Bad', kind: 'sandwich' } })).code, 'bad-args');
  assert.equal((await fail('u1', 'foods.save', { food: { name: 'Bad', barcode: '12' } })).code, 'bad-args');
  assert.equal((await fail('u1', 'foods.get', { id: 'nope' })).code, 'not-found');
  assert.equal((await fail('u1', 'foods.get', { id: '../../etc' })).code, 'bad-args');
  assert.equal((await fail('u1', 'no.such.op', {})).code, 'unknown-op');
  assert.equal((await fail('u1', 'foods.get', 'a string')).code, 'bad-args');
});

test('a profile cannot read or change another profile\'s foods, even by id', async () => {
  const mine = await food('alice', 'chicken');
  assert.equal((await fail('bob', 'foods.get', { id: mine.id })).code, 'not-found');
  assert.equal((await fail('bob', 'foods.save', { food: { id: mine.id, name: 'Hijacked' } })).code, 'not-found');
  assert.equal((await fail('bob', 'foods.archive', { id: mine.id, archived: true })).code, 'not-found');
  assert.deepEqual(await call('bob', 'foods.search', { q: 'chicken' }), []);
  assert.equal((await call('alice', 'foods.get', { id: mine.id })).name, 'Chicken breast');
  assert.throws(() => h.dbm.profileFile('../alice'), /bad profile id/);
  assert.throws(() => h.dbm.profileFile('a/b'), /bad profile id/);
});

test('diary.add: grams, servings, fractions, quick entries and estimates', async () => {
  const chicken = await food('d1', 'chicken');
  const whey = await food('d1', 'whey');
  const add = items => call('d1', 'diary.add', { date: DAY, meal: 'lunch', items });

  const g = (await add([{ foodId: chicken.id, quantity: 150, unit: 'g' }])).entries[0];
  assert.equal(g.totals.kcal, 159); assert.equal(g.totals.protein, 36); assert.equal(g.portionLabel, '150 g'); assert.equal(g.amount, 150);

  const s = (await add([{ foodId: whey.id, quantity: 1, unit: 'serving' }])).entries[0];
  assert.equal(s.totals.protein, 22.5); assert.equal(s.portionLabel, '1 scoop');
  const half = (await add([{ foodId: whey.id, quantity: 0.5, unit: 'serving', servingId: whey.servings[0].id }])).entries[0];
  assert.equal(half.amount, 15); assert.equal(half.totals.kcal, 57);
  const pack = (await add([{ foodId: chicken.id, quantity: 0.5, unit: 'package' }])).entries[0];
  assert.equal(pack.amount, 325);

  const q = (await add([{ quick: { name: 'Canteen soup', kcal: 220, protein: 8 } }])).entries[0];
  assert.equal(q.source, 'quick'); assert.equal(q.totals.kcal, 220); assert.equal(q.totals.fat, null);
  assert.ok(q.totals.incomplete.includes('fat'), 'unknown stays unknown, and is said so');

  const e = (await add([{ estimate: { name: 'Plated curry', grams: 300, per100: { kcal: 150, protein: 8, carbs: 15, fat: 6 } } }])).entries[0];
  assert.equal(e.estimated, true); assert.equal(e.totals.kcal, 450);

  const day = await call('d1', 'diary.day', { date: DAY });
  assert.equal(day.entries.length, 6);
  assert.equal(day.totals.kcal, 159 + 114 + 57 + round2(650 / 2 * 1.06) + 220 + 450);
  assert.ok(day.byMeal.lunch);

  // Nothing is logged when one item in the list is wrong.
  const before = (await call('d1', 'diary.day', { date: DAY })).entries.length;
  await fail('d1', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: chicken.id, quantity: 100, unit: 'g' }, { foodId: 'gone', quantity: 1, unit: 'g' }] });
  assert.equal((await call('d1', 'diary.day', { date: DAY })).entries.length, before);
  assert.equal((await fail('d1', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: chicken.id, quantity: 1, unit: 'serving' }] })).code, 'bad-args', 'no servings on chicken');
  assert.equal((await fail('d1', 'diary.add', { date: '2026-13-40', meal: 'lunch', items: [{ quick: { name: 'x', kcal: 1 } }] })).code, 'bad-args');
});
const round2 = n => Math.round(n * 100) / 100;

test('diary.add: recipe servings, recipe grams and a missing batch weight', async () => {
  const chicken = await food('r1', 'chicken'), pasta = await food('r1', 'pasta');
  const items = [{ foodId: chicken.id, quantity: 500, unit: 'g' }, { foodId: pasta.id, quantity: 300, unit: 'g' }];
  const r = await recipe('r1', items, { servings: 4 });
  assert.equal(r.nutrition.total.kcal, 530 + 1071);
  const one = (await call('r1', 'diary.add', { date: DAY, meal: 'dinner', items: [{ recipeId: r.id, servings: 1.5 }] })).entries[0];
  assert.equal(one.totals.kcal, round2((530 + 1071) * 1.5 / 4)); assert.equal(one.unit, 'serving'); assert.equal(one.recipeId, r.id);
  assert.match((await fail('r1', 'diary.add', { date: DAY, meal: 'dinner', items: [{ recipeId: r.id, grams: 350 }] })).message, /weigh the finished batch/);
  await call('r1', 'recipes.save', { recipe: { id: r.id, cookedWeight: 1600 } });
  const byWeight = (await call('r1', 'diary.add', { date: DAY, meal: 'dinner', items: [{ recipeId: r.id, grams: 400 }] })).entries[0];
  assert.equal(byWeight.totals.kcal, round2(1601 * 400 / 1600)); assert.equal(byWeight.unit, 'g');
  assert.ok(byWeight.per100, 'a recipe logged by weight carries the batch per-100 values');
  assert.equal((await fail('r1', 'recipes.delete', { id: r.id })).code, 'conflict', 'a logged recipe is archived, not deleted');
  assert.equal((await call('r1', 'recipes.archive', { id: r.id, archived: true })).archived, true);
});

test('a diary entry is a snapshot: editing the food does not change it, and update recomputes from the snapshot', async () => {
  const f = await food('s1', 'chicken');
  const e = (await call('s1', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: f.id, quantity: 100, unit: 'g' }] })).entries[0];
  assert.equal(e.totals.kcal, 106);
  await call('s1', 'foods.save', { food: { id: f.id, per100: { kcal: 200, protein: 30 } } });
  assert.equal((await call('s1', 'diary.day', { date: DAY })).entries[0].totals.kcal, 106, 'the past stays as it was');
  const up = await call('s1', 'diary.update', { id: e.id, quantity: 250 });
  assert.equal(up.totals.kcal, 265, 'recomputed from the entry\'s own per-100 values, not the edited food');
  assert.equal(up.amount, 250); assert.equal(up.portionLabel, '250 g');
  const moved = await call('s1', 'diary.update', { id: e.id, meal: 'dinner', date: '2026-03-11' });
  assert.equal(moved.meal, 'dinner'); assert.equal(moved.date, '2026-03-11'); assert.equal(moved.totals.kcal, 265);
  const kg = await call('s1', 'diary.update', { id: e.id, quantity: 0.2, unit: 'kg' });
  assert.equal(kg.amount, 200); assert.equal(kg.totals.kcal, 212);
  assert.equal((await fail('s1', 'diary.update', { id: e.id })).code, 'bad-args');
  await call('s1', 'foods.save', { food: { id: f.id, per100: { kcal: 106, protein: 24 } } });

  const q = (await call('s1', 'diary.add', { date: DAY, meal: 'snacks', items: [{ quick: { name: 'Bar', kcal: 200, protein: 10 } }] })).entries[0];
  const q2 = await call('s1', 'diary.update', { id: q.id, quantity: 2 });
  assert.equal(q2.totals.kcal, 400); assert.equal(q2.totals.protein, 20);
});

test('diary.copy and templates', async () => {
  const f = await food('c1', 'chicken'), w = await food('c1', 'whey');
  await call('c1', 'diary.add', { date: '2026-03-01', meal: 'breakfast', items: [{ foodId: w.id, quantity: 1, unit: 'serving' }] });
  await call('c1', 'diary.add', { date: '2026-03-01', meal: 'lunch', items: [{ foodId: f.id, quantity: 200, unit: 'g' }] });
  const all = await call('c1', 'diary.copy', { fromDate: '2026-03-01', toDate: '2026-03-02' });
  assert.equal(all.entries.length, 2); assert.ok(all.entries.every(e => e.source === 'copy' && e.date === '2026-03-02'));
  const lunch = await call('c1', 'diary.copy', { fromDate: '2026-03-01', fromMeal: 'lunch', toDate: '2026-03-03', toMeal: 'dinner' });
  assert.equal(lunch.entries.length, 1); assert.equal(lunch.entries[0].meal, 'dinner'); assert.equal(lunch.entries[0].totals.kcal, 212);
  assert.equal((await fail('c1', 'diary.copy', { fromDate: '2025-01-01', toDate: '2026-03-03' })).code, 'not-found');

  const t = await call('c1', 'templates.save', { template: { name: 'Usual breakfast', items: [{ foodId: w.id, quantity: 1, unit: 'serving' }, { quick: { name: 'Coffee', kcal: 5 } }] } });
  assert.equal((await call('c1', 'templates.list', {})).length, 1);
  const logged = await call('c1', 'templates.log', { id: t.id, date: '2026-03-04', meal: 'breakfast' });
  assert.equal(logged.entries.length, 2); assert.ok(logged.entries.every(e => e.groupId === logged.groupId));
  assert.equal((await fail('c1', 'templates.save', { template: { name: 'Empty', items: [] } })).code, 'bad-args');
  await call('c1', 'templates.delete', { id: t.id });
  assert.equal((await fail('c1', 'templates.log', { id: t.id, date: DAY, meal: 'lunch' })).code, 'not-found');
});

test('diary.range gives a row for every day, zeros when nothing was logged', async () => {
  const f = await food('g1', 'chicken');
  await call('g1', 'diary.add', { date: '2026-03-02', meal: 'lunch', items: [{ foodId: f.id, quantity: 100, unit: 'g' }] });
  const days = await call('g1', 'diary.range', { from: '2026-03-01', to: '2026-03-03' });
  assert.deepEqual(days.map(d => [d.date, d.count, d.totals.kcal]), [['2026-03-01', 0, 0], ['2026-03-02', 1, 106], ['2026-03-03', 0, 0]]);
  assert.equal((await fail('g1', 'diary.range', { from: '2020-01-01', to: '2026-03-03' })).code, 'bad-args', 'at most 366 days');
  const a = await call('g1', 'analytics.days', { from: '2026-03-01', to: '2026-03-03' });
  assert.equal(a.days.length, 3); assert.equal(a.planned.length, 3);
});

test('day totals and what is left of the targets', async () => {
  const f = await food('t1', 'chicken');
  await call('t1', 'settings.set', { patch: { targets: { mode: 'split', rest: { kcal: 2000, protein: 120 }, training: { kcal: 2400, protein: 150 } } } });
  await call('t1', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: f.id, quantity: 500, unit: 'g' }] });
  const rest = await call('t1', 'diary.day', { date: DAY });
  assert.equal(rest.targets.kcal, 2000); assert.equal(rest.remaining.kcal, 1470); assert.equal(rest.remaining.protein, 0);
  const training = await call('t1', 'diary.day', { date: DAY, dayType: 'training' });
  assert.equal(training.targets.kcal, 2400); assert.equal(training.remaining.protein, 30);
});

test('settings: deep merge, validation, unknown keys refused', async () => {
  const s = await call('st', 'settings.get', {});
  assert.equal(s.stock.mode, 'off'); assert.equal(s.currency, 'GBP'); assert.equal(s.ai.instantLog, false);
  const set = await call('st', 'settings.set', { patch: { preferences: { dislikes: ['mushrooms'], highProtein: true }, ai: { instantLog: true } } });
  assert.deepEqual(set.preferences.dislikes, ['mushrooms']); assert.equal(set.preferences.highProtein, true); assert.equal(set.ai.keepPhotos, false);
  assert.equal(set.preferences.notes, '');
  assert.equal((await fail('st', 'settings.set', { patch: { stock: { mode: 'sometimes' } } })).code, 'bad-args');
  assert.equal((await fail('st', 'settings.set', { patch: { evil: 1 } })).code, 'bad-args');
  assert.equal((await fail('st', 'settings.set', { patch: { targets: { rest: { kcal: -1 } } } })).code, 'bad-args');
  assert.equal((await fail('st', 'settings.set', { patch: { meals: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] } })).code, 'bad-args');
  assert.equal((await call('st', 'settings.get', {})).preferences.highProtein, true, 'a refused patch changes nothing');
});

/* ---------- stock ---------- */

async function stocked(uid, mode) {
  const chicken = await food(uid, 'chicken');
  await call(uid, 'settings.set', { patch: { stock: { mode } } });
  const item = await call(uid, 'pantry.save', { item: { foodId: chicken.id, quantity: 1000, unit: 'g', location: 'fridge' } });
  return { chicken, item };
}
const qty = async (uid, id) => (await call(uid, 'pantry.list', {})).items.find(i => i.id === id).quantity;

test('stock auto: logging deducts, deleting the entry puts it back exactly', async () => {
  const { chicken, item } = await stocked('k1', 'auto');
  const add = await call('k1', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: chicken.id, quantity: 150, unit: 'g' }] });
  assert.equal(add.stock.applied.length, 1); assert.equal(add.stock.applied[0].delta, -150);
  assert.equal(await qty('k1', item.id), 850);
  const del = await call('k1', 'diary.delete', { id: add.entries[0].id });
  assert.equal(del.deleted, 1); assert.equal(del.restored, 1);
  assert.equal(await qty('k1', item.id), 1000);
  // Per-call override beats the profile setting.
  await call('k1', 'diary.add', { date: DAY, meal: 'lunch', stock: 'off', items: [{ foodId: chicken.id, quantity: 100, unit: 'g' }] });
  assert.equal(await qty('k1', item.id), 1000);
});

test('stock ask: a proposal, confirmed once by stock.apply, never twice', async () => {
  const { chicken, item } = await stocked('k2', 'ask');
  const add = await call('k2', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: chicken.id, quantity: 200, unit: 'g' }] });
  assert.equal(add.stock.applied.length, 0);
  assert.equal(add.stock.proposed.length, 1);
  assert.equal(await qty('k2', item.id), 1000, 'nothing is taken until it is confirmed');
  const p = add.stock.proposed[0];
  assert.deepEqual(p.deductions.map(d => [d.pantryId, d.delta]), [[item.id, -200]]);
  const first = await call('k2', 'stock.apply', { diaryId: p.diaryId, deductions: p.deductions });
  assert.equal(first.applied.length, 1);
  assert.equal(await qty('k2', item.id), 800);
  const second = await call('k2', 'stock.apply', { diaryId: p.diaryId, deductions: p.deductions });
  assert.deepEqual(second.applied, [], 'the same entry is never deducted twice');
  assert.equal(await qty('k2', item.id), 800);
  assert.equal((await fail('k2', 'stock.apply', { diaryId: p.diaryId, deductions: [{ pantryId: item.id, delta: 50 }] })).code, 'bad-args', 'a deduction takes stock out');
  await call('k2', 'diary.delete', { groupId: add.groupId });
  assert.equal(await qty('k2', item.id), 1000);
});

test('stock: oldest expiry first, never below zero, untracked rows left alone', async () => {
  const chicken = await food('k3', 'chicken');
  await call('k3', 'settings.set', { patch: { stock: { mode: 'auto' } } });
  const late = await call('k3', 'pantry.save', { item: { foodId: chicken.id, quantity: 300, unit: 'g', expires: '2026-03-20' } });
  const soon = await call('k3', 'pantry.save', { item: { foodId: chicken.id, quantity: 100, unit: 'g', expires: '2026-03-12' } });
  const vague = await call('k3', 'pantry.save', { item: { foodId: chicken.id, quantity: null, unit: 'g' } });
  const add = await call('k3', 'diary.add', { date: DAY, meal: 'lunch', items: [{ foodId: chicken.id, quantity: 150, unit: 'g' }] });
  assert.deepEqual(add.stock.applied.map(a => [a.pantryId, a.delta]), [[soon.id, -100], [late.id, -50]]);
  const list = await call('k3', 'pantry.list', {});
  assert.equal(list.items.find(i => i.id === soon.id).state, 'out');
  assert.equal(list.items.find(i => i.id === vague.id).quantity, null);
  await call('k3', 'diary.delete', { id: add.entries[0].id });
  const back = (await call('k3', 'pantry.list', {})).items;
  assert.equal(back.find(i => i.id === soon.id).quantity, 100); assert.equal(back.find(i => i.id === soon.id).state, 'ok');
  assert.equal(back.find(i => i.id === late.id).quantity, 300);
});

test('preparing a recipe deducts the raw ingredients once; logging a portion only reduces portions left', async () => {
  const chicken = await food('p1', 'chicken'), pasta = await food('p1', 'pasta');
  const c = await call('p1', 'pantry.save', { item: { foodId: chicken.id, quantity: 1000, unit: 'g' } });
  const p = await call('p1', 'pantry.save', { item: { foodId: pasta.id, quantity: 500, unit: 'g' } });
  const r = await recipe('p1', [{ foodId: chicken.id, quantity: 600, unit: 'g' }, { foodId: pasta.id, quantity: 400, unit: 'g' }]);

  const made = await call('p1', 'recipes.prepare', { id: r.id, stock: 'auto', cookedWeight: 1500 });
  assert.equal(made.prepared.portionsLeft, 2); assert.equal(made.prepared.perPortion.kcal, 1032); assert.equal(made.prepared.portionWeight, 750);
  assert.equal(made.stock.applied.length, 2); assert.deepEqual(made.stock.shortfall, []);
  assert.equal(await qty('p1', c.id), 400); assert.equal(await qty('p1', p.id), 100);

  await call('p1', 'settings.set', { patch: { stock: { mode: 'auto' } } });
  const log = await call('p1', 'diary.add', { date: DAY, meal: 'dinner', items: [{ preparedId: made.prepared.id, portions: 1 }] });
  assert.equal(log.entries[0].totals.kcal, 1032); assert.equal(log.entries[0].preparedId, made.prepared.id);
  assert.equal(log.stock.applied.length, 0, 'the raw ingredients are not touched again');
  assert.equal(await qty('p1', c.id), 400); assert.equal(await qty('p1', p.id), 100);
  let list = await call('p1', 'pantry.list', {});
  assert.equal(list.prepared[0].portionsLeft, 1);

  const byWeight = await call('p1', 'diary.add', { date: DAY, meal: 'dinner', items: [{ preparedId: made.prepared.id, grams: 375 }] });
  assert.equal(byWeight.entries[0].totals.kcal, 516);
  assert.equal((await call('p1', 'pantry.list', {})).prepared[0].portionsLeft, 0.5);
  assert.equal((await fail('p1', 'diary.add', { date: DAY, meal: 'dinner', items: [{ preparedId: made.prepared.id, portions: 2 }] })).code, 'conflict');

  await call('p1', 'diary.delete', { id: log.entries[0].id });
  await call('p1', 'diary.delete', { id: byWeight.entries[0].id });
  list = await call('p1', 'pantry.list', {});
  assert.equal(list.prepared[0].portionsLeft, 2);
  assert.equal(await qty('p1', c.id), 400, 'deleting a portion never gives the raw ingredients back');
});

test('recipes.prepare in ask mode proposes, and reports what the pantry cannot cover', async () => {
  const chicken = await food('p2', 'chicken');
  const c = await call('p2', 'pantry.save', { item: { foodId: chicken.id, quantity: 400, unit: 'g' } });
  const r = await recipe('p2', [{ foodId: chicken.id, quantity: 600, unit: 'g' }]);
  const made = await call('p2', 'recipes.prepare', { id: r.id, stock: 'ask' });
  assert.equal(made.stock.applied.length, 0); assert.equal(made.stock.proposed.length, 1);
  assert.equal(made.stock.shortfall[0].short, 200);
  assert.equal(await qty('p2', c.id), 400);
  const apply = await call('p2', 'stock.apply', { preparedId: made.prepared.id, deductions: made.stock.proposed[0].deductions });
  assert.equal(apply.applied.length, 1);
  assert.equal((await call('p2', 'stock.apply', { preparedId: made.prepared.id, deductions: made.stock.proposed[0].deductions })).applied.length, 0);
  assert.equal(await qty('p2', c.id), 0);
});

test('pantry: adjust, move, add, alerts, and a unit the food cannot count in is refused', async () => {
  const chicken = await food('q1', 'chicken');
  const item = await call('q1', 'pantry.save', { item: { foodId: chicken.id, quantity: 2, unit: 'package', expires: '2026-03-11', minLevel: 1 } });
  assert.equal(item.food.name, 'Chicken breast');
  const used = await call('q1', 'pantry.adjust', { id: item.id, delta: -1.5, reason: 'consume' });
  assert.equal(used.quantity, 0.5);
  assert.equal((await fail('q1', 'pantry.adjust', { id: item.id, delta: 1, reason: 'discard' })).code, 'bad-args');
  assert.equal((await call('q1', 'pantry.adjust', { id: item.id, quantity: 0, reason: 'adjust' })).state, 'out');
  assert.equal((await call('q1', 'pantry.move', { id: item.id, location: 'freezer' })).location, 'freezer');
  const whey = await food('q1', 'whey');
  assert.equal((await fail('q1', 'pantry.save', { item: { foodId: whey.id, quantity: 1, unit: 'package' } })).code, 'bad-args', 'whey has no package size');
  const added = await call('q1', 'pantry.add', { items: [{ foodId: whey.id, quantity: 20, unit: 'serving', location: 'supplements', expires: '2026-03-09' }] });
  assert.equal(added.length, 1);
  const alerts = (await call('q1', 'pantry.list', {})).alerts;
  assert.equal(alerts.expired.length, 1); assert.equal(alerts.expired[0].foodId, whey.id);
  await call('q1', 'pantry.delete', { id: item.id });
  assert.equal((await fail('q1', 'pantry.delete', { id: item.id })).code, 'not-found');
});

/* ---------- plan and shopping ---------- */

test('shopping.generate: 900 g needed, 400 g in the pantry, 500 g to buy', async () => {
  const chicken = await food('sh', 'chicken', { packageSize: null });
  await call('sh', 'pantry.save', { item: { foodId: chicken.id, quantity: 400, unit: 'g', expires: '2026-04-01' } });
  const r = await recipe('sh', [{ foodId: chicken.id, quantity: 600, unit: 'g' }], { servings: 2 });
  await call('sh', 'plan.save', { entry: { date: '2026-03-12', meal: 'dinner', recipeId: r.id, quantity: 3 } });
  const gen = await call('sh', 'shopping.generate', { from: '2026-03-11', to: '2026-03-14', name: 'Week' });
  assert.equal(gen.list.name, 'Week');
  assert.equal(gen.list.items.length, 1);
  assert.equal(gen.list.items[0].quantity, 500); assert.equal(gen.list.items[0].unit, 'g'); assert.equal(gen.list.items[0].source, 'plan');
  assert.deepEqual(gen.problems, []);

  // Regenerating into the same list replaces the plan's items and keeps what was typed by hand.
  const manual = await call('sh', 'shopping.item', { item: { listId: gen.list.id, name: 'Bin bags' } });
  const again = await call('sh', 'shopping.generate', { from: '2026-03-11', to: '2026-03-14', listId: gen.list.id });
  assert.equal(again.list.items.length, 2);
  assert.ok(again.list.items.some(i => i.id === manual.id));
  const lists = await call('sh', 'shopping.lists', {});
  assert.equal(lists.length, 1); assert.equal(lists[0].itemCount, 2);
  assert.equal((await call('sh', 'shopping.item', { item: { id: manual.id, checked: true } })).checked, true);
  await call('sh', 'shopping.removeItem', { id: manual.id });
  assert.equal((await call('sh', 'shopping.get', { id: gen.list.id })).items.length, 1);
  assert.deepEqual((await call('sh', 'shopping.frequent', {}))[0], { foodId: chicken.id, name: 'Chicken breast', times: 1 });
  const bought = await call('sh', 'shopping.toPantry', { listId: gen.list.id, itemIds: [again.list.items.find(i => i.foodId).id], location: 'fridge' });
  assert.equal(bought[0].quantity, 500); assert.equal(bought[0].location, 'fridge');
});

test('whole packs and prices come from the food\'s package size', async () => {
  const pasta = await food('sp', 'pasta');
  const r = await recipe('sp', [{ foodId: pasta.id, quantity: 600, unit: 'g' }], { servings: 2 });
  await call('sp', 'plan.save', { entry: { date: '2026-03-12', meal: 'dinner', recipeId: r.id, quantity: 2 } });
  const item = (await call('sp', 'shopping.generate', { from: '2026-03-12', to: '2026-03-12' })).list.items[0];
  assert.equal(item.quantity, 600); assert.equal(item.packs, 2); assert.equal(item.price, 1.5);
});

test('plan.log creates diary entries, marks the row, and leaves it in the plan', async () => {
  const chicken = await food('pl', 'chicken'), whey = await food('pl', 'whey');
  const r = await recipe('pl', [{ foodId: chicken.id, quantity: 400, unit: 'g' }], { servings: 2 });
  const planned = await call('pl', 'plan.save', { entry: { date: '2026-03-12', meal: 'dinner', recipeId: r.id, quantity: 1 } });
  assert.equal(planned.name, 'Chicken pasta'); assert.equal(planned.totals.kcal, 212);
  const shake = await call('pl', 'plan.save', { entry: { date: '2026-03-12', meal: 'snacks', foodId: whey.id, quantity: 1, unit: 'serving' } });
  const range = await call('pl', 'plan.range', { from: '2026-03-12', to: '2026-03-13' });
  assert.equal(range.entries.length, 2); assert.equal(range.days[0].totals.kcal, 212 + 114); assert.equal(range.days[1].totals.kcal, 0);

  const logged = await call('pl', 'plan.log', { id: planned.id });
  assert.equal(logged.entries[0].source, 'plan'); assert.equal(logged.entries[0].date, '2026-03-12'); assert.equal(logged.entries[0].totals.kcal, 212);
  const after = (await call('pl', 'plan.range', { from: '2026-03-12', to: '2026-03-12' })).entries.find(e => e.id === planned.id);
  assert.equal(after.loggedGroup, logged.groupId); assert.equal(after.recipeId, r.id);
  assert.equal((await fail('pl', 'plan.log', { id: planned.id })).code, 'conflict', 'not logged twice by accident');
  await call('pl', 'diary.delete', { groupId: logged.groupId });
  assert.equal((await call('pl', 'plan.log', { id: planned.id })).entries.length, 1, 'once the diary lines are gone it can be logged again');

  const moved = await call('pl', 'plan.move', { id: shake.id, date: '2026-03-13', meal: 'breakfast' });
  assert.equal(moved.date, '2026-03-13');
  const copied = await call('pl', 'plan.copy', { from: '2026-03-12', to: '2026-03-13', toStart: '2026-03-19' });
  assert.deepEqual(copied.map(e => e.date).sort(), ['2026-03-19', '2026-03-20']);
  assert.ok(copied.every(e => e.loggedGroup === null));
  assert.equal((await fail('pl', 'plan.save', { entry: { date: '2026-03-12', meal: 'lunch' } })).code, 'bad-args');
  assert.equal((await fail('pl', 'plan.save', { entry: { date: '2026-03-12', meal: 'lunch', recipeId: 'nope' } })).code, 'not-found');
  await call('pl', 'plan.delete', { id: shake.id });
  assert.equal((await fail('pl', 'recipes.delete', { id: r.id })).code, 'conflict', 'a planned recipe cannot be deleted');
});

/* ---------- photos ---------- */

test('photos: only JPEG, PNG and WebP bytes, at most 1.5 MB, by what the bytes are', async () => {
  for (const [bytes, mime] of [[PNG, 'image/png'], [JPEG, 'image/jpeg'], [WEBP, 'image/webp']]) {
    const { id } = await call('ph', 'photos.put', { dataUrl: dataUrl(bytes, mime), kind: 'product' });
    assert.match(id, /^p_/);
  }
  assert.equal((await fail('ph', 'photos.put', { dataUrl: dataUrl(Buffer.from('<?php system($_GET[1]); ?>'), 'image/png'), kind: 'product' })).code, 'bad-args');
  assert.equal((await fail('ph', 'photos.put', { dataUrl: dataUrl(Buffer.from('<svg onload=alert(1)/>'), 'image/svg+xml'), kind: 'product' })).code, 'bad-args');
  assert.match((await fail('ph', 'photos.put', { dataUrl: dataUrl(JPEG, 'image/png'), kind: 'label' })).message, /says it is/);
  assert.equal((await fail('ph', 'photos.put', { dataUrl: dataUrl(PNG, 'image/png'), kind: 'avatar' })).code, 'bad-args');
  const big = Buffer.concat([PNG, Buffer.alloc(1.6 * 1024 * 1024)]);
  assert.equal((await fail('ph', 'photos.put', { dataUrl: dataUrl(big), kind: 'product' })).code, 'too-large');
  assert.equal((await fail('ph', 'photos.put', { dataUrl: 'not a data url', kind: 'product' })).code, 'bad-args');

  const { id } = await call('ph', 'photos.put', { dataUrl: dataUrl(PNG), kind: 'product' });
  const f = await food('ph', 'chicken', { productPhoto: id });
  assert.equal(f.productPhoto, id);
  assert.equal((await fail('ph', 'foods.save', { food: { name: 'X', productPhoto: 'p_unknown' } })).code, 'bad-args');
  await call('ph', 'photos.delete', { id });
  assert.equal((await call('ph', 'foods.get', { id: f.id })).productPhoto, null, 'deleting a photo clears the reference');
});

test('foreign keys are on: a recipe ingredient pins its food', async () => {
  const chicken = await food('fk', 'chicken');
  await recipe('fk', [{ foodId: chicken.id, quantity: 100, unit: 'g' }]);
  assert.throws(() => h.dbm.openProfile('fk').prepare('DELETE FROM foods WHERE id = ?').run(chicken.id), /FOREIGN KEY|constraint/i);
  assert.equal((await fail('fk', 'recipes.save', { recipe: { name: 'Bad', items: [{ foodId: 'nope', quantity: 1, unit: 'g' }] } })).code, 'not-found');
});
