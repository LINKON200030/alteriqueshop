import { api } from "@/lib/http";

// Browser side. Shrinks a photo and uploads it for the website. Phone photos are
// 5–12MB and carry the GPS position they were taken at; redrawing them on a canvas
// makes them small enough for a fast page and leaves the location behind.
const MAX_EDGE = 2000;

async function toJpeg(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // see-through PNGs would otherwise turn black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new Error("no picture");
  return blob;
}

// Resolves to { ok, data: { key, src }, error } like api(); never throws.
export async function uploadPicture(file) {
  let blob;
  try {
    blob = await toJpeg(file);
  } catch {
    return { ok: false, data: null, error: "This picture could not be opened. Use a JPG or PNG (iPhone HEIC photos need converting first)." };
  }
  return api("/api/website/images", { method: "POST", raw: blob, timeoutMs: 75000 });
}
