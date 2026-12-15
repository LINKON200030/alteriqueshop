import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import Order, { STATUSES } from "@/models/Order";
import Customer from "@/models/Customer";
import Payment, { METHODS } from "@/models/Payment";

export const dynamic = "force-dynamic";

// Accepts either the Mongo id or the order number (A-10482)
const findQuery = (id) => (mongoose.isValidObjectId(id) ? { _id: id } : { orderNo: id });

// GET /api/orders/:id — one order with the customer's current details (for printing)
export async function GET(_req, { params }) {
  const { id } = await params;
  await connectDB();
  const order = await Order.findOne(findQuery(id)).lean();
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const customer = await Customer.findById(order.customer).lean();
  return NextResponse.json({ order, customer });
}

// PATCH /api/orders/:id — { status } and/or { paid } (pounds, e.g. paying the balance on collection)
export async function PATCH(req, { params }) {
  const { id } = await params;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const order = await Order.findOne(findQuery(id));
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (body.status) {
    if (!STATUSES.includes(body.status)) return NextResponse.json({ error: "Unknown status" }, { status: 400 });
    order.status = body.status;
    order.statusHistory.push({ status: body.status });
    if (body.status === "collected") order.collectedAt = new Date();
  }
  // Settling the balance at collection is a separate movement of money, recorded
  // on today's date — that is the whole point of the Payment collection.
  if (body.payBalance) {
    const due = order.total - (order.paid || 0);
    if (due > 0) {
      const method = METHODS.includes(body.method) ? body.method : "cash";
      await Payment.create({
        order: order._id,
        orderNo: order.orderNo,
        customerNo: order.customerNo,
        customerName: order.customerName,
        amount: due,
        method,
        kind: "balance",
      });
      order.paid = order.total;
    }
  }

  await order.save();
  return NextResponse.json(order);
}
