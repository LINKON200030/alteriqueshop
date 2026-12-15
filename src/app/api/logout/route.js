import { NextResponse } from "next/server";
import { COOKIE, clearedCookie } from "@/lib/auth";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, "", clearedCookie());
  return res;
}
