// Keeps phone numbers in one format so searching and duplicate checks work.
export function normalisePhone(raw = "") {
  let p = String(raw).replace(/[^\d+]/g, "");
  if (p.startsWith("+")) p = p.slice(1);
  if (p.startsWith("0")) p = "44" + p.slice(1); // UK local -> international
  return p;
}

// Display: 447700900123 -> 07700 900123
export function displayPhone(p = "") {
  if (p.startsWith("44") && p.length === 12) return "0" + p.slice(2, 6) + " " + p.slice(6);
  return p;
}

// WhatsApp click-to-chat link with a pre-filled message (free, no API needed).
export function whatsappLink(phone, text) {
  return "https://wa.me/" + normalisePhone(phone) + "?text=" + encodeURIComponent(text);
}
