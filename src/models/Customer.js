import mongoose from "mongoose";

// Every customer gets ONE customer number (e.g. C-00042) and keeps it for life.
const CustomerSchema = new mongoose.Schema(
  {
    customerNo: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true, index: true }, // stored normalised, e.g. 447700900123
    email: { type: String, trim: true, lowercase: true },
    address: { type: String, trim: true },
    notes: { type: String, trim: true }, // comments / instructions, e.g. "inside leg 31in"
    contactBy: { type: String, enum: ["whatsapp", "sms", "email", "phone"], default: "whatsapp" },
  },
  { timestamps: true }
);

CustomerSchema.index({ name: "text", email: "text" });

export default mongoose.models.Customer || mongoose.model("Customer", CustomerSchema);
