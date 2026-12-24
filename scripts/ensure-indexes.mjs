// Builds the database indexes the app relies on, and reports anything that
// stops one from being built.
//
//   npm run ensure-indexes
//
// Run it once after deploying this version, and again after any restore.
// It also fills in the payment stage (Due / Paid) on orders taken before that
// field existed. Safe to run any number of times.
// The app also asks MongoDB for these indexes on start-up, but it does so
// silently: if the data already breaks a unique rule (two customers with the
// same phone, from before the rule existed), the index is simply not created and
// the protection is missing. This script says so, and lists what to merge.
//
// Index definitions are repeated here rather than imported from src/ (see CLAUDE.md:
// scripts must not import from src/). Keep them in step with the models.

import mongoose from "mongoose";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set (check .env.local)");
  process.exit(1);
}

await mongoose.connect(uri);
const db = mongoose.connection.db;
let problems = 0;

async function ensure(collection, keys, options = {}) {
  const name = options.name || Object.entries(keys).map(([k, v]) => `${k}_${v}`).join("_");
  try {
    await db.collection(collection).createIndex(keys, { ...options, name });
    console.log(`  ok   ${collection}.${name}`);
  } catch (err) {
    problems++;
    console.log(`  FAIL ${collection}.${name}: ${err.message}`);
  }
}

// --- customers: one per phone ----------------------------------------------
const dupes = await db
  .collection("customers")
  .aggregate([
    { $match: { phone: { $type: "string", $gt: "" } } },
    { $group: { _id: "$phone", n: { $sum: 1 }, customers: { $push: { no: "$customerNo", name: "$name" } } } },
    { $match: { n: { $gt: 1 } } },
  ])
  .toArray();
if (dupes.length) {
  console.log(`\n${dupes.length} phone number(s) belong to more than one customer:`);
  for (const d of dupes) console.log(`  ${d._id}: ${d.customers.map((c) => `${c.no} ${c.name}`).join(" | ")}`);
  console.log("Give each a distinct phone (or clear the phone on the duplicate) in the Customers page, then re-run.\n");
}

// --- orders: payment stage for older orders ----------------------------------
const upgraded = await db.collection("orders").updateMany({ paymentStatus: { $exists: false } }, [
  { $set: { paymentStatus: { $cond: [{ $gte: [{ $ifNull: ["$paid", 0] }, { $ifNull: ["$total", 0] }] }, "paid", "due"] }, refundedAmount: 0 } },
]);
if (upgraded.modifiedCount) console.log(`Set the payment stage (Due/Paid) on ${upgraded.modifiedCount} older order(s).
`);

console.log("Indexes:");
await ensure("customers", { phone: 1 }, { name: "phone_unique", unique: true, partialFilterExpression: { phone: { $type: "string", $gt: "" } } });
await ensure("customers", { updatedAt: -1 });
await ensure("orders", { clientRef: 1 }, { unique: true, sparse: true });
await ensure("orders", { status: 1, readyBy: 1, createdAt: -1 });
await ensure("orders", { status: 1, collectedAt: -1 });
await ensure("orders", { collectedAt: 1 }, { sparse: true });
await ensure("orders", { paymentStatus: 1 });
// One print job per order's receipts and per tap of a print button (no double prints).
await ensure("printjobs", { key: 1 }, { name: "key_unique", unique: true, sparse: true });
await ensure("printjobs", { status: 1, createdAt: 1 });
await ensure("printjobs", { printedAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60, partialFilterExpression: { status: "done" } });

// The old non-unique phone index is replaced by phone_unique.
const customerIndexes = await db.collection("customers").indexes().catch(() => []);
if (customerIndexes.some((i) => i.name === "phone_1") && customerIndexes.some((i) => i.name === "phone_unique")) {
  await db.collection("customers").dropIndex("phone_1");
  console.log("  dropped old customers.phone_1 (replaced by phone_unique)");
}

await mongoose.disconnect();
if (problems) {
  console.log(`\n${problems} index(es) could not be built — see above.`);
  process.exit(1);
}
console.log("\nAll indexes in place.");
