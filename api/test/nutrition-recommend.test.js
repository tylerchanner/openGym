/* core/recommend.js: the deterministic ranking behind "what should I eat?" */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank, availability } from '../nutrition/core/recommend.js';
import { recipeNutrition } from '../nutrition/core/recipe.js';
import { cleanPer100 } from '../nutrition/core/nutrients.js';

const food = (id, name, per100, extra = {}) => ({ id, name, basis: 'g', per100: cleanPer100(per100), servings: [], aliases: [], ...extra });
const foodsById = Object.fromEntries([
  food('chk', 'Chicken breast', { kcal: 106, protein: 24, fat: 1.1 }),
  food('pst', 'Fusilli pasta', { kcal: 357, protein: 12, carbs: 72, fat: 1.5 }),
  food('mush', 'Mushrooms', { kcal: 22, protein: 3 }, { aliases: ['champignons'] }),
  food('rice', 'Rice', { kcal: 360, protein: 7, carbs: 80 }),
  food('egg', 'Eggs', { kcal: 143, protein: 13, fat: 10 })
].map(f => [f.id, f]));

const recipe = (id, name, items, extra = {}) => {
  const r = { id, name, servings: 1, tags: [], items: items.map(([foodId, quantity]) => ({ foodId, quantity, unit: 'g' })), prepMin: 10, cookMin: 10, ...extra };
  return { ...r, nutrition: recipeNutrition(r, foodsById) };
};
const chickenRice = recipe('r1', 'Chicken and rice', [['chk', 200], ['rice', 80]], { rating: 4 });
const mushPasta = recipe('r2', 'Creamy mushroom pasta', [['pst', 100], ['mush', 150]], { prepMin: 5, cookMin: 15 });
const omelette = recipe('r3', 'Omelette', [['egg', 150]], { prepMin: 2, cookMin: 5, reheatable: false });
const stew = recipe('r4', 'Slow chicken stew', [['chk', 300], ['mush', 100]], { prepMin: 20, cookMin: 120, reheatable: true, servings: 4 });
const recipes = [chickenRice, mushPasta, omelette, stew];
const stock = (foodId, quantity, extra = {}) => ({ id: 'p' + foodId, foodId, quantity, unit: 'g', state: 'ok', ...extra });
const ids = list => list.map(r => r.id);
const base = { recipes, foodsById, today: '2026-03-10', remaining: { kcal: 700, protein: 50 } };

test('dislikes and things to avoid are hard filters, matched on name, tags and ingredient names and aliases', () => {
  const out = rank({ ...base, preferences: { dislikes: ['mushrooms'] } });
  assert.ok(!ids(out).includes('r2') && !ids(out).includes('r4'), 'both recipes with mushrooms are gone');
  const alias = rank({ ...base, preferences: { avoid: ['champignon'] } });
  assert.ok(!ids(alias).includes('r2'), 'matched through the food alias');
  const byName = rank({ ...base, filters: { exclude: ['pasta'] } });
  assert.ok(!ids(byName).includes('r2'));
  const byTag = rank({ ...base, recipes: [{ ...omelette, tags: ['vegetarian', 'dairy'] }], filters: { exclude: ['dairy'] } });
  assert.deepEqual(byTag, []);
  const allowed = rank({ ...base, preferences: { dislikes: ['mushrooms'] }, filters: { include: ['mushrooms'] } });
  assert.ok(ids(allowed).includes('r2'), 'asking for it by name beats a standing dislike');
});

test('maxMinutes counts prep and cook; readyNow wants everything in stock', () => {
  assert.deepEqual(ids(rank({ ...base, filters: { maxMinutes: 20 } })).sort(), ['r1', 'r2', 'r3']);
  assert.deepEqual(ids(rank({ ...base, filters: { maxMinutes: 10 } })), ['r3']);
  const pantry = [stock('egg', 300), stock('chk', 400), stock('rice', 500)];
  assert.deepEqual(ids(rank({ ...base, pantry, filters: { readyNow: true } })).sort(), ['r1', 'r3']);
  assert.deepEqual(ids(rank({ ...base, filters: { portable: true } })), ['r4'], 'portable means reheatable or tagged for it');
});

test('availability: what is missing is named, an untracked "ok" row counts as having it, an alternative counts too', () => {
  const none = availability(chickenRice, foodsById, [stock('chk', 400)], '2026-03-10');
  assert.equal(none.canMakeNow, false); assert.deepEqual(none.missing, [{ foodId: 'rice', name: 'Rice' }]);
  const vague = availability(chickenRice, foodsById, [stock('chk', 400), stock('rice', null)], '2026-03-10');
  assert.equal(vague.canMakeNow, true);
  const short = availability(chickenRice, foodsById, [stock('chk', 100), stock('rice', 500)], '2026-03-10');
  assert.equal(short.canMakeNow, false, '100 g of chicken is not 200 g');
  const alt = { ...chickenRice, items: [{ foodId: 'chk', quantity: 200, unit: 'g', alternatives: ['egg'] }] };
  assert.equal(availability(alt, foodsById, [stock('egg', 300)], '2026-03-10').canMakeNow, true);
  const expired = availability(chickenRice, foodsById, [stock('chk', 400, { expires: '2026-03-09' }), stock('rice', 500)], '2026-03-10');
  assert.equal(expired.canMakeNow, false, 'out-of-date stock does not count');
});

test('a ready portion beats cooking; everything-in-stock beats missing things; expiring food gets a push', () => {
  const prepared = [{ id: 'b1', recipeId: 'r1', name: 'Chicken and rice (batch)', portionsLeft: 2, perPortion: chickenRice.nutrition.perServing, expires: null }];
  const pantry = [stock('egg', 300)];
  const out = rank({ ...base, prepared, pantry });
  assert.equal(out[0].kind, 'prepared'); assert.equal(out[0].id, 'b1'); assert.equal(out[0].minutes, 0);
  assert.match(out[0].reasons[0], /Ready to eat: 2 portions left/);
  const omelettePos = ids(out).indexOf('r3'), pastaPos = ids(out).indexOf('r2');
  assert.ok(omelettePos < pastaPos, 'the one you can make now comes first');
  assert.equal(out.find(r => r.id === 'r3').canMakeNow, true);
  assert.ok(out.find(r => r.id === 'r2').missing.length > 0);

  const soon = rank({ ...base, pantry: [stock('egg', 300), stock('chk', 400, { expires: '2026-03-12' })], recipes: [omelette, { ...chickenRice, rating: null }] });
  const cr = soon.find(r => r.id === 'r1');
  assert.deepEqual(cr.expiring, ['Chicken breast']);
  assert.ok(cr.reasons.some(x => /expires soon/.test(x)));
  const spent = rank({ ...base, prepared: [{ ...prepared[0], expires: '2026-03-09' }] });
  assert.ok(!spent.some(r => r.kind === 'prepared'), 'a batch past its date is not offered');
  assert.deepEqual(rank({ ...base, recipes: [], prepared: [{ ...prepared[0], portionsLeft: 0 }] }), []);
});

test('fit to what is left, protein density and rating move the order; eating it lately costs points', () => {
  const small = rank({ ...base, remaining: { kcal: 250, protein: 20 }, recipes: [omelette, chickenRice] });
  assert.equal(small[0].id, 'r3', 'a 215 kcal omelette fits 250 left better than a 700 kcal plate');
  assert.ok(small.find(r => r.id === 'r1').reasons.some(x => /more than the 250 kcal/.test(x)));
  const used = rank({ ...base, remaining: { kcal: 0, protein: 0 }, recipes: [omelette] });
  assert.ok(used[0].reasons.some(x => /already used up/.test(x)));

  const lean = recipe('lean', 'Lean bowl', [['chk', 250]], { rating: 3 });
  const carby = recipe('carb', 'Carb bowl', [['rice', 90], ['chk', 20]], { rating: 3 });
  const hp = rank({ ...base, recipes: [carby, lean], remaining: { kcal: null, protein: null }, preferences: { highProtein: true } });
  assert.equal(hp[0].id, 'lean'); assert.ok(hp[0].reasons.includes('High in protein'));

  const fresh = rank({ ...base, recipes: [chickenRice, omelette] });
  const eaten = rank({ ...base, recipes: [chickenRice, omelette], recent: [{ recipeId: 'r1', date: '2026-03-09' }] });
  const score = (list, id) => list.find(r => r.id === id).score;
  assert.ok(score(eaten, 'r1') < score(fresh, 'r1') - 20);
  assert.ok(eaten.find(r => r.id === 'r1').reasons.some(x => /last few days/.test(x)));
  const old = rank({ ...base, recipes: [chickenRice], recent: [{ recipeId: 'r1', date: '2026-03-01' }] });
  assert.equal(old[0].score, rank({ ...base, recipes: [chickenRice] })[0].score, 'a meal from last week is not held against it');
});

test('deterministic: the same inputs give the same list, ties broken by name', () => {
  const a = rank({ ...base, pantry: [stock('egg', 300)] }), b = rank({ ...base, pantry: [stock('egg', 300)] });
  assert.deepEqual(a, b);
  const twin = [{ ...omelette, id: 'z', name: 'B twin' }, { ...omelette, id: 'y', name: 'A twin' }];
  assert.deepEqual(ids(rank({ ...base, recipes: twin })), ['y', 'z']);
  assert.equal(rank({ ...base, limit: 2 }).length, 2);
  for (const s of rank(base)) assert.ok(s.kind && s.id && s.name && 'perServing' in s && Array.isArray(s.missing) && Array.isArray(s.reasons) && typeof s.score === 'number');
  assert.deepEqual(rank({}), [], 'no input is an empty list');
});
