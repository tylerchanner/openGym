/* Foods (with their servings and aliases) and the photos they point at. */
import { search } from './core/match.js';
import { NUTRIENTS, cleanPer100 } from './core/nutrients.js';
import { tx } from './db.js';
import { bad, notFound, conflict, tooLarge, plain, str, numv, bool, oneOf, arr, id as idv, newId, unj, j, b } from './common.js';

export const KINDS = ['generic', 'branded', 'supplement', 'drink', 'meal_deal', 'ready_meal'];
export const SOURCES = ['manual', 'label', 'barcode', 'ai', 'estimate'];
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* ---------- photos ---------- */

export const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;
export const MAX_PHOTO_TOTAL = 256 * 1024 * 1024;

/** The image type the bytes really are, from their magic numbers, or null. */
export function sniffImage(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** A data URL as { mime, bytes }, checked: type claimed = type found, at most 1.5 MB decoded. */
export function decodeImage(dataUrl, name = 'image') {
  if (typeof dataUrl !== 'string') throw bad(`${name} must be an image data URL`);
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl.length > 3_000_000 ? '' : dataUrl);
  if (!m) throw dataUrl.length > 3_000_000 ? tooLarge(`${name} is too large (at most 1.5 MB)`) : bad(`${name} must be a JPEG, PNG or WebP image`);
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > MAX_PHOTO_BYTES) throw tooLarge(`${name} is too large (at most 1.5 MB)`);
  const real = sniffImage(bytes);
  if (!real) throw bad(`${name} is not a JPEG, PNG or WebP image`);
  if (real !== m[1]) throw bad(`${name} says it is ${m[1]} but is ${real}`);
  return { mime: real, bytes };
}

export function putPhoto(db, args, now) {
  const kind = oneOf(args.kind, 'kind', ['product', 'label', 'recipe']);
  const { mime, bytes } = decodeImage(args.dataUrl, 'the photo');
  const used = db.prepare('SELECT COALESCE(SUM(length(bytes)), 0) AS n FROM photos').get().n;
  if (used + bytes.length > MAX_PHOTO_TOTAL) throw tooLarge('this profile has reached its photo limit: delete some photos first');
  const pid = newId('p');
  db.prepare('INSERT INTO photos (id, kind, mime, bytes, created_at) VALUES (?, ?, ?, ?, ?)').run(pid, kind, mime, bytes, now);
  return { id: pid };
}
export function deletePhoto(db, args) {
  db.prepare('DELETE FROM photos WHERE id = ?').run(idv(args.id));
  return { ok: true };
}
export const getPhoto = (db, pid) => db.prepare('SELECT mime, bytes FROM photos WHERE id = ?').get(pid) || null;
const photoOrNull = (db, v, name) => {
  const pid = idv(v, name, { req: false });
  if (pid && !db.prepare('SELECT 1 FROM photos WHERE id = ?').get(pid)) throw bad(`${name} does not exist`);
  return pid;
};

/* ---------- loading ---------- */

export function foodFromRow(r, servings = [], aliases = []) {
  return {
    id: r.id, name: r.name, brand: r.brand, retailer: r.retailer, category: r.category, kind: r.kind,
    barcode: r.barcode, basis: r.basis, per100: unj(r.per100, {}),
    servings, aliases, packageSize: r.package_size, price: r.price,
    source: r.source, verified: !!r.verified, favourite: !!r.favourite, archived: !!r.archived,
    notes: r.notes, productPhoto: r.product_photo, labelPhoto: r.label_photo,
    createdAt: r.created_at, updatedAt: r.updated_at, lastUsedAt: r.last_used_at, useCount: r.use_count
  };
}
const servingOf = s => ({ id: s.id, name: s.name, amount: s.amount, variable: !!s.variable });

/** Every food of the profile, archived ones included. Fine for a personal database. */
export function loadFoods(db) {
  const sv = new Map(), al = new Map();
  for (const s of db.prepare('SELECT * FROM servings ORDER BY position, rowid').all()) {
    if (!sv.has(s.food_id)) sv.set(s.food_id, []);
    sv.get(s.food_id).push(servingOf(s));
  }
  for (const a of db.prepare('SELECT food_id, alias FROM aliases ORDER BY alias').all()) {
    if (!al.has(a.food_id)) al.set(a.food_id, []);
    al.get(a.food_id).push(a.alias);
  }
  return db.prepare('SELECT * FROM foods ORDER BY name COLLATE NOCASE, id').all().map(r => foodFromRow(r, sv.get(r.id) || [], al.get(r.id) || []));
}
export const foodsMap = foods => Object.fromEntries(foods.map(f => [f.id, f]));

export function loadFood(db, fid) {
  const r = db.prepare('SELECT * FROM foods WHERE id = ?').get(fid);
  if (!r) return null;
  const servings = db.prepare('SELECT * FROM servings WHERE food_id = ? ORDER BY position, rowid').all(fid).map(servingOf);
  const aliases = db.prepare('SELECT alias FROM aliases WHERE food_id = ? ORDER BY alias').all(fid).map(a => a.alias);
  return foodFromRow(r, servings, aliases);
}
export function mustFood(db, fid) {
  const f = loadFood(db, fid);
  if (!f) throw notFound('That food');
  return f;
}

/* ---------- writing ---------- */

/** Per-100 values from a client: a negative or non-numeric value is refused (core's cleanPer100
 *  alone would quietly read it as "unknown"), then core checks the ranges. */
export function cleanClientPer100(raw, name = 'per100') {
  plain(raw, name);
  for (const k of NUTRIENTS) numv(raw[k], `${name}.${k}`, { max: 1e6 });
  try { return cleanPer100(raw); } catch (e) { if (e instanceof RangeError) throw bad(e.message); throw e; }
}

function cleanServings(list) {
  const seen = new Set();
  return arr(list, 'servings', 20).map((s, i) => {
    plain(s, `servings[${i}]`);
    const sid = idv(s.id, `servings[${i}].id`, { req: false }) || newId('s');
    if (seen.has(sid)) throw bad('two servings have the same id');
    seen.add(sid);
    const variable = bool(s.variable, `servings[${i}].variable`);
    const amount = numv(s.amount, `servings[${i}].amount`, { max: 100000, gt: 0 });
    if (amount == null && !variable) throw bad(`servings[${i}] needs a weight or volume`);
    return { id: sid, name: str(s.name, `servings[${i}].name`, { max: 60, req: true }), amount, variable };
  });
}
function cleanAliases(list) {
  const out = new Set();
  for (const [i, a] of arr(list, 'aliases', 20).entries()) {
    const s = str(a, `aliases[${i}]`, { max: 60 }).toLowerCase();
    if (s) out.add(s);
  }
  return [...out];
}
function cleanBarcode(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).replace(/\s/g, '');
  if (!/^\d{8,14}$/.test(s)) throw bad('a barcode is 8 to 14 digits');
  return s;
}

/** Create (no id) or update (id) a food; absent fields keep their stored value. */
export function saveFood(db, raw, now) {
  const f = plain(raw, 'food');
  const fid = idv(f.id, 'food.id', { req: false });
  const cur = fid ? mustFood(db, fid) : null;
  const pick = (k, parse, fallback) => (has(f, k) ? parse(f[k]) : cur ? cur[k] : fallback);

  const per100 = has(f, 'per100') ? cleanClientPer100(f.per100) : cur ? cur.per100 : cleanPer100({});

  const food = {
    name: pick('name', v => str(v, 'name', { max: 120, req: true }), ''),
    brand: pick('brand', v => str(v, 'brand', { max: 80 }), ''),
    retailer: pick('retailer', v => str(v, 'retailer', { max: 80 }), ''),
    category: pick('category', v => str(v, 'category', { max: 60 }), ''),
    kind: pick('kind', v => oneOf(v, 'kind', KINDS, 'generic'), 'generic'),
    barcode: pick('barcode', cleanBarcode, null),
    basis: pick('basis', v => oneOf(v, 'basis', ['g', 'ml'], 'g'), 'g'),
    packageSize: pick('packageSize', v => numv(v, 'packageSize', { max: 1e6, gt: 0 }), null),
    price: pick('price', v => numv(v, 'price', { max: 1e5 }), null),
    source: pick('source', v => oneOf(v, 'source', SOURCES, 'manual'), 'manual'),
    verified: pick('verified', v => bool(v, 'verified'), false),
    favourite: pick('favourite', v => bool(v, 'favourite'), false),
    archived: pick('archived', v => bool(v, 'archived'), false),
    notes: pick('notes', v => str(v, 'notes', { max: 2000 }), ''),
    productPhoto: has(f, 'productPhoto') ? photoOrNull(db, f.productPhoto, 'productPhoto') : cur ? cur.productPhoto : null,
    labelPhoto: has(f, 'labelPhoto') ? photoOrNull(db, f.labelPhoto, 'labelPhoto') : cur ? cur.labelPhoto : null
  };
  if (!food.name) throw bad('name is required');
  const servings = has(f, 'servings') ? cleanServings(f.servings) : cur ? cur.servings : [];
  const aliases = has(f, 'aliases') ? cleanAliases(f.aliases) : cur ? cur.aliases : [];

  const newFid = cur ? cur.id : newId('f');
  tx(db, () => {
    if (cur) {
      const gone = cur.servings.filter(s => !servings.some(n => n.id === s.id));
      for (const s of gone) {
        const used = db.prepare('SELECT 1 FROM recipe_items WHERE serving_id = ? UNION ALL SELECT 1 FROM plan WHERE serving_id = ? LIMIT 1').get(s.id, s.id);
        if (used) throw conflict(`the serving "${s.name}" is used by a recipe or the meal plan`);
      }
      db.prepare(`UPDATE foods SET name=?, brand=?, retailer=?, category=?, kind=?, barcode=?, basis=?, per100=?, package_size=?, price=?,
        source=?, verified=?, favourite=?, archived=?, notes=?, product_photo=?, label_photo=?, updated_at=? WHERE id=?`)
        .run(food.name, food.brand, food.retailer, food.category, food.kind, food.barcode, food.basis, j(per100), food.packageSize, food.price,
          food.source, b(food.verified), b(food.favourite), b(food.archived), food.notes, food.productPhoto, food.labelPhoto, now, cur.id);
      db.prepare('DELETE FROM servings WHERE food_id = ?').run(cur.id);
      db.prepare('DELETE FROM aliases WHERE food_id = ?').run(cur.id);
    } else {
      db.prepare(`INSERT INTO foods (id, name, brand, retailer, category, kind, barcode, basis, per100, package_size, price, source,
        verified, favourite, archived, notes, product_photo, label_photo, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(newFid, food.name, food.brand, food.retailer, food.category, food.kind, food.barcode, food.basis, j(per100), food.packageSize, food.price,
          food.source, b(food.verified), b(food.favourite), b(food.archived), food.notes, food.productPhoto, food.labelPhoto, now, now);
    }
    const addS = db.prepare('INSERT INTO servings (id, food_id, name, amount, variable, position) VALUES (?,?,?,?,?,?)');
    servings.forEach((s, i) => {
      // A serving id that already belongs to another food would silently steal it.
      const other = db.prepare('SELECT food_id FROM servings WHERE id = ?').get(s.id);
      if (other) throw conflict('a serving id is already in use');
      addS.run(s.id, newFid, s.name, s.amount, b(s.variable), i);
    });
    const addA = db.prepare('INSERT INTO aliases (food_id, alias) VALUES (?, ?)');
    for (const a of aliases) addA.run(newFid, a);
  });
  return loadFood(db, newFid);
}

export function duplicateFood(db, fid, now) {
  const src = mustFood(db, fid);
  return saveFood(db, {
    ...src, id: undefined, name: `${src.name} (copy)`.slice(0, 120), barcode: null, favourite: false, archived: false, verified: false,
    servings: src.servings.map(s => ({ ...s, id: undefined })),
    productPhoto: null, labelPhoto: null
  }, now);
}

export function setFoodFlag(db, fid, column, value, now) {
  mustFood(db, fid);
  db.prepare(`UPDATE foods SET ${column} = ?, updated_at = ? WHERE id = ?`).run(b(value), now, fid);
  return loadFood(db, fid);
}

export function useFood(db, fid, now) {
  db.prepare('UPDATE foods SET use_count = use_count + 1, last_used_at = ? WHERE id = ?').run(now, fid);
}

export function searchFoods(db, args) {
  const q = str(args.q, 'q', { max: 200 });
  const limit = numv(args.limit, 'limit', { min: 1, max: 100, int: true, def: 30 });
  return search(loadFoods(db), q, { limit, includeArchived: bool(args.includeArchived, 'includeArchived') });
}
