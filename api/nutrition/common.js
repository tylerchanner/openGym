/* Shared plumbing for the nutrition operations: the error every refusal is thrown as, argument
 * checks for the trust boundary (everything in `args` came from a client), ids and dates. */
import crypto from 'node:crypto';

/** A refusal the caller can read: routes.js answers it as { error, code }. All are 400 except the
 *  AI daily cap (429); the code is what the app branches on (docs/nutrition/API.md). */
export class NutritionError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'NutritionError';
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}
export const bad = message => new NutritionError(400, 'bad-args', message);
export const notFound = what => new NutritionError(400, 'not-found', `${what} was not found`);
export const conflict = message => new NutritionError(400, 'conflict', message);
export const tooLarge = message => new NutritionError(400, 'too-large', message);

export const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
export function plain(v, name = 'args') {
  if (!isObj(v)) throw bad(`${name} must be an object`);
  return v;
}

const NUL = /\u0000/g;
/** Text, trimmed. `req` makes empty an error; absent gives `def`. */
export function str(v, name, { max = 120, req = false, def = '' } = {}) {
  if (v === undefined || v === null) {
    if (req) throw bad(`${name} is required`);
    return def;
  }
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  const s = v.replace(NUL, '').trim();
  if (req && !s) throw bad(`${name} is required`);
  if (s.length > max) throw bad(`${name} is too long (at most ${max} characters)`);
  return s;
}

/** A finite number within [min, max]; absent or empty gives `def`. Numeric strings are accepted. */
export function numv(v, name, { min = 0, max = 1e9, req = false, def = null, int = false, gt = null } = {}) {
  if (v === undefined || v === null || v === '') {
    if (req) throw bad(`${name} is required`);
    return def;
  }
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim().replace(',', '.')) : NaN;
  if (!Number.isFinite(n)) throw bad(`${name} must be a number`);
  if (n < min) throw bad(`${name} cannot be below ${min}`);
  if (n > max) throw bad(`${name} cannot be above ${max}`);
  if (gt != null && !(n > gt)) throw bad(`${name} must be above ${gt}`);
  if (int && !Number.isInteger(n)) throw bad(`${name} must be a whole number`);
  return n;
}

export function bool(v, name, def = false) {
  if (v === undefined || v === null) return def;
  if (typeof v !== 'boolean') throw bad(`${name} must be true or false`);
  return v;
}

export function oneOf(v, name, list, def = undefined) {
  if (v === undefined || v === null) {
    if (def === undefined) throw bad(`${name} is required`);
    return def;
  }
  if (!list.includes(v)) throw bad(`${name} must be one of ${list.join(', ')}`);
  return v;
}

export function arr(v, name, max = 100) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw bad(`${name} must be a list`);
  if (v.length > max) throw bad(`${name} has too many entries (at most ${max})`);
  return v;
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
export function id(v, name = 'id', { req = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (req) throw bad(`${name} is required`);
    return null;
  }
  if (typeof v !== 'string' || !ID_RE.test(v)) throw bad(`${name} is not a valid id`);
  return v;
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const validDate = s => {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const t = Date.parse(s + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
};
export function date(v, name = 'date', { req = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (req) throw bad(`${name} is required`);
    return null;
  }
  if (!validDate(v)) throw bad(`${name} must be a date like 2026-03-31`);
  return v;
}

export const MEAL_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$/;
export function meal(v, name = 'meal', { req = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (req) throw bad(`${name} is required`);
    return null;
  }
  if (typeof v !== 'string' || !MEAL_RE.test(v)) throw bad(`${name} is not a valid meal`);
  return v;
}

export const newId = prefix => `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;

/** Local calendar date of an epoch-ms time. */
export function localDate(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
/** Every date from..to inclusive, refusing a range longer than `max` days. */
export function dateRange(from, to, max = 366) {
  const n = daysBetween(from, to);
  if (n < 0) throw bad('the end date is before the start date');
  if (n + 1 > max) throw bad(`the range is too long (at most ${max} days)`);
  return Array.from({ length: n + 1 }, (_, i) => addDays(from, i));
}

export const j = v => JSON.stringify(v);
export function unj(text, fallback = null) {
  if (text == null || text === '') return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
}
export const b = v => (v ? 1 : 0);
