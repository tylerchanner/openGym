/* The nutrition arithmetic (api/nutrition/core): every number the diary, recipes, pantry and
 * shopping list show comes out of these functions, so each rule has a case here. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scale, sum, times, amountOf, foodTotals, cleanPer100, remaining, num } from '../nutrition/core/nutrients.js';
import { recipeNutrition, portionTotals, scaleRecipe, batchPer100 } from '../nutrition/core/recipe.js';
import { normalizeLabel, fromOpenFoodFacts } from '../nutrition/core/label.js';
import { planDeductions, onHand, needsFromPlan, shoppingFor, stockAlerts } from '../nutrition/core/stock.js';
import { search, shortlist, score } from '../nutrition/core/match.js';
import { check, validate, LOG_SCHEMA, LABEL_SCHEMA } from '../nutrition/core/ai-schemas.js';
import { summarize, insights, targetsFor, workoutDates } from '../nutrition/core/analytics.js';

const whey = {
  id: 'whey', name: 'Whey protein', brand: 'Aldi Sports', basis: 'g', aliases: ['my whey', 'protein powder'],
  per100: cleanPer100({ kcal: 380, protein: 75, carbs: 8, fat: 6, satFat: 3, fibre: null, sugars: 5, salt: 0.5 }),
  servings: [{ id: 's1', name: 'scoop', amount: 30 }], packageSize: 1000, price: 15
};
const chicken = { id: 'chk', name: 'Chicken breast fillets', basis: 'g', per100: cleanPer100({ kcal: 106, protein: 24, carbs: 0, fat: 1.1, fibre: 0 }), servings: [], packageSize: 650, price: 4.5 };
const pasta = { id: 'pst', name: 'Fusilli pasta (dry)', basis: 'g', per100: cleanPer100({ kcal: 357, protein: 12, carbs: 72, fat: 1.5, fibre: 3 }), servings: [], packageSize: 500, price: 0.75 };
const milk = { id: 'mlk', name: 'Semi skimmed milk', basis: 'ml', per100: cleanPer100({ kcal: 50, protein: 3.6, carbs: 4.8, fat: 1.8 }), servings: [{ id: 'g', name: 'glass', amount: 250 }], packageSize: 2272 };
const foods = { whey, chk: chicken, pst: pasta, mlk: milk };

test('per 100 g values scale linearly with the amount eaten', () => {
  const t = scale(chicken.per100, 150);
  assert.equal(t.kcal, 159);
  assert.equal(t.protein, 36);
  assert.equal(t.fat, 1.65);
});

test('unknown nutrients stay unknown and are reported, never read as 0', () => {
  const t = scale(whey.per100, 30);
  assert.equal(t.fibre, null);
  const s = sum([t, scale(chicken.per100, 100)]);
  assert.equal(s.fibre, 0);                     // chicken knows its fibre is 0
  assert.deepEqual(s.incomplete.includes('fibre'), true);
  const only = sum([t]);
  assert.equal(only.fibre, null);
  assert.ok(!only.incomplete.includes('fibre'), 'a nutrient nobody knows is null, not incomplete');
});

test('a custom serving: one scoop of whey is 30 g', () => {
  const r = foodTotals(whey, { quantity: 1, unit: 'serving', servingId: 's1' });
  assert.equal(r.amount, 30);
  assert.equal(r.totals.kcal, 114);
  assert.equal(r.totals.protein, 22.5);
});

test('fractional servings and the default serving', () => {
  assert.equal(foodTotals(whey, { quantity: 1.5, unit: 'serving' }).totals.protein, 33.75);
  assert.equal(foodTotals(whey, { quantity: 0.5, unit: 'serving' }).amount, 15);
});

test('package, kg and l units; g on an ml food is flagged as assumed', () => {
  assert.equal(amountOf({ quantity: 0.5, unit: 'package' }, chicken).amount, 325);
  assert.equal(amountOf({ quantity: 0.25, unit: 'kg' }, chicken).amount, 250);
  assert.equal(amountOf({ quantity: 1, unit: 'serving', servingId: 'g' }, milk).amount, 250);
  assert.deepEqual(amountOf({ quantity: 300, unit: 'g' }, milk), { amount: 300, assumed: true });
  assert.throws(() => amountOf({ quantity: 1, unit: 'serving' }, chicken), /no servings/);
  assert.throws(() => amountOf({ quantity: 1, unit: 'package' }, { basis: 'g' }), /package size/);
  assert.throws(() => amountOf({ unit: 'g' }, chicken), /quantity missing/);
});

test('label values out of range are refused', () => {
  assert.throws(() => cleanPer100({ protein: 120 }), RangeError);
  assert.equal(cleanPer100({ kcal: '12,5' }).kcal, 12.5);
  assert.equal(num(-1), null);
});

const pastaBake = {
  servings: 4, cookedWeight: 1600,
  items: [
    { foodId: 'chk', quantity: 500, unit: 'g', state: 'raw' },
    { foodId: 'pst', quantity: 300, unit: 'g', state: 'raw' }
  ]
};

test('recipe totals, per serving, per 100 g cooked and cost', () => {
  const n = recipeNutrition(pastaBake, foods);
  assert.equal(n.total.kcal, 530 + 1071);
  assert.equal(n.perServing.kcal, 400.25);
  assert.equal(n.perServing.protein, (120 + 36) / 4);
  assert.equal(n.rawWeight, 800);
  assert.equal(n.per100Cooked.kcal, round2(1601 / 16));
  assert.equal(n.cost, round2(500 * 4.5 / 650 + 300 * 0.75 / 500));
  assert.equal(n.costPerServing, round2(n.cost / 4));
  assert.deepEqual(n.problems, []);
});
function round2(x) { return Math.round(x * 100) / 100; }

test('recipe portions: half a serving, 1.5 servings, and a weight of the cooked batch', () => {
  const n = recipeNutrition(pastaBake, foods);
  assert.equal(portionTotals(n, pastaBake, { servings: 0.5 }).totals.kcal, round2(1601 / 8));
  assert.equal(portionTotals(n, pastaBake, { servings: 1.5 }).totals.kcal, round2(1601 * 1.5 / 4));
  const byWeight = portionTotals(n, pastaBake, { grams: 400 });
  assert.equal(byWeight.totals.kcal, round2(1601 / 4));      // 400 g of a 1600 g batch is a quarter
  assert.equal(byWeight.amount, 400);
  const noWeight = recipeNutrition({ ...pastaBake, cookedWeight: null }, foods);
  assert.throws(() => portionTotals(noWeight, pastaBake, { grams: 400 }), /weigh the finished batch/);
});

test('raw and cooked weights: logging by cooked weight uses the batch weight, not the raw total', () => {
  const n = recipeNutrition(pastaBake, foods);
  assert.notEqual(n.cookedWeight, n.rawWeight);
  assert.equal(batchPer100(n).kcal, n.per100Cooked.kcal);
  const raw = recipeNutrition({ ...pastaBake, cookedWeight: null }, foods);
  assert.equal(batchPer100(raw).kcal, round2(1601 / 8));     // falls back to the raw total weight
});

test('scaling a recipe scales every ingredient and the batch weight', () => {
  const s = scaleRecipe(pastaBake, 6);
  assert.equal(s.items[0].quantity, 750);
  assert.equal(s.cookedWeight, 2400);
  assert.equal(recipeNutrition(s, foods).perServing.kcal, recipeNutrition(pastaBake, foods).perServing.kcal);
});

test('a recipe with a missing food reports it and claims nothing complete', () => {
  const n = recipeNutrition({ servings: 2, items: [{ foodId: 'chk', quantity: 100, unit: 'g' }, { foodId: 'gone', quantity: 50, unit: 'g' }] }, foods);
  assert.equal(n.problems.length, 1);
  assert.equal(n.total.kcal, 106);
  assert.ok(n.total.incomplete.includes('kcal'));
  assert.equal(n.cost, null);
});

test('label per 100 g, with salt from sodium and kcal from kJ marked estimated', () => {
  const r = normalizeLabel({ basis: 'per100', unit: 'g', values: { energyKj: 1590, protein: 75, carbs: 8, fat: 6, sodium: 0.2 } });
  assert.equal(r.per100.kcal, round2(1590 / 4.184));
  assert.equal(r.per100.salt, 0.5);
  assert.deepEqual(r.estimated.sort(), ['kcal', 'salt']);
  assert.ok(r.missing.includes('fibre'));
});

test('label per serving versus per package', () => {
  const s = normalizeLabel({ basis: 'perServing', unit: 'g', servingSize: 62, values: { energyKcal: 189, protein: 6.1, carbs: 28, fat: 5 } });
  assert.equal(s.per100.kcal, round2(189 * 100 / 62));
  const p = normalizeLabel({ basis: 'perPackage', unit: 'g', servingSize: 200, servingsPerPack: 2, values: { energyKcal: 600, protein: 40 } });
  assert.equal(p.packageSize, 400);
  assert.ok(p.estimated.includes('packageSize'));
  assert.equal(p.per100.kcal, 150);
  assert.throws(() => normalizeLabel({ basis: 'perServing', values: { energyKcal: 100 } }), /serving size is missing/);
});

test('label sanity checks catch per-serving values in the per-100 column', () => {
  const r = normalizeLabel({ basis: 'per100', unit: 'g', values: { energyKcal: 400, protein: 60, carbs: 50, fat: 10 } });
  assert.ok(r.warnings.some(w => /add up to/.test(w)));
  const k = normalizeLabel({ basis: 'per100', unit: 'g', values: { energyKj: 1000, energyKcal: 400 } });
  assert.ok(k.warnings.some(w => /disagree/.test(w)));
});

test('Open Food Facts products map to a draft food, gaps listed', () => {
  const d = fromOpenFoodFacts({ code: '4088600000000', product_name: 'Protein Wraps', brands: 'Village Bakery,Aldi', product_quantity: 372,
    serving_quantity: 62, serving_size: '1 wrap (62 g)', nutriments: { 'energy-kcal_100g': 305, proteins_100g: 14, carbohydrates_100g: 40, fat_100g: 8.2, salt_100g: 1.1 } });
  assert.equal(d.name, 'Protein Wraps');
  assert.equal(d.brand, 'Village Bakery');
  assert.equal(d.per100.kcal, 305);
  assert.equal(d.serving.amount, 62);
  assert.ok(d.missing.includes('fibre'));
  assert.equal(fromOpenFoodFacts(null), null);
});

const batches = [
  { id: 'b1', foodId: 'chk', quantity: 300, unit: 'g', expires: '2026-12-01' },
  { id: 'b2', foodId: 'chk', quantity: 1, unit: 'package', expires: '2026-11-29' },
  { id: 'b3', foodId: 'pst', quantity: null, unit: 'g', state: 'ok' }
];

test('deductions come out of the batch expiring first, in its own unit', () => {
  const r = planDeductions(chicken, batches, 800);
  assert.deepEqual(r.deductions, [{ pantryId: 'b2', delta: -1, unit: 'package' }, { pantryId: 'b1', delta: -150, unit: 'g' }]);
  assert.equal(r.shortfall, 0);
  const short = planDeductions(chicken, batches, 1200);
  assert.equal(short.shortfall, 250);
});

test('untracked stock is never deducted by amount', () => {
  const r = planDeductions(pasta, batches, 100);
  assert.deepEqual(r.deductions, []);
  assert.equal(r.untracked, true);
  assert.equal(r.shortfall, 100);
});

test('the shopping list adds up a plan, subtracts stock and rounds to packs', () => {
  const recipes = { r1: { id: 'r1', name: 'Bake', ...pastaBake } };
  // Three dinners of the bake, two servings each: 1.5 batches -> 750 g chicken, 450 g pasta.
  const plan = [
    { recipeId: 'r1', quantity: 2, unit: 'serving' }, { recipeId: 'r1', quantity: 2, unit: 'serving' },
    { recipeId: 'r1', quantity: 2, unit: 'serving' }, { preparedId: 'p1' }, { recipeId: 'r1', leftover: true }
  ];
  const { needs } = needsFromPlan(plan, recipes, foods);
  assert.equal(needs.get('chk'), 750);
  assert.equal(needs.get('pst'), 450);
  const { items } = shoppingFor(needs, foods, [{ id: 'x', foodId: 'chk', quantity: 400, unit: 'g' }]);
  const ch = items.find(i => i.foodId === 'chk');
  assert.equal(ch.have, 400);
  assert.equal(ch.toBuy, 350);
  assert.equal(ch.packs, 1);
  assert.equal(ch.estPrice, 4.5);
  assert.equal(items.find(i => i.foodId === 'pst').packs, 1);
});

test('900 g needed with 400 g in stock suggests at least 500 g', () => {
  const { items, covered } = shoppingFor(new Map([['chk', 900], ['whey', 30]]), foods,
    [{ foodId: 'chk', quantity: 400, unit: 'g' }, { foodId: 'whey', quantity: 1, unit: 'package' }]);
  assert.equal(items[0].toBuy, 500);
  assert.equal(items[0].packs, 1);
  assert.equal(covered[0].foodId, 'whey');
});

test('expired stock does not count, untracked "ok" stock is flagged as maybe', () => {
  const b = [{ foodId: 'chk', quantity: 650, unit: 'g', expires: '2026-11-01' }, { foodId: 'pst', quantity: null, state: 'ok' }];
  assert.equal(onHand(chicken, b, '2026-11-28').have, 0);
  const { items } = shoppingFor(new Map([['pst', 300]]), foods, b, '2026-11-28');
  assert.equal(items[0].maybeHave, true);
  const a = stockAlerts([{ foodId: 'chk', quantity: 50, minLevel: 100, unit: 'g', expires: '2026-11-30' }], foods, '2026-11-28');
  assert.equal(a.low.length, 1);
  assert.equal(a.expiring.length, 1);
});

test('matching saved foods by name, brand and alias', () => {
  const list = Object.values(foods);
  assert.equal(score(whey, 'my whey'), 1);
  assert.equal(search(list, 'whey')[0].id, 'whey');
  assert.equal(search(list, 'chicken')[0].id, 'chk');
  assert.equal(search(list, 'fusili')[0]?.id, undefined, 'a typo two letters off is not a match');
  assert.deepEqual(search(list, 'xylophone'), []);
  const sl = shortlist(list, "I've had one scoop of my whey protein with 300 ml of milk").map(f => f.id);
  assert.ok(sl.includes('whey') && sl.includes('mlk'));
  assert.ok(!sl.includes('pst'));
});

test('ambiguous matches: two chickens both come back for the AI to choose between', () => {
  const thighs = { id: 'th', name: 'Chicken thighs', basis: 'g', per100: {} };
  const r = shortlist([chicken, thighs, pasta], 'chicken and pasta').map(f => f.id);
  assert.ok(r.includes('chk') && r.includes('th') && r.includes('pst'));
});

test('AI output is validated: good, wrong shape, not JSON', () => {
  const good = { items: [{ said: 'one scoop of whey', foodId: 'whey', recipeId: null, quantity: 1, unit: 'serving', servingName: 'scoop', confidence: 0.95 }], meal: null, repeat: null, question: null };
  assert.deepEqual(validate(LOG_SCHEMA, JSON.stringify(good)).value, good);
  assert.deepEqual(validate(LOG_SCHEMA, '```json\n' + JSON.stringify(good) + '\n```').value, good);
  assert.match(validate(LOG_SCHEMA, '{"items":[{"said":"x"}]}').error, /missing/);
  assert.match(validate(LOG_SCHEMA, 'I think you had about 400 calories').error, /JSON/);
  const bad = structuredClone(good); bad.items[0].unit = 'cups';
  assert.match(check(LOG_SCHEMA, bad), /allowed values/);
  const neg = structuredClone(good); neg.items[0].quantity = -2;
  assert.match(check(LOG_SCHEMA, neg), /below 0/);
});

test('label extraction output with missing values validates, nulls kept', () => {
  const v = { name: 'Wrap', brand: null, barcode: null, basis: 'perServing', unit: 'g', servingSize: 62, servingName: 'wrap', packageSize: null, servingsPerPack: 6,
    values: { energyKj: null, energyKcal: 189, protein: 6.1, carbs: null, sugars: null, fat: 5, satFat: null, fibre: null, salt: null, sodium: null },
    perServingValues: null, ingredients: null, unreadable: ['carbohydrate'], notes: null };
  assert.equal(check(LABEL_SCHEMA, v), null);
});

test('targets: split training and rest days', () => {
  const t = { mode: 'split', rest: { kcal: 2000, protein: 160 }, training: { kcal: 2300, protein: 170 } };
  assert.equal(targetsFor(t, 'training').kcal, 2300);
  assert.equal(targetsFor(t, 'rest').kcal, 2000);
  assert.equal(targetsFor({ mode: 'same', rest: { kcal: 2100 } }, 'training').kcal, 2100);
  assert.deepEqual(remaining({ kcal: 2000, protein: 160 }, { kcal: 1200, protein: 95 }), { kcal: 800, protein: 65, carbs: null, fat: null, fibre: null });
  assert.equal(remaining({ kcal: 2000 }, { kcal: 2500 }).kcal, 0);
});

test('analytics: averages over logged days only, protein hit rate, weight trend, workout days', () => {
  const days = [
    { date: '2026-11-02', count: 3, totals: { kcal: 2000, protein: 160 } },
    { date: '2026-11-03', count: 3, totals: { kcal: 2400, protein: 120 } },
    { date: '2026-11-04', count: 0, totals: { kcal: 0, protein: 0 } }
  ];
  const train = workoutDates([{ d: '2026-11-03' }]);
  const s = summarize(days, { targets: { mode: 'same', rest: { kcal: 2000, protein: 150 } }, dayType: d => (train.has(d) ? 'training' : 'rest'),
    weights: [{ date: '2026-11-01', kg: 80 }, { date: '2026-11-08', kg: 79.5 }] });
  assert.equal(s.loggedDays, 2);
  assert.equal(s.average.kcal, 2200);
  assert.equal(s.protein.hit, 1);
  assert.equal(s.training.kcal, 2400);
  assert.equal(s.weight.perWeek, -0.5);
  assert.equal(s.weekly[0].week, '2026-11-02');
  assert.match(insights(s)[0], /more days/);
});

test('times keeps the incomplete list', () => {
  assert.deepEqual(times({ kcal: 100, fibre: null, incomplete: ['fibre'] }, 0.5).incomplete, ['fibre']);
});
