import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import Customer from "@/models/Customer";
import { nextNumber } from "@/models/Counter";
import { normalisePhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/customers?q=sar  — live search by name, phone, email or customer number
export async function GET(req) {
  await connectDB();
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit")) || 8, 100);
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
}

// POST /api/customers — create. If the phone already exists, return that customer
// instead, so nobody ever gets a second customer number.
export async function POST(req) {
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const name = (body.name || "").trim();
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  const phone = body.phone ? normalisePhone(body.phone) : "";
  if (!phone && !body.email) return NextResponse.json({ error: "Add a phone number or email" }, { status: 400 });

  if (phone) {
    const existing = await Customer.findOne({ phone }).lean();
    if (existing) return NextResponse.json({ ...existing, existing: true }, { status: 200 });
  }

  const n = await nextNumber("customer");
  const customer = await Customer.create({
    customerNo: "C-" + String(n).padStart(5, "0"),
    name,
    phone,
    email: body.email || "",
    address: body.address || "",
    notes: body.notes || "",
    contactBy: body.contactBy || "whatsapp",
  });
  return NextResponse.json(customer, { status: 201 });
}
