// Builds raw ESC/POS bytes for an 80mm thermal printer.
//
// The SERVER renders the receipt, not the print agent. That keeps all receipt
// layout in one place: changing the slip never means redeploying software on the
// shop laptop. The agent only writes the bytes it is handed.
//
// Node runtime only (uses Buffer).

import { gbp, signedGbp } from "@/lib/money";
import { displayPhone } from "@/lib/phone";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { paymentStatusOf, PAYMENT_LABEL } from "@/lib/paymentStatus";
import { averageOrder, KIND_LABEL, METHOD_LABEL, reportTitle } from "@/lib/reportText";

// 80mm paper at Font A is 48 characters wide. 58mm paper would be 32.
export const COLS = 48;

const ESC = 0x1b;
const GS = 0x1d;

// --- character encoding -----------------------------------------------------
// Thermal printers do not speak UTF-8. We select code page 437 and map the few
// non-ASCII characters this app actually produces. Anything unmapped becomes a
// plain ASCII lookalike rather than printer gibberish.
const CP437 = {
  "£": 0x9c,
  "é": 0x82, "è": 0x8a, "ê": 0x88, "ë": 0x89,
  "á": 0xa0, "à": 0x85, "â": 0x83, "ä": 0x84,
  "ó": 0xa2, "ö": 0x94, "ú": 0xa3, "ü": 0x81,
  "ñ": 0xa4, "ç": 0x87, "°": 0xf8, "½": 0xab, "¼": 0xac,
};
const ASCII_FALLBACK = {
  "×": "x", "·": "-", "—": "-", "–": "-", "…": "...",
  "“": '"', "”": '"', "‘": "'", "’": "'", "−": "-", " ": " ",
};

function encode(text) {
  const out = [];
  for (const ch of String(text)) {
    if (CP437[ch] !== undefined) { out.push(CP437[ch]); continue; }
    const fallback = ASCII_FALLBACK[ch];
    const s = fallback !== undefined ? fallback : ch;
    for (const c of s) {
      const code = c.charCodeAt(0);
      out.push(code < 0x80 ? code : 0x3f); // "?" for anything we cannot render
    }
  }
  return Buffer.from(out);
}

// --- builder ----------------------------------------------------------------
export class Receipt {
  constructor(cols = COLS) {
    this.cols = cols;
    this.parts = [];
  }
  raw(...bytes) { this.parts.push(Buffer.from(bytes)); return this; }

  init() { return this.raw(ESC, 0x40).raw(ESC, 0x74, 0x00); } // reset + code page 437
  align(mode) { return this.raw(ESC, 0x61, { left: 0, center: 1, right: 2 }[mode] ?? 0); }
  bold(on) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  // n: 0 = normal, 1 = double height, 2 = double width, 3 = both
  size(n) { return this.raw(GS, 0x21, [0x00, 0x01, 0x10, 0x11][n] ?? 0x00); }
  underline(on) { return this.raw(ESC, 0x2d, on ? 1 : 0); }
  feed(n = 1) { return this.raw(ESC, 0x64, n); }

  text(s = "") { this.parts.push(encode(s)); return this; }
  line(s = "") { return this.text(s).raw(0x0a); }

  // Wraps on word boundaries so a long service name never runs off the paper.
  wrapped(s, width = this.cols) {
    const words = String(s).split(/\s+/).filter(Boolean);
    let current = "";
    for (const w of words) {
      if (!current.length) current = w;
      else if ((current + " " + w).length <= width) current += " " + w;
      else { this.line(current); current = w; }
    }
    if (current.length) this.line(current);
    return this;
  }

  // "Trouser shortening            £22.00" — left text, right text, one line.
  pair(left, right) {
    const r = String(right);
    const room = this.cols - r.length;
    let l = String(left);
    if (l.length > room - 1) l = l.slice(0, Math.max(0, room - 2)) + "…";
    const gap = Math.max(1, this.cols - l.length - r.length);
    return this.line(l + " ".repeat(gap) + r);
  }

  divider(ch = "-") { return this.line(ch.repeat(this.cols)); }

  // Full cut, after feeding the paper clear of the head.
  cut() { return this.feed(4).raw(GS, 0x56, 0x00); }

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

export function renderSlip({ order: o, customer: c, shop, copy }) {
  const isShop = copy === "shop";
  const r = new Receipt();
  r.init();

  r.align("center").bold(true).line(isShop ? "*** SHOP COPY ***" : "CUSTOMER COPY").bold(false).align("left");
  if (!isShop) header(r, shop);
  r.divider();

  r.size(2).bold(true).line(o.orderNo).bold(false).size(0);
  r.pair("Date", fmtDateTime(o.createdAt));
  r.pair("Customer", o.customerName || "");
  r.pair("Customer no.", o.customerNo || "");
  if (isShop && c?.phone) r.pair("Phone", displayPhone(c.phone));
  if (o.readyBy) {
    r.bold(true).pair("READY BY", fmtDate(o.readyBy, { weekday: "short", day: "numeric", month: "short" })).bold(false);
  }
  r.divider();

  for (const i of o.items) {
    r.pair(`${i.qty}x ${i.name}`, gbp(i.unitPrice * i.qty));
    const tags = i.tagNos?.length ? i.tagNos : [i.tagNo].filter(Boolean);
    if (tags.length) r.line(`   ${tags.length > 1 ? "Tags" : "Tag"} ${tags.join(", ")}`);
    if (i.note) r.wrapped(`   ${i.note}`);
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
  r.line(o.customerNo || "");
  if (o.readyBy) r.bold(true).line(`Ready ${fmtDate(o.readyBy)}`).bold(false);
  return r.cut().build();
}

// Builds the whole job: the copies asked for, back to back, each cut separately.
export function renderJob({ order, customer, shop, copies }) {
  const wanted = Array.isArray(copies) ? copies : String(copies || "").split(",");
  const chunks = [];

  if (wanted.includes("customer")) chunks.push(renderSlip({ order, customer, shop, copy: "customer" }));
  if (wanted.includes("shop")) chunks.push(renderSlip({ order, customer, shop, copy: "shop" }));
  if (wanted.includes("tags")) {
    const tags = order.items.flatMap((item) =>
      (item.tagNos?.length ? item.tagNos : [item.tagNo].filter(Boolean)).map((tagNo) => ({ item, tagNo }))
    );
    tags.forEach(({ item, tagNo }, i) => chunks.push(renderTag({ order, item, tagNo, n: i + 1, of: tags.length })));
  }

  return Buffer.concat(chunks);
}

// End-of-day sales report. Keep src/app/print/report/[date] in step with this.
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
  r.pair("Still owed on this day's orders", gbp(report.owed));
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
  r.line("If you can read this, the agent and");
  r.line("printer are working.");
  r.divider();
  r.pair("Left", "Right");
  r.pair("Money renders as", gbp(12345));
  r.line("Width check - the line below should");
  r.line("exactly fill the paper:");
  r.divider("=");
  r.divider();
  r.line(`Printed ${new Date().toISOString()}`);
  return r.cut().build();
}
