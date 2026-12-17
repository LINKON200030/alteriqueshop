import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import { checkAgent } from "@/lib/agentAuth";
import { AgentStatus } from "@/models/PrintJob";
import { PRINTER_HELP } from "@/lib/printerHelp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// POST /api/agent/status — the agent reports what the printer says.
// Body: { agent, printer: { state, detail, address } }. Doubles as a heartbeat,
// so the agent stays "online" even while it holds jobs back for a printer fault.
export const POST = route(async (req) => {
  const denied = checkAgent(req, NextResponse);
  if (denied) return denied;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const agent = String(body.agent || "print-agent").slice(0, 60);
  const state = String(body.printer?.state || "unknown");
  if (!PRINTER_HELP[state]) throw new HttpError(400, "Unknown printer state");
  const now = new Date();

  // printerSince only moves when the state changes, so "out of paper for 7 minutes" is measurable.
  await AgentStatus.updateOne(
    { _id: agent },
    [
      {
        $set: {
          lastSeen: now,
          printerSince: { $cond: [{ $eq: ["$printerState", state] }, { $ifNull: ["$printerSince", now] }, now] },
          printerState: state,
          printerDetail: String(body.printer?.detail || "").slice(0, 200),
          printerAddress: String(body.printer?.address || "").slice(0, 60),
        },
      },
    ],
    { upsert: true }
  );
  return NextResponse.json({ ok: true });
});
