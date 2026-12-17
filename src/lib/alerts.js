// Emails the owner about technical faults. Node only. Never throws — an alert
// failing must never break the request that noticed the problem.
//
// Recipients: ALERT_EMAIL (comma-separated). Needs SMTP set up (src/lib/mailer.js);
// without it, alerts are still recorded (Settings page) and logged to the console.

import Alert from "@/models/Alert";
import { sendMail, mailConfigured } from "@/lib/mailer";
import { fmtDateTime } from "@/lib/dates";

const REMIND_MS = 2 * 60 * 60 * 1000; // repeat an unresolved alert at most every 2h
// Fallback when the database itself is down and cannot record the alert.
const memory = global._alertMemory || (global._alertMemory = new Map());

function recipients() {
  return String(process.env.ALERT_EMAIL || "").split(",").map((s) => s.trim()).filter(Boolean);
}

async function deliver(subject, lines) {
  const body = [...lines, "", `Time: ${fmtDateTime(new Date())}`, process.env.APP_URL ? `Shop system: ${process.env.APP_URL}/settings` : ""]
    .filter((l) => l !== undefined)
    .join("\n");
  const to = recipients();
  if (!to.length || !mailConfigured()) {
    console.warn(`[alert] ${subject}\n${body}\n(not emailed: ${!to.length ? "ALERT_EMAIL" : "SMTP"} not set)`);
    return false;
  }
  try {
    await sendMail({ to, subject: `[Alterique] ${subject}`, text: body });
    return true;
  } catch (err) {
    console.error(`[alert] could not email "${subject}":`, err.message);
    return false;
  }
}

// Raise (or keep raised) an alert. Emails when it first starts, then at most every 2h.
export async function raiseAlert(key, subject, lines = []) {
  try {
    const now = new Date();
    let shouldSend = false;
    try {
      // Matches only if not already active, or active but not emailed for 2h.
      // If it IS active and recent, the upsert collides with the existing _id
      // (E11000) — which simply means "already reported, stay quiet".
      await Alert.findOneAndUpdate(
        { _id: key, $or: [{ active: { $ne: true } }, { lastSentAt: { $lt: new Date(now - REMIND_MS) } }] },
        [{ $set: { since: { $cond: [{ $eq: ["$active", true] }, "$since", now] }, active: true, lastSentAt: now, subject, detail: lines.join("\n") } }],
        { upsert: true, new: true }
      );
      shouldSend = true;
    } catch (err) {
      if (err?.code === 11000) return false;
      // Database unavailable: throttle in memory instead.
      const last = memory.get(key) || 0;
      if (now - last < REMIND_MS) return false;
      memory.set(key, now.getTime());
      shouldSend = true;
    }
    if (shouldSend) return deliver(subject, lines);
    return false;
  } catch (err) {
    console.error("[alert] raise failed:", err?.message);
    return false;
  }
}

// Mark an alert resolved; emails "Resolved: …" if it had been raised.
export async function clearAlert(key, message) {
  try {
    if (memory.has(key)) {
      memory.delete(key);
      await deliver(`Resolved: ${message || key}`, ["The problem has cleared."]);
    }
    const was = await Alert.findOneAndUpdate({ _id: key, active: true }, { $set: { active: false, resolvedAt: new Date() } }).lean();
    if (was) {
      const mins = Math.round((Date.now() - new Date(was.since).getTime()) / 60000);
      await deliver(`Resolved: ${was.subject}`, [`This is working again. It lasted about ${mins} minute${mins === 1 ? "" : "s"}.`]);
    }
  } catch (err) {
    console.error("[alert] clear failed:", err?.message);
  }
}

// Is it shop hours? Equipment alerts (printer, agent) only go out then — the
// laptop being switched off at night is not a fault. ALERT_HOURS="08:30-18:30",
// ALERT_DAYS="1-6" (1 = Monday … 7 = Sunday). Server/database faults ignore this.
export function withinAlertHours(date = new Date()) {
  const [from, to] = String(process.env.ALERT_HOURS || "08:30-18:30").split("-");
  const [d1, d2] = String(process.env.ALERT_DAYS || "1-6").split("-").map(Number);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const day = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[get("weekday")];
  const mins = Number(get("hour")) * 60 + Number(get("minute"));
  const toMins = (s) => { const [h, m] = String(s || "0:0").split(":").map(Number); return h * 60 + (m || 0); };
  return day >= (d1 || 1) && day <= (d2 || d1 || 7) && mins >= toMins(from) && mins < toMins(to);
}
