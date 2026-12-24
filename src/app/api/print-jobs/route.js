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

// One tap on a till = one job, however many times the request arrives. The till
// sends a fresh requestRef per tap; a double tap or a retry after a dropped
// connection sends the same one and gets the job that already exists.
async function createOnce(doc, requestRef) {
  const key = typeof requestRef === "string" && /^[\w-]{8,64}$/.test(requestRef) ? `req:${requestRef}` : undefined;
  if (!key) return { job: await PrintJob.create(doc), repeated: false };
  try {
    return { job: await PrintJob.create({ ...doc, key }), repeated: false };
  } catch (err) {
    if (err?.code !== 11000) throw err;
    const job = await PrintJob.findOne({ key }).lean();
    if (!job) throw err;
    return { job, repeated: true };
  }
}

// POST /api/print-jobs — queue a print on the roll printer. Body: { orderNo, copies[], requestRef },
// { kind: "test" } or { kind: "report", date: "YYYY-MM-DD" } for the daily sales report.
// The two receipts of a new order are NOT queued here: POST /api/orders queues them.
export const POST = route(async (req) => {
  await connectDB();
  const body = await req.json().catch(() => ({}));

  if (body.kind === "test") {
    const { job, repeated } = await createOnce({ orderNo: "TEST", copies: [], kind: "test" }, body.requestRef);
    return NextResponse.json({ ...(job.toObject?.() || job), repeated }, { status: repeated ? 200 : 201 });
  }

  if (body.kind === "report") {
    const date = validDate(body.date);
    if (!date) return NextResponse.json({ error: "Choose a date for the report" }, { status: 400 });
    const { job, repeated } = await createOnce({ orderNo: `Report ${date}`, copies: [], kind: "report", reportDate: date }, body.requestRef);
    return NextResponse.json({ ...(job.toObject?.() || job), repeated }, { status: repeated ? 200 : 201 });
  }

  const orderNo = String(body.orderNo || "").trim();
  if (!orderNo) return NextResponse.json({ error: "Which order?" }, { status: 400 });

  // Fail here rather than letting the agent discover it — the till can then
  // tell staff immediately instead of the receipt never appearing.
  const order = await Order.findOne({ orderNo }).select("_id").lean();
  if (!order) return NextResponse.json({ error: `No order ${orderNo}` }, { status: 404 });

  const copies = (Array.isArray(body.copies) ? body.copies : []).filter((c) => VALID_COPIES.includes(c));
  if (!copies.length) return NextResponse.json({ error: "Choose at least one copy to print" }, { status: 400 });

  // Always printed in the same order: customer copy, shop copy, tags.
  copies.sort((a, b) => VALID_COPIES.indexOf(a) - VALID_COPIES.indexOf(b));
  const { job, repeated } = await createOnce({ orderNo, copies: [...new Set(copies)], kind: "order" }, body.requestRef);
  return NextResponse.json({ ...(job.toObject?.() || job), repeated }, { status: repeated ? 200 : 201 });
});
