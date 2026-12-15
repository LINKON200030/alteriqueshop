import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import Order, { STATUSES } from "@/models/Order";
import Customer from "@/models/Customer";
import Service from "@/models/Service";
import Payment from "@/models/Payment";
import { nextNumber } from "@/models/Counter";
import { calcTotals, toPence } from "@/lib/money";
import { periodRange } from "@/lib/dates";

export const dynamic = "force-dynamic";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/orders?status=open|received|...&q=
export async function GET(req) {
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status") || "open";
  const q = (sp.get("q") || "").trim();
  const filter = {};
  if (status === "open") filter.status = { $in: ["received", "in_progress", "ready"] };
  else if (status === "overdue") Object.assign(filter, { status: { $in: ["received", "in_progress"] }, readyBy: { $lt: new Date() } });
  else if (STATUSES.includes(status)) filter.status = status;
  if (q) {
    const rx = new RegExp(escape(q), "i");
    filter.$or = [{ orderNo: rx }, { customerName: rx }, { customerNo: rx }];
    const digits = q.replace(/\D/g, "").replace(/^0/, "");
    if (digits.length >= 3) filter.$or.push({ customerPhone: new RegExp(escape(digits)) });
  }
  const orders = await Order.find(filter).sort({ readyBy: 1, createdAt: -1 }).limit(200).lean();

  const now = new Date();
  const counts = {
    receivedToday: await Order.countDocuments({ createdAt: { $gte: periodRange("daily").start } }),
    inProgress: await Order.countDocuments({ status: { $in: ["received", "in_progress"] } }),
    ready: await Order.countDocuments({ status: "ready" }),
    overdue: await Order.countDocuments({ status: { $in: ["received", "in_progress"] }, readyBy: { $lt: now } }),
  };
  return NextResponse.json({ orders, counts });
}

// POST /api/orders — take a new order from the till.
// Body: { customerId, items:[{serviceId, qty, note}], garmentNotes, readyBy,
//         discount:{type,value,reason} (value: percent, or pounds for "amount"),
//         paymentMethod, paid (pounds) }
// Prices are always read from the database, never trusted from the browser.
export async function POST(req) {
  await connectDB();
  const body = await req.json().catch(() => ({}));

  if (!mongoose.isValidObjectId(body.customerId)) return NextResponse.json({ error: "Choose a customer" }, { status: 400 });
  const customer = await Customer.findById(body.customerId).lean();
  if (!customer) return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  if (!Array.isArray(body.items) || !body.items.length) return NextResponse.json({ error: "Add at least one item" }, { status: 400 });

  const ids = body.items.map((i) => i.serviceId).filter(mongoose.isValidObjectId);
  const services = await Service.find({ _id: { $in: ids } }).lean();
  const byId = Object.fromEntries(services.map((s) => [String(s._id), s]));

  const orderNo = "A-" + (await nextNumber("order", 10001));
  const items = [];
  let tag = 1; // every garment gets its own tag number
  for (const it of body.items) {
    const s = byId[it.serviceId];
    if (!s) return NextResponse.json({ error: "A service on the ticket no longer exists" }, { status: 400 });
    const qty = Math.min(Math.max(1, parseInt(it.qty, 10) || 1), 99);
    const tagNos = Array.from({ length: qty }, () => `${orderNo}-${tag++}`);

    // Prices still come from the database for every FIXED service — the browser
    // is ignored entirely. Variable services are the one exception: there is no
    // price in the database to use, because staff quote them at the counter. So
    // the submitted figure is accepted, but only after being bounded here. The
    // service's own priceType decides which path applies, never the browser.
    let unitPrice;
    if (s.priceType === "variable") {
      unitPrice = toPence(it.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        return NextResponse.json({ error: `Enter a price for ${s.name}` }, { status: 400 });
      }
      if (unitPrice > 10_000_00) {
        return NextResponse.json({ error: `That price for ${s.name} looks wrong — over £10,000` }, { status: 400 });
      }
    } else {
      unitPrice = s.price;
    }

    items.push({
      service: s._id,
      name: s.name,
      category: s.category,
      unitPrice,
      priceType: s.priceType || "fixed",
      qty,
      tagNo: tagNos[0],
      tagNos,
      note: (it.note || "").slice(0, 300),
    });
  }

  const d = body.discount || {};
  const discount = {
    type: ["percent", "amount"].includes(d.type) ? d.type : "none",
    value: d.type === "amount" ? toPence(d.value) : Number(d.value) || 0,
    reason: (d.reason || "").slice(0, 120),
  };
  const totals = calcTotals(items, discount);
  const paymentMethod = ["card", "cash", "on_collection"].includes(body.paymentMethod) ? body.paymentMethod : "card";
  const paid = paymentMethod === "on_collection" ? Math.max(0, Math.min(toPence(body.paid), totals.total)) : totals.total;
  // A deposit can be handed over as cash or card regardless of how the balance
  // will be settled, so the till asks separately. Default to cash.
  const depositMethod = ["card", "cash"].includes(body.depositMethod) ? body.depositMethod : "cash";

  const order = await Order.create({
    orderNo,
    customer: customer._id,
    customerNo: customer.customerNo,
    customerName: customer.name,
    customerPhone: customer.phone,
    items,
    garmentNotes: (body.garmentNotes || "").slice(0, 1000),
    readyBy: body.readyBy ? new Date(body.readyBy) : undefined,
    discount,
    ...totals,
    paymentMethod,
    paid,
    status: "received",
    statusHistory: [{ status: "received" }],
  });
  // Record the money as its own row, dated now, so the daily cash-up reflects
  // what actually went into the drawer today.
  if (paid > 0) {
    await Payment.create({
      order: order._id,
      orderNo,
      customerNo: customer.customerNo,
      customerName: customer.name,
      amount: paid,
      method: paymentMethod === "on_collection" ? depositMethod : paymentMethod,
      kind: paymentMethod === "on_collection" ? "deposit" : "full",
    });
  }

  await Customer.updateOne({ _id: customer._id }, { $set: { updatedAt: new Date() } });
  return NextResponse.json(order, { status: 201 });
}
