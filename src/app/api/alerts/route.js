import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { route, HttpError } from "@/lib/route";
import Alert from "@/models/Alert";
import { mailConfigured, sendMail } from "@/lib/mailer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const maskedRecipients = () =>
  String(process.env.ALERT_EMAIL || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((e) => e.replace(/^(.{2}).*(@.*)$/, "$1…$2"));

// GET /api/alerts — technical alerts for the Settings page, and whether email works.
export const GET = route(async () => {
  await connectDB();
  const alerts = await Alert.find({}).sort({ updatedAt: -1 }).limit(20).lean();
  return NextResponse.json({
    mail: { configured: mailConfigured(), recipients: maskedRecipients(), hours: process.env.ALERT_HOURS || "08:30-18:30", days: process.env.ALERT_DAYS || "1-6" },
    alerts,
  });
});

// POST /api/alerts — { test: true } sends a test alert email, to prove it arrives.
export const POST = route(async (req) => {
  const body = await req.json().catch(() => ({}));
  if (!body.test) throw new HttpError(400, "Nothing to do");
  const to = String(process.env.ALERT_EMAIL || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!to.length) throw new HttpError(503, "ALERT_EMAIL is not set on the server");
  if (!mailConfigured()) throw new HttpError(503, "Email (SMTP) is not set up on the server");
  try {
    await sendMail({
      to,
      subject: "[Alterique] Test alert",
      text: "This is a test. If you can read this, technical alerts from the shop system will reach you.",
    });
  } catch (err) {
    throw new HttpError(502, `Could not send: ${err.message}`);
  }
  return NextResponse.json({ ok: true });
});
