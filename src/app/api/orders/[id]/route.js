import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import Order, { STATUSES } from "@/models/Order";
import Customer from "@/models/Customer";
import Payment, { METHODS } from "@/models/Payment";

export const dynamic = "force-dynamic";

// Accepts either the Mongo id or the order number (A-10482)
const findQuery = (id) => (mongoose.isValidObjectId(id) ? { _id: id } : { orderNo: String(id).slice(0, 40) });

// GET /api/orders/:id — one order with the customer's current details (for printing)
export const GET = route(async (_req, { params }) => {
  const { id } = await params;
  await connectDB();
  const order = await Order.findOne(findQuery(id)).lean();
  if (!order) throw new HttpError(404, "Not found");
  const customer = await Customer.findById(order.customer).lean();
  return NextResponse.json({ order, customer });
});

// PATCH /api/orders/:id — { status } and/or { payBalance: true, method: "cash"|"card"|"transfer" }
//
// Both changes are conditional updates, not read-modify-write, so they are safe
// against a double click or two tills acting on the same order at once:
//   - the balance is taken only while paid < total, so it can be recorded once;
//   - a status is only pushed onto the history if it actually changes.
export const PATCH = route(async (req, { params }) => {
  const { id } = await params;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const query = findQuery(id);

  if (body.status !== undefined && !STATUSES.includes(body.status)) throw new HttpError(400, "Unknown status");
  // Cancelling goes through /refund, which also gives any money back.
  if (body.status === "cancelled") throw new HttpError(400, "Use Cancel / refund to cancel an order");
  if (body.payBalance && body.method !== undefined && !METHODS.includes(body.method)) throw new HttpError(400, "Unknown payment method");

  const exists = await Order.exists(query);
  if (!exists) throw new HttpError(404, "Not found");

  let balanceTaken = 0;
  await withTransaction(async (session) => {
    balanceTaken = 0;
    // Settling the balance at collection is a separate movement of money, recorded
    // on today's date — that is the whole point of the Payment collection.
    if (body.payBalance) {
      const before = await Order.findOneAndUpdate(
        { ...query, status: { $ne: "cancelled" }, paymentStatus: { $ne: "refunded" }, $expr: { $lt: ["$paid", "$total"] } },
        [{ $set: { paid: "$total", paymentStatus: "paid" } }],
        { new: false, session }
      ).lean();
      if (before) {
        balanceTaken = before.total - (before.paid || 0);
        await Payment.create(
          [
            {
              order: before._id,
              orderNo: before.orderNo,
              customerNo: before.customerNo,
              customerName: before.customerName,
              amount: balanceTaken,
              method: METHODS.includes(body.method) ? body.method : "cash",
              kind: "balance",
            },
          ],
          { session }
        );
      }
    }

    if (body.status) {
      const now = new Date();
      const set = { status: body.status };
      if (body.status === "collected") set.collectedAt = now;
      await Order.updateOne(
        { ...query, status: { $ne: body.status } },
        { $set: set, $push: { statusHistory: { status: body.status, at: now } } },
        { session }
      );
    }
  });

  const order = await Order.findOne(query).lean();
  return NextResponse.json({ ...order, balanceTaken });
});
