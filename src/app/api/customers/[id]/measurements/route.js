import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import Customer from "@/models/Customer";
import { cleanMeasurements, HISTORY_KEEP } from "@/lib/measurements";

export const dynamic = "force-dynamic";

// PUT /api/customers/:id/measurements — save the customer's measurements
// { unit: "in"|"cm", values: { waist: "32", ... }, notes }.
// One atomic update: the set being replaced moves to the front of
// measurementsHistory (newest first, kept to HISTORY_KEEP), so a save from a
// second till at the same moment can never lose either set.
export const PUT = route(async (req, { params }) => {
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Not found");
  const body = await req.json().catch(() => ({}));
  let clean;
  try {
    clean = cleanMeasurements(body);
  } catch (err) {
    throw new HttpError(400, err.message);
  }
  await connectDB();
  const next = { ...clean, updatedAt: new Date() };
  const customer = await Customer.findOneAndUpdate(
    { _id: id },
    [
      {
        $set: {
          measurementsHistory: {
            $slice: [
              {
                $concatArrays: [
                  { $cond: [{ $gt: ["$measurements.updatedAt", null] }, ["$measurements"], []] },
                  { $ifNull: ["$measurementsHistory", []] },
                ],
              },
              HISTORY_KEEP,
            ],
          },
          measurements: { $literal: next },
        },
      },
    ],
    { new: true }
  ).lean();
  if (!customer) throw new HttpError(404, "Not found");
  return NextResponse.json(customer);
});
