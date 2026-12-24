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

// Opens the WhatsApp app on this computer with the message typed in (free, no API).
// The till runs full screen with no tabs, so this hands over to the WhatsApp
// desktop app instead of opening wa.me in a browser tab staff could not close.
// install-till.bat lets Chrome open whatsapp: links without asking.
export function whatsappLink(phone, text) {
  return "whatsapp://send?phone=" + normalisePhone(phone) + "&text=" + encodeURIComponent(text);
}
