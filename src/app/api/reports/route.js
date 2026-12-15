import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import Order from "@/models/Order";
import Payment from "@/models/Payment";
import { periodRange } from "@/lib/dates";

export const dynamic = "force-dynamic";

// GET /api/reports?period=daily|weekly|monthly&date=YYYY-MM-DD
export async function GET(req) {
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const period = ["daily", "weekly", "monthly"].includes(sp.get("period")) ? sp.get("period") : "daily";
  const { start, end } = periodRange(period, sp.get("date"));
  const match = { createdAt: { $gte: start, $lt: end }, status: { $ne: "cancelled" } };

  const [summary] = await Order.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        orders: { $sum: 1 },
        gross: { $sum: "$subtotal" },
        discounts: { $sum: "$discountAmount" },
        sales: { $sum: "$total" },
        vat: { $sum: "$vatIncluded" },
      },
    },
  ]);

  const byCategory = await Order.aggregate([
    { $match: match },
    { $unwind: "$items" },
    { $group: { _id: "$items.category", items: { $sum: "$items.qty" }, gross: { $sum: { $multiply: ["$items.unitPrice", "$items.qty"] } } } },
    { $sort: { gross: -1 } },
  ]);

  // Money taken is counted from Payment rows by the date the money changed hands,
  // NOT from orders created in the period. A balance settled today against an
  // order written last week belongs in today's drawer.
  const paymentMatch = { at: { $gte: start, $lt: end } };
  const byPayment = await Payment.aggregate([
    { $match: paymentMatch },
    { $group: { _id: "$method", payments: { $sum: 1 }, taken: { $sum: "$amount" } } },
    { $sort: { taken: -1 } },
  ]);
  const byPaymentKind = await Payment.aggregate([
    { $match: paymentMatch },
    { $group: { _id: "$kind", payments: { $sum: 1 }, taken: { $sum: "$amount" } } },
  ]);
  const taken = byPayment.reduce((sum, row) => sum + row.taken, 0);

  // What is still owed on orders written in this period (not a cash figure).
  const [owedRow] = await Order.aggregate([
    { $match: match },
    { $group: { _id: null, owed: { $sum: { $subtract: ["$total", "$paid"] } } } },
  ]);

  // Day-by-day totals for the chart
  const byDay = await Order.aggregate([
    { $match: match },
    { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Europe/London" } }, sales: { $sum: "$total" }, orders: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);

  const collected = await Order.countDocuments({ collectedAt: { $gte: start, $lt: end } });

  return NextResponse.json({
    period,
    start,
    end,
    summary: { ...(summary || { orders: 0, gross: 0, discounts: 0, sales: 0, vat: 0 }), taken },
    byCategory,
    byPayment,
    byPaymentKind,
    owed: owedRow?.owed || 0,
    byDay,
    collected,
  });
}
