import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { route } from "@/lib/route";
import PrintJob, { AgentStatus } from "@/models/PrintJob";
import { printerHelp, AGENT_OFFLINE_HELP } from "@/lib/printerHelp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const AGENT_OFFLINE_MS = 60_000; // the agent checks in every few seconds
const RECENT_AGENT_MS = 7 * 24 * 60 * 60 * 1000;

// GET /api/status — everything the warning bar on every page needs, in one call.
// Kept cheap: three indexed lookups.
export const GET = route(async () => {
  await connectDB();
  const now = Date.now();
  const [agent, failed, waitingOldest] = await Promise.all([
    AgentStatus.findOne({ lastSeen: { $gt: new Date(now - RECENT_AGENT_MS) } }).sort({ lastSeen: -1 }).lean(),
    PrintJob.countDocuments({ status: "failed", createdAt: { $gt: new Date(now - 24 * 60 * 60 * 1000) } }),
    PrintJob.findOne({ status: "queued" }).sort({ createdAt: 1 }).select("createdAt").lean(),
  ]);

  const warnings = [];
  const agentOnline = agent && now - new Date(agent.lastSeen).getTime() < AGENT_OFFLINE_MS;
  if (!agent && waitingOldest) {
    // Nothing has ever collected receipts on this system (or not for a week).
    warnings.push({
      key: "agent",
      severity: "error",
      title: "Receipts are waiting, but no printer agent is connected",
      steps: ["Restart the till PC: the printer agent starts by itself with Windows.", "If it has never been set up, follow GO-LIVE.md (the manager’s job)."],
    });
  } else if (agent && !agentOnline) {
    warnings.push({ key: "agent", ...AGENT_OFFLINE_HELP, since: agent.lastSeen });
  } else if (agentOnline) {
    const help = printerHelp(agent.printerState);
    if (help.severity !== "ok") {
      warnings.push({ key: "printer", ...help, since: agent.printerSince, detail: agent.printerDetail, address: agent.printerAddress });
    }
  }
  if (failed > 0) {
    warnings.push({
      key: "failed",
      severity: "warn",
      title: `${failed} receipt${failed === 1 ? "" : "s"} did not print`,
      steps: ["Fix the printer problem first (see above), then press Retry printing."],
      action: "retry",
    });
  }

  return NextResponse.json({
    ok: true,
    agent: agent ? { name: agent._id, online: Boolean(agentOnline), lastSeen: agent.lastSeen, printer: agent.printerState || "unknown" } : null,
    printsWaiting: waitingOldest ? { oldestSec: Math.round((now - new Date(waitingOldest.createdAt).getTime()) / 1000) } : null,
    failed,
    warnings,
  });
});
