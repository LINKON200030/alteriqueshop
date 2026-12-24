import { NextResponse } from "next/server";
import { route, HttpError } from "@/lib/route";
import { websiteApi } from "@/lib/website";

export const dynamic = "force-dynamic";
export const maxDuration = 70;

// The browser shrinks pictures before sending (src/lib/picture.js), so a real
// one is well under this; it also fits the body limit of serverless hosts.
const MAX_BYTES = 4 * 1024 * 1024;

// POST /api/website/images — a JPEG as the raw body. Returns { key, src }.
export const POST = route(async (req) => {
  if (req.headers.get("content-type") !== "image/jpeg") throw new HttpError(400, "Choose a picture");
  if (Number(req.headers.get("content-length")) > MAX_BYTES) throw new HttpError(413, "That picture is too large");
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) throw new HttpError(413, "That picture is too large");
  const head = new Uint8Array(bytes, 0, Math.min(3, bytes.byteLength));
  if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) throw new HttpError(400, "That file is not a picture");

  const form = new FormData();
  form.append("image", new Blob([bytes], { type: "image/jpeg" }), "picture.jpg");
  return NextResponse.json(await websiteApi("images", { method: "POST", form }), { status: 201 });
});
