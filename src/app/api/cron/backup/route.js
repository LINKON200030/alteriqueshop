import { NextResponse } from "next/server";
import { route, HttpError } from "@/lib/route";
import { connectDB } from "@/lib/db";
import { uploadBackup, r2Configured } from "@/lib/backup";
import { backupDue } from "@/lib/backupSchedule";
import { raiseAlert, clearAlert, withinAlertHours } from "@/lib/alerts";
import BackupState from "@/models/BackupState";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const LOCK_MS = 10 * 60 * 1000;

// GET /api/cron/backup — called every hour by Vercel Cron (vercel.json), with
// Authorization: Bearer CRON_SECRET. Saves a backup to the private R2 bucket when
// one is due (every 2 hours while the shop is open, once after closing: see
// src/lib/backupSchedule.js; shop hours are ALERT_HOURS / ALERT_DAYS).
// ?force=1 takes one now regardless (for a test, or before a risky change).
// A failure emails ALERT_EMAIL; the next success emails "Resolved".
export const GET = route(async (req) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new HttpError(503, "CRON_SECRET is not set");
  if ((req.headers.get("authorization") || "") !== `Bearer ${secret}`) throw new HttpError(401, "Bad cron secret");

  const now = new Date();
  const open = withinAlertHours(now);
  const force = req.nextUrl.searchParams.get("force") === "1";
  await connectDB();
  const state = await BackupState.findById("auto").lean();
  const plan = force ? { due: true, why: "asked for" } : backupDue({ now, open, state });
  if (!plan.due) return NextResponse.json({ ran: false, why: plan.why, lastOkAt: state?.lastOkAt || null });

  if (!r2Configured()) {
    await raiseAlert("backup-failed", "Backup FAILED: the backup store is not set up", [
      "The automatic backup could not run: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET",
      "must be set in Vercel (see GO-LIVE.md).",
      "Until then the only backup is Atlas's own daily snapshot.",
    ]);
    throw new HttpError(503, "Backups are not set up (R2 settings missing)");
  }

  // Only one backup at a time, even if two cron calls overlap.
  try {
    await BackupState.findOneAndUpdate(
      { _id: "auto", $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: null }, { lockedUntil: { $lt: now } }] },
      { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS), lastAttemptAt: now } },
      { upsert: true }
    );
  } catch (err) {
    if (err?.code === 11000) return NextResponse.json({ ran: false, why: "a backup is already running" });
    throw err;
  }

  try {
    const result = await uploadBackup();
    await BackupState.updateOne(
      { _id: "auto" },
      { $set: { lastOkAt: now, lastOkWhileOpen: open, lastKey: result.key, lastBytes: result.bytes, lastError: null, lockedUntil: null } }
    );
    await clearAlert("backup-failed", "Backup");
    return NextResponse.json({ ran: true, why: plan.why, ...result });
  } catch (err) {
    const message = String(err?.message || err).slice(0, 300);
    await BackupState.updateOne({ _id: "auto" }, { $set: { lastError: message, lockedUntil: null } }).catch(() => {});
    await raiseAlert("backup-failed", "Backup FAILED", [
      `The automatic backup to Cloudflare R2 did not complete: ${message}`,
      "",
      "Nothing is lost: the shop keeps working, and the hourly check will try again.",
      "If this email keeps coming: check the R2 keys and bucket in Vercel (GO-LIVE.md, Backups).",
      state?.lastOkAt ? `Last good backup: ${new Date(state.lastOkAt).toISOString()} (${state.lastKey || ""})` : "There is no good backup yet.",
    ]);
    throw new HttpError(502, "Backup failed: " + message);
  }
});
