// Builds the raw bytes for the shop's roll printer: a Bixolon SRP-275III, an
// IMPACT (dot-matrix) printer with an auto-cutter, on 76mm paper.
//
// Every command used here is in the SRP-275III command manual (Rev 1.01, list of
// supported commands on page 4). In particular this printer has NO "GS !"
// (character size), NO barcodes and NO QR codes. Size, font, bold and underline
// are all set together with one "ESC !" byte, so the builder keeps that byte in
// step rather than sending separate commands that would undo each other.
//
// Commands used (hex):
//   ESC @          1B 40        initialise
//   ESC t n        1B 74 00     code page 437 (has £ at 0x9C)
//   ESC ! n        1B 21 n      font B (7x9) + bold/double height/double width/underline
//   ESC a n        1B 61 n      left / centre / right
//   ESC d n        1B 64 n      feed n lines
//   LF             0A           print the line
//   GS V 66 n      1D 56 42 n   feed to the cutter and cut (the cutter only does partial cuts)
//   ESC p m t1 t2  1B 70 ...    cash drawer pulse (not used yet)
//
// The SERVER renders the receipt, not the print agent, so changing the slip never
// means reinstalling anything in the shop. Node runtime only (uses Buffer).

import { gbp, signedGbp } from "@/lib/money";
import { displayPhone } from "@/lib/phone";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { paymentStatusOf, PAYMENT_LABEL } from "@/lib/paymentStatus";
import { averageOrder, KIND_LABEL, METHOD_LABEL, reportTitle } from "@/lib/reportText";

// 76mm paper with font B (7x9) gives 40 characters a line. Double width halves it.
export const COLS = 40;

const ESC = 0x1b;
const GS = 0x1d;

// ESC ! bits (manual p.15)
const FONT_B = 0x01;
const BOLD = 0x08;
const DOUBLE_HEIGHT = 0x10;
const DOUBLE_WIDTH = 0x20;
const UNDERLINE = 0x80;

// --- characters -------------------------------------------------------------
// The printer does not speak UTF-8. Code page 437 has the £ sign and a few
// accented letters; everything else becomes a plain ASCII lookalike. Text is
// turned into printable characters FIRST, so that measuring a line counts what
// will really be printed (a "…" becomes "..." before anything is measured).
const CP437 = {
  "£": 0x9c, "°": 0xf8, "½": 0xab, "¼": 0xac, "ß": 0xe1,
  "é": 0x82, "è": 0x8a, "ê": 0x88, "ë": 0x89, "É": 0x90,
  "á": 0xa0, "à": 0x85, "â": 0x83, "ä": 0x84, "å": 0x86, "Ä": 0x8e, "Å": 0x8f, "æ": 0x91, "Æ": 0x92,
  "í": 0xa1, "ì": 0x8d, "î": 0x8c, "ï": 0x8b,
  "ó": 0xa2, "ò": 0x95, "ô": 0x93, "ö": 0x94, "Ö": 0x99,
  "ú": 0xa3, "ù": 0x97, "û": 0x96, "ü": 0x81, "Ü": 0x9a, "ÿ": 0x98,
  "ñ": 0xa4, "Ñ": 0xa5, "ç": 0x87, "Ç": 0x80,
};
const FALLBACK = {
  "×": "x", "·": "-", "—": "-", "–": "-", "…": "...",
  "“": '"', "”": '"', "‘": "'", "’": "'", "−": "-", "\u00a0": " ", "\t": " ",
};

// One character in the result = one character on paper.
export function printable(text) {
  let out = "";
  for (const ch of String(text ?? "")) {
    if (CP437[ch] !== undefined) out += ch;
    else if (FALLBACK[ch] !== undefined) out += FALLBACK[ch];
    else if (ch === "\r" || ch === "\n") out += " ";
    else {
      const code = ch.charCodeAt(0);
      if (code >= 0x20 && code < 0x7f) { out += ch; continue; }
      // An accented letter the printer lacks prints without its accent (Ø -> O, ł -> ?).
      const base = ch.normalize("NFD")[0];
      out += base && base.charCodeAt(0) >= 0x20 && base.charCodeAt(0) < 0x7f ? base : "?";
    }
  }
  return out;
}

function encode(s) {
  const out = [];
  for (const ch of s) out.push(CP437[ch] ?? ch.charCodeAt(0));
  return Buffer.from(out);
}

// Shortens to at most n characters. The "..." is counted inside n.
export function fit(s, n) {
  if (s.length <= n) return s;
  if (n <= 3) return s.slice(0, n);
  return s.slice(0, n - 3).trimEnd() + "...";
}

// Splits text into lines of at most `width` characters, on spaces where it can.
// A word longer than a whole line is cut, never allowed to run off the paper.
export function wrapText(text, width, indent = "") {
  const clean = printable(text);
  const lead = clean.match(/^ */)[0].slice(0, Math.max(0, width - 1)); // keep the first line's indent
  const words = clean.split(" ").filter(Boolean);
  const lines = [];
  let current = "";
  const room = () => width - (lines.length ? indent.length : 0);
  const push = () => { lines.push((lines.length ? indent : "") + current); current = ""; };
  for (let w of words) {
    while (w.length > width - indent.length) {
      if (current) push();
      const take = room();
      lines.push((lines.length ? indent : "") + w.slice(0, take));
      w = w.slice(take);
    }
    if (!current) current = !lines.length && lead && lead.length + w.length <= width ? lead + w : w;
    else if (current.length + 1 + w.length <= room()) current += " " + w;
    else { push(); current = w; }
  }
  if (current) push();
  return lines;
}

// --- builder ----------------------------------------------------------------
export class Receipt {
  constructor(cols = COLS) {
    this.cols = cols;
    this.parts = [];
    this.mode = { bold: false, tall: false, wide: false, underline: false };
    this.alignment = 0;
  }
  raw(...bytes) { this.parts.push(Buffer.from(bytes)); return this; }

  // Characters that fit on one line in the current mode.
  get width() { return this.mode.wide ? Math.floor(this.cols / 2) : this.cols; }

  // Sends the one ESC ! byte that holds font, bold, size and underline.
  // Font B is always on. Alignment and the code page are sent again after it,
  // because the manual lists ESC ! among the commands that end their effect.
  applyMode() {
    const m = this.mode;
    const n = FONT_B | (m.bold ? BOLD : 0) | (m.tall ? DOUBLE_HEIGHT : 0) | (m.wide ? DOUBLE_WIDTH : 0) | (m.underline ? UNDERLINE : 0);
    return this.raw(ESC, 0x21, n).raw(ESC, 0x74, 0x00).raw(ESC, 0x61, this.alignment);
  }
  setMode(patch) {
    const next = { ...this.mode, ...patch };
    const same = Object.keys(next).every((k) => next[k] === this.mode[k]);
    this.mode = next;
    return same ? this : this.applyMode();
  }

  init() {
    this.mode = { bold: false, tall: false, wide: false, underline: false };
    this.alignment = 0;
    // reset, code page 437, then font B
    return this.raw(ESC, 0x40).raw(ESC, 0x74, 0x00).applyMode();
  }
  align(mode) {
    this.alignment = { left: 0, center: 1, right: 2 }[mode] ?? 0;
    return this.raw(ESC, 0x61, this.alignment);
  }
  bold(on) { return this.setMode({ bold: Boolean(on) }); }
  underline(on) { return this.setMode({ underline: Boolean(on) }); }
  // n: 0 = normal, 1 = double height, 2 = double width, 3 = both
  size(n) { return this.setMode({ tall: n === 1 || n === 3, wide: n === 2 || n === 3 }); }
  feed(n = 1) { return this.raw(ESC, 0x64, n); }

  // One printed line. Anything too long is wrapped, never left to overflow.
  line(s = "") {
    const text = printable(s);
    if (text.length <= this.width) {
      this.parts.push(encode(text));
      return this.raw(0x0a);
    }
    for (const l of wrapText(text, this.width)) this.parts.push(encode(l), Buffer.from([0x0a]));
    return this;
  }

  // Wraps on word boundaries. `indent` starts every line after the first.
  wrapped(s, indent = "") {
    for (const l of wrapText(s, this.width, indent)) this.parts.push(encode(l), Buffer.from([0x0a]));
    return this;
  }

  // "Trouser shortening              £22.00" — left text, right text, one line.
  // If the right-hand text is so long the label would be lost (a long name),
  // the label goes on its own line and the text below it, wrapped.
  pair(left, right) {
    const r = printable(right);
    const label = printable(left);
    if (r.length + 1 + Math.min(label.length, 12) > this.width) {
      this.line(label);
      return this.wrapped("  " + r, "  ");
    }
    const room = Math.max(0, this.width - r.length - 1);
    const l = fit(label, room);
    const gap = Math.max(1, this.width - l.length - r.length);
    return this.line(l + " ".repeat(gap) + r);
  }

  divider(ch = "-") { return this.line(ch.repeat(this.width)); }

  // Back to normal print, feed the paper to the cutter and cut it.
  cut() { return this.setMode({ bold: false, tall: false, wide: false, underline: false }).raw(GS, 0x56, 66, 0); }

  // Opens a connected cash drawer (pin 2). Harmless if none is attached.
  kick() { return this.raw(ESC, 0x70, 0x00, 0x19, 0xfa); }

  build() { return Buffer.concat(this.parts); }
}

// --- receipt layouts --------------------------------------------------------

function header(r, shop) {
  r.align("center");
  r.size(1).bold(true).line(shop?.shopName || "Alterique").bold(false).size(0);
  r.line("Alterations - Tailoring - Garment care");
  for (const l of shop?.addressLines || []) r.line(l);
  const contact = [shop?.phone, shop?.website].filter(Boolean).join(" - ");
  if (contact) r.line(contact);
  if (shop?.vatNumber) r.line(`VAT ${shop.vatNumber}`);
  r.align("left");
}

const tagsOf = (item) => (item.tagNos?.length ? item.tagNos : [item.tagNo].filter(Boolean));

export function renderSlip({ order: o, customer: c, shop, copy }) {
  const isShop = copy === "shop";
  const r = new Receipt();
  r.init();

  r.align("center").bold(true).line(isShop ? "*** SHOP COPY ***" : "CUSTOMER COPY").bold(false).align("left");
  if (!isShop) header(r, shop);
  r.divider();

  r.size(3).bold(true).line(o.orderNo).bold(false).size(0);
  r.pair("Date", fmtDateTime(o.createdAt));
  r.pair("Customer", o.customerName || "");
  // The customer's own number, for life: bold so it is easy to quote back.
  r.bold(true).pair("Customer no.", o.customerNo || "").bold(false);
  if (isShop && c?.phone) r.pair("Phone", displayPhone(c.phone));
  if (o.readyBy) {
    r.bold(true).pair("READY BY", fmtDate(o.readyBy, { weekday: "short", day: "numeric", month: "short" })).bold(false);
  }
  r.divider();

  for (const i of o.items) {
    r.pair(`${i.qty}x ${i.name}`, gbp(i.unitPrice * i.qty));
    const tags = tagsOf(i);
    if (tags.length) r.wrapped(`   ${tags.length > 1 ? "Tags" : "Tag"} ${tags.join(", ")}`, "     ");
    if (i.note) r.wrapped(`   ${i.note}`, "   ");
  }
  r.divider();

  if (o.discountAmount > 0) {
    r.pair("Subtotal", gbp(o.subtotal));
    r.pair(`Discount${o.discount?.reason ? ` (${o.discount.reason})` : ""}`, `-${gbp(o.discountAmount)}`);
  }
  r.pair("VAT included (20%)", gbp(o.vatIncluded));
  r.size(1).bold(true).pair("TOTAL", gbp(o.total)).bold(false).size(0);
  r.pair(o.paid < o.total && o.paid > 0 ? "Deposit paid" : "Paid", gbp(o.paid));
  const pstatus = paymentStatusOf(o);
  const balance = o.total - o.paid;
  if (pstatus === "refunded") r.bold(true).pair("REFUNDED", gbp(o.refundedAmount || 0)).bold(false);
  else if (balance > 0) r.bold(true).pair("BALANCE DUE ON COLLECTION", gbp(balance)).bold(false);
  r.bold(true).pair("PAYMENT", PAYMENT_LABEL[pstatus].toUpperCase()).bold(false);

  if (isShop && o.garmentNotes) {
    r.divider().bold(true).line("Garment notes").bold(false).wrapped(o.garmentNotes);
  }
  if (isShop && c?.notes) {
    r.bold(true).line("Customer notes").bold(false).wrapped(c.notes);
  }

  if (!isShop) {
    r.divider().align("center");
    if (shop?.collectionNotice) r.wrapped(shop.collectionNotice);
    r.wrapped(shop?.receiptFooter || "Please bring this receipt to collect.");
    r.align("left");
  }

  return r.cut().build();
}

// One tag per garment, kept deliberately sparse — it is pinned to clothing.
export function renderTag({ order: o, item, tagNo, n, of }) {
  const r = new Receipt();
  r.init().align("center");
  r.size(3).bold(true).line(tagNo).bold(false).size(0);
  r.line(`${n} of ${of}`);
  r.divider();
  r.bold(true).wrapped(item.name).bold(false);
  if (item.note) r.wrapped(item.note);
  r.line(o.customerName || "");
  r.bold(true).line(o.customerNo || "").bold(false);
  if (o.readyBy) r.bold(true).line(`Ready ${fmtDate(o.readyBy)}`).bold(false);
  return r.cut().build();
}

// Builds the whole job: the copies asked for, back to back, each cut separately,
// always in the same order — customer copy, shop copy, then the tags.
export function renderJob({ order, customer, shop, copies }) {
  const wanted = Array.isArray(copies) ? copies : String(copies || "").split(",");
  const chunks = [];

  if (wanted.includes("customer")) chunks.push(renderSlip({ order, customer, shop, copy: "customer" }));
  if (wanted.includes("shop")) chunks.push(renderSlip({ order, customer, shop, copy: "shop" }));
  if (wanted.includes("tags")) {
    const tags = order.items.flatMap((item) => tagsOf(item).map((tagNo) => ({ item, tagNo })));
    tags.forEach(({ item, tagNo }, i) => chunks.push(renderTag({ order, item, tagNo, n: i + 1, of: tags.length })));
  }

  return Buffer.concat(chunks);
}

// End-of-day sales report on the roll. Keep src/app/print/report/[date] in step.
export function renderDailyReport({ report, shop }) {
  const s = report.summary;
  const r = new Receipt();
  const heading = (t) => r.divider().bold(true).line(t).bold(false);
  const total = (label, pence) => r.size(1).bold(true).pair(label, signedGbp(pence)).bold(false).size(0);

  r.init().align("center");
  r.size(1).bold(true).line(shop?.shopName || "Alterique").size(0);
  r.line("DAILY SALES REPORT").bold(false);
  r.line(reportTitle(report));
  r.align("left");

  heading("SALES");
  r.pair("Orders taken", s.orders);
  r.pair("Average order", gbp(averageOrder(s)));
  r.pair("Before discount", gbp(s.gross));
  r.pair("Discounts", signedGbp(-s.discounts));
  total("TOTAL SALES", s.sales);
  r.pair("VAT included (20%)", gbp(s.vat));

  heading("BY SERVICE TYPE (before discount)");
  if (!report.byCategory.length) r.line("No sales.");
  for (const c of report.byCategory) r.pair(`${c.items}x ${c._id}`, gbp(c.gross));

  heading("MONEY TAKEN");
  if (!report.byPayment.length) r.line("Nothing taken.");
  for (const p of report.byPayment) r.pair(METHOD_LABEL[p._id] || p._id, signedGbp(p.taken));
  total("TOTAL TAKEN", s.taken);
  if (report.byPaymentKind.length) {
    r.line("Made up of:");
    for (const k of report.byPaymentKind) r.pair(`  ${KIND_LABEL[k._id] || k._id}`, signedGbp(k.taken));
  }

  r.divider();
  r.pair("Orders collected", report.collected);
  r.pair("Still owed on these orders", gbp(report.owed));
  r.divider().align("center").line(`Printed ${fmtDateTime(new Date())}`).align("left");
  return r.cut().build();
}

// A self-test page, so the printer can be proved working before a real order.
export function renderTestPage(shop) {
  const r = new Receipt();
  r.init();
  r.align("center").bold(true).line("PRINTER TEST").bold(false);
  header(r, shop);
  r.divider();
  r.line("If you can read this, the agent and the");
  r.line("printer are working.");
  r.divider();
  r.pair("Left", "Right");
  r.pair("Money prints as", gbp(12345));
  r.bold(true).line("Bold text").bold(false);
  r.size(1).line("Tall text").size(0);
  r.size(3).line("Big text").size(0);
  r.line("Width check - the line below should");
  r.line("fill the paper from edge to edge:");
  r.divider("=");
  r.line("1234567890123456789012345678901234567890");
  r.divider();
  r.line(`Printed ${fmtDateTime(new Date())}`);
  return r.cut().build();
}
