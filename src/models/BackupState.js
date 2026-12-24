import mongoose from "mongoose";

// One row ("auto") remembering the automatic R2 backups: when the last good one
// was taken (and whether the shop was open then), the last attempt and its error,
// and a short lock so two cron calls at once cannot both run a backup.
const BackupStateSchema = new mongoose.Schema(
  {
    _id: String,
    lastOkAt: Date,
    lastOkWhileOpen: Boolean,
    lastKey: String,
    lastBytes: Number,
    lastAttemptAt: Date,
    lastError: String,
    lockedUntil: Date,
  },
  { versionKey: false, timestamps: true }
);

export default mongoose.models.BackupState || mongoose.model("BackupState", BackupStateSchema);
