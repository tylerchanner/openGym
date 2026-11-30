/* /api/nutrition through the real server.js in a child process: sessions, isolation between
 * profiles, persistence across a restart, the GET routes, the off switch, account deletion, and
 * the AI end to end against a mock provider on 127.0.0.1 (never a real API). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';
import { PNG, JPEG, dataUrl } from './nutrition-helpers.mjs';
import { DatabaseSync } from 'node:sqlite';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const mint = uid => { const p = `${uid}:${Date.now() + 86400000}:0`; return p + '.' + crypto.createHmac('sha256', SECRET).update(p).digest('base64url'); };
const as = uid => ({ Cookie: `gymsid=${mint(uid)}`, 'Content-Type': 'application/json', Origin: 'http://localhost:8080' });
const ADMIN = 'u_admin', ALICE = 'u_alice', BOB = 'u_bob';

function seed(dataDir, coach) {
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users: [user(ADMIN, 'Admin', { admin: true }), user(ALICE, 'Alice'), user(BOB, 'Bob')], creds: [], subs: [], invites: [] }));
  if (coach) fs.writeFileSync(path.join(dataDir, 'coach.json'), JSON.stringify(coach));
}

/** Start server.js on `dataDir` (a fresh one unless given). `h.stop()` kills it without touching the files. */
async function start(t, { dataDir, env = {}, coach } = {}) {
  const own = !dataDir;
  if (own) { dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nutrition-srv-')); seed(dataDir, coach); }
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost', NUTRITION: 'on', ...env }
  });
  const h = { log: '', dataDir, child };
  child.stdout.on('data', d => h.log += d);
  child.stderr.on('data', d => h.log += d);
  // A process killed by a signal reports signalCode, not exitCode: either means it is gone.
  h.stop = () => new Promise(r => { if (child.exitCode != null || child.signalCode != null) return r(); child.once('exit', r); child.kill('SIGKILL'); });
  t.after(async () => { await h.stop(); if (own) fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  h.api = `http://127.0.0.1:${await boundPort(child, () => h.log)}`;
  h.get = async (p, uid, headers = {}) => fetch(h.api + p, { headers: uid ? { ...as(uid), ...headers } : headers });
  h.raw = (p, init) => fetch(h.api + p, init);
  h.rpc = async (uid, op, args = {}) => {
    const r = await fetch(h.api + '/api/nutrition/rpc', { method: 'POST', headers: uid ? as(uid) : { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, args }) });
    const body = await r.json().catch(() => null);
    return { status: r.status, ...body };
  };
  return h;
}

const FOOD = { name: 'Chicken breast', per100: { kcal: 106, protein: 24 } };

test('every route needs a session, and an unknown op or a malformed body is the caller\'s 400, not a crash', async t => {
  const h = await start(t);
  assert.equal((await h.rpc(null, 'settings.get')).status, 401);
  assert.equal((await h.rpc(null, 'settings.get')).error, 'not signed in');
  for (const p of ['/api/nutrition/photo?id=p_x', '/api/nutrition/export', '/api/nutrition/backup']) assert.equal((await h.get(p, null)).status, 401, p);
  assert.equal((await h.rpc(ALICE, 'settings.get')).status, 200);
  const unknown = await h.rpc(ALICE, 'no.such');
  assert.equal(unknown.status, 400); assert.equal(unknown.code, 'unknown-op');
  const noop = await h.raw('/api/nutrition/rpc', { method: 'POST', headers: as(ALICE), body: '{"args":{}}' });
  assert.equal(noop.status, 400);
  const notJson = await h.raw('/api/nutrition/rpc', { method: 'POST', headers: as(ALICE), body: 'op=settings.get' });
  assert.equal(notJson.status, 400);
  const form = await h.raw('/api/nutrition/rpc', { method: 'POST', headers: { ...as(ALICE), 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'op=settings.get' });
  assert.equal(form.status, 415, 'a form post cannot reach it');
  const cross = await h.raw('/api/nutrition/rpc', { method: 'POST', headers: { ...as(ALICE), 'Sec-Fetch-Site': 'cross-site' }, body: JSON.stringify({ op: 'settings.get' }) });
  assert.equal(cross.status, 403, 'the upstream CSRF check applies');
  const badArgs = await h.rpc(ALICE, 'foods.save', { food: { name: '' } });
  assert.equal(badArgs.status, 400); assert.equal(badArgs.code, 'bad-args'); assert.match(badArgs.error, /name is required/);
  assert.equal(h.log.includes('Error:'), false, 'nothing above was a server error');
  assert.equal((await h.rpc(ALICE, 'foods.get', { id: 'x'.repeat(200) })).code, 'bad-args');
});

test('data survives a restart of the server', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nutrition-restart-'));
  seed(dataDir);
  const first = await start(t, { dataDir });
  const food = (await first.rpc(ALICE, 'foods.save', { food: { ...FOOD, servings: [{ name: 'piece', amount: 120 }] } })).data;
  const add = await first.rpc(ALICE, 'diary.add', { date: '2026-03-10', meal: 'lunch', items: [{ foodId: food.id, quantity: 1, unit: 'serving' }] });
  assert.equal(add.data.entries[0].totals.kcal, 127.2);
  await first.rpc(ALICE, 'settings.set', { patch: { targets: { rest: { kcal: 2200 } } } });
  await first.stop();
  assert.ok(fs.existsSync(path.join(dataDir, 'nutrition', `${ALICE}.sqlite`)));

  const second = await start(t, { dataDir });
  // Hooks run in the order they were made: the folder goes after both servers are stopped.
  t.after(async () => { await second.stop(); fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  assert.equal((await second.rpc(ALICE, 'foods.get', { id: food.id })).data.name, 'Chicken breast');
  const day = (await second.rpc(ALICE, 'diary.day', { date: '2026-03-10' })).data;
  assert.equal(day.entries.length, 1); assert.equal(day.totals.kcal, 127.2); assert.equal(day.targets.kcal, 2200);
  assert.equal((await second.rpc(BOB, 'diary.day', { date: '2026-03-10' })).data.entries.length, 0);
});

test('two profiles: one cannot read, change or fetch the photos of the other, even with the right ids', async t => {
  const h = await start(t);
  const photo = (await h.rpc(ALICE, 'photos.put', { dataUrl: dataUrl(PNG), kind: 'product' })).data;
  const food = (await h.rpc(ALICE, 'foods.save', { food: { ...FOOD, productPhoto: photo.id } })).data;
  const entry = (await h.rpc(ALICE, 'diary.add', { date: '2026-03-10', meal: 'lunch', items: [{ foodId: food.id, quantity: 100, unit: 'g' }] })).data.entries[0];

  for (const [op, args] of [['foods.get', { id: food.id }], ['foods.archive', { id: food.id, archived: true }], ['diary.delete', { id: entry.id }], ['diary.update', { id: entry.id, quantity: 1 }], ['photos.delete', { id: photo.id }]]) {
    const r = await h.rpc(BOB, op, args);
    if (op === 'photos.delete') assert.equal(r.status, 200, 'deleting a photo that is not his changes nothing');
    else assert.equal(r.code, 'not-found', op);
  }
  assert.equal((await h.rpc(BOB, 'foods.search', { q: 'chicken' })).data.length, 0);
  assert.equal((await h.rpc(BOB, 'diary.day', { date: '2026-03-10' })).data.entries.length, 0);
  assert.equal((await h.rpc(BOB, 'foods.save', { food: { id: food.id, name: 'Mine now' } })).code, 'not-found');
  assert.equal((await h.rpc(BOB, 'diary.add', { date: '2026-03-10', meal: 'lunch', items: [{ foodId: food.id, quantity: 100, unit: 'g' }] })).code, 'not-found');

  assert.equal((await h.get(`/api/nutrition/photo?id=${photo.id}`, BOB)).status, 404);
  const mine = await h.get(`/api/nutrition/photo?id=${photo.id}`, ALICE);
  assert.equal(mine.status, 200); assert.equal(mine.headers.get('content-type'), 'image/png');
  assert.equal(mine.headers.get('x-content-type-options'), 'nosniff'); assert.match(mine.headers.get('content-security-policy'), /sandbox/);
  assert.deepEqual(Buffer.from(await mine.arrayBuffer()), PNG);
  assert.equal((await h.get('/api/nutrition/photo?id=../../etc/passwd', ALICE)).status, 400);
  assert.equal((await h.get('/api/nutrition/photo', ALICE)).status, 400);

  assert.equal((await h.rpc(ALICE, 'foods.get', { id: food.id })).data.productPhoto, photo.id, 'nothing of Alice\'s changed');
  assert.deepEqual(fs.readdirSync(path.join(h.dataDir, 'nutrition')).filter(f => f.endsWith('.sqlite')).sort(), [`${ALICE}.sqlite`, `${BOB}.sqlite`]);
  const r = await h.rpc(ALICE, 'photos.put', { dataUrl: dataUrl(Buffer.from('GIF89a not an accepted image type, only words'), 'image/png'), kind: 'product' });
  assert.equal(r.code, 'bad-args');
});

test('downloads: JSON and CSV exports, and a backup that is a readable SQLite file', async t => {
  const h = await start(t);
  const food = (await h.rpc(ALICE, 'foods.save', { food: { ...FOOD, name: '=SUM(A1:A9)' } })).data;
  await h.rpc(ALICE, 'diary.add', { date: '2026-03-10', meal: 'lunch', items: [{ foodId: food.id, quantity: 100, unit: 'g' }] });

  const json = await h.get('/api/nutrition/export?format=json&what=all', ALICE);
  assert.equal(json.status, 200); assert.match(json.headers.get('content-disposition'), /^attachment; filename="opengym-all-\d{4}-\d{2}-\d{2}\.json"$/);
  const doc = await json.json();
  assert.equal(doc.counts.foods, 1); assert.equal(doc.tables.diary[0].name, '=SUM(A1:A9)', 'JSON keeps the text as it is');
  const defaults = await h.get('/api/nutrition/export', ALICE);
  assert.equal((await defaults.json()).app, 'openGym-nutrition');

  const csv = await h.get('/api/nutrition/export?format=csv&what=diary', ALICE);
  assert.equal(csv.headers.get('content-type'), 'text/csv; charset=utf-8'); assert.match(csv.headers.get('content-disposition'), /\.csv"$/);
  const text = await csv.text();
  assert.ok(text.startsWith('date,meal,name,'), text); assert.ok(text.includes(`'=SUM(A1:A9)`), 'a formula-looking name is defused'); assert.ok(text.includes('\r\n'));
  assert.equal((await h.get('/api/nutrition/export?format=csv&what=all', ALICE)).status, 400);
  assert.equal((await h.get('/api/nutrition/export?format=xml', ALICE)).status, 400);
  assert.equal((await h.get('/api/nutrition/export?what=../x', ALICE)).status, 400);
  assert.equal((await (await h.get('/api/nutrition/export?format=csv&what=foods', BOB)).text()).split('\r\n').length, 2, 'Bob\'s export has no Alice rows');

  const bk = await h.get('/api/nutrition/backup', ALICE);
  assert.equal(bk.status, 200); assert.equal(bk.headers.get('content-type'), 'application/vnd.sqlite3'); assert.match(bk.headers.get('content-disposition'), /\.sqlite"$/);
  const bytes = Buffer.from(await bk.arrayBuffer());
  assert.equal(Number(bk.headers.get('content-length')), bytes.length);
  assert.equal(bytes.subarray(0, 15).toString(), 'SQLite format 3');
  const copy = path.join(os.tmpdir(), `nutrition-copy-${crypto.randomBytes(4).toString('hex')}.sqlite`);
  fs.writeFileSync(copy, bytes);
  try {
    const db = new DatabaseSync(copy, { readOnly: true });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM foods').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM diary').get().n, 1);
    db.close();
  } finally { fs.rmSync(copy, { force: true }); }
  assert.deepEqual(fs.readdirSync(path.join(h.dataDir, 'nutrition')).filter(f => f.includes('.backup-') || f.endsWith('.tmp')), [], 'the temporary copy is deleted');
});

test('account deletion removes the profile\'s nutrition file, and only that profile\'s', async t => {
  const h = await start(t);
  await h.rpc(ALICE, 'settings.set', { patch: { currency: 'EUR' } });
  await h.rpc(BOB, 'settings.set', { patch: { currency: 'USD' } });
  const dir = path.join(h.dataDir, 'nutrition');
  assert.ok(fs.existsSync(path.join(dir, `${ALICE}.sqlite`)));
  const del = await h.raw('/api/admin/user/delete', { method: 'POST', headers: as(ADMIN), body: JSON.stringify({ id: ALICE }) });
  assert.equal(del.status, 200);
  const left = fs.readdirSync(dir);
  assert.deepEqual(left.filter(f => f.startsWith(ALICE)), [], left.join());
  assert.ok(left.includes(`${BOB}.sqlite`));
  assert.equal((await h.rpc(BOB, 'settings.get')).data.currency, 'USD');
});

test('NUTRITION=off: the routes answer 404 nutrition-off after the session check, and /api/config says nothing', async t => {
  const h = await start(t, { env: { NUTRITION: 'off' } });
  assert.equal((await h.rpc(null, 'settings.get')).status, 401);
  const r = await h.rpc(ALICE, 'settings.get');
  assert.equal(r.status, 404); assert.equal(r.code, 'nutrition-off');
  for (const p of ['/api/nutrition/photo?id=p_x', '/api/nutrition/export', '/api/nutrition/backup']) {
    const x = await h.get(p, ALICE);
    assert.equal(x.status, 404, p); assert.equal((await x.json()).code, 'nutrition-off');
  }
  assert.equal('nutrition' in await (await h.get('/api/config', ALICE)).json(), false);
  assert.equal(fs.existsSync(path.join(h.dataDir, 'nutrition')), false, 'no files are made while it is off');
});

test('/api/config offers nutrition to a session only, with ai false until the Coach has an HTTPS provider', async t => {
  const h = await start(t);
  assert.equal('nutrition' in await (await h.get('/api/config', null)).json(), false);
  const cfg = await (await h.get('/api/config', ALICE)).json();
  assert.deepEqual(cfg.nutrition, { on: true, ai: false, barcode: true });
  const off = await start(t, { env: { NUTRITION_OFF: 'off' } });
  assert.equal((await (await off.get('/api/config', ALICE)).json()).nutrition.barcode, false);
  const ai = (await h.rpc(ALICE, 'ai.status')).data;
  assert.equal(ai.available, false);
  assert.equal((await h.rpc(ALICE, 'ai.log', { text: 'two eggs', date: '2026-03-10' })).code, 'ai-off');
});

/* A provider that answers like an OpenAI-compatible server and records what it was sent. */
async function mockProvider(t, answer) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      seen.push({ url: req.url, headers: req.headers, body: parsed });
      const out = answer(parsed);
      if (out.status) { res.writeHead(out.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify(out.body)); }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); srv.closeAllConnections(); });
  return { seen, url: `http://127.0.0.1:${srv.address().port}` };
}
const coachFor = url => ({ enabled: true, provider: 'compatible', providerOptions: { compatible: { baseUrl: url } }, models: { compatible: 'mock-model' } });

test('AI end to end against a mock provider: logging proposes, photos reach it as image parts, the cap answers 429', async t => {
  const mock = await mockProvider(t, body => {
    const user = body.messages[1].content;
    if (Array.isArray(user)) {
      return { products: [{ name: 'Granola', brand: null, barcode: null, basis: 'per100', unit: 'g', servingSize: 40, servingName: 'bowl', packageSize: 500, servingsPerPack: null,
        values: { energyKj: null, energyKcal: 450, protein: 10, carbs: 60, sugars: 20, fat: 18, satFat: 3, fibre: 7, salt: 0.1, sodium: null }, perServingValues: null, ingredients: null, unreadable: [], notes: null }] };
    }
    const foodId = /"id":"(f_[^"]+)"/.exec(user)?.[1] ?? null;
    return { items: [{ said: '150 g of chicken breast', foodId, recipeId: null, quantity: 150, unit: 'g', servingName: null, confidence: 0.9 }], meal: 'lunch', repeat: null, question: null };
  });
  const h = await start(t, { coach: coachFor(mock.url), env: { NUTRITION_AI_DAILY: '3' } });
  assert.deepEqual((await (await h.get('/api/config', ALICE)).json()).nutrition, { on: true, ai: true, barcode: true });
  const status = (await h.rpc(ALICE, 'ai.status')).data;
  assert.equal(status.available, true); assert.equal(status.provider, 'compatible'); assert.equal(status.used, 0); assert.equal(status.cap, 3);

  const food = (await h.rpc(ALICE, 'foods.save', { food: FOOD })).data;
  await h.rpc(BOB, 'foods.save', { food: { name: 'Bob only soup', per100: { kcal: 40 } } });
  const log = await h.rpc(ALICE, 'ai.log', { text: '150 g of chicken breast', date: '2026-03-10' });
  assert.equal(log.status, 200);
  assert.equal(log.data.proposal[0].status, 'ok'); assert.equal(log.data.proposal[0].totals.kcal, 159); assert.equal(log.data.meal, 'lunch');
  const sent = mock.seen[0];
  assert.equal(sent.url, '/v1/chat/completions'); assert.equal(sent.body.model, 'mock-model');
  assert.ok(sent.body.messages[1].content.includes(food.id));
  assert.equal(sent.body.messages[1].content.includes('Bob only soup'), false, 'another profile\'s foods are never in a prompt');
  assert.equal(sent.headers.authorization, undefined);
  assert.equal((await h.rpc(ALICE, 'diary.day', { date: '2026-03-10' })).data.entries.length, 0, 'a proposal is not a log');

  const lab = await h.rpc(ALICE, 'ai.label', { images: [dataUrl(JPEG, 'image/jpeg')] });
  assert.equal(lab.status, 200); assert.equal(lab.data.products[0].per100.kcal, 450); assert.equal(lab.data.products[0].packageSize, 500);
  const parts = mock.seen[1].body.messages[1].content;
  assert.equal(parts.find(p => p.type === 'image_url').image_url.url, dataUrl(JPEG, 'image/jpeg'));

  assert.equal((await h.rpc(ALICE, 'ai.label', { images: ['data:image/png;base64,AAAA'] })).code, 'bad-args');
  assert.equal(mock.seen.length, 2, 'a bad photo is refused before any call');
  assert.equal((await h.rpc(ALICE, 'ai.log', { text: 'again', date: '2026-03-10' })).status, 200);
  const capped = await h.raw('/api/nutrition/rpc', { method: 'POST', headers: as(ALICE), body: JSON.stringify({ op: 'ai.log', args: { text: 'once more', date: '2026-03-10' } }) });
  assert.equal(capped.status, 429); assert.ok(Number(capped.headers.get('retry-after')) > 0);
  assert.ok((await capped.json()).retryAfter > 0);
  assert.equal((await h.rpc(BOB, 'ai.status')).data.used, 0, 'the cap is per profile');
  const peek = new DatabaseSync(path.join(h.dataDir, 'nutrition', `${ALICE}.sqlite`), { readOnly: true });
  const rows = peek.prepare('SELECT * FROM ai_log').all();
  peek.close();
  assert.equal(rows.length, 3); assert.equal(JSON.stringify(rows).includes('chicken'), false, 'the log never holds what was asked');
});

test('AI end to end: a provider that cannot see images gives ai-no-vision, and one that fails gives a clean ai-failed', async t => {
  let mode = 'novision';
  const mock = await mockProvider(t, () => mode === 'novision'
    ? { status: 400, body: { error: { message: 'This model does not support image input' } } }
    : { status: 500, body: { error: { message: 'internal error' } } });
  const h = await start(t, { coach: coachFor(mock.url) });
  const r = await h.rpc(ALICE, 'ai.label', { images: [dataUrl(PNG)] });
  assert.equal(r.status, 400); assert.equal(r.code, 'ai-no-vision');
  mode = 'down';
  // (retries wait a few seconds: asked once, with a timeout of its own)
  const e = await h.rpc(ALICE, 'ai.log', { text: 'two eggs', date: '2026-03-10' });
  assert.equal(e.code, 'ai-failed'); assert.equal(e.status, 400);
  assert.equal(h.log.includes('internal error'), false, 'the provider\'s words are not logged by the server either');
});
