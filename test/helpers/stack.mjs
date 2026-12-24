// Starts the whole shop system on this computer for a test, with nothing live:
//   - a local MongoDB replica set (the same mongodb-memory-server set-up as
//     `npm run dev:db`), on its own port and in its own folder (.localdb-test),
//     so your own .localdb is never touched;
//   - the built app (`next start`), configured only through environment variables;
//   - a fake mail server and a fake roll printer on port 9100;
//   - the real print agent (agent/print-agent.mjs), pointed at the fake printer.

import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync, createWriteStream } from "node:fs";
import { join, resolve } from "node:path";
import { scrypt, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { MongoMemoryReplSet, MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { startFakePrinter } from "./fake-printer.mjs";
import { startFakeSmtp } from "./fake-smtp.mjs";

export const ROOT = resolve(".");
export const OUT = resolve("test-output");
export const PASSWORD = "test-staff-password-2026";
export const AGENT_TOKEN = "test-agent-token-0123456789abcdef";
export const CRON_SECRET = "test-cron-secret-0123456789";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(OUT, { recursive: true });

async function hashPassword(plain) {
  const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const salt = randomBytes(16);
  const dk = await promisify(scrypt)(plain, salt, 64, { N: 16384, r: 8, p: 1 });
  return ["scrypt", 16384, 8, 1, b64url(salt), b64url(dk)].join(".");
}

// --- database -----------------------------------------------------------------
export async function startDb({ port = 27037, standalone = false, fresh = true, name = "test" } = {}) {
  const dbPath = resolve(`.localdb-${name}`);
  if (fresh) rmSync(dbPath, { recursive: true, force: true });
  mkdirSync(dbPath, { recursive: true });
  let server;
  const start = async () => {
    server = standalone
      ? await MongoMemoryServer.create({ instance: { port, dbPath, storageEngine: "wiredTiger" } })
      : await MongoMemoryReplSet.create({ replSet: { name: "alterique-test", count: 1, storageEngine: "wiredTiger" }, instanceOpts: [{ port, dbPath, storageEngine: "wiredTiger" }] });
  };
  await start();
  const uri = standalone ? `mongodb://127.0.0.1:${port}/alterique` : `mongodb://127.0.0.1:${port}/alterique?replicaSet=alterique-test`;
  return {
    uri,
    port,
    // "The database goes down": stop the mongod process, keeping its data, and
    // start the same process again later (same port, same replica set config).
    down: async () => (standalone ? server : server.servers[0]).stop({ doCleanup: false, force: true }),
    up: async () => (standalone ? server : server.servers[0]).start(true),
    stop: async () => { try { await server.stop({ doCleanup: true, force: true }); } catch {} rmSync(dbPath, { recursive: true, force: true }); },
  };
}

// --- the app --------------------------------------------------------------------
export async function startApp({ dbUri, port = 3100, smtpPort = 2525, extraEnv = {}, label = "app" } = {}) {
  if (!existsSync(join(ROOT, ".next", "BUILD_ID"))) throw new Error("Build the app first: npm run build (npm test does this)");
  const env = {
    ...process.env,
    NODE_ENV: "production",
    MONGODB_URI: dbUri,
    STAFF_PASSWORD_HASH: await hashPassword(PASSWORD),
    STAFF_PASSWORD: "",
    AUTH_SECRET: "test-auth-secret-" + randomBytes(16).toString("hex"),
    PRINT_AGENT_TOKEN: AGENT_TOKEN,
    COOKIE_INSECURE: "1",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtpPort),
    SMTP_USER: "",
    SMTP_PASS: "",
    MAIL_FROM: "Alterique Test <till@alterique.test>",
    ALERT_EMAIL: "owner@alterique.test",
    ALERT_HOURS: "00:00-24:00",
    ALERT_DAYS: "1-7",
    MONITOR_IN_PROCESS: "0",
    CRON_SECRET,
    APP_URL: `http://localhost:${port}`,
    WEBSITE_API_URL: "",
    WEBSITE_API_TOKEN: "",
    ...extraEnv,
  };
  const log = createWriteStream(join(OUT, `${label}-server.log`), { flags: "a" });
  const child = spawn(process.execPath, [join(ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(port), "-H", "localhost"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`${base}/login`); if (r.status === 200) break; } catch {}
    await sleep(500);
    if (i === 119) throw new Error("The app did not start; see test-output/" + label + "-server.log");
  }
  return { base, child, stop: () => stopChild(child) };
}

function stopChild(child) {
  return new Promise((r) => {
    if (child.exitCode !== null) return r();
    child.once("exit", () => r());
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  });
}

// --- the print agent ---------------------------------------------------------------
export function startAgent({ base, printerPort = 9100, name = "test-till", label = "agent" } = {}) {
  const cfg = join(OUT, `${label}.env.agent`);
  writeFileSync(cfg, [`APP_URL="${base}"`, `PRINT_AGENT_TOKEN="${AGENT_TOKEN}"`, `PRINTER_IP="127.0.0.1"`, `PRINTER_PORT="${printerPort}"`, `AGENT_NAME="${name}"`, `POLL_MS="500"`].join("\n"));
  const child = spawn(process.execPath, [join(ROOT, "agent", "print-agent.mjs")], { cwd: ROOT, env: { ...process.env, AGENT_CONFIG: cfg }, stdio: ["ignore", "pipe", "pipe"] });
  const out = [];
  const log = createWriteStream(join(OUT, `${label}.log`), { flags: "a" });
  child.stdout.on("data", (d) => { out.push(String(d)); log.write(d); });
  child.stderr.on("data", (d) => { out.push(String(d)); log.write(d); });
  return { child, output: () => out.join(""), stop: () => stopChild(child) };
}

// --- talking to the app like a till does ---------------------------------------------
export class Till {
  constructor(base) { this.base = base; this.cookie = ""; }
  async login(password = PASSWORD) {
    const res = await fetch(`${this.base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    if (!res.ok) throw new Error("login failed: " + res.status + " " + (await res.text()));
    this.cookie = (res.headers.getSetCookie?.() || [res.headers.get("set-cookie")]).map((c) => c.split(";")[0]).join("; ");
    return this;
  }
  async call(method, path, body, { headers = {}, timeoutMs = 30000 } = {}) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      redirect: "manual",
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, ok: res.ok, data, headers: res.headers };
  }
  get(p) { return this.call("GET", p); }
  post(p, b) { return this.call("POST", p, b ?? {}); }
  patch(p, b) { return this.call("PATCH", p, b ?? {}); }
}

// Direct database access for counting and checking (read-mostly).
export async function openDb(uri) {
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000 }).asPromise();
  return { db: conn.db, close: () => conn.close() };
}

export function newRef() { return randomBytes(12).toString("hex"); }

// The shop's price list, as staff would type it into /prices.
export const SERVICES = [
  { name: "Trouser shortening", category: "Alterations", price: 22, turnaround: "3 days" },
  { name: "Zip replacement (jacket, long name to test wrapping on the roll)", category: "Alterations", price: 34.5, turnaround: "5 days" },
  { name: "Two-piece suit", category: "Dry cleaning", price: 18.95, turnaround: "2 days" },
  { name: "Wedding dress alteration", category: "Bridal", priceType: "variable", price: 0, turnaround: "quoted" },
  { name: "Curtains per panel", category: "Curtains & interiors", price: 12.4, turnaround: "1 week" },
];

export async function seed(till) {
  const ids = {};
  for (const s of SERVICES) {
    const r = await till.post("/api/services", s);
    if (r.status !== 201) throw new Error("seed service failed: " + JSON.stringify(r.data));
    ids[s.name] = r.data._id;
  }
  await till.call("PUT", "/api/settings", {
    shopName: "Alterique",
    addressLines: ["12 Lower Road", "London SE16 2XB"],
    phone: "020 7946 0000",
    website: "alterique.co.uk",
    vatNumber: "GB 123 4567 89",
    collectionNotice: "Items not collected within 90 days may be donated to charity.",
    receiptFooter: "Thank you. Please bring this receipt to collect.",
  });
  return ids;
}
