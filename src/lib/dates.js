// Date helpers that respect UK time (GMT/BST), whatever timezone the server runs in.
const TZ = "Europe/London";

function offsetMinutes(date) {
  const part = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, timeZoneName: "shortOffset" })
    .formatToParts(date)
    .find((p) => p.type === "timeZoneName").value; // "GMT" or "GMT+1"
  const m = part.match(/GMT([+-]\d+)?/);
  return m && m[1] ? parseInt(m[1], 10) * 60 : 0;
}

// Midnight in London on the given calendar day, as a real Date.
export function londonMidnight(y, m, d) {
  const guess = new Date(Date.UTC(y, m, d));
  return new Date(guess.getTime() - offsetMinutes(guess) * 60000);
}

// Today's (or a given) date in London as { y, m, d } (m is 0-based).
export function londonYMD(date = new Date()) {
  const [d, m, y] = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" })
    .format(date)
    .split("/")
    .map(Number);
  return { y, m: m - 1, d };
}

// Start and end of a daily, weekly (Mon–Sun) or monthly report period.
export function periodRange(period, dateStr) {
  const { y, m, d } = dateStr ? (() => { const [a, b, c] = dateStr.split("-").map(Number); return { y: a, m: b - 1, d: c }; })() : londonYMD();
  if (period === "monthly") return { start: londonMidnight(y, m, 1), end: londonMidnight(y, m + 1, 1) };
  if (period === "weekly") {
    const dow = (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7; // Monday = 0
    return { start: londonMidnight(y, m, d - dow), end: londonMidnight(y, m, d - dow + 7) };
  }
  return { start: londonMidnight(y, m, d), end: londonMidnight(y, m, d + 1) };
}

export const fmtDate = (d, opts = { weekday: "short", day: "numeric", month: "short" }) =>
  d ? new Date(d).toLocaleDateString("en-GB", { timeZone: TZ, ...opts }) : "";

export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
