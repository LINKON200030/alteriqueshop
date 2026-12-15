import mongoose from "mongoose";

// Money actually received, recorded on the day it was taken.
//
// The Order's `paid` field alone could not answer "what is in the drawer today?":
// a balance settled at collection belongs to the day it was handed over, not the
// day the order was written. Each movement of money gets its own row here, so the
// daily report can be reconciled against the till.

export const METHODS = ["card", "cash", "transfer"];
export const KINDS = ["deposit", "balance", "full", "refund"];

const PaymentSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    orderNo: { type: String, required: true },
    customerNo: String,
    customerName: String,

    // Pence. Negative for a refund, so sums stay honest without special-casing.
    amount: { type: Number, required: true },
    method: { type: String, enum: METHODS, required: true },
    kind: { type: String, enum: KINDS, required: true },

    // When the money changed hands. Indexed because every report filters on it.
    at: { type: Date, default: Date.now, index: true },
    note: String,
  },
  { timestamps: true }
);

PaymentSchema.index({ at: -1, method: 1 });

export default mongoose.models.Payment || mongoose.model("Payment", PaymentSchema);
