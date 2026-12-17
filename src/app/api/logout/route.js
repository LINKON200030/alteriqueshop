import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import { COOKIE, clearedCookie } from "@/lib/auth";

export const POST = route(async () => {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, "", clearedCookie());
  return res;
});
