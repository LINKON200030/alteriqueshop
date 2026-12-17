import { NextResponse } from "next/server";
import { route, HttpError } from "@/lib/route";
import { runChecks } from "@/lib/monitor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/cron/monitor — run the watchdog once. For hosts where the server does
// not run continuously (e.g. Vercel Cron). Authorization: Bearer CRON_SECRET.
export const GET = route(async (req) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new HttpError(503, "CRON_SECRET is not set");
  if ((req.headers.get("authorization") || "") !== `Bearer ${secret}`) throw new HttpError(401, "Bad cron secret");
  return NextResponse.json(await runChecks());
});
