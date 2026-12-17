import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import Customer from "@/models/Customer";
import Order from "@/models/Order";
import { normalisePhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const LIMITS = { name: 120, email: 160, address: 300, notes: 2000 };
const CONTACT = ["whatsapp", "sms", "email", "phone"];

// GET /api/customers/:id — details, order history and lifetime totals.
// Totals come from an aggregate over every order; the list itself is capped so
// a long-standing customer's page stays quick.
export const GET = route(async (_req, { params }) => {
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Not found");
  await connectDB();
  const customer = await Customer.findById(id).lean();
  if (!customer) throw new HttpError(404, "Not found");
  const cid = new mongoose.Types.ObjectId(id);
  const [orders, [agg], orderCount] = await Promise.all([
    Order.find({ customer: cid }).sort({ createdAt: -1 }).limit(200).lean(),
    Order.aggregate([
      { $match: { customer: cid, status: { $ne: "cancelled" } } },
      {
        $group: {
          _id: null,
          visits: { $sum: 1 },
          spent: { $sum: "$total" },
          lastVisit: { $max: "$createdAt" },
          open: { $sum: { $cond: [{ $eq: ["$status", "collected"] }, 0, 1] } },
        },
      },
    ]),
    Order.countDocuments({ customer: cid }),
  ]);
  const stats = { visits: agg?.visits || 0, spent: agg?.spent || 0, lastVisit: agg?.lastVisit || null, open: agg?.open || 0 };
  return NextResponse.json({ customer, orders, stats, orderCount });
});

// PATCH /api/customers/:id — edit details (customer number never changes)
export const PATCH = route(async (req, { params }) => {
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Not found");
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const update = {};
  for (const k of Object.keys(LIMITS)) if (k in body) update[k] = String(body[k] ?? "").trim().slice(0, LIMITS[k]);
  if ("name" in update && !update.name) throw new HttpError(400, "Name is required");
  if ("contactBy" in body) {
    if (!CONTACT.includes(body.contactBy)) throw new HttpError(400, "Choose how to contact them");
    update.contactBy = body.contactBy;
  }
  if ("phone" in body) {
    update.phone = normalisePhone(body.phone).slice(0, 20);
    const clash = update.phone && (await Customer.findOne({ phone: update.phone, _id: { $ne: id } }).lean());
    if (clash) throw new HttpError(409, `That phone belongs to ${clash.name} (${clash.customerNo})`);
  }
  try {
    const customer = await Customer.findByIdAndUpdate(id, update, { new: true, runValidators: true }).lean();
    if (!customer) throw new HttpError(404, "Not found");
    return NextResponse.json(customer);
  } catch (err) {
    if (err?.code === 11000) throw new HttpError(409, "That phone number already belongs to another customer");
    throw err;
  }
});
