import mongoose from "mongoose";

export const CATEGORIES = ["Alterations", "Dry cleaning", "Bridal", "Curtains & interiors"];

// The price list. Used by the till now, and by the website later.
const ServiceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    category: { type: String, enum: CATEGORIES, required: true },
    // "fixed"    — price comes from here and the browser is never trusted.
    // "variable" — quoted at the counter (bridal, curtains, leather). `price` is
    //              then only a suggestion to prefill the till's prompt.
    priceType: { type: String, enum: ["fixed", "variable"], default: "fixed" },
    price: { type: Number, required: true, min: 0 }, // pence
    turnaround: { type: String, default: "" }, // e.g. "2 days"
    active: { type: Boolean, default: true },
    sort: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default mongoose.models.Service || mongoose.model("Service", ServiceSchema);
