/* In-process scaffolding for the nutrition tests: a temp DATA_DIR, the real op table and a way to
 * call it as a profile. nutrition/db.js reads DATA_DIR when a profile is opened, so the variable is
 * set before the first import, and node:test gives each test file its own process. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function harness() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nutrition-test-'));
  process.env.DATA_DIR = dir;
  const dbm = await import('../nutrition/db.js');
  const { runOp } = await import('../nutrition/ops.js');
  const { NutritionError } = await import('../nutrition/common.js');
  const noNet = async () => { throw new Error('tests never reach the network'); };
  const ctx = (uid, over = {}) => ({ uid, get db() { return dbm.openProfile(uid); }, now: Date.parse('2026-03-10T12:00:00Z'), fetch: noNet, ai: null, today: '2026-03-10', ...over });
  const call = (uid, op, args, over) => runOp(ctx(uid, over), op, args);
  /** The NutritionError an op throws; fails the test when it does not throw. */
  const fail = async (uid, op, args, over) => {
    try { await call(uid, op, args, over); } catch (e) { if (e instanceof NutritionError) return e; throw e; }
    throw new Error(`${op} was expected to fail`);
  };
  return {
    dir, dbm, call, fail, ctx, NutritionError,
    cleanup() { dbm.closeAll(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
  };
}

/** A data URL of `bytes` claiming `mime`. */
export const dataUrl = (bytes, mime = 'image/png') => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]);
export const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([40, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(40, 3)]);

export const FOODS = {
  chicken: { name: 'Chicken breast', per100: { kcal: 106, protein: 24, carbs: 0, fat: 1.1, satFat: 0.3, fibre: 0, sugars: 0, salt: 0.2 }, packageSize: 650, price: 4.5, aliases: ['chicken'] },
  pasta: { name: 'Fusilli pasta (dry)', per100: { kcal: 357, protein: 12, carbs: 72, fat: 1.5, satFat: 0.3, fibre: 3, sugars: 3, salt: 0.01 }, packageSize: 500, price: 0.75 },
  whey: { name: 'Whey protein', brand: 'Aldi Sports', per100: { kcal: 380, protein: 75, carbs: 8, fat: 6, satFat: 3, fibre: null, sugars: 5, salt: 0.5 }, servings: [{ name: 'scoop', amount: 30 }], aliases: ['my whey'], verified: true }
};
