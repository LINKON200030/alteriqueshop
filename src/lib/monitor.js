// The watchdog. Checks the shop's equipment every minute and emails the owner
// (src/lib/alerts.js) when something has been wrong for long enough to matter.
//
// Runs inside the server process (started from src/instrumentation.js). On a
// serverless host, where nothing runs between requests, call GET /api/cron/monitor
// every few minutes from the host's scheduler instead.

import { connectDB } from "@/lib/db";
import PrintJob, { AgentStatus } from "@/models/PrintJob";
import { raiseAlert, clearAlert, withinAlertHours } from "@/lib/alerts";
import { printerHelp, AGENT_OFFLINE_HELP } from "@/lib/printerHelp";

const AGENT_OFFLINE_MS = 3 * 60 * 1000; // a missed minute is a blip; three is a fault
const PRINTER_FAULT_MS = 2 * 60 * 1000; // give staff a moment to change the roll
const STUCK_JOB_MS = 5 * 60 * 1000;
const RECENT_AGENT_MS = 7 * 24 * 60 * 60 * 1000; // ignore agents not used for a week

const steps = (list) => list.map((s, i) => `  ${i + 1}. ${s}`);

export async function runChecks() {
  await connectDB();
  await clearAlert("db-down", "Database connection"); // we got here, so it is reachable
  const now = Date.now();
  const shopOpen = withinAlertHours();
  const report = { shopOpen };

  const agent = await AgentStatus.findOne({ lastSeen: { $gt: new Date(now - RECENT_AGENT_MS) } }).sort({ lastSeen: -1 }).lean();
  const agentOnline = agent && now - new Date(agent.lastSeen).getTime() < AGENT_OFFLINE_MS;
  report.agent = agent ? (agentOnline ? "online" : "offline") : "none";

  if (agent && !agentOnline) {
    if (shopOpen) {
      const mins = Math.round((now - new Date(agent.lastSeen).getTime()) / 60000);
      await raiseAlert("agent-offline", "Printer agent is not running", [
        `The print agent on the shop laptop ("${agent._id}") last checked in ${mins} minutes ago.`,
        "Receipts are queuing and will NOT print until it is running again.",
        "",
        "What staff should do:",
        ...steps(AGENT_OFFLINE_HELP.steps),
      ]);
    }
  } else if (agentOnline) {
    await clearAlert("agent-offline");
  }

  // The printer's own state, as last reported by an online agent.
  if (agentOnline) {
    const state = agent.printerState || "unknown";
    const help = printerHelp(state);
    const since = agent.printerSince ? new Date(agent.printerSince).getTime() : now;
    report.printer = state;
    if (help.severity === "error" && now - since > PRINTER_FAULT_MS) {
      if (shopOpen) {
        await raiseAlert("printer-fault", help.title, [
          `Printer ${agent.printerAddress || ""}: ${help.title} (for ${Math.round((now - since) / 60000)} minutes).`,
          agent.printerDetail ? `Detail: ${agent.printerDetail}` : "",
          "",
          "What staff should do:",
          ...steps(help.steps),
        ]);
      }
    } else if (help.severity !== "error") {
      await clearAlert("printer-fault");
    }
  }

  // Receipts that gave up after repeated attempts in the last day.
  const failed = await PrintJob.countDocuments({ status: "failed", createdAt: { $gt: new Date(now - 24 * 60 * 60 * 1000) } });
  report.failedJobs = failed;
  if (failed > 0) {
    if (shopOpen) {
      await raiseAlert("print-failed", `${failed} receipt${failed === 1 ? "" : "s"} failed to print`, [
        `${failed} print job${failed === 1 ? "" : "s"} failed in the last 24 hours.`,
        "Once the printer is fixed, press “Retry printing” in the warning bar or on the Settings page.",
      ]);
    }
  } else {
    await clearAlert("print-failed");
  }

  // Jobs waiting a long time even though the agent and printer look fine.
  const oldest = await PrintJob.findOne({ status: "queued" }).sort({ createdAt: 1 }).select("createdAt orderNo").lean();
  const stuck = oldest && now - new Date(oldest.createdAt).getTime() > STUCK_JOB_MS;
  report.stuck = Boolean(stuck);
  if (stuck && agentOnline && shopOpen && printerHelp(agent.printerState).severity !== "error") {
    await raiseAlert("print-stuck", "Receipts are waiting but not printing", [
      `The oldest waiting receipt (${oldest.orderNo}) has been queued for ${Math.round((now - new Date(oldest.createdAt).getTime()) / 60000)} minutes,`,
      "although the agent is running. Restart the print agent and the printer.",
    ]);
  } else if (!stuck) {
    await clearAlert("print-stuck");
  }

  // A one-off server error is not something to "resolve": let it lapse quietly
  // after two hours without a repeat, so the Settings page does not show it forever.
  const { default: Alert } = await import("@/models/Alert");
  await Alert.updateOne({ _id: "server-error", active: true, lastSentAt: { $lt: new Date(now - 2 * 60 * 60 * 1000) } }, { $set: { active: false, resolvedAt: new Date() } });

  return report;
}

export function startMonitor() {
  if (global._monitorStarted) return;
  global._monitorStarted = true;
  const tick = () =>
    runChecks().catch(async (err) => {
      console.error("[monitor] check failed:", err?.message);
      const { raiseAlert: raise } = await import("@/lib/alerts");
      await raise("db-down", "Shop system cannot reach its database", [
        "The server could not reach MongoDB during its routine check.",
        `Error: ${err?.message}`,
        "Tills cannot save orders until this is fixed. Check MongoDB Atlas (status, network access list, credentials).",
      ]);
    });
  setTimeout(tick, 30_000).unref?.();
  setInterval(tick, 60_000).unref?.();
  console.log("[monitor] watchdog started (checks every 60s)");
}
