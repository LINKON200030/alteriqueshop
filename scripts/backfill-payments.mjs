// One-off migration: create Payment rows for orders taken before the Payment
// collection existed.
//
//   npm run backfill-payments -- --dry-run
//   npm run backfill-payments -- --yes
//
// Without this, every order written before the upgrade contributes nothing to
// "money taken", and the daily report reads £0 for the whole of the shop's
// history to date.
//
// Safe to run more than once: orders that already have a payment row are skipped.
// Dates it best it can — the order's createdAt — which is right for deposits and
// full payments, and approximate for a balance settled later. Those are flagged.

import mongoose from "mongoose";

const args = process.argv.slice(2);
const commit = args.includes("--yes");

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set (check .env.local)");
  process.exit(1);
}

await mongoose.connect(uri);
const db = mongoose.connection.db;

const orders = await db.collection("orders").find({ paid: { $gt: 0 } }).sort({ orderNo: 1 }).toArray();
const existing = await db.collection("payments").distinct("order");
const seen = new Set(existing.map(String));

const planned = [];
for (const o of orders) {
  if (seen.has(String(o._id))) continue;

  // "on_collection" is not a way of paying, it is a promise to pay later. The
  // method genuinely is not recorded for these, so mark them cash and flag it.
  const guessed = o.paymentMethod === "on_collection";
  const method = guessed ? "cash" : o.paymentMethod;
  const kind = o.paid >= o.total ? (guessed ? "balance" : "full") : "deposit";

  planned.push({
    order: o._id,
    orderNo: o.orderNo,
    customerNo: o.customerNo,
    customerName: o.customerName,
    amount: o.paid,
    method,
    kind,
    at: o.createdAt || new Date(),
    note: guessed ? "Backfilled — method not recorded at the time, assumed cash" : "Backfilled from order record",
  });
}

console.log(`Orders with money taken : ${orders.length}`);
console.log(`Already have payments   : ${orders.length - planned.length}`);
console.log(`To backfill             : ${planned.length}\n`);

for (const p of planned) {
  const flag = p.note.startsWith("Backfilled — method") ? "  (method assumed)" : "";
  console.log(`  ${p.orderNo.padEnd(9)} ${p.kind.padEnd(8)} ${p.method.padEnd(6)} £${(p.amount / 100).toFixed(2).padStart(8)}  ${p.at.toISOString().slice(0, 10)}${flag}`);
}

if (!planned.length) {
  console.log("\nNothing to do.\n");
  await mongoose.disconnect();
  process.exit(0);
}

if (!commit) {
  console.log("\nDRY RUN — nothing written. Re-run with --yes to create these rows.\n");
  await mongoose.disconnect();
  process.exit(0);
}

const now = new Date();
await db.collection("payments").insertMany(planned.map((p) => ({ ...p, createdAt: now, updatedAt: now })));
console.log(`\nCreated ${planned.length} payment rows.`);
console.log("Check the reports page — historical takings should now appear.\n");

await mongoose.disconnect();
