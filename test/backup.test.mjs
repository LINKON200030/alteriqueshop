// Automatic backups to Cloudflare R2 (src/lib/backup.js, /api/cron/backup),
// against a fake R2 bucket: when they run, what is kept, the email when one
// fails, and a full restore from the archive into an empty database.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { startDb, startApp, Till, openDb, seed, newRef, OUT, ROOT, CRON_SECRET } from "./helpers/stack.mjs";
import { startFakeR2 } from "./helpers/fake-r2.mjs";
import { startFakeSmtp } from "./helpers/fake-smtp.mjs";

const { backupDue, OPEN_EVERY_MS } = await import("../src/lib/backupSchedule.js");

let dbs, app, r2, mail, till, db;
const cron = (q = "") => till.call("GET", `/api/cron/backup${q}`, undefined, { headers: { Authorization: `Bearer ${CRON_SECRET}` }, timeoutMs: 120000 });
const run = (args, env) =>
  new Promise((resolve) => {
    const c = spawn(process.execPath, args, { cwd: ROOT, env });
    let out = "", err = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    c.on("close", (status) => resolve({ status, stdout: out, stderr: err }));
  });

before(async () => {
  mail = await startFakeSmtp({ port: 2531 });
  r2 = await startFakeR2({ port: 9300, bucket: "alterique-backups" });
  dbs = await startDb({ port: 27041, name: "backup" });
  app = await startApp({
    dbUri: dbs.uri,
    port: 3160,
    smtpPort: 2531,
    label: "backup",
    extraEnv: { R2_ENDPOINT: r2.url, R2_BUCKET: "alterique-backups", R2_ACCESS_KEY_ID: "test-key-id", R2_SECRET_ACCESS_KEY: "test-secret-key", R2_ACCOUNT_ID: "" },
  });
  till = await new Till(app.base).login();
  const svc = await seed(till);
  const c = (await till.post("/api/customers", { name: "Backup Customer", phone: "07700 900 901" })).data;
  for (let i = 0; i < 12; i++)
    await till.post("/api/orders", { clientRef: newRef(), customerId: c._id, items: [{ serviceId: svc["Trouser shortening"], qty: 1 + (i % 3) }], paymentMethod: ["card", "cash", "on_collection"][i % 3], ...(i % 3 === 2 ? { paid: "5" } : {}) });
  db = await openDb(dbs.uri);
});

after(async () => {
  await app?.stop();
  await db?.close();
  await dbs?.stop();
  await r2?.stop();
  await mail?.stop();
});

test("the schedule: every 2 hours while open, once after closing, nothing more", () => {
  const t = (iso) => new Date(iso);
  assert.equal(backupDue({ now: t("2026-12-24T10:00Z"), open: true, state: null }).due, true, "first ever");
  const at9 = { lastOkAt: t("2026-12-24T09:00Z"), lastOkWhileOpen: true };
  assert.equal(backupDue({ now: t("2026-12-24T10:05Z"), open: true, state: at9 }).due, false, "1 hour later");
  assert.equal(backupDue({ now: t("2026-12-24T10:55Z"), open: true, state: at9 }).due, true, "about 2 hours later (cron a few minutes early)");
  assert.equal(backupDue({ now: t("2026-12-24T11:05Z"), open: true, state: at9 }).due, true, "2 hours later");
  // After closing: once, then nothing until the shop has been open again.
  const at17 = { lastOkAt: t("2026-12-24T17:00Z"), lastOkWhileOpen: true };
  assert.equal(backupDue({ now: t("2026-12-24T19:05Z"), open: false, state: at17 }).due, true, "the after-closing backup");
  const after = { lastOkAt: t("2026-12-24T19:05Z"), lastOkWhileOpen: false };
  assert.equal(backupDue({ now: t("2026-12-24T20:05Z"), open: false, state: after }).due, false, "only once");
  assert.equal(backupDue({ now: t("2026-12-25T12:00Z"), open: false, state: after }).due, false, "closed all day (Sunday)");
  assert.equal(backupDue({ now: t("2026-12-26T09:00Z"), open: true, state: after }).due, true, "next opening");
  // Over a whole open day with an hourly cron: 6 backups (every 2h) + 1 after closing.
  let state = { lastOkAt: t("2026-12-23T19:05Z"), lastOkWhileOpen: false };
  let taken = 0;
  for (let h = 0; h < 24; h++) {
    const now = new Date(Date.UTC(2026, 11, 24, h, 5));
    const open = h >= 9 && h < 19; // a 09:00-19:00 day for the check
    if (backupDue({ now, open, state }).due) { taken++; state = { lastOkAt: now, lastOkWhileOpen: open }; }
  }
  assert.equal(taken, 6, "09, 11, 13, 15, 17 while open + 19 after closing");
  assert.equal(OPEN_EVERY_MS, 2 * 60 * 60 * 1000);
});

test("the backup route needs the cron secret", async () => {
  const anon = new Till(app.base);
  assert.equal((await anon.get("/api/cron/backup?force=1")).status, 401);
  assert.equal((await anon.call("GET", "/api/cron/backup?force=1", undefined, { headers: { Authorization: "Bearer wrong" } })).status, 401);
});

test("a backup goes to the private R2 bucket; archives older than 30 days are deleted", async () => {
  const old = { body: Buffer.from("old"), lastModified: new Date(Date.now() - 40 * 864e5) };
  const recent = { body: Buffer.from("recent"), lastModified: new Date(Date.now() - 10 * 864e5) };
  r2.objects.set("backups/alterique-2026-11-14-1700.json.gz", old);
  r2.objects.set("backups/alterique-2026-12-14-1700.json.gz", recent);
  r2.objects.set("other/keep-me.txt", old); // outside backups/: never touched

  const r = await cron("?force=1");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ran, true);
  assert.match(r.data.key, /^backups\/alterique-\d{4}-\d{2}-\d{2}-\d{4}\.json\.gz$/);
  assert.ok(r2.objects.has(r.data.key), "archive stored");
  assert.deepEqual(r.data.removed, ["backups/alterique-2026-11-14-1700.json.gz"]);
  assert.ok(!r2.objects.has("backups/alterique-2026-11-14-1700.json.gz"), "40-day-old archive deleted");
  assert.ok(r2.objects.has("backups/alterique-2026-12-14-1700.json.gz"), "10-day-old archive kept");
  assert.ok(r2.objects.has("other/keep-me.txt"));
  assert.equal(r.data.counts.orders, 12);

  // Called again straight away (no force): not due, nothing uploaded.
  const puts = r2.puts;
  const again = await cron();
  assert.equal(again.data.ran, false, JSON.stringify(again.data));
  assert.equal(r2.puts, puts);
});

test("restore from the R2 archive into an empty database: every count matches", { timeout: 120000 }, async () => {
  const r = await cron("?force=1");
  assert.equal(r.data.ran, true);
  const dir = join(OUT, "r2-restore");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, r.data.key.split("/").pop());
  writeFileSync(file, r2.objects.get(r.data.key).body); // as downloaded from the Cloudflare dashboard
  const target = dbs.uri.replace("/alterique?", "/alterique_from_r2?");
  const tdb = await openDb(target);
  assert.equal((await tdb.db.listCollections().toArray()).length, 0, "target is empty");
  const res = await run(["scripts/restore.mjs", file, "--yes"], { ...process.env, MONGODB_URI: target });
  assert.equal(res.status, 0, res.stderr + res.stdout);
  for (const [name, n] of Object.entries(r.data.counts)) assert.equal(await tdb.db.collection(name).countDocuments(), n, name);
  // Money and types survive exactly.
  const [src, dst] = await Promise.all([db.db.collection("payments").find({}).sort({ _id: 1 }).toArray(), tdb.db.collection("payments").find({}).sort({ _id: 1 }).toArray()]);
  assert.deepEqual(dst, src);
  console.log("  restored from R2: " + Object.entries(r.data.counts).map(([k, v]) => `${k} ${v}`).join(", "));
  await tdb.close();
});

test("a failed backup emails the owner; the next good one emails 'Resolved'", async () => {
  r2.failTimes = 10; // down for longer than the client's own retries
  const bad = await cron("?force=1");
  r2.failTimes = 0;
  assert.equal(bad.status, 502);
  assert.match(bad.data.error, /Backup failed/);
  const m = await mail.waitFor((x) => /Backup FAILED/.test(x.subject));
  assert.match(m.body.replace(/=\r?\n/g, ""), /Nothing is lost/);
  const state = await db.db.collection("backupstates").findOne({ _id: "auto" });
  assert.match(state.lastError, /Fake R2 is down|InternalError|500/);
  const good = await cron("?force=1");
  assert.equal(good.data.ran, true);
  await mail.waitFor((x) => /Resolved: Backup FAILED/.test(x.subject));
});

test("two cron calls at once take one backup", async () => {
  r2.delayMs = 1500;
  const puts = r2.puts;
  const [a, b] = await Promise.all([cron("?force=1"), cron("?force=1")]);
  r2.delayMs = 0;
  assert.deepEqual([a.data.ran, b.data.ran].sort(), [false, true], JSON.stringify([a.data, b.data]));
  assert.equal(r2.puts - puts, 1);
});
