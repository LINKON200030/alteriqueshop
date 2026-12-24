import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import { connectDB } from "@/lib/db";
import { checkAgent } from "@/lib/agentAuth";
import PrintJob, { AgentStatus } from "@/models/PrintJob";
import Order from "@/models/Order";
import Customer from "@/models/Customer";
import { getSettings } from "@/models/Settings";
import { buildReport } from "@/lib/report";
import { renderDailyReport, renderJob, renderTestPage } from "@/lib/escpos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// If an agent dies mid-job the row would sit in "printing" forever, so anything
// claimed longer ago than this is handed out again. Long: the agent waits for the
// impact printer to finish a job (a slip with many tags can take two minutes),
// and handing it out again while it is still printing would print it twice. An
// agent that restarts releases its own jobs at once (?fresh=1), so a crash does
// not leave receipts waiting this long.
const STALE_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;

// GET /api/agent/next — claim the oldest queued job and return it as ESC/POS bytes.
// 204 when there is nothing to do.
export const GET = route(async (req) => {
  const denied = checkAgent(req, NextResponse);
  if (denied) return denied;

  await connectDB();
  const agent = (req.nextUrl.searchParams.get("agent") || "print-agent").slice(0, 60);

  // Heartbeat: proves the agent is alive even when there is nothing to print.
  await AgentStatus.updateOne({ _id: agent }, { $set: { lastSeen: new Date() } }, { upsert: true });

  // The agent has just started: anything it had claimed before it stopped never
  // finished, so put it straight back in the queue.
  if (req.nextUrl.searchParams.get("fresh") === "1") {
    await PrintJob.updateMany({ status: "printing", claimedBy: agent }, { $set: { status: "queued" }, $unset: { claimedAt: "", claimedBy: "" } });
  }

  // Return abandoned jobs to the queue before looking for new work.
  await PrintJob.updateMany(
    { status: "printing", claimedAt: { $lt: new Date(Date.now() - STALE_MS) }, attempts: { $lt: MAX_ATTEMPTS } },
    { $set: { status: "queued" }, $unset: { claimedAt: "", claimedBy: "" } }
  );
  // Anything that has already failed repeatedly stops being retried, so one bad
  // job cannot block the queue behind it forever.
  await PrintJob.updateMany(
    { status: "printing", claimedAt: { $lt: new Date(Date.now() - STALE_MS) }, attempts: { $gte: MAX_ATTEMPTS } },
    { $set: { status: "failed", lastError: "Gave up after repeated attempts" } }
  );

  // Atomic claim — two agents can run without printing the same receipt twice.
  const job = await PrintJob.findOneAndUpdate(
    { status: "queued" },
    { $set: { status: "printing", claimedAt: new Date(), claimedBy: agent }, $inc: { attempts: 1 } },
    { sort: { createdAt: 1 }, new: true }
  );
  if (!job) return new NextResponse(null, { status: 204 });

  const shop = await getSettings();

  try {
    let bytes;
    if (job.kind === "test") {
      bytes = renderTestPage(shop);
    } else if (job.kind === "report") {
      // Figures are read as it prints, so a slip that waited for paper is up to date.
      bytes = renderDailyReport({ report: await buildReport("daily", job.reportDate), shop });
    } else {
      const order = await Order.findOne({ orderNo: job.orderNo }).lean();
      if (!order) throw new Error(`Order ${job.orderNo} no longer exists`);
      const customer = await Customer.findById(order.customer).lean();
      bytes = renderJob({ order, customer, shop, copies: job.copies });
    }

    return NextResponse.json({
      id: String(job._id),
      orderNo: job.orderNo,
      kind: job.kind,
      bytesB64: Buffer.from(bytes).toString("base64"),
    });
  } catch (err) {
    // Rendering failed — that is our bug, not the printer's. Fail it outright
    // rather than handing the agent something it cannot print.
    job.status = "failed";
    job.lastError = String(err?.message || err).slice(0, 300);
    await job.save();
    return new NextResponse(null, { status: 204 });
  }
});
