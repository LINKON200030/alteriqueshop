// Alterique print agent.
//
// Runs on the shop laptop. Polls the hosted app for queued print jobs and writes
// the ESC/POS bytes it is handed straight to the thermal printer. Staff never
// see a print dialog, and the browser is not involved at all.
//
//   node agent/print-agent.mjs
//
// It needs its own config file, agent/.env.agent (see agent/.env.agent.example).
// Deliberately dependency-free: only Node built-ins, so it installs on a shop
// laptop with nothing but Node present, and cannot break on an npm update.
//
// Two ways to reach the printer:
//   PRINTER_HOST  — network/WiFi printer, raw TCP on port 9100. Recommended.
//   PRINTER_SHARE — USB printer shared in Windows, e.g. \\\\localhost\\Alterique
//
// Shut it down with Ctrl+C.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { hostname } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));

// --- config -----------------------------------------------------------------
// Parsed by hand rather than with --env-file so the agent runs on older Node.
function loadConfig() {
  const file = join(here, ".env.agent");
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
const PRINTER_HOST = cfg.PRINTER_HOST || "";
const PRINTER_PORT = Number(cfg.PRINTER_PORT || 9100);
const PRINTER_SHARE = cfg.PRINTER_SHARE || "";

if (!APP_URL || !TOKEN) {
  console.error("APP_URL and PRINT_AGENT_TOKEN must both be set in agent/.env.agent");
  process.exit(1);
}
if (!PRINTER_HOST && !PRINTER_SHARE) {
  console.error("Set either PRINTER_HOST (network printer) or PRINTER_SHARE (shared USB printer).");
  process.exit(1);
}

// --- printer transports -----------------------------------------------------

function printOverTcp(bytes) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: PRINTER_HOST, port: PRINTER_PORT });
    const fail = (err) => { socket.destroy(); reject(err); };
    socket.setTimeout(10000);
    socket.on("timeout", () => fail(new Error(`Printer at ${PRINTER_HOST}:${PRINTER_PORT} did not respond`)));
    socket.on("error", fail);
    socket.on("connect", () => socket.write(bytes, () => socket.end()));
    socket.on("close", resolve);
  });
}

// Windows raw printing without native modules: write the bytes straight to the
// printer's share. The printer must be shared (Printer properties -> Sharing)
// and its driver set to pass data through, or Windows will try to reformat it.
function printOverShare(bytes) {
  writeFileSync(PRINTER_SHARE, bytes);
}

async function sendToPrinter(bytes) {
  if (PRINTER_HOST) return printOverTcp(bytes);
  return printOverShare(bytes);
}

// --- app API ----------------------------------------------------------------

const auth = { Authorization: `Bearer ${TOKEN}` };

async function claimJob() {
  const res = await fetch(`${APP_URL}/api/agent/next?agent=${encodeURIComponent(AGENT_NAME)}`, { headers: auth });
  if (res.status === 204) return null;
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function ack(id, ok, error) {
  await fetch(`${APP_URL}/api/agent/ack`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ id, ok, error }),
  }).catch(() => {});
}

// --- main loop --------------------------------------------------------------

const stamp = () => new Date().toLocaleTimeString("en-GB");
let running = true;
let quietSince = null; // avoid filling the log with the same error every 2s

process.on("SIGINT", () => { running = false; console.log("\nStopping…"); });

console.log(`Alterique print agent`);
console.log(`  app     : ${APP_URL}`);
console.log(`  printer : ${PRINTER_HOST ? `${PRINTER_HOST}:${PRINTER_PORT} (network)` : `${PRINTER_SHARE} (windows share)`}`);
console.log(`  name    : ${AGENT_NAME}`);
console.log(`  polling : every ${POLL_MS}ms\n`);

while (running) {
  try {
    const job = await claimJob();
    if (quietSince) { console.log(`${stamp()}  reconnected to the app`); quietSince = null; }

    if (job) {
      const bytes = Buffer.from(job.bytesB64, "base64");
      const label = job.kind === "test" ? "test page" : job.orderNo;
      try {
        await sendToPrinter(bytes);
        await ack(job.id, true);
        console.log(`${stamp()}  printed ${label} (${bytes.length} bytes)`);
      } catch (err) {
        const message = String(err?.message || err);
        await ack(job.id, false, message);
        console.error(`${stamp()}  FAILED ${label}: ${message}`);
        // Breathe before the retry — a printer that is briefly busy, waking from
        // sleep, or mid-reconnect should not burn all three attempts in a second.
        await new Promise((r) => setTimeout(r, 3000));
      }
      continue; // drain the queue without waiting
    }
  } catch (err) {
    // Network blips are normal on shop wifi; log once, not every poll.
    if (!quietSince) {
      quietSince = Date.now();
      console.error(`${stamp()}  cannot reach the app: ${String(err?.message || err)}`);
      console.error(`${stamp()}  will keep retrying quietly…`);
    }
  }
  await new Promise((r) => setTimeout(r, POLL_MS));
}

console.log("Stopped.");
