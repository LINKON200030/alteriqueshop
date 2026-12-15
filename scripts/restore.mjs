// Restores a backup archive written by scripts/backup.mjs.
//
//   npm run restore -- --list
//   npm run restore -- backups/alterique-2026-12-15-2043.json.gz --dry-run
//   npm run restore -- backups/alterique-2026-12-15-2043.json.gz --yes
//
// This REPLACES the contents of the target database, so it refuses to do
// anything without --yes. Always --dry-run first and read the counts.

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import mongoose from "mongoose";
import { EJSON } from "bson";

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const target = args.find((a) => !a.startsWith("--"));

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set (check .env.local)");
  process.exit(1);
}

const dir = resolve(process.env.BACKUP_DIR || "backups");

if (has("--list") || !target) {
  if (!existsSync(dir)) {
    console.error(`No backup folder at ${dir}. Run: npm run backup`);
    process.exit(1);
  }
  const archives = readdirSync(dir).filter((f) => f.endsWith(".json.gz")).sort().reverse();
  if (!archives.length) {
    console.error(`No archives in ${dir}. Run: npm run backup`);
    process.exit(1);
  }
  console.log(`Backups in ${dir} (newest first):\n`);
  for (const a of archives) console.log("  " + a);
  console.log(`\nRestore one with:\n  npm run restore -- ${join("backups", archives[0])} --dry-run\n`);
  process.exit(0);
}

const file = resolve(target);
if (!existsSync(file)) {
  console.error(`No such archive: ${file}`);
  process.exit(1);
}

const payload = EJSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
if (payload?.meta?.app !== "alterique-shop") {
  console.error("That file is not an Alterique backup.");
  process.exit(1);
}

const names = Object.keys(payload.collections).sort();
console.log(`Archive : ${file}`);
console.log(`Taken   : ${payload.meta.takenAt}`);
console.log(`From db : ${payload.meta.database}\n`);

await mongoose.connect(uri);
const db = mongoose.connection.db;
console.log(`Restoring INTO database: ${db.databaseName}\n`);

for (const name of names) {
  const incoming = payload.collections[name].length;
  const current = await db.collection(name).countDocuments().catch(() => 0);
  console.log(`  ${name.padEnd(18)} ${String(current).padStart(6)} now  ->  ${String(incoming).padStart(6)} after`);
}

if (!has("--yes")) {
  console.log("\nDRY RUN — nothing was changed.");
  console.log("Re-run with --yes to replace the collections above.\n");
  await mongoose.disconnect();
  process.exit(0);
}

console.log("\nRestoring…");
for (const name of names) {
  const docs = payload.collections[name];
  // Drop then insert, so the restore is an exact replacement rather than a merge
  // that would leave newer stray documents behind.
  await db.collection(name).deleteMany({});
  if (docs.length) await db.collection(name).insertMany(docs, { ordered: false });
  console.log(`  ${name.padEnd(18)} ${String(docs.length).padStart(6)} documents restored`);
}

await mongoose.disconnect();
console.log("\nDone. Restart the app so it reconnects cleanly.\n");
