// Backs up every collection to a single compressed, dated archive.
//
//   npm run backup
//
// Uses Extended JSON (via the bson package mongoose already depends on) so
// ObjectIds and Dates survive the round trip exactly — a plain JSON.stringify
// would quietly turn them into strings and corrupt a restore.
//
// No mongodump binary is needed, which matters: the shop laptop will not have
// the MongoDB command line tools installed.
//
// Where it writes:  BACKUP_DIR, or ./backups
// How many it keeps: BACKUP_KEEP, or 14

import { mkdirSync, readdirSync, statSync, unlinkSync, createWriteStream } from "node:fs";
import { join, resolve } from "node:path";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import mongoose from "mongoose";
import { EJSON } from "bson";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set (check .env.local)");
  process.exit(1);
}

const dir = resolve(process.env.BACKUP_DIR || "backups");
const keep = Math.max(1, Number(process.env.BACKUP_KEEP || 14));

// 2026-12-15T2043 — sorts chronologically as text, and is safe on Windows.
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "").replace(/(\d{8})(\d{4})/, "$1-$2");
const dateStamp = new Date().toISOString().slice(0, 10);
const file = join(dir, `alterique-${dateStamp}-${stamp.slice(-4)}.json.gz`);

mkdirSync(dir, { recursive: true });

await mongoose.connect(uri);
const db = mongoose.connection.db;
const collections = (await db.listCollections().toArray()).map((c) => c.name).filter((n) => !n.startsWith("system."));

const payload = {
  meta: {
    app: "alterique-shop",
    format: 1,
    takenAt: new Date().toISOString(),
    database: db.databaseName,
  },
  collections: {},
};

let total = 0;
for (const name of collections.sort()) {
  const docs = await db.collection(name).find({}).toArray();
  payload.collections[name] = docs;
  total += docs.length;
  console.log(`  ${name.padEnd(18)} ${String(docs.length).padStart(6)} documents`);
}

// EJSON.stringify (relaxed:false) keeps full type fidelity for the restore.
const text = EJSON.stringify(payload, { relaxed: false });
await pipeline(Readable.from([text]), createGzip({ level: 9 }), createWriteStream(file));

await mongoose.disconnect();

const size = statSync(file).size;
console.log(`\nWrote ${file}`);
console.log(`  ${collections.length} collections · ${total} documents · ${(size / 1024).toFixed(1)} KB compressed`);

// Retention — delete the oldest beyond `keep`, so the folder cannot grow forever.
const archives = readdirSync(dir)
  .filter((f) => f.startsWith("alterique-") && f.endsWith(".json.gz"))
  .sort();
const excess = archives.slice(0, Math.max(0, archives.length - keep));
for (const old of excess) {
  unlinkSync(join(dir, old));
  console.log(`  removed old backup ${old}`);
}
console.log(`  keeping ${Math.min(archives.length, keep)} of ${archives.length} archives\n`);

if (total === 0) {
  console.warn("WARNING: the database was empty. Check MONGODB_URI points at the right database.");
  process.exit(2);
}
