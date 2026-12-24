import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import { connectDB } from "@/lib/db";
import PrintJob, { AgentStatus } from "@/models/PrintJob";
import Order from "@/models/Order";
import { validDate } from "@/lib/report";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VALID_COPIES = ["customer", "shop", "tags"];

// GET /api/print-jobs — recent jobs, so the till can show the queue's health.
export const GET = route(async () => {
  await connectDB();
  // The agent records a heartbeat on every poll (every couple of seconds), so a
  // stale lastSeen really does mean it has stopped — not just that nobody printed.
  const [jobs, waiting, failed, agent] = await Promise.all([
    PrintJob.find({}).sort({ createdAt: -1 }).limit(20).lean(),
    PrintJob.countDocuments({ status: "queued" }),
    PrintJob.countDocuments({ status: "failed" }),
    AgentStatus.findOne({}).sort({ lastSeen: -1 }).lean(),
  ]);

  return NextResponse.json({ jobs, waiting, failed, agentLastSeen: agent?.lastSeen || null, agentName: agent?._id || null, printerState: agent?.printerState || null, printerAddress: agent?.printerAddress || null });
});

// POST /api/print-jobs — queue a print. Body: { orderNo, copies[] }, { kind: "test" }
// or { kind: "report", date: "YYYY-MM-DD" } for the daily sales report.
export const POST = route(async (req) => {
  await connectDB();
  const body = await req.json().catch(() => ({}));

  if (body.kind === "test") {
    const job = await PrintJob.create({ orderNo: "TEST", copies: [], kind: "test" });
    return NextResponse.json(job, { status: 201 });
  }

  if (body.kind === "report") {
    const date = validDate(body.date);
    if (!date) return NextResponse.json({ error: "Choose a date for the report" }, { status: 400 });
    const job = await PrintJob.create({ orderNo: `Report ${date}`, copies: [], kind: "report", reportDate: date });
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
});
