import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import Service, { CATEGORIES } from "@/models/Service";
import Order from "@/models/Order";
import { toPence } from "@/lib/money";

export const dynamic = "force-dynamic";

// PATCH /api/services/:id — edit a service, or hide/show it with { active }.
// Changing a price never rewrites past orders: each order item keeps its own
// snapshot of name/category/unitPrice taken at the time of sale.
export const PATCH = route(async (req, { params }) => {
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await connectDB();
  const body = await req.json().catch(() => ({}));
  const service = await Service.findById(id);
  if (!service) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 120);
    if (!name) return NextResponse.json({ error: "Give the service a name" }, { status: 400 });
    service.name = name;
  }
  if (body.category !== undefined) {
    if (!CATEGORIES.includes(body.category)) return NextResponse.json({ error: "Choose a category" }, { status: 400 });
    service.category = body.category;
  }
  if (body.price !== undefined) {
    const price = toPence(body.price);
    if (!Number.isFinite(price) || price < 0) return NextResponse.json({ error: "Price must be 0 or more" }, { status: 400 });
    if (price > 10_000_00) return NextResponse.json({ error: "That price looks wrong — over £10,000" }, { status: 400 });
    service.price = price;
  }
  if (body.priceType !== undefined) service.priceType = body.priceType === "variable" ? "variable" : "fixed";
  if (body.turnaround !== undefined) service.turnaround = String(body.turnaround).trim().slice(0, 40);
  if (body.sort !== undefined && Number.isFinite(Number(body.sort))) service.sort = Number(body.sort);
  if (body.active !== undefined) service.active = Boolean(body.active);

  const clash = await Service.findOne({ _id: { $ne: service._id }, name: service.name, category: service.category }).lean();
  if (clash) return NextResponse.json({ error: `"${service.name}" already exists in ${service.category}` }, { status: 409 });

  await service.save();
  return NextResponse.json(service);
});

// DELETE /api/services/:id — only if it has never been sold. Anything that
// appears on a past order is hidden instead, so history stays readable.
export const DELETE = route(async (_req, { params }) => {
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await connectDB();
  const service = await Service.findById(id);
  if (!service) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const used = await Order.countDocuments({ "items.service": service._id });
  if (used > 0) {
    service.active = false;
    await service.save();
    return NextResponse.json({
      ok: true,
      hidden: true,
      message: `Used on ${used} order${used === 1 ? "" : "s"}, so it was hidden rather than deleted.`,
    });
  }

  await service.deleteOne();
  return NextResponse.json({ ok: true, deleted: true });
});
