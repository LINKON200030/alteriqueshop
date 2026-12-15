import mongoose from "mongoose";

export const STATUSES = ["received", "in_progress", "ready", "collected", "cancelled"];
export const STATUS_LABEL = {
  received: "Received",
  in_progress: "In progress",
  ready: "Ready to collect",
  collected: "Collected",
  cancelled: "Cancelled",
};

const ItemSchema = new mongoose.Schema(
  {
    service: { type: mongoose.Schema.Types.ObjectId, ref: "Service" },
    name: String, // copied from the service at the time of sale, so old receipts never change
    category: String,
    unitPrice: Number, // pence
    // "fixed" came from the price list; "variable" was quoted at the counter.
    priceType: { type: String, default: "fixed" },
    qty: { type: Number, default: 1, min: 1 },
    tagNo: String, // first tag of this line, e.g. A-10482-1
    tagNos: [String], // one per garment: qty 2 -> ["A-10482-1", "A-10482-2"]
    note: String,
  },
  { _id: false }
);

const OrderSchema = new mongoose.Schema(
  {
    orderNo: { type: String, required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
    // Snapshot of the customer at order time (for receipts and fast lists)
    customerNo: String,
    customerName: String,
    customerPhone: String,

    items: { type: [ItemSchema], validate: (v) => v.length > 0 },
    garmentNotes: String,
    photos: [String], // URLs (Cloudflare R2 later)
    readyBy: Date,

    discount: {
      type: { type: String, enum: ["none", "percent", "amount"], default: "none" },
      value: { type: Number, default: 0 }, // percent (0–100) or pence
      reason: String,
    },
    subtotal: Number,
    discountAmount: Number,
    total: Number,
    vatIncluded: Number,

    paymentMethod: { type: String, enum: ["card", "cash", "on_collection"], default: "card" },
    paid: { type: Number, default: 0 }, // pence received so far (deposit or full)

    status: { type: String, enum: STATUSES, default: "received", index: true },
    statusHistory: [{ status: String, at: { type: Date, default: Date.now }, _id: false }],
    collectedAt: Date,
  },
  { timestamps: true }
);

OrderSchema.index({ createdAt: -1 });

export default mongoose.models.Order || mongoose.model("Order", OrderSchema);
