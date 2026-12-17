// Runs once when the server starts. Starts the watchdog that emails the owner
// about technical faults (src/lib/monitor.js). Node runtime only, never during
// `next build`, and switchable off with MONITOR_IN_PROCESS=0 (serverless hosts:
// use the /api/cron/monitor endpoint instead).
//
// The NEXT_RUNTIME check must wrap the import directly: Next.js compiles this file
// for the Edge runtime too, and only drops Node-only code it can see is unreachable.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    if (process.env.MONITOR_IN_PROCESS === "0" || !process.env.MONGODB_URI) return;
    const { startMonitor } = await import("./lib/monitor");
    startMonitor();
  }
}
