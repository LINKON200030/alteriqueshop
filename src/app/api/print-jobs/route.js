import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import PrintJob from "@/models/PrintJob";
import Order from "@/models/Order";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VALID_COPIES = ["customer", "shop", "tags"];

// GET /api/print-jobs — recent jobs, so the till can show the queue's health.
export async function GET() {
  await connectDB();
  const jobs = await PrintJob.find({}).sort({ createdAt: -1 }).limit(20).lean();
  const waiting = await PrintJob.countDocuments({ status: "queued" });
  const failed = await PrintJob.countDocuments({ status: "failed" });

  // If nothing has been collected recently the agent is probably not running —
  // worth surfacing, because otherwise prints just silently pile up.
  const lastSeen = await PrintJob.findOne({ claimedAt: { $ne: null } }).sort({ claimedAt: -1 }).select("claimedAt claimedBy").lean();

  return NextResponse.json({ jobs, waiting, failed, agentLastSeen: lastSeen?.claimedAt || null, agentName: lastSeen?.claimedBy || null });
}

// POST /api/print-jobs — queue a print. Body: { orderNo, copies[] } or { kind: "test" }
export async function POST(req) {
  await connectDB();
  const body = await req.json().catch(() => ({}));

  if (body.kind === "test") {
    const job = await PrintJob.create({ orderNo: "TEST", copies: [], kind: "test" });
    return NextResponse.json(job, { status: 201 });
  }

  const orderNo = String(body.orderNo || "").trim();
  if (!orderNo) return NextResponse.json({ error: "Which order?" }, { status: 400 });

  // Fail here rather than letting the agent discover it — the till can then
  // tell staff immediately instead of the receipt never appearing.
  const order = await Order.findOne({ orderNo }).select("_id").lean();
  if (!order) return NextResponse.json({ error: `No order ${orderNo}` }, { status: 404 });

  const copies = (Array.isArray(body.copies) ? body.copies : []).filter((c) => VALID_COPIES.includes(c));
  if (!copies.length) return NextResponse.json({ error: "Choose at least one copy to print" }, { status: 400 });

  const job = await PrintJob.create({ orderNo, copies, kind: "order" });
  return NextResponse.json(job, { status: 201 });
}
