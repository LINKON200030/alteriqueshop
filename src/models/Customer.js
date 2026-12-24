import mongoose from "mongoose";

// Every customer gets ONE customer number (e.g. C-00042) and keeps it for life.
const CustomerSchema = new mongoose.Schema(
  {
    customerNo: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 20 }, // stored normalised, e.g. 447700900123 — unique, see below
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    address: { type: String, trim: true, maxlength: 300 },
    notes: { type: String, trim: true, maxlength: 2000 }, // comments / instructions, e.g. "inside leg 31in"
    contactBy: { type: String, enum: ["whatsapp", "sms", "email", "phone"], default: "whatsapp" },
    // Body measurements: { unit: "in"|"cm", values: { waist: "32", ... }, notes, updatedAt }.
    // Fields and checks live in src/lib/measurements.js; saved only through
    // PUT /api/customers/:id/measurements, which moves the old set into
    // measurementsHistory (newest first, last 10).
    measurements: { type: mongoose.Schema.Types.Mixed, default: undefined },
    measurementsHistory: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  },
  { timestamps: true }
);

CustomerSchema.index({ name: "text", email: "text" });
// One customer per phone, enforced by the database itself so two tills (or a
// double-clicked Save) cannot both create one. Customers with no phone are exempt.
CustomerSchema.index(
  { phone: 1 },
  { name: "phone_unique", unique: true, partialFilterExpression: { phone: { $type: "string", $gt: "" } } }
);
// The customers list with no search shows the most recently active first.
CustomerSchema.index({ updatedAt: -1 });

export default mongoose.models.Customer || mongoose.model("Customer", CustomerSchema);
