import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import { connectDB } from "@/lib/db";
import Order from "@/models/Order";
import Payment from "@/models/Payment";
import { periodRange } from "@/lib/dates";

export const dynamic = "force-dynamic";

// GET /api/reports?period=daily|weekly|monthly&date=YYYY-MM-DD
export const GET = route(async (req) => {
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const period = ["daily", "weekly", "monthly"].includes(sp.get("period")) ? sp.get("period") : "daily";
  // Anything but a real YYYY-MM-DD falls back to today, rather than producing
  // an Invalid Date and a failed report.
  const rawDate = sp.get("date");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate || "") && !Number.isNaN(Date.parse(rawDate)) ? rawDate : null;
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

  return NextResponse.json({
    period,
    start,
    end,
    summary: { ...totals, taken },
    byCategory,
    byPayment,
    byPaymentKind,
    owed,
    byDay,
    collected,
  });
});
