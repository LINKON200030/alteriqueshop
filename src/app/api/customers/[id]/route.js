import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import Customer from "@/models/Customer";
import Order from "@/models/Order";
import { normalisePhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

// GET /api/customers/:id — details, full order history and lifetime totals
export async function GET(_req, { params }) {
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await connectDB();
  const customer = await Customer.findById(id).lean();
  if (!customer) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const orders = await Order.find({ customer: id }).sort({ createdAt: -1 }).lean();
  const live = orders.filter((o) => o.status !== "cancelled");
  const stats = {
    visits: live.length,
    spent: live.reduce((s, o) => s + (o.total || 0), 0),
    lastVisit: live[0]?.createdAt || null,
    open: live.filter((o) => o.status !== "collected").length,
  };
  return NextResponse.json({ customer, orders, stats });
}

// PATCH /api/customers/:id — edit details (customer number never changes)
export async function PATCH(req, { params }) {
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const update = {};
  for (const k of ["name", "email", "address", "notes", "contactBy"]) if (k in body) update[k] = body[k];
  if ("phone" in body) {
    update.phone = normalisePhone(body.phone);
    const clash = update.phone && (await Customer.findOne({ phone: update.phone, _id: { $ne: id } }).lean());
    if (clash) return NextResponse.json({ error: `That phone belongs to ${clash.name} (${clash.customerNo})` }, { status: 409 });
  }
  const customer = await Customer.findByIdAndUpdate(id, update, { new: true, runValidators: true }).lean();
  return NextResponse.json(customer);
}
