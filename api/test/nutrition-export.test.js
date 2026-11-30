/* Export, CSV, the SQLite copy and backup.import (merge and replace). */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { harness, dataUrl, PNG, FOODS } from './nutrition-helpers.mjs';

const h = await harness();
after(() => h.cleanup());
const { call, fail, dbm } = h;
const { csvCell, toCsv, exportCsv, exportJson, importBackup, vacuumCopy } = await import('../nutrition/export.js');
const { LATEST } = await import('../nutrition/migrations.js');

/** A profile with something in every table. */
async function populate(uid) {
  const photo = await call(uid, 'photos.put', { dataUrl: dataUrl(PNG), kind: 'product' });
  const chicken = await call(uid, 'foods.save', { food: { ...FOODS.chicken, productPhoto: photo.id, barcode: '5000000000017' } });
  const whey = await call(uid, 'foods.save', { food: { ...FOODS.whey, favourite: true } });
  const r = await call(uid, 'recipes.save', { recipe: { name: 'Chicken, "special"', servings: 2, tags: ['quick'], items: [{ foodId: chicken.id, quantity: 400, unit: 'g' }] } });
  await call(uid, 'settings.set', { patch: { targets: { rest: { kcal: 2100 } }, currency: 'EUR', stock: { mode: 'auto' } } });
  const item = await call(uid, 'pantry.save', { item: { foodId: chicken.id, quantity: 1000, unit: 'g', expires: '2026-03-20' } });
  const made = await call(uid, 'recipes.prepare', { id: r.id });
  const d1 = await call(uid, 'diary.add', { date: '2026-03-09', meal: 'lunch', items: [{ foodId: chicken.id, quantity: 150, unit: 'g' }, { foodId: whey.id, quantity: 1, unit: 'serving' }] });
  await call(uid, 'diary.add', { date: '2026-03-10', meal: 'dinner', items: [{ preparedId: made.prepared.id, portions: 1 }, { quick: { name: 'Soup', kcal: 120 } }] });
  await call(uid, 'templates.save', { template: { name: 'Shake', items: [{ foodId: whey.id, quantity: 1, unit: 'serving' }] } });
  await call(uid, 'plan.save', { entry: { date: '2026-03-12', meal: 'dinner', recipeId: r.id, quantity: 2 } });
  const list = await call(uid, 'shopping.generate', { from: '2026-03-12', to: '2026-03-12', name: 'Trip' });
  return { photo, chicken, whey, r, item, made, d1, list };
}
const snapshot = async uid => ({
  foods: (await call(uid, 'foods.search', { q: '', limit: 100 })).map(f => ({ ...f, productPhoto: null })).sort((a, b) => a.id.localeCompare(b.id)),
  days: await call(uid, 'diary.range', { from: '2026-03-08', to: '2026-03-12' }),
  settings: await call(uid, 'settings.get', {}),
  pantry: (await call(uid, 'pantry.list', {})).items,
  plan: (await call(uid, 'plan.range', { from: '2026-03-12', to: '2026-03-12' })).entries,
  recipes: await call(uid, 'recipes.list', {}),
  lists: await call(uid, 'shopping.lists', {}),
  templates: await call(uid, 'templates.list', {})
});
const viaJson = o => JSON.parse(JSON.stringify(o));

test('export is everything, photos left out by default and counted', async () => {
  await populate('a');
  const out = await call('a', 'backup.export', {});
  assert.equal(out.app, 'openGym-nutrition'); assert.equal(out.version, 1); assert.equal(out.schema, LATEST);
  assert.equal(out.photosIncluded, false); assert.equal(out.photosExcluded, 1);
  assert.equal(out.tables.photos, undefined);
  assert.equal(out.tables.foods.length, 2); assert.equal(out.tables.diary.length, 4);
  assert.ok(out.tables.foods.every(f => f.product_photo === null), 'no dangling photo references');
  assert.equal(typeof out.tables.foods[0].per100, 'object', 'JSON columns are real JSON in the export');
  assert.equal(out.counts.diary, 4);
  const withPhotos = await call('a', 'backup.export', { photos: true });
  assert.equal(withPhotos.tables.photos.length, 1); assert.equal(typeof withPhotos.tables.photos[0].bytes, 'string');
});

test('round trip: export, then import with replace into an empty profile gives the same data', async () => {
  const src = await populate('rt1');
  const exp = viaJson(await call('rt1', 'backup.export', {}));
  const res = await call('rt2', 'backup.import', { data: exp, mode: 'replace' });
  assert.equal(res.counts.foods, 2); assert.equal(res.counts.diary, 4);
  assert.deepEqual(await snapshot('rt2'), await snapshot('rt1'));
  const day = await call('rt2', 'diary.day', { date: '2026-03-09' });
  assert.equal(day.entries.length, 2); assert.equal(day.totals.kcal, 159 + 114);
  // The stock events came along: deleting the prepared portion's entry still puts the portion back.
  const dinner = await call('rt2', 'diary.day', { date: '2026-03-10' });
  assert.equal((await call('rt2', 'pantry.list', {})).prepared[0].portionsLeft, 1);
  await call('rt2', 'diary.delete', { id: dinner.entries.find(e => e.preparedId).id });
  assert.equal((await call('rt2', 'pantry.list', {})).prepared[0].portionsLeft, 2);
  assert.ok(src.chicken.id);
  // With photos the reference and the bytes both arrive.
  const full = viaJson(await call('rt1', 'backup.export', { photos: true }));
  await call('rt3', 'backup.import', { data: full, mode: 'replace' });
  const f = await call('rt3', 'foods.get', { id: src.chicken.id });
  assert.equal(f.productPhoto, src.photo.id);
});

test('replace empties the profile first; merge upserts by id and keeps what the backup does not mention', async () => {
  const src = await populate('m1');
  const exp = viaJson(await call('m1', 'backup.export', {}));

  const other = await call('m2', 'foods.save', { food: { name: 'Only on this profile', per100: { kcal: 10 } } });
  await call('m2', 'foods.save', { food: { ...FOODS.chicken, name: 'Chicken, renamed here' } });
  const mine = await call('m2', 'foods.save', { food: { id: src.chicken.id, name: 'Old name' } }).catch(() => null);
  assert.equal(mine, null, 'a food id from another profile is not-found on save, as it should be');

  const merged = await call('m2', 'backup.import', { data: exp, mode: 'merge' });
  assert.equal(merged.counts.foods, 2);
  const names = (await call('m2', 'foods.search', { q: '', limit: 100 })).map(f => f.name).sort();
  assert.deepEqual(names, ['Chicken breast', 'Chicken, renamed here', 'Only on this profile', 'Whey protein'].sort());
  // Merging the same backup again changes nothing.
  const before = await snapshot('m2');
  await call('m2', 'backup.import', { data: exp, mode: 'merge' });
  assert.deepEqual(await snapshot('m2'), before);
  // And an edit on the profile is overwritten by the backup's version of that same row.
  await call('m2', 'foods.save', { food: { id: src.chicken.id, name: 'Edited after the backup' } });
  await call('m2', 'backup.import', { data: exp, mode: 'merge' });
  assert.equal((await call('m2', 'foods.get', { id: src.chicken.id })).name, 'Chicken breast');

  await call('m2', 'backup.import', { data: exp, mode: 'replace' });
  assert.equal((await fail('m2', 'foods.get', { id: other.id })).code, 'not-found');
  assert.equal((await call('m2', 'foods.search', { q: '', limit: 100 })).length, 2);
});

test('import validates everything first and refuses what it cannot read: nothing changes', async () => {
  await populate('v1');
  const good = viaJson(await call('v1', 'backup.export', {}));
  await call('v2', 'foods.save', { food: { name: 'Precious', per100: { kcal: 1 } } });
  const keep = await snapshot('v2');
  const refuse = async (mutate, mode, pattern) => {
    const data = viaJson(good); mutate(data);
    const e = await fail('v2', 'backup.import', { data, mode });
    assert.equal(e.code, 'bad-args'); if (pattern) assert.match(e.message, pattern);
    assert.deepEqual(await snapshot('v2'), keep, e.message);
  };
  await refuse(d => { d.version = 2; }, 'replace', /version/);
  await refuse(d => { d.schema = LATEST + 1; }, 'replace', /different version/);
  await refuse(d => { d.app = 'something else'; }, 'replace', /not an openGym/);
  await refuse(d => { d.partial = true; }, 'replace', /only part/);
  await refuse(d => { d.tables.users = []; }, 'replace', /unknown table/);
  await refuse(d => { d.tables.foods[0].name = 42; }, 'replace', /must be text/);
  await refuse(d => { d.tables.foods[0].basis = 'oz'; }, 'replace');
  await refuse(d => { d.tables.foods[0].id = '../x'; }, 'replace', /not a valid id/);
  await refuse(d => { delete d.tables.foods[0].name; }, 'merge', /missing name/);
  await refuse(d => { d.tables.foods[0].per100.protein = 900; }, 'replace', /protein per 100/);
  await refuse(d => { d.tables.diary[0].quantity = 'lots'; }, 'replace', /must be a number/);
  await refuse(d => { d.tables.diary[0].food_id = 'not-in-backup'; }, 'replace', /does not fit together/);
  await refuse(d => { d.tables.settings.push({ key: 'evil', value: 1 }); }, 'replace', /unknown setting/);
  await refuse(d => { d.tables.settings.find(s => s.key === 'stock').value = { mode: 'sometimes' }; }, 'replace');
  await refuse(d => { d.tables.foods = 'nope'; }, 'replace', /must be a list/);
  await refuse(() => {}, 'sideways', /mode must be one of/);
  assert.equal((await fail('v2', 'backup.import', { data: 'text', mode: 'merge' })).code, 'bad-args');
  const bad = viaJson(await call('v1', 'backup.export', { photos: true }));
  bad.tables.photos[0].bytes = Buffer.from('<script>alert(1)</script>').toString('base64');
  assert.match((await fail('v2', 'backup.import', { data: bad, mode: 'replace' })).message, /not a JPEG, PNG or WebP/);
  assert.deepEqual(await snapshot('v2'), keep);
});

test('CSV: RFC 4180 quoting, and cells a spreadsheet would run as formulas are defused', async () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('two\nlines'), '"two\nlines"');
  assert.equal(csvCell(null), ''); assert.equal(csvCell(undefined), ''); assert.equal(csvCell(12.5), '12.5'); assert.equal(csvCell(true), '1');
  for (const evil of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=cmd', '\r=cmd']) assert.ok(csvCell(evil).replace(/^"/, '').startsWith("'"), JSON.stringify(evil));
  assert.equal(csvCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
  assert.equal(csvCell("it's fine"), "it's fine");
  assert.equal(toCsv(['a', 'b'], [[1, 'x,y']]), 'a,b\r\n1,"x,y"\r\n');

  await call('csv', 'foods.save', { food: { name: '=cmd|\' /C calc\'!A0', brand: 'Acme, Inc', per100: { kcal: 100 }, notes: 'line1\nline2', aliases: ['@home'] } });
  const foods = exportCsv(dbm.openProfile('csv'), 'foods');
  const lines = foods.split('\r\n');
  assert.match(lines[0], /^name,brand,retailer,category,kind,barcode,basis,kcal_per_100,/);
  assert.ok(lines[1].startsWith(`'=cmd|' /C calc'!A0,"Acme, Inc"`), lines[1]);
  assert.ok(foods.includes('"line1\nline2"'));
  assert.ok(foods.includes(`'@home`));
  await call('csv', 'diary.add', { date: '2026-03-10', meal: 'lunch', items: [{ quick: { name: '-evil', kcal: 100 } }] });
  const diary = exportCsv(dbm.openProfile('csv'), 'diary');
  assert.match(diary, /^date,meal,name,brand,quantity,unit,amount,kcal,/);
  assert.ok(diary.includes(`2026-03-10,lunch,'-evil,`));
  for (const what of ['recipes', 'pantry']) assert.ok(exportCsv(dbm.openProfile('csv'), what).startsWith('name,') || exportCsv(dbm.openProfile('csv'), what).startsWith('food,'));
  assert.throws(() => exportCsv(dbm.openProfile('csv'), ''), /CSV is available/);
  assert.equal(Object.keys(exportJson(dbm.openProfile('csv'), { what: 'pantry' }).tables).join(), 'pantry,prepared');
  assert.equal(exportJson(dbm.openProfile('csv'), { what: 'diary' }).partial, true);
});

test('the SQLite copy is a readable database with the same data and the same version', async () => {
  const { chicken } = await populate('bk');
  const db = dbm.openProfile('bk');
  const file = vacuumCopy(db);
  try {
    const Sqlite = dbm.sqliteClass();
    const copy = new Sqlite(file, { readOnly: true });
    assert.equal(copy.prepare('PRAGMA user_version').get().user_version, LATEST);
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM foods').get().n, 2);
    assert.equal(copy.prepare('SELECT name FROM foods WHERE id = ?').get(chicken.id).name, 'Chicken breast');
    assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    copy.close();
    assert.equal(fs.readFileSync(file).subarray(0, 15).toString(), 'SQLite format 3');
  } finally { fs.unlinkSync(file); }
});

test('import cannot go round the per-profile photo limit: replace counts the incoming photos, merge adds what stays', async () => {
  await populate('pq1');
  const base = viaJson(await call('pq1', 'backup.export', { photos: true }));
  const one = base.tables.photos[0], size = Buffer.from(one.bytes, 'base64').length;
  const withPhotos = ids => { const d = viaJson(base); d.tables.photos = ids.map(id => ({ ...one, id })); d.tables.foods.forEach(f => { f.product_photo = null; }); return d; };
  const bytesIn = uid => dbm.openProfile(uid).prepare('SELECT COALESCE(SUM(length(bytes)), 0) AS n FROM photos').get().n;

  // Replace: only the incoming photos count, whatever the profile holds now.
  const db = dbm.openProfile('pq2');
  await call('pq2', 'photos.put', { dataUrl: dataUrl(PNG), kind: 'label' });
  const three = withPhotos(['p_a', 'p_b', 'p_c']);
  assert.throws(() => importBackup(db, { data: three, mode: 'replace' }, 3 * size - 1), e => e.code === 'too-large' && e.status === 400 && /photo limit/.test(e.message));
  assert.equal(bytesIn('pq2'), size, 'a refused import changes nothing');
  importBackup(db, { data: three, mode: 'replace' }, 3 * size);
  assert.equal(bytesIn('pq2'), 3 * size, 'replace dropped the old photo and kept the three');

  // Merge: the photos already there (and not replaced) count with the incoming ones.
  const mdb = dbm.openProfile('pq3');
  importBackup(mdb, { data: withPhotos(['p_x', 'p_y']), mode: 'replace' }, 1e9);
  assert.throws(() => importBackup(mdb, { data: withPhotos(['p_z']), mode: 'merge' }, 3 * size - 1), e => e.code === 'too-large');
  assert.equal(bytesIn('pq3'), 2 * size);
  importBackup(mdb, { data: withPhotos(['p_z']), mode: 'merge' }, 3 * size);
  assert.equal(bytesIn('pq3'), 3 * size);
  importBackup(mdb, { data: withPhotos(['p_x']), mode: 'merge' }, 3 * size);   // replaces its own row: not counted twice
  assert.equal(bytesIn('pq3'), 3 * size);
});
