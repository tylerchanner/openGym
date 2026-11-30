/* /api/nutrition: one RPC route plus three plain GETs (docs/nutrition/API.md). Handed the session
 * helpers by server.js, like integrations/routes.js, so this module holds no closure over db or
 * SECRET. Every route needs a signed-in profile and only ever opens that profile's own file.
 * Documented in api/openapi.yaml (tag Nutrition). */
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { NutritionError, id as idv, localDate, oneOf } from './common.js';
import { openProfile, removeProfileFiles, sqliteAvailable } from './db.js';
import { runOp } from './ops.js';
import { createAi } from './ai.js';
import { getPhoto } from './foods.js';
import { exportJson, exportCsv, vacuumCopy } from './export.js';
import { lookupDisabled } from './barcode.js';

/** NUTRITION=on (also 1, true, yes) turns the feature on; anything else leaves it off and the routes
 *  answer 404. Off by default so a server built from this tree answers /api/config exactly as
 *  upstream's does (its tests pin that shape); this fork's docker-compose.nutrition.yml sets it on. */
export const nutritionOn = /^(on|1|true|yes)$/i.test(process.env.NUTRITION || '');

export const ai = createAi();

/** The `nutrition` block of GET /api/config (a signed-in caller, with the feature on). */
export const publicConfig = uid => ({ on: true, ai: ai.available(uid), barcode: !lookupDisabled() });

/** A deleted account's file, with its -wal and -shm. */
export const removeUser = uid => removeProfileFiles(uid);

export function nutritionRoutes({ json, readBody, readSession }, { fetch = globalThis.fetch, ai: adapter = ai, on = nutritionOn } = {}) {
  const fail = (res, e) => json(res, e.status, { error: e.message, ...(e.code ? { code: e.code } : {}), ...(e.retryAfter ? { retryAfter: e.retryAfter } : {}) },
    e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : undefined);

  // Session first (a stranger learns nothing), then the switch, then the work. A NutritionError is
  // the caller's to read; anything else escapes to server.js, which logs it and answers 500.
  const guard = fn => async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    if (!on) return json(res, 404, { error: 'food tracking is switched off on this server', code: 'nutrition-off' });
    if (!sqliteAvailable()) return json(res, 503, { error: 'food tracking needs Node 22.5 or newer on the server', code: 'nutrition-unavailable' });
    try { await fn(req, res, user); }
    catch (e) {
      if (e instanceof NutritionError) return fail(res, e);
      throw e;
    }
  };

  const makeCtx = uid => {
    const now = Date.now();
    return { uid, get db() { return openProfile(uid); }, now, fetch, ai: adapter, today: localDate(now) };
  };
  const query = req => new URL(req.url, 'http://x').searchParams;
  const stamp = () => localDate();

  return {
    'POST /api/nutrition/rpc': guard(async (req, res, user) => {
      const body = await readBody(req);
      const data = await runOp(makeCtx(user.id), body.op, body.args);
      json(res, 200, { data });
    }),

    'GET /api/nutrition/photo': guard(async (req, res, user) => {
      const row = getPhoto(openProfile(user.id), idv(query(req).get('id'), 'id'));
      if (!row) return json(res, 404, { error: 'that photo was not found', code: 'not-found' });
      const bytes = Buffer.from(row.bytes);
      res.writeHead(200, {
        'Content-Type': row.mime, 'Content-Length': bytes.length, 'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox"
      });
      res.end(bytes);
    }),

    'GET /api/nutrition/export': guard(async (req, res, user) => {
      const q = query(req);
      const format = oneOf(q.get('format') || 'json', 'format', ['json', 'csv']);
      const what = oneOf(q.get('what') || 'all', 'what', ['all', 'diary', 'foods', 'recipes', 'pantry']);
      const db = openProfile(user.id);
      const csv = format === 'csv';
      const body = csv ? exportCsv(db, what === 'all' ? '' : what) : JSON.stringify(exportJson(db, { what, photos: q.get('photos') === '1' }));
      res.writeHead(200, {
        'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="opengym-${what}-${stamp()}.${format}"`,
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
      });
      res.end(body);
    }),

    'GET /api/nutrition/backup': guard(async (req, res, user) => {
      const file = vacuumCopy(openProfile(user.id));
      try {
        res.writeHead(200, {
          'Content-Type': 'application/vnd.sqlite3', 'Content-Length': fs.statSync(file).size,
          'Content-Disposition': `attachment; filename="opengym-nutrition-${stamp()}.sqlite"`,
          'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
        });
        await pipeline(fs.createReadStream(file), res);
      } catch (e) {
        // A client that hung up mid-download is not a server fault.
        if (!res.headersSent) throw e;
      } finally { try { fs.unlinkSync(file); } catch { /* already gone */ } }
    })
  };
}
