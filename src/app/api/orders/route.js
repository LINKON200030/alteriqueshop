import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB, withTransaction } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import Order, { STATUSES } from "@/models/Order";
import Customer from "@/models/Customer";
import Service from "@/models/Service";
import Payment from "@/models/Payment";
import PrintJob from "@/models/PrintJob";
import { nextNumber } from "@/models/Counter";
import { calcTotals, toPence } from "@/lib/money";
import { periodRange } from "@/lib/dates";

export const dynamic = "force-dynamic";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OPEN = ["received", "in_progress", "ready"];

// GET /api/orders?status=open|received|...|collected|due|refunded&q=&limit=&skip=
// (due / refunded filter on the payment stage rather than the work stage)
export const GET = route(async (req) => {
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status") || "open";
  const q = (sp.get("q") || "").trim().slice(0, 80);
  const limit = Math.min(Math.max(parseInt(sp.get("limit"), 10) || 100, 1), 500);
  const skip = Math.min(Math.max(parseInt(sp.get("skip"), 10) || 0, 0), 50_000);

  const now = new Date();
  const filter = {};
  if (status === "open") filter.status = { $in: OPEN };
  else if (status === "overdue") Object.assign(filter, { status: { $in: ["received", "in_progress"] }, readyBy: { $lt: now } });
  else if (status === "due") Object.assign(filter, { paymentStatus: "due", status: { $ne: "cancelled" } });
  else if (status === "refunded") filter.paymentStatus = "refunded";
  else if (STATUSES.includes(status)) filter.status = status;
  if (q) {
    const rx = new RegExp(escape(q), "i");
    filter.$or = [{ orderNo: rx }, { customerName: rx }, { customerNo: rx }];
    const digits = q.replace(/\D/g, "").replace(/^0/, "");
    if (digits.length >= 3) filter.$or.push({ customerPhone: new RegExp(escape(digits)) });
  }

  // Work still in the shop is listed by when it is due. Finished work is listed
  // newest first — otherwise the most recent collections fall off the end of
  // the list once a few hundred have built up.
  const sort =
    status === "collected"
      ? { collectedAt: -1, _id: -1 }
      : status === "cancelled" || status === "refunded"
        ? { updatedAt: -1, _id: -1 }
        : status === "due"
          ? { createdAt: -1, _id: -1 }
          : { readyBy: 1, createdAt: -1, _id: -1 };

  const [orders, total, receivedToday, inProgress, ready, overdue, due] = await Promise.all([
    Order.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
    Order.countDocuments({ createdAt: { $gte: periodRange("daily").start } }),
    Order.countDocuments({ status: { $in: ["received", "in_progress"] } }),
    Order.countDocuments({ status: "ready" }),
    Order.countDocuments({ status: { $in: ["received", "in_progress"] }, readyBy: { $lt: now } }),
    Order.countDocuments({ paymentStatus: "due", status: { $ne: "cancelled" } }),
  ]);
  return NextResponse.json({ orders, total, skip, limit, counts: { receivedToday, inProgress, ready, overdue, due } });
});

// A pounds figure typed by staff, as pence. Blank means 0; anything that is not
// a number is refused rather than turning the order total into NaN.
function poundsField(value, label) {
  if (value === undefined || value === null || String(value).trim() === "") return 0;
  const pence = toPence(String(value).trim().replace(/^£/, ""));
  if (!Number.isFinite(pence)) throw new HttpError(400, `${label} is not a number`);
  if (pence < 0) throw new HttpError(400, `${label} cannot be negative`);
  return pence;
}

// POST /api/orders — take a new order from the till.
// Body: { clientRef, customerId, items:[{serviceId, qty, note, unitPrice}], garmentNotes, readyBy,
//         discount:{type,value,reason} (value: percent, or pounds for "amount"),
//         paymentMethod, paid (pounds), depositMethod }
// Prices are always read from the database, never trusted from the browser
// (except quoted prices on variable services — see CLAUDE.md).
export const POST = route(async (req) => {
  await connectDB();
  const body = await req.json().catch(() => ({}));

  // Repeat of a request we already handled (the till retried after a dropped
  // connection)? Hand back the original order rather than taking it twice.
  const clientRef = typeof body.clientRef === "string" && /^[\w-]{8,64}$/.test(body.clientRef) ? body.clientRef : undefined;
  if (clientRef) {
    const prior = await Order.findOne({ clientRef }).lean();
    if (prior) return NextResponse.json({ ...prior, repeated: true }, { status: 200 });
  }

  if (!mongoose.isValidObjectId(body.customerId)) throw new HttpError(400, "Choose a customer");
  const customer = await Customer.findById(body.customerId).lean();
  if (!customer) throw new HttpError(404, "Customer not found");
  if (!Array.isArray(body.items) || !body.items.length) throw new HttpError(400, "Add at least one item");
  if (body.items.length > 100) throw new HttpError(400, "Too many lines on one ticket — split it into two orders");

  const ids = body.items.map((i) => i.serviceId).filter(mongoose.isValidObjectId);
  const services = await Service.find({ _id: { $in: ids } }).lean();
  const byId = Object.fromEntries(services.map((s) => [String(s._id), s]));

  // Validate every line BEFORE taking an order number, so a rejected ticket
  // does not leave a gap in the A- numbers.
  const lines = [];
  for (const it of body.items) {
    const s = byId[it.serviceId];
    if (!s) throw new HttpError(400, "A service on the ticket no longer exists — refresh the price list");
    const qty = Math.min(Math.max(1, parseInt(it.qty, 10) || 1), 99);

    // Prices still come from the database for every FIXED service — the browser
    // is ignored entirely. Variable services are the one exception: there is no
    // price in the database to use, because staff quote them at the counter. So
    // the submitted figure is accepted, but only after being bounded here. The
    // service's own priceType decides which path applies, never the browser.
    let unitPrice;
    if (s.priceType === "variable") {
      unitPrice = toPence(it.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new HttpError(400, `Enter a price for ${s.name}`);
      if (unitPrice > 10_000_00) throw new HttpError(400, `That price for ${s.name} looks wrong — over £10,000`);
    } else {
      unitPrice = s.price;
    }
    lines.push({ s, qty, unitPrice, note: String(it.note || "").slice(0, 300) });
  }

  const d = body.discount || {};
  const discType = ["percent", "amount"].includes(d.type) ? d.type : "none";
  let discValue = 0;
  if (discType === "amount") discValue = poundsField(d.value, "The discount");
  if (discType === "percent") {
    discValue = String(d.value ?? "").trim() === "" ? 0 : Number(d.value);
    if (!Number.isFinite(discValue) || discValue < 0 || discValue > 100) throw new HttpError(400, "A percentage discount must be between 0 and 100");
  }
  const discount = { type: discType, value: discValue, reason: String(d.reason || "").slice(0, 120) };

  let readyBy;
  if (body.readyBy) {
    readyBy = new Date(body.readyBy);
    if (Number.isNaN(readyBy.getTime())) throw new HttpError(400, "The ready-by date is not valid");
  }

  const paymentMethod = ["card", "cash", "on_collection"].includes(body.paymentMethod) ? body.paymentMethod : "card";
  // A deposit can be handed over as cash or card regardless of how the balance
  // will be settled, so the till asks separately. Default to cash.
  const depositMethod = ["card", "cash"].includes(body.depositMethod) ? body.depositMethod : "cash";
  const deposit = paymentMethod === "on_collection" ? poundsField(body.paid, "The deposit") : 0;

  // All checks passed. The order number is taken inside the transaction below,
  // so a request that loses a double-tap race gives its number back (on a replica
  // set such as Atlas; on a standalone database a number can occasionally be skipped).
  const tagItems = (orderNo) => {
    let tag = 1; // every garment gets its own tag number
    return lines.map(({ s, qty, unitPrice, note }) => {
      const tagNos = Array.from({ length: qty }, () => `${orderNo}-${tag++}`);
      return { service: s._id, name: s.name, category: s.category, unitPrice, priceType: s.priceType || "fixed", qty, tagNo: tagNos[0], tagNos, note };
    });
  };

  const totals = calcTotals(tagItems("A-0"), discount);
  const paid = paymentMethod === "on_collection" ? Math.min(deposit, totals.total) : totals.total;

  try {
    // Order, payment and customer touch are written together: the cash-up can
    // never disagree with the orders because one write landed and another did not.
    const order = await withTransaction(async (session) => {
      const orderNo = "A-" + (await nextNumber("order", 10001, session));
      const items = tagItems(orderNo);
      const [created] = await Order.create(
        [
          {
            orderNo,
            clientRef,
            customer: customer._id,
            customerNo: customer.customerNo,
            customerName: customer.name,
            customerPhone: customer.phone,
            items,
            garmentNotes: String(body.garmentNotes || "").slice(0, 1000),
            readyBy,
            discount,
            ...totals,
            paymentMethod,
            paid,
            // A deposit (or nothing) taken now leaves the order Due until collection.
            paymentStatus: paid >= totals.total ? "paid" : "due",
            status: "received",
            statusHistory: [{ status: "received" }],
          },
        ],
        { session }
      );
      // Record the money as its own row, dated now, so the daily cash-up reflects
      // what actually went into the drawer today.
      if (paid > 0) {
        await Payment.create(
          [
            {
              order: created._id,
              orderNo,
              customerNo: customer.customerNo,
              customerName: customer.name,
              amount: paid,
              method: paymentMethod === "on_collection" ? depositMethod : paymentMethod,
              kind: paymentMethod === "on_collection" ? "deposit" : "full",
            },
          ],
          { session }
        );
      }
      // The customer copy and the shop copy print by themselves, in that order, as
      // one job. Queued here, inside the same transaction and keyed on the order,
      // so a double tap or a retry can never print them twice, and an order that
      // failed to save never prints at all. Garment tags wait for staff to ask.
      await PrintJob.create([{ orderNo, copies: ["customer", "shop"], kind: "order", key: `receipts:${orderNo}` }], { session });
      await Customer.updateOne({ _id: customer._id }, { $set: { updatedAt: new Date() } }, { session });
      return created;
    });
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    // Two copies of the same request raced; the other one won. Return its order.
    if (err?.code === 11000 && clientRef && (err.keyPattern?.clientRef || String(err.message).includes("clientRef"))) {
      const prior = await Order.findOne({ clientRef }).lean();
      if (prior) return NextResponse.json({ ...prior, repeated: true }, { status: 200 });
    }
    throw err;
  }
});
