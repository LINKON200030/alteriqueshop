import mongoose from "mongoose";

// A queued print job, waiting for the shop's print agent to collect it.
//
// Why a queue at all: the app is hosted, so the server has no route to a printer
// sitting in the shop. The agent on the till PC pulls work
// from here. A queue also means a print survives a jammed printer, a closed
// browser, or the PC being rebooted mid-order — nothing is silently lost.

export const PRINT_STATUSES = ["queued", "printing", "done", "failed"];

const PrintJobSchema = new mongoose.Schema(
  {
    orderNo: { type: String, required: true, index: true },
    copies: { type: [String], default: ["customer", "shop", "tags"] },
    kind: { type: String, default: "order" }, // "order" | "test" | "report"
    reportDate: String, // YYYY-MM-DD, for kind "report" (the daily sales report)

    status: { type: String, enum: PRINT_STATUSES, default: "queued", index: true },
    attempts: { type: Number, default: 0 },
    lastError: String,

    // Set when an agent claims it, so two agents cannot print the same job.
    claimedAt: Date,
    claimedBy: String,
    printedAt: Date,

    requestedBy: String, // which till queued it, for tracing

    // Makes queuing idempotent. "receipts:A-10001" is written in the same
    // transaction as the order, so an order can only ever queue its two receipts
    // once; "req:<id>" is one tap on a till, so a double tap or a retry after a
    // dropped connection finds the job already there instead of printing twice.
    key: String,
  },
  { timestamps: true }
);

PrintJobSchema.index({ key: 1 }, { unique: true, sparse: true, name: "key_unique" });
// Oldest first — receipts must print in the order they were taken.
PrintJobSchema.index({ status: 1, createdAt: 1 });
// Printed jobs are only history; drop them after 90 days so the queue stays small.
PrintJobSchema.index(
  { printedAt: 1 },
  { expireAfterSeconds: 90 * 24 * 60 * 60, partialFilterExpression: { status: "done" } }
);

export default mongoose.models.PrintJob || mongoose.model("PrintJob", PrintJobSchema);

// When each print agent last polled. Updated on every poll, not only when a job
// prints, so a quiet afternoon does not make a healthy agent look offline.
// The agent also reports what the printer itself says (paper out, cover open,
// not answering…), so staff get told exactly what to fix.
const AgentStatusSchema = new mongoose.Schema(
  {
    _id: String,
    lastSeen: Date,
    printerState: String, // a key of PRINTER_HELP in src/lib/printerHelp.js
    printerDetail: String,
    printerSince: Date, // when the current state began
    printerAddress: String, // e.g. 192.168.1.50:9100
  },
  { versionKey: false }
);
export const AgentStatus = mongoose.models.AgentStatus || mongoose.model("AgentStatus", AgentStatusSchema);
