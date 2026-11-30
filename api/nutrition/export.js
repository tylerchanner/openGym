/* Getting data out and back in: a JSON export of everything, CSV for the four tables people open
 * in a spreadsheet, a consistent SQLite copy (VACUUM INTO), and backup.import.
 *
 * The JSON is table by table, rows keyed by column name, JSON columns as real JSON. It is the
 * open-format copy of what is in the file, so import can be driven by the schema itself
 * (PRAGMA table_info) instead of a second description of it that could drift. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cleanPer100 } from './core/nutrients.js';
import { recipeNutrition } from './core/recipe.js';
import { LATEST } from './migrations.js';
import { tx, nutritionDir } from './db.js';
import { bad, tooLarge, oneOf, isObj, unj, j } from './common.js';
import { sniffImage, MAX_PHOTO_BYTES, MAX_PHOTO_TOTAL, loadFoods, foodsMap } from './foods.js';
import { loadRecipes } from './recipes.js';
import { loadPantry } from './pantry.js';
import { entryFrom } from './diary.js';
import { setSettings, SETTING_KEYS } from './settings.js';

/** Parents before children: import inserts in this order, replace deletes in the reverse. */
export const TABLES = ['photos', 'foods', 'servings', 'aliases', 'recipes', 'recipe_items', 'prepared', 'diary', 'templates', 'pantry', 'stock_events', 'plan', 'shopping_lists', 'shopping_items', 'settings'];
const JSON_COLS = {
  foods: ['per100'], recipes: ['tags'], recipe_items: ['alternatives'], prepared: ['per_portion'],
  diary: ['per100', 'unit_totals', 'totals'], templates: ['items'], settings: ['value']
};
const PHOTO_REFS = { foods: ['product_photo', 'label_photo'], recipes: ['photo'] };
const PARTS = {
  all: TABLES, diary: ['diary'], foods: ['foods', 'servings', 'aliases'], recipes: ['recipes', 'recipe_items'], pantry: ['pantry', 'prepared']
};
const MAX_ROWS = 200000;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const columnsOf = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map(c => ({ name: c.name, type: c.type, notnull: !!c.notnull, dflt: c.dflt_value, pk: c.pk }));

/* ---------- JSON ---------- */

export function exportJson(db, { what = 'all', photos = false, now = Date.now() } = {}) {
  const tables = {};
  const counts = {};
  const photoCount = db.prepare('SELECT COUNT(*) AS n FROM photos').get().n;
  for (const t of PARTS[what]) {
    if (t === 'photos' && !photos) continue;
    const jsonCols = new Set(JSON_COLS[t] || []);
    const drop = !photos ? PHOTO_REFS[t] || [] : [];
    const rows = db.prepare(`SELECT * FROM ${t}`).all().map(r => {
      const o = {};
      for (const [k, v] of Object.entries(r)) {
        if (drop.includes(k)) o[k] = null;
        else if (jsonCols.has(k)) o[k] = unj(v, null);
        else if (Buffer.isBuffer(v) || v instanceof Uint8Array) o[k] = Buffer.from(v).toString('base64');
        else o[k] = v;
      }
      return o;
    });
    tables[t] = rows;
    counts[t] = rows.length;
  }
  return {
    app: 'openGym-nutrition', version: 1, schema: LATEST, exportedAt: now, partial: what !== 'all',
    photosIncluded: !!photos, photosExcluded: photos ? 0 : photoCount, counts, tables
  };
}

/* ---------- CSV ---------- */

/** One RFC 4180 cell. A text cell that a spreadsheet would run as a formula gets a leading ' . */
export function csvCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? '1' : '0';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (header, rows) => [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const NUT = ['kcal', 'protein', 'carbs', 'fat', 'satFat', 'fibre', 'sugars', 'salt'];

export function exportCsv(db, what) {
  if (what === 'diary') {
    const rows = db.prepare('SELECT * FROM diary ORDER BY date, created_at, rowid').all().map(entryFrom);
    return toCsv(['date', 'meal', 'name', 'brand', 'quantity', 'unit', 'amount', ...NUT, 'estimated', 'source'],
      rows.map(e => [e.date, e.meal, e.name, e.brand, e.quantity, e.unit, e.amount, ...NUT.map(k => e.totals[k]), e.estimated, e.source]));
  }
  const foods = loadFoods(db);
  if (what === 'foods') {
    return toCsv(['name', 'brand', 'retailer', 'category', 'kind', 'barcode', 'basis', ...NUT.map(k => `${k}_per_100`), 'package_size', 'price', 'source', 'verified', 'favourite', 'archived', 'aliases', 'servings', 'notes'],
      foods.map(f => [f.name, f.brand, f.retailer, f.category, f.kind, f.barcode, f.basis, ...NUT.map(k => f.per100[k]), f.packageSize, f.price, f.source, f.verified, f.favourite, f.archived,
        f.aliases.join('; '), f.servings.map(s => `${s.name}=${s.amount ?? 'varies'}`).join('; '), f.notes]));
  }
  if (what === 'recipes') {
    const byId = foodsMap(foods);
    return toCsv(['name', 'description', 'servings', 'prep_min', 'cook_min', 'difficulty', 'tags', 'rating', ...NUT.map(k => `${k}_per_serving`), 'ingredients', 'instructions', 'notes', 'archived'],
      loadRecipes(db).map(r => {
        const n = recipeNutrition(r, byId);
        return [r.name, r.description, r.servings, r.prepMin, r.cookMin, r.difficulty, r.tags.join('; '), r.rating, ...NUT.map(k => n.perServing[k]),
          r.items.map(i => `${i.quantity} ${i.unit} ${byId[i.foodId]?.name ?? '?'}`).join('; '), r.instructions, r.notes, r.archived];
      }));
  }
  if (what === 'pantry') {
    return toCsv(['food', 'brand', 'location', 'quantity', 'unit', 'state', 'purchased', 'expires', 'opened', 'min_level', 'notes'],
      loadPantry(db, foodsMap(foods)).map(p => [p.food?.name, p.food?.brand, p.location, p.quantity, p.unit, p.state, p.purchased, p.expires, p.opened, p.minLevel, p.notes]));
  }
  throw bad('CSV is available for diary, foods, recipes and pantry');
}

/* ---------- SQLite copy ---------- */

/** A consistent copy of the profile's file (safe while it is in use). The caller deletes it. */
export function vacuumCopy(db, dir = nutritionDir()) {
  const file = path.join(dir, `.backup-${crypto.randomBytes(6).toString('hex')}.tmp`);
  try { db.prepare('VACUUM INTO ?').run(file); }
  catch (e) { try { fs.unlinkSync(file); } catch { /* never created */ } throw e; }
  try { fs.chmodSync(file, 0o600); } catch { /* a host filesystem that refuses chmod */ }
  return file;
}

/* ---------- import ---------- */

const defaultOf = dflt => {
  if (dflt == null) return null;
  const s = String(dflt);
  if (/^'.*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'");
  return Number.isFinite(Number(s)) ? Number(s) : null;
};

function checkRow(table, cols, row, i) {
  const where = `${table} row ${i + 1}`;
  if (!isObj(row)) throw bad(`${where} is not an object`);
  const out = {};
  const jsonCols = JSON_COLS[table] || [];
  for (const c of cols) {
    let v = Object.prototype.hasOwnProperty.call(row, c.name) ? row[c.name] : undefined;
    if (v === undefined) {
      if (c.dflt != null) { v = defaultOf(c.dflt); if (jsonCols.includes(c.name)) v = unj(v, null); }
      else if (c.notnull && !(c.type === 'INTEGER' && c.pk)) throw bad(`${where} is missing ${c.name}`);
      else v = null;
    }
    if (v === null) {
      if (c.notnull && !(c.type === 'INTEGER' && c.pk)) throw bad(`${where}: ${c.name} cannot be empty`);
      out[c.name] = null;
      continue;
    }
    if (jsonCols.includes(c.name)) {
      if (typeof v !== 'object' && table !== 'settings') throw bad(`${where}: ${c.name} must be an object or list`);
      if (JSON.stringify(v).length > 200000) throw bad(`${where}: ${c.name} is too large`);
      out[c.name] = j(v);
    } else if (c.type === 'BLOB') {
      if (typeof v !== 'string') throw bad(`${where}: ${c.name} must be base64 text`);
      const buf = Buffer.from(v, 'base64');
      if (buf.length > MAX_PHOTO_BYTES || !sniffImage(buf)) throw bad(`${where}: the photo is not a JPEG, PNG or WebP image under 1.5 MB`);
      out[c.name] = buf;
    } else if (c.type === 'INTEGER') {
      if (!Number.isInteger(v)) throw bad(`${where}: ${c.name} must be a whole number`);
      out[c.name] = v;
    } else if (c.type === 'REAL') {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`${where}: ${c.name} must be a number`);
      out[c.name] = v;
    } else {
      if (typeof v !== 'string' || v.length > 100000) throw bad(`${where}: ${c.name} must be text`);
      out[c.name] = v.replace(/\u0000/g, '');
    }
  }
  for (const c of cols) if (c.pk && (c.name === 'id' || c.name.endsWith('_id')) && c.type === 'TEXT' && !ID_RE.test(out[c.name] ?? '')) throw bad(`${where}: ${c.name} is not a valid id`);
  if (table === 'foods') { try { cleanPer100(unj(out.per100, {})); } catch (e) { if (e instanceof RangeError) throw bad(`${where}: ${e.message}`); throw e; } }
  return out;
}

/** Validate everything, then write it in one transaction. merge upserts by id; replace empties the
 *  profile first. A backup that is wrong anywhere changes nothing. */
export function importBackup(db, args, limit = MAX_PHOTO_TOTAL) {
  const mode = oneOf(args.mode, 'mode', ['merge', 'replace']);
  const data = args.data;
  if (!isObj(data) || data.app !== 'openGym-nutrition') throw bad('this is not an openGym nutrition backup');
  if (data.version !== 1) throw bad(`this backup is version ${String(data.version).slice(0, 20)}, which this server cannot read`);
  if (data.schema !== LATEST) throw bad('this backup was made by a different version of the app. Update the server, or export again from the same version');
  if (data.partial) throw bad('this export holds only part of the data (made with what=diary, foods, recipes or pantry). Only a full export can be imported');
  if (!isObj(data.tables)) throw bad('the backup has no tables');
  for (const k of Object.keys(data.tables)) if (!TABLES.includes(k)) throw bad(`the backup has an unknown table: ${k.slice(0, 40)}`);

  const plan = [];
  let total = 0;
  for (const t of TABLES) {
    const rows = data.tables[t];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw bad(`${t} must be a list`);
    total += rows.length;
    if (total > MAX_ROWS) throw bad('the backup has too many rows');
    const cols = columnsOf(db, t);
    plan.push({ t, cols, rows: rows.map((r, i) => checkRow(t, cols, r, i)) });
  }
  const settingsRows = plan.find(p => p.t === 'settings');
  const settingsPatch = {};
  if (settingsRows) {
    for (const r of settingsRows.rows) {
      if (!SETTING_KEYS.includes(r.key)) throw bad(`unknown setting ${String(r.key).slice(0, 40)}`);
      settingsPatch[r.key] = unj(r.value, null);
    }
  }
  const counts = Object.fromEntries(plan.map(p => [p.t, p.rows.length]));
  const photoPresent = data.tables.photos !== undefined;
  if (!photoPresent && mode === 'replace') {
    // A backup without photos must not cut the photos the profile has: keep them, and keep the references to them.
    for (const p of plan) for (const c of PHOTO_REFS[p.t] || []) for (const r of p.rows) delete r[c];
  }

  // putPhoto caps what a profile may hold; an import must not be a way round it.
  const incoming = new Map((plan.find(p => p.t === 'photos')?.rows || []).map(r => [r.id, r.bytes.length]));
  if (photoPresent) {
    let after = [...incoming.values()].reduce((a, n) => a + n, 0);
    if (mode === 'merge') for (const r of db.prepare('SELECT id, length(bytes) AS n FROM photos').all()) if (!incoming.has(r.id)) after += r.n;
    if (after > limit) throw tooLarge('this backup would take the profile over its photo limit. Export without photos, or delete some photos first');
  }

  try {
    tx(db, () => {
      db.exec('PRAGMA defer_foreign_keys = ON');
      if (mode === 'replace') {
        for (const t of [...TABLES].reverse()) {
          if (t === 'photos' && !photoPresent) continue;
          if (t === 'settings') continue;
          db.exec(`DELETE FROM ${t}`);
        }
        db.exec('DELETE FROM settings');
      }
      for (const { t, cols, rows } of plan) {
        if (t === 'settings') continue;
        for (const r of rows) {
          const names = cols.map(c => c.name).filter(n => n in r);
          const pk = cols.filter(c => c.pk).sort((a, b) => a.pk - b.pk).map(c => c.name);
          const rest = names.filter(n => !pk.includes(n));
          const sql = `INSERT INTO ${t} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')}) ON CONFLICT(${pk.join(', ')}) DO ${rest.length ? `UPDATE SET ${rest.map(n => `${n} = excluded.${n}`).join(', ')}` : 'NOTHING'}`;
          db.prepare(sql).run(...names.map(n => r[n]));
        }
      }
      if (settingsRows) setSettings(db, settingsPatch);
    });
  } catch (e) {
    if (e?.code === 'ERR_SQLITE_ERROR') throw bad('the backup does not fit together (a row points at something that is not in it, or breaks a rule): nothing was imported');
    throw e;
  }
  return { counts };
}
