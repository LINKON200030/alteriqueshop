import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import Order from "@/models/Order";
import Customer from "@/models/Customer";
import { getSettings } from "@/models/Settings";
import { sendMail, mailConfigured, isEmail } from "@/lib/mailer";
import { receiptText, receiptHtml } from "@/lib/receiptText";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const findQuery = (id) => (mongoose.isValidObjectId(id) ? { _id: id } : { orderNo: String(id).slice(0, 40) });

// POST /api/orders/:id/send — send the customer their receipt.
//   { via: "email", to? }        emails it from the server (to defaults to the customer's email;
//                                a new address is also saved on the customer if they had none)
//   { via: "whatsapp" | "sms" }  the till opens WhatsApp / Messages itself; this only records it.
export const POST = route(async (req, { params }) => {
  const { id } = await params;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const via = ["email", "whatsapp", "sms"].includes(body.via) ? body.via : "email";
  const order = await Order.findOne(findQuery(id)).lean();
  if (!order) throw new HttpError(404, "Not found");

  let to = "";
  if (via === "email") {
    if (!mailConfigured()) throw new HttpError(503, "Email is not set up yet — ask the manager (SMTP settings). Use WhatsApp instead.");
    const customer = await Customer.findById(order.customer).lean();
    to = String(body.to || customer?.email || "").trim().toLowerCase();
    if (!isEmail(to)) throw new HttpError(400, "Enter a valid email address");
    const shop = await getSettings();
    try {
      await sendMail({
        to,
        subject: `Your ${shop.shopName || "Alterique"} receipt — ${order.orderNo}`,
        text: receiptText(order, shop),
        html: receiptHtml(order, shop),
        replyTo: shop.email || undefined,
      });
    } catch (err) {
      console.error("[receipt] email failed:", err.message);
      throw new HttpError(502, "The email could not be sent. Check the address, or use WhatsApp instead.");
    }
    if (customer && !customer.email) await Customer.updateOne({ _id: customer._id }, { $set: { email: to } });
  } else {
    to = String(body.to || order.customerPhone || "").slice(0, 40);
  }

  await Order.updateOne({ _id: order._id }, { $push: { receiptsSent: { via, to, at: new Date() } } });
  return NextResponse.json({ ok: true, via, to });
});
