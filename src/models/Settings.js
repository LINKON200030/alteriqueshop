import mongoose from "mongoose";

// Shop details that belong to the owner, not to the code: name, address, VAT
// number, receipt footer. One document, id "shop", so there is nothing to pick.
// The print page reads these instead of carrying hardcoded text.

export const SETTINGS_ID = "shop";

const SettingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: SETTINGS_ID },
    shopName: { type: String, default: "Alterique" },
    addressLines: { type: [String], default: [] },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
    website: { type: String, default: "" },
    vatNumber: { type: String, default: "" },
    receiptFooter: { type: String, default: "Thank you — please keep this receipt for collection." },
    // Shown on the customer copy, above the footer.
    collectionNotice: { type: String, default: "Goods not collected within 90 days may be disposed of." },
  },
  { timestamps: true, versionKey: false }
);

const Settings = mongoose.models.Settings || mongoose.model("Settings", SettingsSchema);

// Always returns a usable object, even before the owner has saved anything —
// the print page must never render blank because settings are missing.
export async function getSettings() {
  const doc = await Settings.findById(SETTINGS_ID).lean();
  if (doc) return doc;
  return Settings.schema.obj
    ? {
        _id: SETTINGS_ID,
        shopName: "Alterique",
        addressLines: [],
        phone: "",
        email: "",
        website: "",
        vatNumber: "",
        receiptFooter: "Thank you — please keep this receipt for collection.",
        collectionNotice: "Goods not collected within 90 days may be disposed of.",
      }
    : {};
}

export default Settings;
