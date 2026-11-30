/* The per-profile SQLite file: opening, migrating, the handle cache, transactions. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { harness } from './nutrition-helpers.mjs';

const h = await harness();
after(() => h.cleanup());
const { dbm } = h;
const { migrate, versionOf, LATEST, MIGRATIONS } = await import('../nutrition/migrations.js');
const Sqlite = dbm.sqliteClass();
const tables = db => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);

test('migration 1 builds the whole schema in an empty file, and running again changes nothing', () => {
  const db = new Sqlite(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  assert.equal(versionOf(db), 0);
  assert.equal(migrate(db), LATEST);
  const names = tables(db);
  for (const t of ['foods', 'servings', 'aliases', 'recipes', 'recipe_items', 'diary', 'templates', 'pantry', 'prepared', 'stock_events', 'plan', 'shopping_lists', 'shopping_items', 'settings', 'ai_log', 'photos']) {
    assert.ok(names.includes(t), `table ${t}`);
  }
  const before = JSON.stringify(db.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all());
  assert.equal(migrate(db), LATEST);
  assert.equal(JSON.stringify(db.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all()), before, 're-running is a no-op');

  const fks = t => db.prepare(`PRAGMA foreign_key_list(${t})`).all().map(f => `${f.from}->${f.table} ${f.on_delete}`);
  assert.ok(fks('servings').includes('food_id->foods CASCADE'));
  assert.ok(fks('recipe_items').includes('food_id->foods RESTRICT'));
  assert.ok(fks('diary').includes('food_id->foods SET NULL'));
  const idx = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map(r => r.name);
  for (const i of ['diary_date', 'diary_group', 'plan_date', 'foods_barcode', 'foods_name', 'pantry_food', 'stock_events_diary_pantry', 'stock_events_diary_prepared']) assert.ok(idx.includes(i), i);
  assert.throws(() => db.prepare("INSERT INTO foods (id, name, basis, created_at, updated_at) VALUES ('x', 'a', 'oz', 1, 1)").run(), /CHECK|constraint/i, 'enums are checked by the database too');
  db.close();
});

test('a v0 file on disk (empty, as an older or aborted start leaves it) migrates to the latest when opened', () => {
  const file = dbm.profileFile('legacy');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new Sqlite(file);
  raw.exec('CREATE TABLE unrelated (x)');
  assert.equal(versionOf(raw), 0);
  raw.close();
  const db = dbm.openProfile('legacy');
  assert.equal(versionOf(db), LATEST);
  assert.ok(tables(db).includes('foods') && tables(db).includes('unrelated'), 'what was there is left alone');
  dbm.closeProfile('legacy');
  assert.equal(versionOf(dbm.openProfile('legacy')), LATEST, 'a second open leaves it at the latest');
});

test('a file from a newer build is refused, not downgraded', () => {
  const db = new Sqlite(':memory:');
  migrate(db);
  db.exec(`PRAGMA user_version = ${LATEST + 5}`);
  assert.throws(() => migrate(db), /newer than this server understands/);
  db.close();
  assert.equal(MIGRATIONS.every((m, i) => m.version === i + 1), true, 'migrations are numbered 1..n in order');
});

test('a failing migration step is rolled back whole and leaves the file at the version before it', () => {
  const db = new Sqlite(':memory:');
  migrate(db);
  MIGRATIONS.push({ version: LATEST + 1, sql: 'CREATE TABLE half_done (x); THIS IS NOT SQL;' });
  try {
    assert.throws(() => migrate(db));
    assert.equal(versionOf(db), LATEST);
    assert.equal(tables(db).includes('half_done'), false, 'the step that failed left nothing behind');
  } finally { MIGRATIONS.pop(); }
  assert.equal(migrate(db), LATEST);
  db.close();
});

test('the pragmas are set, and the profile folder and file are private where the OS supports it', () => {
  const db = dbm.openProfile('pragmas');
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  assert.equal(db.prepare('PRAGMA synchronous').get().synchronous, 1);
  assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout, 5000);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.dirname(dbm.profileFile('pragmas'))).mode & 0o777, 0o700);
    assert.equal(fs.statSync(dbm.profileFile('pragmas')).mode & 0o777, 0o600);
  }
});

test('a profile id that could leave the folder is refused before any path is built', () => {
  for (const bad of ['../x', 'a/b', 'a\\b', '', ' ', 'x'.repeat(65), 'a.b', '..', null, undefined, 5]) {
    assert.throws(() => dbm.profileFile(bad), /bad profile id/, String(bad));
    assert.throws(() => dbm.openProfile(bad), /bad profile id/);
  }
  assert.equal(dbm.validUid('Abc_123-x'), true);
});

test('the handle cache is small: the least recently used file is closed, and reopened on demand', () => {
  const first = dbm.openProfile('lru0');
  for (let i = 1; i <= 9; i++) dbm.openProfile(`lru${i}`);
  assert.throws(() => first.prepare('SELECT 1'), /not open|closed/i, 'evicted handles are closed');
  const again = dbm.openProfile('lru0');
  assert.equal(again.prepare('SELECT 1 AS x').get().x, 1);
  assert.notEqual(again, first);
  const hot = dbm.openProfile('lru5');
  assert.equal(dbm.openProfile('lru5'), hot, 'a hit returns the same handle');
});

test('tx: commits, rolls back on a throw, and nests as savepoints', () => {
  const db = dbm.openProfile('tx');
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM foods').get().n;
  const add = id => db.prepare("INSERT INTO foods (id, name, created_at, updated_at) VALUES (?, 'f', 1, 1)").run(id);
  assert.equal(dbm.tx(db, () => { add('a'); return 7; }), 7);
  assert.equal(count(), 1);
  assert.throws(() => dbm.tx(db, () => { add('b'); throw new Error('boom'); }), /boom/);
  assert.equal(count(), 1);
  dbm.tx(db, () => {
    add('c');
    assert.throws(() => dbm.tx(db, () => { add('d'); throw new Error('inner'); }), /inner/);
  });
  assert.deepEqual(db.prepare('SELECT id FROM foods ORDER BY id').all().map(r => r.id), ['a', 'c'], 'the inner failure undid only the inner work');
  assert.equal(db.isTransaction, false);
});

test('removeProfileFiles deletes the file and its -wal and -shm', () => {
  const db = dbm.openProfile('gone');
  db.exec("INSERT INTO settings (key, value) VALUES ('a', '1')");
  const file = dbm.profileFile('gone');
  assert.ok(fs.existsSync(file));
  dbm.removeProfileFiles('gone');
  for (const f of [file, file + '-wal', file + '-shm']) assert.equal(fs.existsSync(f), false, f);
  dbm.removeProfileFiles('../../etc/passwd');   // refused silently, touches nothing
});
