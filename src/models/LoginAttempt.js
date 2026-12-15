import mongoose from "mongoose";

// Brute-force protection for the shared staff password.
//
// Kept in MongoDB rather than process memory on purpose: a hosted deployment runs
// several instances and restarts freely, so an in-memory counter would reset and
// protect nothing. The document id is a salted hash of the client IP, so we rate
// limit without storing anyone's address.

const WINDOW_MS = 15 * 60 * 1000; // failures older than this stop counting
const MAX_FAILURES = 8;
const BASE_LOCK_MS = 15 * 60 * 1000;
const MAX_LOCK_MS = 60 * 60 * 1000;

const LoginAttemptSchema = new mongoose.Schema(
  {
    _id: String,
    count: { type: Number, default: 0 },
    lockouts: { type: Number, default: 0 },
    firstAt: { type: Date, default: Date.now },
    lockedUntil: Date,
    // TTL sweep so the collection cannot grow without bound
    updatedAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 },
  },
  { versionKey: false }
);

const LoginAttempt = mongoose.models.LoginAttempt || mongoose.model("LoginAttempt", LoginAttemptSchema);

// Hash the IP with AUTH_SECRET so the stored key is not reversible to an address.
export async function clientKey(req) {
  const fwd = req.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  const data = new TextEncoder().encode(`${process.env.AUTH_SECRET || ""}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Returns { locked, retryAfterSec }. Call before checking the password.
export async function gateLogin(key) {
  const doc = await LoginAttempt.findById(key).lean();
  if (!doc?.lockedUntil) return { locked: false, retryAfterSec: 0 };
  const remaining = new Date(doc.lockedUntil).getTime() - Date.now();
  if (remaining <= 0) return { locked: false, retryAfterSec: 0 };
  return { locked: true, retryAfterSec: Math.ceil(remaining / 1000) };
}

export async function recordFailure(key) {
  const now = Date.now();
  const doc = await LoginAttempt.findById(key);

  // A fresh record, or one whose window has fully elapsed, starts counting again.
  if (!doc || now - new Date(doc.firstAt).getTime() > WINDOW_MS) {
    await LoginAttempt.findByIdAndUpdate(
      key,
      { count: 1, firstAt: new Date(now), updatedAt: new Date(now), lockedUntil: null, lockouts: doc?.lockouts || 0 },
      { upsert: true }
    );
    return { locked: false, retryAfterSec: 0 };
  }

  const count = (doc.count || 0) + 1;
  if (count < MAX_FAILURES) {
    await LoginAttempt.findByIdAndUpdate(key, { count, updatedAt: new Date(now) });
    return { locked: false, retryAfterSec: 0 };
  }

  // Repeat offenders get progressively longer locks, capped so a wrong guess
  // during a genuinely busy morning cannot shut the till out for the day.
  const lockouts = (doc.lockouts || 0) + 1;
  const lockMs = Math.min(BASE_LOCK_MS * 2 ** (lockouts - 1), MAX_LOCK_MS);
  await LoginAttempt.findByIdAndUpdate(key, {
    count: 0,
    lockouts,
    firstAt: new Date(now),
    lockedUntil: new Date(now + lockMs),
    updatedAt: new Date(now),
  });
  return { locked: true, retryAfterSec: Math.ceil(lockMs / 1000) };
}

export async function clearFailures(key) {
  await LoginAttempt.deleteOne({ _id: key });
}

export default LoginAttempt;
