/* Finding saved foods by what someone typed or said. Deterministic, so the same words always
 * find the same foods: this is the search box, the shortlist the AI is shown, and the check
 * that what the AI picked is plausibly what was asked for.
 *
 * A food matches on its name, brand and aliases ("my whey" -> "Whey protein, Aldi Sports").
 * Personal use counts break ties, so the food you log every day comes before its lookalikes. */

const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'with', 'my', 'some', 'had', 'have', 'ive', 'i', 'me', 'just', 'add',
  'log', 'ate', 'eaten', 'drank', 'for', 'to', 'in', 'on', 'at', 'g', 'ml', 'grams', 'gram', 'x', 'one', 'two', 'half',
  'scoop', 'scoops', 'serving', 'servings', 'portion', 'portions', 'of', 'lunch', 'dinner', 'breakfast', 'snack']);

export const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();
const stem = w => (w.length > 4 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
export const tokens = s => fold(s).split(' ').filter(w => w && !STOP.has(w) && !/^\d+$/.test(w)).map(stem);

/** How well `food` matches `query`, 0 to 1. Exact alias or name is 1. */
export function score(food, query) {
  const q = fold(query);
  if (!q) return 0;
  const names = [food.name, ...(food.aliases || [])].map(fold);
  if (names.includes(q)) return 1;
  const qt = tokens(q);
  if (!qt.length) return 0;
  const hay = new Set(tokens([food.name, food.brand, food.category, ...(food.aliases || [])].join(' ')));
  const hayList = [...hay];
  let hit = 0;
  for (const w of qt) {
    if (hay.has(w)) hit += 1;
    else if (w.length >= 3 && hayList.some(h => h.startsWith(w) || (h.length >= 4 && w.startsWith(h)))) hit += 0.7;
  }
  const coverage = hit / qt.length;
  // A short name fully covered beats a long one that mentions the words in passing.
  const tight = Math.min(1, qt.length / Math.max(1, tokens(food.name).length));
  return Math.round((coverage * 0.8 + coverage * tight * 0.2) * 1000) / 1000;
}

/** Foods matching `query`, best first. An empty query lists favourites, then the most used. */
export function search(foods, query, { limit = 30, includeArchived = false } = {}) {
  const pool = includeArchived ? foods : foods.filter(f => !f.archived);
  const used = f => (f.favourite ? 1000 : 0) + (f.useCount || 0);
  if (!fold(query)) return [...pool].sort((a, b) => used(b) - used(a) || a.name.localeCompare(b.name)).slice(0, limit);
  const bc = String(query).replace(/\s/g, '');
  return pool
    .map(f => ({ f, s: /^\d{8,14}$/.test(bc) && f.barcode === bc ? 2 : score(f, query) }))
    .filter(x => x.s >= 0.5)
    .sort((a, b) => b.s - a.s || used(b.f) - used(a.f) || a.f.name.localeCompare(b.f.name))
    .slice(0, limit)
    .map(x => x.f);
}

/**
 * The foods worth showing the AI for a free-text request: whatever any phrase of it matches,
 * plus the favourites, capped. The AI only ever sees this list, never the whole database.
 */
export function shortlist(foods, text, limit = 30) {
  const live = foods.filter(f => !f.archived);
  const words = tokens(text);
  const scored = live.map(f => {
    let best = score(f, text);
    for (let i = 0; i < words.length; i++) {
      best = Math.max(best, score(f, words[i]) * 0.9, i + 1 < words.length ? score(f, words[i] + ' ' + words[i + 1]) : 0);
    }
    return { f, s: best + (f.favourite ? 0.05 : 0) + Math.min(0.1, (f.useCount || 0) / 200) };
  }).filter(x => x.s >= 0.45);
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, limit).map(x => x.f);
}
