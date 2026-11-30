/* "What should I eat?": a deterministic ranking of prepared portions and saved recipes against
 * what is left of today's targets, what is in the pantry, and what the person said they like.
 * No AI and no randomness: the same inputs give the same list. The AI, when there is one, only
 * turns a sentence into `filters` and re-orders what this already ranked (api/nutrition/suggest.js).
 * Pure: imports only core. */
import { amountOf, num, round } from './nutrients.js';
import { onHand } from './stock.js';
import { tokens } from './match.js';

const DAY = 86400000;
const dayNo = iso => Math.round(Date.parse(iso + 'T12:00:00Z') / DAY);
const isoDay = iso => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null);
export const EXPIRY_DAYS = 3;
export const RECENT_DAYS = 3;

/** Words a person wants left out: dislikes and things to avoid, plus this request's exclusions. */
const wordSet = list => [...new Set((list || []).map(w => tokens(w).join(' ')).filter(Boolean))];

/** Does every word of `phrase` (already tokenised and joined) appear in the item's words? */
const mentions = (hay, phrase) => phrase.split(' ').every(w => hay.has(w));

function hayOf(recipe, foodsById) {
  const parts = [recipe.name, ...(recipe.tags || [])];
  for (const i of recipe.items || []) {
    const f = foodsById[i.foodId];
    if (f) parts.push(f.name, ...(f.aliases || []));
  }
  return new Set(tokens(parts.join(' ')));
}

const portable = r => !!r && (r.reheatable || (r.tags || []).some(t => /portable|lunch ?box|packed|travel|on the go/i.test(t)));

/**
 * Availability of a recipe's ingredients in the pantry: { canMakeNow, missing, expiring }.
 * A pantry row kept only as ok/low counts as "you probably have it"; a listed alternative counts.
 */
export function availability(recipe, foodsById, pantry, today) {
  const missing = [], expiring = new Set();
  const soon = isoDay(today) ? new Date(dayNo(today) * DAY + EXPIRY_DAYS * DAY).toISOString().slice(0, 10) : null;
  const has = (food, need) => {
    const { have, untracked } = onHand(food, pantry, today);
    return have + 1e-9 >= need || untracked != null;
  };
  for (const item of recipe.items || []) {
    const food = foodsById[item.foodId];
    if (!food) continue;
    let need = 0;
    try { need = amountOf(item, food).amount; } catch { continue; }
    let ok = has(food, need);
    if (!ok) ok = (item.alternatives || []).some(a => foodsById[a] && has(foodsById[a], need));
    if (!ok && !missing.some(m => m.foodId === food.id)) missing.push({ foodId: food.id, name: food.name });
    if (soon) {
      for (const b of pantry || []) {
        if (b.foodId === food.id && b.state !== 'out' && isoDay(b.expires) && b.expires >= today && b.expires <= soon) expiring.add(food.name);
      }
    }
  }
  return { canMakeNow: (recipe.items || []).length > 0 && missing.length === 0, missing, expiring: [...expiring] };
}

/**
 * Suggestions, best first.
 *   recipes: [{ id, name, tags, servings, prepMin, cookMin, rating, reheatable, freezable, items, nutrition }]
 *   prepared: [{ id, recipeId, name, portionsLeft, perPortion, expires }]
 *   pantry: PantryItem[]    foodsById: { id: food }    remaining: { kcal, protein, ... } (null = no target)
 *   preferences: { dislikes, avoid, highProtein }
 *   filters: { maxMinutes, exclude: [], include: [], readyNow, portable, batchDays, highProtein }
 *     batchDays N keeps only recipes that make N or more servings and keep (reheat or freeze);
 *     highProtein (default: preferences.highProtein) favours a high protein share of the calories.
 *   recent: [{ recipeId, date }]    today: 'YYYY-MM-DD'
 */
export function rank({ recipes = [], prepared = [], pantry = [], foodsById = {}, remaining = {}, preferences = {}, filters = {}, recent = [], today = null, limit = 20 } = {}) {
  const include = wordSet(filters.include);
  const exclude = wordSet([...(preferences.dislikes || []), ...(preferences.avoid || []), ...(filters.exclude || [])]).filter(w => !include.includes(w));
  const maxMin = num(filters.maxMinutes);
  const highProtein = filters.highProtein ?? !!preferences.highProtein;
  const batchDays = num(filters.batchDays) > 1 ? num(filters.batchDays) : null;
  const recipesById = Object.fromEntries(recipes.map(r => [r.id, r]));
  const t = isoDay(today) ? dayNo(today) : null;
  const eatenAgo = id => {
    let best = null;
    for (const e of recent) {
      const d = e.recipeId === id && isoDay(e.date) && t != null ? t - dayNo(e.date) : null;
      if (d != null && d >= 0 && (best == null || d < best)) best = d;
    }
    return best;
  };
  const remK = num(remaining?.kcal), remP = num(remaining?.protein);

  /** The score parts every candidate shares: fit to what is left, protein density. */
  const fit = (per, reasons) => {
    let s = 0;
    const k = num(per?.kcal), p = num(per?.protein);
    if (remK != null && k != null) {
      if (remK <= 0) reasons.push('Your calorie target is already used up');
      else {
        s += 20 * Math.max(0, 1 - Math.abs(remK - k) / remK);
        if (k > remK * 1.15) { s -= 15; reasons.push(`${Math.round(k)} kcal is more than the ${Math.round(remK)} kcal you have left`); }
        else reasons.push(`${Math.round(k)} kcal${p != null ? ` and ${Math.round(p)} g protein` : ''} fits the ${Math.round(remK)} kcal left`);
      }
    }
    if (remP != null && remP > 0 && p != null) s += 15 * Math.min(1, p / remP);
    if (highProtein && k && p != null) {
      const share = (p * 4) / k;
      s += 20 * Math.min(1, Math.max(0, (share - 0.15) / 0.25));
      if (share >= 0.3) reasons.push('High in protein');
    }
    return s;
  };

  const out = [];

  for (const p of prepared) {
    if (!(p.portionsLeft > 0)) continue;
    const recipe = recipesById[p.recipeId] || null;
    const hay = new Set(tokens([p.name, ...(recipe ? recipe.tags || [] : [])].join(' ')));
    if (recipe) for (const w of hayOf(recipe, foodsById)) hay.add(w);
    if (exclude.some(w => mentions(hay, w))) continue;
    if (filters.portable && recipe && !portable(recipe)) continue;
    if (batchDays) continue;   // already cooked: nothing left to batch
    const reasons = [`Ready to eat: ${round(p.portionsLeft, 1)} portion${p.portionsLeft === 1 ? '' : 's'} left`];
    let score = 110 + fit(p.perPortion, reasons);
    const soon = isoDay(p.expires) && t != null ? dayNo(p.expires) - t : null;
    const expiring = soon != null && soon >= 0 && soon <= EXPIRY_DAYS ? [p.name] : [];
    if (expiring.length) { score += 15; reasons.push('Best eaten soon'); }
    if (soon != null && soon < 0) continue;       // past its date: not offered as something to eat
    const ago = recipe ? eatenAgo(recipe.id) : null;
    if (ago != null && ago <= RECENT_DAYS) { score -= ago === 0 ? 15 : 10; reasons.push('You had this recently'); }
    out.push({ kind: 'prepared', id: p.id, name: p.name, perServing: p.perPortion, minutes: 0, canMakeNow: true, missing: [], expiring, score: round(score, 1), reasons });
  }

  for (const r of recipes) {
    if (r.archived) continue;
    const hay = hayOf(r, foodsById);
    if (exclude.some(w => mentions(hay, w))) continue;
    const minutes = (num(r.prepMin) || 0) + (num(r.cookMin) || 0) || null;
    if (maxMin != null && minutes != null && minutes > maxMin) continue;
    if (filters.portable && !portable(r)) continue;
    if (batchDays && !(r.servings >= batchDays && (r.reheatable || r.freezable))) continue;
    const av = availability(r, foodsById, pantry, today);
    if (filters.readyNow && !av.canMakeNow) continue;
    const reasons = [];
    let score = 50;
    if (av.canMakeNow) { score += 30; reasons.push('You have everything for it'); }
    else if (av.missing.length) {
      score -= Math.min(32, av.missing.length * 8);
      reasons.push(`Missing ${av.missing.slice(0, 3).map(m => m.name).join(', ')}${av.missing.length > 3 ? ` and ${av.missing.length - 3} more` : ''}`);
    }
    if (av.expiring.length) { score += Math.min(30, av.expiring.length * 10); reasons.push(`Uses ${av.expiring.slice(0, 3).join(', ')}, which expires soon`); }
    if (minutes != null) reasons.push(`${minutes} minutes`);
    score += fit(r.nutrition?.perServing, reasons);
    if (num(r.rating) != null) { score += (r.rating - 3) * 4; if (r.rating >= 4) reasons.push(`Rated ${r.rating} out of 5`); }
    if (batchDays) reasons.push('Makes enough to keep');
    const ago = eatenAgo(r.id);
    if (ago != null && ago <= RECENT_DAYS) { score -= ago === 0 ? 35 : 25; reasons.push('You had this in the last few days'); }
    out.push({ kind: 'recipe', id: r.id, name: r.name, perServing: r.nutrition?.perServing ?? null, minutes, canMakeNow: av.canMakeNow, missing: av.missing, expiring: av.expiring, score: round(score, 1), reasons });
  }

  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return out.slice(0, limit);
}
