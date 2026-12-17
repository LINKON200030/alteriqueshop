import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import Customer from "@/models/Customer";
import { nextNumber } from "@/models/Counter";
import { normalisePhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const text = (v, max) => String(v ?? "").trim().slice(0, max);
const CONTACT = ["whatsapp", "sms", "email", "phone"];

// GET /api/customers?q=sar  — live search by name, phone, email or customer number
export const GET = route(async (req) => {
  await connectDB();
  const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 80);
  const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit")) || 8, 1), 100);
  let filter = {};
  if (q) {
    const rx = new RegExp(escape(q), "i");
    const or = [{ name: rx }, { email: rx }, { customerNo: rx }];
    const digits = q.replace(/\D/g, "");
    if (digits.length >= 3) or.push({ phone: new RegExp(escape(normalisePhone(digits).replace(/^44/, ""))) });
    filter = { $or: or };
  }
  const customers = await Customer.find(filter).sort(q ? { name: 1 } : { updatedAt: -1 }).limit(limit).lean();
  return NextResponse.json(customers);
});

// POST /api/customers — create. If the phone already exists, return that customer
// instead, so nobody ever gets a second customer number.
export const POST = route(async (req) => {
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const name = text(body.name, 120);
  if (!name) throw new HttpError(400, "Name is required");
  const phone = body.phone ? normalisePhone(body.phone).slice(0, 20) : "";
  const email = text(body.email, 160).toLowerCase();
  if (!phone && !email) throw new HttpError(400, "Add a phone number or email");
  if (phone && phone.length < 7) throw new HttpError(400, "That phone number looks too short");

  if (phone) {
    const existing = await Customer.findOne({ phone }).lean();
    if (existing) return NextResponse.json({ ...existing, existing: true }, { status: 200 });
  }

  const n = await nextNumber("customer");
  try {
    const customer = await Customer.create({
      customerNo: "C-" + String(n).padStart(5, "0"),
      name,
      phone,
      email,
      address: text(body.address, 300),
      notes: text(body.notes, 2000),
      contactBy: CONTACT.includes(body.contactBy) ? body.contactBy : "whatsapp",
    });
    return NextResponse.json(customer, { status: 201 });
  } catch (err) {
    // Another till saved the same phone a moment ago. The unique index stopped a
    // duplicate; hand back the customer that won.
    if (err?.code === 11000 && phone) {
      const existing = await Customer.findOne({ phone }).lean();
      if (existing) return NextResponse.json({ ...existing, existing: true }, { status: 200 });
    }
    throw err;
  }
});
