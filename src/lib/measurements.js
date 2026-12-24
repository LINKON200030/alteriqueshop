// Body measurements kept on each customer's profile, so staff can look them up
// at the counter instead of measuring again. Shared by the API, the customer
// page and the till. Safe to import in the browser.
//
// Values are kept as short text exactly as staff typed them ("31.5", "31 1/2"),
// in the customer's unit (inches or cm). Every save keeps the previous set in a
// short history, so a bridal customer's earlier fittings are not lost.

export const MEASUREMENTS = [
  { group: "Top", fields: [
    ["neck", "Neck"],
    ["chest", "Chest / bust"],
    ["underbust", "Under bust"],
    ["shoulder", "Shoulder width"],
    ["sleeve", "Sleeve length"],
    ["bicep", "Upper arm"],
    ["backLength", "Back length"],
    ["jacketLength", "Jacket length"],
  ] },
  { group: "Bottom", fields: [
    ["waist", "Waist"],
    ["hips", "Hips"],
    ["insideLeg", "Inside leg"],
    ["outsideLeg", "Outside leg"],
    ["thigh", "Thigh"],
    ["hemWidth", "Trouser hem width"],
  ] },
  { group: "Dress", fields: [
    ["dressLength", "Dress length"],
    ["skirtLength", "Skirt length"],
  ] },
];

export const FIELD_KEYS = MEASUREMENTS.flatMap((g) => g.fields.map(([k]) => k));
export const FIELD_LABEL = Object.fromEntries(MEASUREMENTS.flatMap((g) => g.fields));
export const UNITS = { in: "inches", cm: "cm" };
export const HISTORY_KEEP = 10;
export const NOTES_MAX = 500;

// "31.5", "31,5", "31 1/2", "31½", "12" — digits with an optional half/quarter.
const VALUE = /^\d{1,3}(?:[.,]\d{1,2})?(?:\s?(?:½|¼|¾|1\/2|1\/4|3\/4))?$|^(?:½|¼|¾)$/;

// Clean what the browser sent. Returns { unit, values, notes } or throws a
// message for staff. Blank fields are left out.
export function cleanMeasurements(body) {
  const unit = body?.unit === "cm" ? "cm" : "in";
  const values = {};
  const raw = body?.values && typeof body.values === "object" ? body.values : {};
  for (const key of FIELD_KEYS) {
    const v = String(raw[key] ?? "").trim().replace(/\s+/g, " ");
    if (!v) continue;
    if (!VALUE.test(v)) throw new Error(`${FIELD_LABEL[key]}: "${v.slice(0, 12)}" is not a measurement (e.g. 31.5)`);
    values[key] = v.replace(",", ".");
  }
  const notes = String(body?.notes ?? "").trim().slice(0, NOTES_MAX);
  return { unit, values, notes };
}

export const hasMeasurements = (m) => Boolean(m && (Object.keys(m.values || {}).length || m.notes));

// "Waist 32 · Inside leg 31.5 (in)" — for a one-line summary.
export function measurementSummary(m, max = 4) {
  if (!m) return "";
  const parts = FIELD_KEYS.filter((k) => m.values?.[k]).map((k) => `${FIELD_LABEL[k]} ${m.values[k]}`);
  if (!parts.length) return "";
  const more = parts.length > max ? ` +${parts.length - max} more` : "";
  return `${parts.slice(0, max).join(" · ")}${more} (${m.unit === "cm" ? "cm" : "in"})`;
}
