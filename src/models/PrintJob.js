import mongoose from "mongoose";

// A queued print job, waiting for the shop's print agent to collect it.
//
// Why a queue at all: the app is hosted, so the server has no route to a printer
// sitting on a USB cable in the shop. The agent on the shop laptop pulls work
// from here. A queue also means a print survives a jammed printer, a closed
// browser, or the laptop being rebooted mid-order — nothing is silently lost.

export const PRINT_STATUSES = ["queued", "printing", "done", "failed"];

const PrintJobSchema = new mongoose.Schema(
  {
    orderNo: { type: String, required: true, index: true },
    copies: { type: [String], default: ["customer", "shop", "tags"] },
    kind: { type: String, default: "order" }, // "order" | "test"

    status: { type: String, enum: PRINT_STATUSES, default: "queued", index: true },
    attempts: { type: Number, default: 0 },
    lastError: String,

    // Set when an agent claims it, so two agents cannot print the same job.
    claimedAt: Date,
    claimedBy: String,
    printedAt: Date,

    requestedBy: String, // which till queued it, for tracing
  },
  { timestamps: true }
);

// Oldest first — receipts must print in the order they were taken.
PrintJobSchema.index({ status: 1, createdAt: 1 });

export default mongoose.models.PrintJob || mongoose.model("PrintJob", PrintJobSchema);
