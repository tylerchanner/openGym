/* One SQLite file per profile: DATA_DIR/nutrition/<uid>.sqlite (docs/nutrition/ARCHITECTURE.md,
 * decision 1). A request only ever opens its own profile's file, so one profile cannot reach
 * another's rows whatever a query does. */
import fs from 'node:fs';
import path from 'node:path';
import { migrate } from './migrations.js';

// node:sqlite warns "ExperimentalWarning" on some Node versions (22.x). The warning is noise in a
// server log, so it is swallowed for this one import; every other warning still goes through.
// A Node without node:sqlite at all (before 22.5) leaves nutrition unavailable instead of
// crashing the whole server at import time.
let DatabaseSync = null;
export let sqliteError = null;
{
  const emit = process.emitWarning;
  process.emitWarning = function (w, ...rest) {
    const type = typeof rest[0] === 'string' ? rest[0] : rest[0]?.type;
    if (type === 'ExperimentalWarning' && /sqlite/i.test(String(w?.message ?? w))) return;
    return emit.call(process, w, ...rest);
  };
  try { ({ DatabaseSync } = await import('node:sqlite')); }
  catch (e) { sqliteError = e; }
  finally { process.emitWarning = emit; }
}
export const sqliteAvailable = () => !!DatabaseSync;
/** The class itself, for the backup CLI and tests that open a file directly. */
export const sqliteClass = () => DatabaseSync;

// Strict: this string becomes part of a path, so nothing that could climb out of the folder.
export const UID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const validUid = uid => typeof uid === 'string' && UID_RE.test(uid);

export const dataDir = () => process.env.DATA_DIR || '/data';
export const nutritionDir = () => path.join(dataDir(), 'nutrition');
export function profileFile(uid) {
  if (!validUid(uid)) throw new Error('bad profile id');
  return path.join(nutritionDir(), `${uid}.sqlite`);
}

const MAX_OPEN = 8;
const open = new Map();   // uid -> DatabaseSync, least recently used first

function tryChmod(p, mode) { try { fs.chmodSync(p, mode); } catch { /* a host filesystem that refuses chmod */ } }

export function configure(db) {
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

/** The profile's database, opened (and migrated) on first use. */
export function openProfile(uid) {
  if (!DatabaseSync) throw Object.assign(new Error('this Node has no node:sqlite'), { code: 'sqlite-missing' });
  const hit = open.get(uid);
  if (hit) { open.delete(uid); open.set(uid, hit); return hit; }
  const file = profileFile(uid);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  tryChmod(path.dirname(file), 0o700);
  const db = configure(new DatabaseSync(file));
  try { migrate(db); } catch (e) { try { db.close(); } catch { /* already closed */ } throw e; }
  for (const f of [file, file + '-wal', file + '-shm']) if (fs.existsSync(f)) tryChmod(f, 0o600);
  open.set(uid, db);
  while (open.size > MAX_OPEN) {
    const [oldUid, oldDb] = open.entries().next().value;
    open.delete(oldUid);
    try { oldDb.close(); } catch { /* already closed */ }
  }
  return db;
}

export function closeProfile(uid) {
  const db = open.get(uid);
  open.delete(uid);
  if (db) try { db.close(); } catch { /* already closed */ }
}
export function closeAll() { for (const uid of [...open.keys()]) closeProfile(uid); }

/** Close and delete a profile's file with its -wal and -shm (account deletion). */
export function removeProfileFiles(uid) {
  if (!validUid(uid)) return;
  closeProfile(uid);
  const file = profileFile(uid);
  for (const f of [file, file + '-wal', file + '-shm']) { try { fs.unlinkSync(f); } catch { /* not there */ } }
}

// Nested calls become savepoints, so an op can call another op's writer inside its own transaction.
const depth = new WeakMap();
/** fn() inside one transaction; its result is returned, any throw rolls everything back. */
export function tx(db, fn) {
  const d = depth.get(db) || 0;
  const sp = `sp${d}`;
  db.exec(d === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
  depth.set(db, d + 1);
  try {
    const out = fn();
    depth.set(db, d);
    db.exec(d === 0 ? 'COMMIT' : `RELEASE ${sp}`);
    return out;
  } catch (e) {
    depth.set(db, d);
    try { db.exec(d === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`); } catch { /* the connection is already rolled back */ }
    throw e;
  }
}
