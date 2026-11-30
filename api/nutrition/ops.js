/* The operation table: op name -> handler(ctx, args). docs/nutrition/API.md is the contract.
 * ctx = { uid, db, now, fetch, ai, today }: `db` is this profile's own file (getter, so a handle
 * the cache closed during an AI call is simply reopened), `ai` is the nutrition AI adapter. */
import { NutritionError, plain, bool, id as idv, date as dateOk, conflict } from './common.js';
import { getSettings, setSettings } from './settings.js';
import { searchFoods, mustFood, duplicateFood, setFoodFlag, saveFood, loadFoods, putPhoto, deletePhoto } from './foods.js';
import { barcodeLookup } from './barcode.js';
import { diaryDay, diaryRange, rangeArgs, addToDiary, updateEntry, deleteEntries, copyEntries, applyStock, listTemplates, saveTemplate, deleteTemplate, logTemplate } from './diary.js';
import { listRecipes, getRecipe, saveRecipe, archiveRecipe, deleteRecipe, prepareRecipe, loadRecipes, withNutrition } from './recipes.js';
import { listPantry, savePantry, adjustPantry, movePantry, deletePantry, addPantry, savePrepared, adjustPrepared, deletePrepared, loadPrepared } from './pantry.js';
import { planRange, savePlan, deletePlan, movePlan, copyPlan, logPlan } from './plan.js';
import { listLists, getList, saveList, deleteList, saveItem, removeItem, generateList, frequentItems, itemsToPantry } from './shopping.js';
import { suggest } from './suggest.js';
import { aiStatus, aiLog, aiLabel, aiMeal, aiRecipe, aiPlan } from './ai-ops.js';
import { exportJson, importBackup } from './export.js';
import { foodsMap } from './foods.js';

const FLAG = (a, k) => bool(a[k], k, true);

function quick(c) {
  const foods = loadFoods(c.db).filter(f => !f.archived);
  const foodsById = foodsMap(foods);
  const byUse = (a, b) => b.useCount - a.useCount || a.name.localeCompare(b.name);
  return {
    favourites: foods.filter(f => f.favourite).sort(byUse).slice(0, 30),
    recent: foods.filter(f => f.lastUsedAt).sort((a, b) => b.lastUsedAt - a.lastUsedAt).slice(0, 12),
    frequent: foods.filter(f => f.useCount > 0).sort(byUse).slice(0, 12),
    recipes: loadRecipes(c.db, { includeArchived: false }).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20).map(r => withNutrition(r, foodsById)),
    templates: listTemplates(c.db),
    prepared: loadPrepared(c.db).filter(p => p.portionsLeft > 0)
  };
}

export const OPS = {
  'settings.get': c => getSettings(c.db),
  'settings.set': (c, a) => setSettings(c.db, a.patch),

  'foods.search': (c, a) => searchFoods(c.db, a),
  'foods.quick': quick,
  'foods.get': (c, a) => mustFood(c.db, idv(a.id)),
  'foods.save': (c, a) => saveFood(c.db, a.food, c.now),
  'foods.duplicate': (c, a) => duplicateFood(c.db, idv(a.id), c.now),
  'foods.archive': (c, a) => setFoodFlag(c.db, idv(a.id), 'archived', FLAG(a, 'archived'), c.now),
  'foods.favourite': (c, a) => setFoodFlag(c.db, idv(a.id), 'favourite', FLAG(a, 'favourite'), c.now),
  'foods.barcode': (c, a) => barcodeLookup(c.db, a.code, { fetch: c.fetch, now: c.now }),
  'photos.put': (c, a) => putPhoto(c.db, a, c.now),
  'photos.delete': (c, a) => deletePhoto(c.db, a),

  'diary.day': (c, a) => diaryDay(c.db, a),
  'diary.range': (c, a) => diaryRange(c.db, ...rangeArgs(a)),
  'diary.add': (c, a) => addToDiary(c.db, a, c.now),
  'diary.update': (c, a) => updateEntry(c.db, a, c.now),
  'diary.delete': (c, a) => deleteEntries(c.db, a, c.now),
  'diary.copy': (c, a) => copyEntries(c.db, a, c.now),
  'stock.apply': (c, a) => applyStock(c.db, a, c.now),
  'templates.list': c => listTemplates(c.db),
  'templates.save': (c, a) => saveTemplate(c.db, a, c.now),
  'templates.delete': (c, a) => deleteTemplate(c.db, a),
  'templates.log': (c, a) => logTemplate(c.db, a, c.now),

  'recipes.list': (c, a) => listRecipes(c.db, a),
  'recipes.get': (c, a) => getRecipe(c.db, a),
  'recipes.save': (c, a) => saveRecipe(c.db, a, c.now),
  'recipes.archive': (c, a) => archiveRecipe(c.db, a, c.now),
  'recipes.delete': (c, a) => deleteRecipe(c.db, a),
  'recipes.prepare': (c, a) => prepareRecipe(c.db, a, c.now, { stockMode: getSettings(c.db).stock.mode, today: c.today }),

  'pantry.list': c => listPantry(c.db, c.today),
  'pantry.save': (c, a) => savePantry(c.db, a, c.now),
  'pantry.adjust': (c, a) => adjustPantry(c.db, a, c.now),
  'pantry.move': (c, a) => movePantry(c.db, a, c.now),
  'pantry.delete': (c, a) => deletePantry(c.db, a),
  'pantry.add': (c, a) => addPantry(c.db, a, c.now),
  'prepared.save': (c, a) => savePrepared(c.db, a, c.now),
  'prepared.adjust': (c, a) => adjustPrepared(c.db, a, c.now),
  'prepared.delete': (c, a) => deletePrepared(c.db, a),

  'plan.range': (c, a) => planRange(c.db, a),
  'plan.save': (c, a) => savePlan(c.db, a),
  'plan.delete': (c, a) => deletePlan(c.db, a),
  'plan.move': (c, a) => movePlan(c.db, a),
  'plan.copy': (c, a) => copyPlan(c.db, a),
  'plan.log': (c, a) => logPlan(c.db, a, c.now),

  'shopping.lists': c => listLists(c.db),
  'shopping.get': (c, a) => getList(c.db, idv(a.id)),
  'shopping.save': (c, a) => saveList(c.db, a, c.now),
  'shopping.delete': (c, a) => deleteList(c.db, a),
  'shopping.item': (c, a) => saveItem(c.db, a, c.now),
  'shopping.removeItem': (c, a) => removeItem(c.db, a, c.now),
  'shopping.generate': (c, a) => generateList(c.db, a, c.now, c.today),
  'shopping.frequent': c => frequentItems(c.db),
  'shopping.toPantry': (c, a) => itemsToPantry(c.db, a, c.now),

  suggest: (c, a) => suggest(c, a),
  'analytics.days': (c, a) => {
    const [from, to] = rangeArgs(a);
    return { days: diaryRange(c.db, from, to), planned: planRange(c.db, { from, to }).days };
  },

  'ai.status': c => aiStatus(c),
  'ai.log': (c, a) => aiLog(c, a),
  'ai.label': (c, a) => aiLabel(c, a),
  'ai.meal': (c, a) => aiMeal(c, a),
  'ai.recipe': (c, a) => aiRecipe(c, a),
  'ai.plan': (c, a) => aiPlan(c, a),

  'backup.export': (c, a) => exportJson(c.db, { photos: bool(a.photos, 'photos'), now: c.now }),
  'backup.import': (c, a) => importBackup(c.db, a)
};
// analytics.days: the API table says "as diary.range plus planned". diary.range is a list, so the
// days are returned as `days` beside `planned` (see the deviation list in the hand-off).

/** Run one op for a profile. Unknown ops and bad arguments are the caller's (NutritionError). */
export async function runOp(ctx, op, args) {
  if (typeof op !== 'string' || !Object.prototype.hasOwnProperty.call(OPS, op)) {
    throw new NutritionError(400, 'unknown-op', `There is no operation called "${String(op).slice(0, 40)}"`);
  }
  const a = args === undefined || args === null ? {} : plain(args, 'args');
  // The client's own idea of today wins over the server clock's (they can be in different time zones).
  const c = a.today == null ? ctx : Object.create(ctx, { today: { value: dateOk(a.today, 'today') } });
  try {
    return await OPS[op](c, a);
  } catch (e) {
    // A rule of the database the checks above did not foresee: the caller's to hear about, not a crash.
    if (e && e.code === 'ERR_SQLITE_ERROR' && e.errcode === 19) throw conflict('That change conflicts with existing data.');
    throw e;
  }
}
