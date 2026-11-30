/* The `suggest` op: core/recommend.js ranks; the AI, only when asked and available, turns a
 * sentence into filters and says why it would pick some of the top results. It sees names, ids and
 * per-serving numbers of at most eight candidates and the person's own sentence, nothing more. */
import { FILTERS_SCHEMA, SUGGEST_SCHEMA } from './core/ai-schemas.js';
import { rank } from './core/recommend.js';
import { remaining as remainingOf } from './core/nutrients.js';
import { targetsFor } from './core/analytics.js';
import { section } from './ai.js';
import { NutritionError, plain, str, numv, bool, oneOf, arr, date as dateOk, addDays } from './common.js';
import { diaryDay } from './diary.js';
import { loadFoods, foodsMap } from './foods.js';
import { loadRecipes, withNutrition } from './recipes.js';
import { loadPantry, loadPrepared } from './pantry.js';
import { getSettings } from './settings.js';

const words = (v, name) => arr(v, name, 10).map((w, i) => str(w, `${name}[${i}]`, { max: 40, req: true }));
function cleanFilters(f) {
  if (f == null) return {};
  plain(f, 'filters');
  const out = {};
  if (f.maxMinutes != null) out.maxMinutes = numv(f.maxMinutes, 'filters.maxMinutes', { max: 1440, gt: 0 });
  if (f.exclude != null) out.exclude = words(f.exclude, 'filters.exclude');
  if (f.include != null) out.include = words(f.include, 'filters.include');
  for (const k of ['readyNow', 'portable', 'highProtein']) if (f[k] != null) out[k] = bool(f[k], `filters.${k}`);
  if (f.batchDays != null) out.batchDays = numv(f.batchDays, 'filters.batchDays', { max: 14, gt: 0 });
  return out;
}

/** What the model's filters add to the ones the person set: theirs win where both speak. */
function mergeFilters(fromAi, mine) {
  const out = { ...mine };
  if (fromAi.maxMinutes > 0 && out.maxMinutes == null) out.maxMinutes = fromAi.maxMinutes;
  if (fromAi.batchDays > 0 && out.batchDays == null) out.batchDays = fromAi.batchDays;
  for (const k of ['readyNow', 'portable', 'highProtein']) if (fromAi[k] === true && out[k] == null) out[k] = true;
  for (const k of ['exclude', 'include']) if (fromAi[k]?.length) out[k] = [...new Set([...(out[k] || []), ...fromAi[k].map(w => String(w).slice(0, 40))])].slice(0, 10);
  return out;
}

export async function suggest(ctx, args) {
  const day = dateOk(args.date);
  const dayType = args.dayType == null ? 'rest' : oneOf(args.dayType, 'dayType', ['rest', 'training']);
  const text = str(args.text, 'text', { max: 500 });
  const useAi = bool(args.useAi, 'useAi');
  let filters = cleanFilters(args.filters);

  const { db } = ctx;
  const settings = getSettings(db);
  const eaten = diaryDay(db, { date: day, dayType });
  const foodsById = foodsMap(loadFoods(db));
  const recipes = loadRecipes(db, { includeArchived: false }).map(r => withNutrition(r, foodsById));
  const prepared = loadPrepared(db);
  const pantry = loadPantry(db, foodsById);
  const recent = db.prepare(`SELECT d.date AS date, COALESCE(d.recipe_id, p.recipe_id) AS recipeId FROM diary d LEFT JOIN prepared p ON p.id = d.prepared_id
    WHERE d.date BETWEEN ? AND ? AND COALESCE(d.recipe_id, p.recipe_id) IS NOT NULL`).all(addDays(day, -4), day);
  const remaining = remainingOf(targetsFor(settings.targets, dayType), eaten.totals);
  const run = f => rank({ recipes, prepared, pantry, foodsById, remaining, preferences: settings.preferences, filters: f, recent, today: day, limit: 12 });

  let results = run(filters), ai = false, aiError = null, ideas = [];
  if (useAi && ctx.ai.available(ctx.uid)) {
    try {
      if (text) {
        const f = await ctx.ai.json(ctx, {
          kind: 'filters', schema: FILTERS_SCHEMA,
          prompt: ['Turn the request into measurable filters for choosing a meal. Put things to leave out in `exclude` and things the person insists on in `include`.', section('request', text)].join('\n\n')
        });
        filters = mergeFilters(f, filters);
        results = run(filters);
      }
      if (results.length) {
        const top = results.slice(0, 8);
        const picks = await ctx.ai.json(ctx, {
          kind: 'suggest', schema: SUGGEST_SCHEMA,
          prompt: [
            'Pick up to six of these candidates that best suit the person right now, most suitable first, with one short reason each. Use only the ids given. You may add up to three `ideas` for meals that are NOT in the list: they are only ideas, with no numbers.',
            text ? section('request', text) : '',
            section('candidates', top.map(r => JSON.stringify({ id: r.id, name: r.name, kcal: r.perServing?.kcal ?? null, protein: r.perServing?.protein ?? null, minutes: r.minutes, ready: r.canMakeNow, reasons: r.reasons.slice(0, 3) })).join('\n'))
          ].filter(Boolean).join('\n\n')
        });
        const byId = new Map(top.map(r => [r.id, r]));
        const picked = [];
        for (const p of picks.picks) {
          const r = byId.get(p.id);
          if (r && !picked.some(x => x.id === r.id)) picked.push({ ...r, why: p.why });
        }
        results = [...picked, ...results.filter(r => !picked.some(x => x.id === r.id))];
        ideas = picks.ideas.map(i => ({ name: i.name, why: i.why, uses: i.uses, saved: false }));
        ai = true;
      }
    } catch (e) {
      if (!(e instanceof NutritionError)) throw e;
      aiError = e.message;   // the ranked list stands without the AI
    }
  }
  return { remaining, filters, results, ideas, ai, ...(aiError ? { aiError } : {}) };
}
