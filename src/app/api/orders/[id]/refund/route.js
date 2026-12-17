import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import Order from "@/models/Order";
import Payment from "@/models/Payment";

export const dynamic = "force-dynamic";

const findQuery = (id) => (mongoose.isValidObjectId(id) ? { _id: id } : { orderNo: String(id).slice(0, 40) });

// POST /api/orders/:id/refund — cancel an order and give back everything paid.
// Body: { reason, method: "cash"|"card"|"transfer" }
//
// - Payment stage becomes "refunded" (if any money had been taken).
// - Work stage becomes "cancelled", unless the garments were already collected.
// - A NEGATIVE Payment row is written, dated now, so today's cash-up shows the
//   money leaving the drawer (an order paid last week and refunded today reduces
//   TODAY's takings, which is what is physically in the till).
// - Conditional update: a double click, or two tills, refund only once.
export const POST = route(async (req, { params }) => {
  const { id } = await params;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const reason = String(body.reason || "").trim().slice(0, 200);
  if (reason.length < 3) throw new HttpError(400, "Give a reason for the refund");
  const method = ["cash", "card", "transfer"].includes(body.method) ? body.method : null;
  const query = findQuery(id);

  const existing = await Order.findOne(query).select("paid paymentStatus status").lean();
  if (!existing) throw new HttpError(404, "Not found");
  if (existing.paymentStatus === "refunded" || (existing.status === "cancelled" && !(existing.paid > 0))) {
    throw new HttpError(409, "This order has already been cancelled / refunded");
  }
  if (existing.paid > 0 && !method) throw new HttpError(400, "How was the money given back? Choose cash or card");

  const now = new Date();
  const result = await withTransaction(async (session) => {
    const before = await Order.findOneAndUpdate(
      { ...query, paymentStatus: { $ne: "refunded" } },
      [
        {
          $set: {
            refundedAmount: { $ifNull: ["$paid", 0] },
            refundReason: reason,
            refundedAt: now,
            paymentStatus: { $cond: [{ $gt: [{ $ifNull: ["$paid", 0] }, 0] }, "refunded", "$paymentStatus"] },
            status: { $cond: [{ $eq: ["$status", "collected"] }, "collected", "cancelled"] },
            statusHistory: {
              $cond: [
                { $in: ["$status", ["collected", "cancelled"]] },
                "$statusHistory",
                { $concatArrays: [{ $ifNull: ["$statusHistory", []] }, [{ status: "cancelled", at: now }]] },
              ],
            },
          },
        },
      ],
      { new: false, session }
    ).lean();
    if (!before) return null;
    if (before.paid > 0) {
      await Payment.create(
        [
          {
            order: before._id,
            orderNo: before.orderNo,
            customerNo: before.customerNo,
            customerName: before.customerName,
            amount: -before.paid,
            method,
            kind: "refund",
            note: reason,
          },
        ],
        { session }
      );
    }
    return before;
  });
  if (!result) throw new HttpError(409, "This order has already been refunded");

  const order = await Order.findOne(query).lean();
  return NextResponse.json({ ...order, refundTaken: result.paid || 0 });
});
