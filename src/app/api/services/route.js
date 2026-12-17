import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import { connectDB } from "@/lib/db";
import Service, { CATEGORIES } from "@/models/Service";
import { toPence } from "@/lib/money";

export const dynamic = "force-dynamic";

// GET /api/services        — active price list (what the till shows)
// GET /api/services?all=1  — everything including hidden rows (price list admin)
export const GET = route(async (req) => {
  await connectDB();
  const all = req.nextUrl.searchParams.get("all") === "1";
  const services = await Service.find(all ? {} : { active: true })
    .sort({ category: 1, sort: 1, name: 1 })
    .lean();
  return NextResponse.json(services);
});

// POST /api/services — add a service. Body: { name, category, price (pounds), turnaround, sort }
export const POST = route(async (req) => {
  await connectDB();
  const body = await req.json().catch(() => ({}));

  const name = String(body.name || "").trim().slice(0, 120);
  if (!name) return NextResponse.json({ error: "Give the service a name" }, { status: 400 });
  if (!CATEGORIES.includes(body.category)) return NextResponse.json({ error: "Choose a category" }, { status: 400 });

  const priceType = body.priceType === "variable" ? "variable" : "fixed";
  // A variable service may have no price at all; whatever is given is only a
  // suggestion used to prefill the till prompt.
  const price = toPence(body.price);
  if (!Number.isFinite(price) || price < 0) return NextResponse.json({ error: "Price must be 0 or more" }, { status: 400 });
  if (price > 10_000_00) return NextResponse.json({ error: "That price looks wrong — over £10,000" }, { status: 400 });
  if (priceType === "fixed" && price === 0 && body.price !== 0 && body.price !== "0") {
    return NextResponse.json({ error: "Give a price, or set this service to Variable" }, { status: 400 });
  }

  // Two services with the same name in one category would be ambiguous on a tag.
  const clash = await Service.findOne({ name, category: body.category }).lean();
  if (clash) return NextResponse.json({ error: `"${name}" already exists in ${body.category}` }, { status: 409 });

  const service = await Service.create({
    name,
    category: body.category,
    priceType,
    price,
    turnaround: String(body.turnaround || "").trim().slice(0, 40),
    sort: Number.isFinite(Number(body.sort)) ? Number(body.sort) : 0,
    active: body.active !== false,
  });
  return NextResponse.json(service, { status: 201 });
});
