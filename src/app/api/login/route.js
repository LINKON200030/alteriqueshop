import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import { connectDB } from "@/lib/db";
import { COOKIE, createSessionToken, sessionCookie } from "@/lib/auth";
import { checkStaffPassword, staffCredentialConfigured } from "@/lib/password";
import { clientKey, gateLogin, recordFailure, clearFailures } from "@/models/LoginAttempt";

export const runtime = "nodejs"; // scrypt and mongoose both need Node, not Edge

export const POST = route(async (req) => {
  if (!staffCredentialConfigured() || !process.env.AUTH_SECRET) {
    return NextResponse.json(
      { error: "Sign-in is not configured. Set STAFF_PASSWORD_HASH and AUTH_SECRET." },
      { status: 500 }
    );
  }

  const { password } = await req.json().catch(() => ({}));

  await connectDB();
  const key = await clientKey(req);

  // Refuse before doing any password work, so a locked client cannot keep
  // spending server CPU on scrypt.
  const gate = await gateLogin(key);
  if (gate.locked) {
    return NextResponse.json(
      { error: `Too many attempts. Try again in ${Math.ceil(gate.retryAfterSec / 60)} minutes.` },
      { status: 429, headers: { "Retry-After": String(gate.retryAfterSec) } }
    );
  }

  if (!(await checkStaffPassword(password))) {
    const after = await recordFailure(key);
    if (after.locked) {
      return NextResponse.json(
        { error: `Too many attempts. Try again in ${Math.ceil(after.retryAfterSec / 60)} minutes.` },
        { status: 429, headers: { "Retry-After": String(after.retryAfterSec) } }
      );
    }
    return NextResponse.json({ error: "Wrong password" }, { status: 401 });
  }

  await clearFailures(key);

  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, await createSessionToken(), sessionCookie());
  return res;
});
