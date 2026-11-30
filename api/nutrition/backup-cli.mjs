#!/usr/bin/env node
/* Copies every profile's nutrition database to a folder, safely, while the server runs.
 *
 *   node nutrition/backup-cli.mjs <DATA_DIR> <out-dir>
 *   docker compose exec api node nutrition/backup-cli.mjs /data /data/backups/nutrition
 *
 * Each <DATA_DIR>/nutrition/<uid>.sqlite is written to <out-dir>/<uid>.sqlite with VACUUM INTO: a
 * consistent single-file copy even though the live file is in WAL mode. Put it in cron on the Pi.
 * It never changes the live files and never runs migrations. Exit code 1 if anything failed. */
import fs from 'node:fs';
import path from 'node:path';
import { sqliteClass, UID_RE } from './db.js';

const [dataDir, outDir] = process.argv.slice(2);
if (!dataDir || !outDir) {
  console.error('usage: node nutrition/backup-cli.mjs <DATA_DIR> <out-dir>');
  process.exit(2);
}
const DatabaseSync = sqliteClass();
if (!DatabaseSync) { console.error('this Node has no node:sqlite (it needs Node 22.5 or newer)'); process.exit(1); }

const src = path.join(dataDir, 'nutrition');
let files;
try { files = fs.readdirSync(src).filter(f => f.endsWith('.sqlite') && UID_RE.test(f.slice(0, -7))).sort(); }
catch (e) {
  if (e.code === 'ENOENT') { console.log('no nutrition data yet, nothing to back up'); process.exit(0); }
  console.error(`cannot read ${src}: ${e.message}`);
  process.exit(1);
}
try { fs.mkdirSync(outDir, { recursive: true, mode: 0o700 }); }
catch (e) { console.error(`cannot create ${outDir}: ${e.message}`); process.exit(1); }

let failed = 0;
for (const f of files) {
  const out = path.join(outDir, f), tmp = out + '.tmp';
  let db;
  try {
    fs.rmSync(tmp, { force: true });
    db = new DatabaseSync(path.join(src, f));
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('VACUUM INTO ?').run(tmp);
    db.close(); db = null;
    try { fs.chmodSync(tmp, 0o600); } catch { /* a host filesystem that refuses chmod */ }
    fs.renameSync(tmp, out);
    console.log(`wrote ${out} (${fs.statSync(out).size} bytes)`);
  } catch (e) {
    failed++;
    try { db?.close(); } catch { /* already closed */ }
    try { fs.rmSync(tmp, { force: true }); } catch { /* nothing to remove */ }
    console.error(`FAILED ${f}: ${e.message}`);
  }
}
console.log(`${files.length - failed} of ${files.length} profile${files.length === 1 ? '' : 's'} backed up`);
process.exit(failed ? 1 : 0);
