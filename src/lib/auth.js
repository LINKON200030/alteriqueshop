// Staff session handling.
//
// The cookie holds a signed, EXPIRING token — not a bare hash of the password.
// That matters: the old scheme produced one value that never changed, so a cookie
// copied off the till once would have worked forever and could not be revoked.
//
// Everything here uses Web Crypto only, because `src/middleware.js` runs in the
// Edge runtime where `node:crypto` is unavailable. Password hashing (which needs
// scrypt) therefore lives separately in `src/lib/password.js`, Node-only.

export const COOKIE = "alt_session";

// A session lasts one long shop day, and slides forward while the till is in use.
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const REFRESH_AFTER_MS = SESSION_TTL_MS / 2;

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// The signing key folds in the staff credential, so changing AUTH_SECRET *or* the
// staff password signs every till out — the one good property the old scheme had.
async function signingKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  const credential = process.env.STAFF_PASSWORD_HASH || process.env.STAFF_PASSWORD || "";
  return crypto.subtle.importKey(
    "raw",
    enc.encode(`${secret}:${credential}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

// Compares in constant time so a signature can't be guessed byte by byte.
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function createSessionToken(now = Date.now()) {
  const body = b64url(enc.encode(JSON.stringify({ v: 1, iat: now, exp: now + SESSION_TTL_MS })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

// Returns the payload for a valid, unexpired token, or null for anything else.
// Never throws — a malformed cookie must read as "not signed in", not a 500.
export async function readSessionToken(token, now = Date.now()) {
  if (typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot < 1 || dot === token.length - 1) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);

  let expected, given;
  try {
    expected = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(), enc.encode(body)));
    given = unb64url(sig);
  } catch {
    return null;
  }
  if (!sameBytes(expected, given)) return null;

  let payload;
  try {
    payload = JSON.parse(dec.decode(unb64url(body)));
  } catch {
    return null;
  }
  if (!payload || payload.v !== 1) return null;
  if (typeof payload.exp !== "number" || typeof payload.iat !== "number") return null;
  if (now >= payload.exp) return null;
  return payload;
}

// `secure` is driven by env rather than NODE_ENV alone so a self-hosted HTTP till
// still works, while anything deployed over HTTPS gets the flag.
export function sessionCookie() {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_INSECURE !== "1" && process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export function clearedCookie() {
  return { ...sessionCookie(), maxAge: 0 };
}
