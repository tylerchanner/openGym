/* foods.barcode: a saved food first, then Open Food Facts. The lookup sends the barcode and a
 * generic User-Agent, nothing about the person. Answers (found and not found) are kept in memory
 * for a day so a shop's worth of scans does not hammer a volunteer-run service. */
import { fromOpenFoodFacts } from './core/label.js';
import { labelDraft } from './draft.js';
import { loadFoods } from './foods.js';
import { bad } from './common.js';

const OFF_HOST = 'https://world.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_en,brands,quantity,product_quantity,serving_size,serving_quantity,categories_tags,nutriments';
export const USER_AGENT = 'openGym-nutrition/1.0 (self-hosted)';
const TTL_MS = 24 * 3600 * 1000;
const MAX_CACHE = 500;
const TIMEOUT_MS = 5000;

/** NUTRITION_OFF=off turns the outside lookup off (nothing leaves the server). */
export const lookupDisabled = () => /^(off|0|false|no)$/i.test(process.env.NUTRITION_OFF || '');

const cache = new Map();   // code -> { at, value: Draft | null }
export const _clearBarcodeCache = () => cache.clear();

async function lookupExternal(code, fetchImpl, now) {
  const hit = cache.get(code);
  if (hit && now - hit.at < TTL_MS) return { external: hit.value, ...(hit.value ? {} : { error: 'Open Food Facts does not know this barcode.' }) };
  let res;
  try {
    res = await fetchImpl(`${OFF_HOST}/api/v2/product/${code}.json?fields=${FIELDS}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch { return { external: null, error: 'Could not reach Open Food Facts. Check the connection, or enter the food by hand.' }; }
  const remember = value => {
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(code, { at: now, value });
  };
  if (res.status === 404) { remember(null); return { external: null, error: 'Open Food Facts does not know this barcode.' }; }
  if (!res.ok) return { external: null, error: 'Open Food Facts could not answer right now. Try again later.' };
  let data;
  try { data = await res.json(); } catch { return { external: null, error: 'Open Food Facts sent an answer that could not be read.' }; }
  if (!data || data.status === 0 || !data.product) { remember(null); return { external: null, error: 'Open Food Facts does not know this barcode.' }; }
  const p = fromOpenFoodFacts({ ...data.product, code: data.product.code || code });
  if (!p) { remember(null); return { external: null, error: 'Open Food Facts sent an answer that could not be read.' }; }
  const draft = labelDraft({ ...p, servingName: p.serving?.name, source: 'barcode', barcode: p.barcode || code }, p);
  if (draft.missing.length === 8) draft.warnings = [...draft.warnings, 'Open Food Facts has no nutrition values for this product.'];
  remember(draft);
  return { external: draft };
}

/** { local, external, error? }. A network failure is data, not a throw. */
export async function barcodeLookup(db, code, { fetch: fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const digits = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{8,14}$/.test(digits)) throw bad('a barcode is 8 to 14 digits');
  const local = loadFoods(db).filter(f => f.barcode === digits).sort((a, c) => Number(a.archived) - Number(c.archived))[0] || null;
  if (local) return { local, external: null };
  if (lookupDisabled()) return { local: null, external: null, error: 'Online barcode lookup is turned off on this server.' };
  return { local: null, ...(await lookupExternal(digits, fetchImpl, now)) };
}
