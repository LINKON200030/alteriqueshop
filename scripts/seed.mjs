// Loads a starter price list. Run once:  npm run seed
// SAMPLE PRICES — replace with the owner's real price list before going live.
import mongoose from "mongoose";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set (check .env.local)");
  process.exit(1);
}

const p = (pounds) => Math.round(pounds * 100); // store pence

const services = [
  // Alterations (repairs live here too)
  ["Alterations", "Trouser shortening", 22, "2 days"],
  ["Alterations", "Waist take-in / let-out", 28, "3 days"],
  ["Alterations", "Taper trouser legs", 32, "3 days"],
  ["Alterations", "Jacket sleeve shortening", 38, "3 days"],
  ["Alterations", "Dress or skirt hem", 30, "3 days"],
  ["Alterations", "Zip replacement", 24, "2 days"],
  ["Alterations", "Invisible mending", 45, "1 week"],
  ["Alterations", "Button replacement", 4, "1 day"],
  ["Alterations", "Lining replacement", 65, "1 week"],
  ["Alterations", "Leather repair", 55, "1 week"],
  // Dry cleaning
  ["Dry cleaning", "Two-piece suit", 18, "48 hrs"],
  ["Dry cleaning", "Shirt", 4.5, "24 hrs"],
  ["Dry cleaning", "Dress", 16, "48 hrs"],
  ["Dry cleaning", "Coat", 24, "72 hrs"],
  ["Dry cleaning", "Silk blouse", 12, "48 hrs"],
  ["Dry cleaning", "Tie", 7, "48 hrs"],
  // Bridal
  ["Bridal", "Bridal consultation", 0, "Booked"],
  ["Bridal", "Bodice take-in", 120, "2 weeks"],
  ["Bridal", "Layered hem", 160, "2 weeks"],
  ["Bridal", "Add bustle", 85, "1 week"],
  // Curtains & interiors
  ["Curtains & interiors", "Curtain cleaning (per panel)", 35, "1 week"],
  ["Curtains & interiors", "Curtain shortening", 45, "1 week"],
  ["Curtains & interiors", "Cushion cover repair", 20, "5 days"],
];

const Service = mongoose.model(
  "Service",
  new mongoose.Schema(
    { name: String, category: String, price: Number, turnaround: String, active: { type: Boolean, default: true }, sort: Number },
    { timestamps: true }
  )
);

await mongoose.connect(uri);
const existing = await Service.countDocuments();
if (existing > 0 && !process.argv.includes("--force")) {
  console.log(`There are already ${existing} services. Run with --force to add the sample list anyway.`);
} else {
  await Service.insertMany(services.map(([category, name, price, turnaround], i) => ({ category, name, price: p(price), turnaround, sort: i })));
  console.log(`Added ${services.length} services.`);
}
await mongoose.disconnect();
