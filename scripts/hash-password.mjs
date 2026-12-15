// Turns a staff password into a scrypt hash for STAFF_PASSWORD_HASH, so the real
// password is never stored in .env.local or a hosting dashboard.
//
//   npm run hash-password
//   npm run hash-password -- "the password"
//
// Paste the printed line into .env.local (or your host's environment settings)
// and remove STAFF_PASSWORD. Changing it signs every till out.
//
// The hash format is produced independently here rather than imported from
// src/lib/password.js, because this package is CommonJS and Node would refuse to
// parse that ESM file. KEEP THE FORMAT BELOW IN STEP WITH src/lib/password.js.

import { scrypt, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const scryptAsync = promisify(scrypt);

// Must match PARAMS/KEYLEN in src/lib/password.js
const PARAMS = { N: 16384, r: 8, p: 1 };
const KEYLEN = 64;
const MIN_LENGTH = 12;

const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hashPassword(plain) {
  const salt = randomBytes(16);
  const dk = await scryptAsync(plain, salt, KEYLEN, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, b64url(salt), b64url(dk)].join(".");
}

async function ask() {
  const rl = createInterface({ input: stdin, output: stdout });
  const answer = await rl.question("New staff password: ");
  rl.close();
  return answer;
}

const supplied = process.argv.slice(2).join(" ").trim();
const password = supplied || (await ask()).trim();

if (!password) {
  console.error("No password given.");
  process.exit(1);
}
if (password.length < MIN_LENGTH) {
  console.error(`Too short — use at least ${MIN_LENGTH} characters. The whole shop shares this one password.`);
  process.exit(1);
}

const hash = await hashPassword(password);

console.log("\nAdd this to .env.local (and delete any STAFF_PASSWORD line):\n");
console.log(`STAFF_PASSWORD_HASH="${hash}"\n`);

if (supplied) {
  console.log("Note: the password was passed as an argument, so it is now in your shell history.");
  console.log("Clear it, or re-run without arguments next time.\n");
}
