import mongoose from "mongoose";

// One row per kind of technical problem ("agent-offline", "printer-fault"…).
// `active` while the problem lasts; used so the owner gets ONE email when it
// starts, a reminder every couple of hours, and one when it is resolved — not an
// email every minute, and not one per server instance.
const AlertSchema = new mongoose.Schema(
  {
    _id: String,
    active: { type: Boolean, default: false },
    since: Date,
    lastSentAt: Date,
    resolvedAt: Date,
    subject: String,
    detail: String,
  },
  { versionKey: false, timestamps: true }
);

export default mongoose.models.Alert || mongoose.model("Alert", AlertSchema);
