// Alterique print agent.
//
// Runs on the shop laptop. Talks to the thermal printer over the network by its
// IP address (raw TCP, port 9100), and to the hosted shop system over the internet:
//
//   1. Asks the printer for its status every few seconds — powered? paper? cover
//      closed? jammed? — and reports it to the shop system, which shows staff a
//      warning with what to do, and emails the owner if it lasts.
//   2. Only while the printer is ready, collects queued receipts and prints them.
//      While it is not (out of paper, cover open…), receipts wait safely in the
//      queue and print by themselves once the fault is fixed.
//
//   node agent/print-agent.mjs        (or double-click start-printer-agent.bat)
//
// Config: agent/.env.agent (see agent/.env.agent.example).
// Deliberately dependency-free: only Node built-ins, so it installs on a shop
// laptop with nothing but Node present, and cannot break on an npm update.
// Shut it down with Ctrl+C.

import { readFileSync, existsSync } from "node:fs";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { hostname } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));

// --- config -----------------------------------------------------------------
// Parsed by hand rather than with --env-file so the agent runs on older Node.
function loadConfig() {
  const file = process.env.AGENT_CONFIG || join(here, ".env.agent");
  if (!existsSync(file)) {
    console.error(`No config found at ${file}`);
    console.error("Copy agent/.env.agent.example to agent/.env.agent and fill it in.");
    process.exit(1);
  }
  const cfg = {};
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    cfg[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^"(.*)"$/, "$1");
  }
  return cfg;
}

const cfg = loadConfig();
const APP_URL = (cfg.APP_URL || "").replace(/\/$/, "");
const TOKEN = cfg.PRINT_AGENT_TOKEN || "";
const AGENT_NAME = cfg.AGENT_NAME || hostname();
const POLL_MS = Math.max(500, Number(cfg.POLL_MS || 2000));
const PRINTER_IP = cfg.PRINTER_IP || cfg.PRINTER_HOST || "";
const PRINTER_PORT = Number(cfg.PRINTER_PORT || 9100);
const ADDRESS = `${PRINTER_IP}:${PRINTER_PORT}`;

if (!APP_URL || !TOKEN) {
  console.error("APP_URL and PRINT_AGENT_TOKEN must both be set in agent/.env.agent");
  process.exit(1);
}
if (!PRINTER_IP) {
  console.error("Set PRINTER_IP in agent/.env.agent — the printer's IP address on the shop network, e.g. 192.168.1.50.");
  console.error("To find it: switch the printer off, hold FEED, switch it on — it prints a settings page showing the IP.");
  process.exit(1);
}

const stamp = () => new Date().toLocaleTimeString("en-GB");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- what staff see in this window -------------------------------------------
// The shop system shows the same guidance in the browser; this copy is for
// whoever is looking at the laptop.
const HELP = {
  ok: ["Printer ready"],
  ok_unverified: ["Printer connected (it does not report paper/cover status)"],
  paper_low: ["Paper nearly finished", "Have a new 80mm roll ready."],
  paper_out: ["OUT OF PAPER", "Open the cover, put in a new 80mm roll, close the cover until it clicks."],
  cover_open: ["COVER OPEN", "Close the printer cover firmly until it clicks."],
  cutter_error: ["PAPER JAM", "Switch the printer OFF, open the cover, remove jammed paper, close it, switch ON."],
  error: ["PRINTER FAULT", "Switch the printer OFF, wait 10 seconds, switch it back ON."],
  offline: ["PRINTER OFFLINE", "Check paper and cover, press FEED once, or switch the printer off and on."],
  unreachable: [
    "PRINTER NOT ANSWERING",
    "1. Is the printer switched ON?  2. Is its network cable plugged in?",
    "3. Switch it OFF, wait 10 seconds, ON, then wait 1 minute.",
    `4. Still failing? Its IP may have changed from ${ADDRESS} — hold FEED while switching on to print its settings, and update PRINTER_IP.`,
  ],
};
const READY = new Set(["ok", "ok_unverified", "paper_low"]);

function announce(state, detail) {
  const [title, ...steps] = HELP[state] || ["Printer status unknown"];
  if (READY.has(state) && state !== "paper_low") {
    console.log(`${stamp()}  ✓ ${title} (${ADDRESS})`);
    return;
  }
  const bar = "=".repeat(64);
  console.log(`\n${bar}\n${stamp()}  !! ${title}${detail ? `  [${detail}]` : ""}`);
  for (const s of steps) console.log(`    ${s}`);
  if (!READY.has(state)) console.log("    Receipts are waiting and will print by themselves once this is fixed.");
  console.log(`${bar}\n`);
}

// --- talking to the printer ----------------------------------------------------

// ESC/POS real-time status (DLE EOT n). Each reply byte has bits 1 and 4 set and
// bits 0 and 7 clear, which is how a genuine reply is recognised.
const isStatusByte = (b) => (b & 0x93) === 0x12;

function parseStatus([printer, offline, error, paper]) {
  if (![printer, offline, error, paper].every(isStatusByte)) return { state: "ok_unverified", detail: "unexpected status reply" };
  if (offline & 0x04) return { state: "cover_open" };
  if (paper & 0x60 || offline & 0x20) return { state: "paper_out" };
  if (error & 0x08) return { state: "cutter_error" };
  if (error & 0x20) return { state: "error", detail: "unrecoverable error" };
  if (error & 0x40) return { state: "error", detail: "head too hot or voltage problem — wait a minute" };
  if (offline & 0x40 || error & 0x04) return { state: "error" };
  if (printer & 0x08) return { state: "offline" };
  if (paper & 0x0c) return { state: "paper_low" };
  return { state: "ok" };
}

// Asks the printer how it is. Never throws.
function queryPrinter() {
  return new Promise((resolve) => {
    const socket = createConnection({ host: PRINTER_IP, port: PRINTER_PORT });
    const bytes = [];
    let connected = false;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(4000);
    socket.on("connect", () => {
      connected = true;
      socket.write(Buffer.from([0x10, 0x04, 1, 0x10, 0x04, 2, 0x10, 0x04, 3, 0x10, 0x04, 4]));
    });
    socket.on("data", (chunk) => {
      bytes.push(...chunk);
      if (bytes.length >= 4) finish(parseStatus(bytes.slice(0, 4)));
    });
    socket.on("timeout", () =>
      finish(connected ? { state: "ok_unverified", detail: "printer does not report status" } : { state: "unreachable", detail: "no answer" })
    );
    socket.on("error", (err) => finish({ state: "unreachable", detail: err.code || err.message }));
    // Something accepted the connection and hung up without answering: not a
    // working printer (a half-booted printer, or the IP now belongs to another device).
    socket.on("close", () => finish({ state: "unreachable", detail: "connection closed without a reply" }));
  });
}

function printBytes(bytes) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: PRINTER_IP, port: PRINTER_PORT });
    const fail = (err) => { socket.destroy(); reject(err); };
    socket.setTimeout(10000);
    socket.on("timeout", () => fail(new Error(`Printer at ${ADDRESS} did not respond`)));
    socket.on("error", fail);
    socket.on("connect", () => socket.write(bytes, () => socket.end()));
    socket.on("close", resolve);
  });
}

// --- talking to the shop system ----------------------------------------------

const auth = { Authorization: `Bearer ${TOKEN}` };
// Without a timeout a stalled connection (shop wifi, a hosting hiccup) would
// hang the loop forever and nothing would print until someone restarted it.
const HTTP_TIMEOUT_MS = 20000;

async function claimJob() {
  const res = await fetch(`${APP_URL}/api/agent/next?agent=${encodeURIComponent(AGENT_NAME)}`, {
    headers: auth,
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (res.status === 204) return null;
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function reportPrinter(printer) {
  const res = await fetch(`${APP_URL}/api/agent/status`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ agent: AGENT_NAME, printer: { ...printer, address: ADDRESS } }),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
}

// Retried, because a lost "printed OK" makes the server hand the same job out
// again two minutes later, and the customer gets a duplicate receipt.
async function ack(id, ok, error) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(`${APP_URL}/api/agent/ack`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ id, ok, error }),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (res.ok || res.status === 404) return;
    } catch {
      // network blip: try again below
    }
    await sleep(1000 * attempt);
  }
  console.error(`${stamp()}  could not confirm job ${id} with the shop system; it may print twice`);
}

// --- main loop --------------------------------------------------------------

let running = true;
process.on("SIGINT", () => { running = false; console.log("\nStopping…"); });
// Log and carry on rather than dying: a crashed agent means no receipts at all.
process.on("unhandledRejection", (err) => console.error(`${stamp()}  unexpected error: ${err?.message || err}`));

console.log("Alterique print agent — keep this window open");
console.log(`  shop system : ${APP_URL}`);
console.log(`  printer     : ${ADDRESS} (network)`);
console.log(`  name        : ${AGENT_NAME}\n`);

const CHECK_EVERY_MS = 10_000; // while healthy; every loop while there is a fault
const REPORT_EVERY_MS = 20_000; // heartbeat to the shop system
let printer = { state: "unknown" };
let lastCheck = 0;
let lastReport = 0;
let reportedState = null;
let appDown = false;

while (running) {
  const now = Date.now();

  // 1. Printer health.
  if (now - lastCheck > CHECK_EVERY_MS || !READY.has(printer.state)) {
    const before = printer.state;
    printer = await queryPrinter();
    lastCheck = Date.now();
    if (printer.state !== before) announce(printer.state, printer.detail);
  }

  try {
    // 2. Tell the shop system (on change, and as a heartbeat).
    if (printer.state !== reportedState || now - lastReport > REPORT_EVERY_MS) {
      await reportPrinter(printer);
      reportedState = printer.state;
      lastReport = Date.now();
    }

    // 3. Print, but only when the printer can actually take it.
    let job = null;
    if (READY.has(printer.state)) job = await claimJob();
    if (appDown) {
      appDown = false;
      console.log(`${stamp()}  ✓ connected to the shop system again`);
    }

    if (job) {
      const bytes = Buffer.from(job.bytesB64, "base64");
      const label = job.kind === "test" ? "test page" : job.orderNo;
      try {
        await printBytes(bytes);
        await ack(job.id, true);
        console.log(`${stamp()}  printed ${label} (${bytes.length} bytes)`);
        lastCheck = 0; // re-check now: the roll may just have run out
      } catch (err) {
        const message = String(err?.message || err);
        await ack(job.id, false, message);
        console.error(`${stamp()}  FAILED ${label}: ${message}`);
        lastCheck = 0;
        await sleep(3000);
      }
      continue; // drain the queue without waiting
    }
  } catch (err) {
    // Shop internet down, or the shop system unreachable.
    if (!appDown) {
      appDown = true;
      const bar = "=".repeat(64);
      console.error(`\n${bar}\n${stamp()}  !! NETWORK DROPPED — cannot reach the shop system`);
      console.error(`    ${String(err?.message || err)}`);
      console.error("    Check this laptop's WiFi and the shop router. Retrying every few seconds…");
      console.error(`${bar}\n`);
      reportedState = null; // report again as soon as we are back
    }
  }
  await sleep(POLL_MS);
}

console.log("Stopped.");
