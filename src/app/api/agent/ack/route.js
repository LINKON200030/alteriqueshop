import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { checkAgent } from "@/lib/agentAuth";
import PrintJob from "@/models/PrintJob";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_ATTEMPTS = 3;

// POST /api/agent/ack — the agent reports what happened. Body: { id, ok, error, requeue }
// requeue: the printer stopped part way (paper ran out, cover opened). The job goes
// back to the queue to print again in full, and that does not use up one of its
// MAX_ATTEMPTS — a busy day with several roll changes must not lose receipts.
export const POST = route(async (req) => {
  const denied = checkAgent(req, NextResponse);
  if (denied) return denied;

  await connectDB();
  const body = await req.json().catch(() => ({}));
  if (!mongoose.isValidObjectId(body.id)) return NextResponse.json({ error: "Bad job id" }, { status: 400 });

  const job = await PrintJob.findById(body.id);
  if (!job) return NextResponse.json({ error: "No such job" }, { status: 404 });

  // Only a job that is out for printing can fail. A late "printed OK" still
  // counts even if the job was meanwhile handed back to the queue: it DID print,
  // and printing it again would give the customer two.
  if (!body.ok && job.status !== "printing") return NextResponse.json({ ok: true, status: job.status });

  if (body.ok) {
    job.status = "done";
    job.printedAt = new Date();
    job.lastError = undefined;
  } else {
    job.lastError = String(body.error || "Printing failed").slice(0, 300);
    // Put it back for another try unless it has already had its chances — a
    // paper jam that is cleared should print, a broken job should not loop.
    if (body.requeue) job.attempts = Math.max(0, (job.attempts || 1) - 1);
    job.status = job.attempts >= MAX_ATTEMPTS ? "failed" : "queued";
    job.claimedAt = undefined;
    job.claimedBy = undefined;
  }
  await job.save();

  return NextResponse.json({ ok: true, status: job.status });
});
