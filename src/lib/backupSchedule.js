// When is an automatic backup due? Kept on its own (no database, no network) so
// the rule is easy to read and to test.
//
// The cron calls /api/cron/backup every hour. A backup is taken:
//   - while the shop is open: when the last good one is 2 hours old (or there is none);
//   - after closing: once, if the last good one was taken while the shop was open
//     (so the evening's last orders are always in a backup, and closed days add nothing).
// A failed attempt changes nothing here, so the next hourly call simply tries again.

export const OPEN_EVERY_MS = 2 * 60 * 60 * 1000;
const SLACK_MS = 10 * 60 * 1000; // an hourly cron that fires a few minutes early still counts

// state: { lastOkAt: Date|null, lastOkWhileOpen: boolean }
export function backupDue({ now = new Date(), open, state }) {
  const last = state?.lastOkAt ? new Date(state.lastOkAt).getTime() : 0;
  if (!last) return { due: true, why: "no backup yet" };
  if (open) {
    const age = now.getTime() - last;
    return age >= OPEN_EVERY_MS - SLACK_MS ? { due: true, why: "every 2 hours while open" } : { due: false, why: "last backup is under 2 hours old" };
  }
  return state.lastOkWhileOpen ? { due: true, why: "once after closing" } : { due: false, why: "closed, and already backed up since closing" };
}
