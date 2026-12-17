import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import PrintJob from "@/models/PrintJob";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// POST /api/print-jobs/retry — put failed jobs back in the queue.
//
// Needed because a job that exhausted its attempts stays failed: once staff have
// cleared the jam or switched the printer on, there must be a way to get the
// receipt out without re-taking the order.
export const POST = route(async (req) => {
  await connectDB();
  const body = await req.json().catch(() => ({}));
  if (body.id && !mongoose.isValidObjectId(body.id)) return NextResponse.json({ error: "Bad job id" }, { status: 400 });
  const filter = body.id ? { _id: body.id, status: "failed" } : { status: "failed" };

  const result = await PrintJob.updateMany(filter, {
    $set: { status: "queued", attempts: 0 },
    $unset: { claimedAt: "", claimedBy: "", lastError: "" },
  });

  return NextResponse.json({ ok: true, requeued: result.modifiedCount });
});
