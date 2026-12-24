import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import { buildReport, reportQuery } from "@/lib/report";

export const dynamic = "force-dynamic";

// GET /api/reports?period=daily|weekly|monthly&date=YYYY-MM-DD
export const GET = route(async (req) => {
  const { period, date } = reportQuery(req.nextUrl.searchParams);
  return NextResponse.json(await buildReport(period, date));
});
