// Staff password checking. Node runtime only — imported by API routes, never by
// `src/middleware.js` (which runs on the Edge, where node:crypto does not exist).
//
// Preferred setup is STAFF_PASSWORD_HASH, so the real password is never stored
// anywhere — not in .env.local, not in a deploy dashboard. Generate one with:
//     npm run hash-password
//
// A plaintext STAFF_PASSWORD still works so existing installs don't break, but it
// is compared in constant time and warned about on boot.

import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

// Cost parameters. N=16384 keeps a login around ~100ms on a laptop, which is
// slow enough to make offline guessing expensive and fast enough at the counter.
const PARAMS = { N: 16384, r: 8, p: 1 };
const KEYLEN = 64;

// Encoded with base64url and "." separators, deliberately avoiding "$" and "+/=".
// Next.js runs dotenv EXPANSION over .env.local, so a classic PHC string like
// scrypt$16384$8$1$... has its $16384 / $8 / $1 read as variable references and
// silently blanked. This format survives every env loader and hosting dashboard.
const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

export async function hashPassword(plain) {
  const salt = randomBytes(16);
  const dk = await scryptAsync(plain, salt, KEYLEN, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, b64url(salt), b64url(dk)].join(".");
}

async function verifyScrypt(plain, stored) {
  // "." is current; "$" is accepted so a hash generated before this change still works.
  const parts = stored.includes(".") ? stored.split(".") : stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltEnc, hashEnc] = parts;
  const salt = stored.includes(".") ? fromB64url(saltEnc) : Buffer.from(saltEnc, "base64");
  const expected = stored.includes(".") ? fromB64url(hashEnc) : Buffer.from(hashEnc, "base64");
  const dk = await scryptAsync(plain, salt, expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    // scrypt needs headroom to run the configured cost without throwing
    maxmem: 256 * 1024 * 1024,
  });
  return timingSafeEqual(dk, expected);
}

function sameString(a, b) {
  const ab = Buffer.from(String(a), "utf8");
  const bb = Buffer.from(String(b), "utf8");
  // timingSafeEqual throws on length mismatch, so compare a digest-stable pair
  if (ab.length !== bb.length) {
    timingSafeEqual(ab, ab); // keep the work roughly symmetric
    return false;
  }
  return timingSafeEqual(ab, bb);
}

export function staffCredentialConfigured() {
  return Boolean(process.env.STAFF_PASSWORD_HASH || process.env.STAFF_PASSWORD);
}

export function usingPlaintextCredential() {
  return !process.env.STAFF_PASSWORD_HASH && Boolean(process.env.STAFF_PASSWORD);
}

export async function checkStaffPassword(plain) {
  if (typeof plain !== "string" || !plain) return false;

  const hash = process.env.STAFF_PASSWORD_HASH;
  if (hash) {
    try {
      return await verifyScrypt(plain, hash);
    } catch {
      return false;
    }
  }

  const configured = process.env.STAFF_PASSWORD;
  if (!configured) return false;
  return sameString(plain, configured);
}
