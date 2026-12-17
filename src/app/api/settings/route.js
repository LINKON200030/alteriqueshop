import { NextResponse } from "next/server";
import { route } from "@/lib/route";
import { connectDB } from "@/lib/db";
import Settings, { SETTINGS_ID, getSettings } from "@/models/Settings";

export const dynamic = "force-dynamic";

const line = (v, max) => String(v ?? "").trim().slice(0, max);

export const GET = route(async () => {
  await connectDB();
  return NextResponse.json(await getSettings());
});

// PUT /api/settings — replace the shop details. Upserts, so the first save works
// even though no document exists yet.
export const PUT = route(async (req) => {
  await connectDB();
  const body = await req.json().catch(() => ({}));

  const shopName = line(body.shopName, 80);
  if (!shopName) return NextResponse.json({ error: "The shop needs a name" }, { status: 400 });

  const addressLines = (Array.isArray(body.addressLines) ? body.addressLines : String(body.addressLines || "").split("\n"))
    .map((l) => line(l, 80))
    .filter(Boolean)
    .slice(0, 6);

  const update = {
    shopName,
    addressLines,
    phone: line(body.phone, 40),
    email: line(body.email, 120),
    website: line(body.website, 120),
    vatNumber: line(body.vatNumber, 40),
    receiptFooter: line(body.receiptFooter, 300),
    collectionNotice: line(body.collectionNotice, 300),
  };

  const saved = await Settings.findByIdAndUpdate(SETTINGS_ID, update, { new: true, upsert: true, setDefaultsOnInsert: true }).lean();
  return NextResponse.json(saved);
});
