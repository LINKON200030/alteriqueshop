import { connectDB } from "@/lib/db";
import Order from "@/models/Order";
import Payment from "@/models/Payment";
import { periodRange } from "@/lib/dates";

// The figures behind every sales report. The screen, the roll slip, the A4 print and the
// PDF all use this one function, so they can never disagree.

// Only a real YYYY-MM-DD counts. Returns null for anything else.
export const validDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s) ? s : null;
};

// Reads ?period=&date= from a request. A bad date falls back to today, rather
// than producing an Invalid Date and a failed report.
export function reportQuery(sp) {
  const period = ["daily", "weekly", "monthly"].includes(sp.get("period")) ? sp.get("period") : "daily";
  return { period, date: validDate(sp.get("date")) };
}

export async function buildReport(period, date) {
  await connectDB();
  const { start, end } = periodRange(period, date);
  // Sales leave out cancelled and refunded orders. The refund itself shows in
  // "money taken" as a negative row on the day the money went back.
  const match = { createdAt: { $gte: start, $lt: end }, status: { $ne: "cancelled" }, paymentStatus: { $ne: "refunded" } };

  // Money taken is counted from Payment rows by the date the money changed hands,
  // NOT from orders created in the period. A balance settled today against an
  // order written last week belongs in today's drawer.
  const paymentMatch = { at: { $gte: start, $lt: end } };

  // Independent queries, so they run side by side rather than one after another.
  const [[summary], byCategory, byPayment, byPaymentKind, byDay, collected] = await Promise.all([
    Order.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          orders: { $sum: 1 },
          gross: { $sum: "$subtotal" },
          discounts: { $sum: "$discountAmount" },
          sales: { $sum: "$total" },
          vat: { $sum: "$vatIncluded" },
          // What is still owed on orders written in this period (not a cash figure).
          owed: { $sum: { $subtract: ["$total", { $ifNull: ["$paid", 0] }] } },
        },
      },
    ]),
    Order.aggregate([
      { $match: match },
      { $unwind: "$items" },
      { $group: { _id: "$items.category", items: { $sum: "$items.qty" }, gross: { $sum: { $multiply: ["$items.unitPrice", "$items.qty"] } } } },
      { $sort: { gross: -1 } },
    ]),
    Payment.aggregate([
      { $match: paymentMatch },
      { $group: { _id: "$method", payments: { $sum: 1 }, taken: { $sum: "$amount" } } },
      { $sort: { taken: -1 } },
    ]),
    Payment.aggregate([
      { $match: paymentMatch },
      { $group: { _id: "$kind", payments: { $sum: 1 }, taken: { $sum: "$amount" } } },
    ]),
    // Day-by-day totals for the chart
    Order.aggregate([
      { $match: match },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Europe/London" } }, sales: { $sum: "$total" }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Order.countDocuments({ collectedAt: { $gte: start, $lt: end } }),
  ]);
  const taken = byPayment.reduce((sum, row) => sum + row.taken, 0);
  const { owed = 0, ...totals } = summary || { orders: 0, gross: 0, discounts: 0, sales: 0, vat: 0 };

  return {
    period,
    start,
    end,
    summary: { ...totals, taken },
    byCategory,
    // Card and Cash always appear, each on its own line (£0.00 if none), so staff
    // count the cash drawer against Cash, never against the total.
    byPayment: [
      ...["card", "cash"].map((m) => byPayment.find((p) => p._id === m) || { _id: m, payments: 0, taken: 0 }),
      ...byPayment.filter((p) => !["card", "cash"].includes(p._id)),
    ],
    byPaymentKind,
    owed,
    byDay,
    collected,
  };
}
