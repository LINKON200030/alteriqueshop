// Weekly and monthly sales reports as a branded A4 PDF.
// Node runtime only (pdfkit, fonts read from disk).
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { gbp, signedGbp } from "@/lib/money";
import { fmtDate, fmtDateTime, londonYMD } from "@/lib/dates";
import { averageOrder, KIND_LABEL, METHOD_LABEL, PERIOD_LABEL, reportTitle } from "@/lib/reportText";

const INK = "#111111", GREEN = "#5f6f64", CHAMPAGNE = "#C9B28A", LINEN = "#EAE7DC", PANEL = "#F7F5EF", MUTED = "#6b6b66", LINE = "#DDD8CA";
const FONTS = join(process.cwd(), "src", "assets", "fonts");
const X = 48, W = 595.28 - X * 2, BOTTOM = 841.89 - 64;

// Every day of the period, including days with no sales, as { key, date, sales, orders }.
function allDays(report) {
  const found = new Map(report.byDay.map((d) => [d._id, d]));
  const { y, m, d } = londonYMD(new Date(report.start));
  const days = [];
  for (let i = 0; ; i++) {
    // Midday, so the UK clock change can never push it onto the wrong date.
    const date = new Date(Date.UTC(y, m, d + i, 12));
    if (date >= new Date(report.end)) return days;
    const key = date.toISOString().slice(0, 10);
    days.push({ key, date, sales: found.get(key)?.sales || 0, orders: found.get(key)?.orders || 0 });
  }
}

export function renderReportPdf({ report, shop }) {
  const s = report.summary;
  const name = shop?.shopName || "Alterique";
  const heading = `${PERIOD_LABEL[report.period]} sales report`;
  const now = new Date();
  const doc = new PDFDocument({
    size: "A4", margin: 0, bufferPages: true, font: join(FONTS, "raleway-latin-400-normal.woff"),
    info: { Title: `${name} – ${heading} – ${reportTitle(report)}`, Author: name },
  });
  const done = new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("body", join(FONTS, "raleway-latin-400-normal.woff"));
  doc.registerFont("bold", join(FONTS, "raleway-latin-600-normal.woff"));
  doc.registerFont("serif", join(FONTS, "cormorant-garamond-latin-600-normal.woff"));

  // One line of text in a box. Lining figures, as on screen; shrinks to fit.
  const text = (str, x, y, { font = "body", size = 9.5, color = INK, width = W, align = "left", min = 6 } = {}) => {
    const features = ["lnum", "kern"];
    doc.font(font).fontSize(size);
    while (size > min && doc.widthOfString(String(str), { features }) > width) doc.fontSize((size -= 0.5));
    const w = doc.widthOfString(String(str), { features });
    const left = align === "right" ? x + width - w : align === "center" ? x + (width - w) / 2 : x;
    doc.fillColor(color).text(String(str), left, y, { lineBreak: false, features });
  };
  const rule = (x, y, w, color = LINE, t = 0.6) => doc.moveTo(x, y).lineTo(x + w, y).lineWidth(t).strokeColor(color).stroke();

  // --- letterhead
  text(name, X, 40, { font: "serif", size: 30, width: 250 });
  text("ALTERATIONS  ·  TAILORING  ·  GARMENT CARE", X, 76, { size: 6.5, color: MUTED, width: 250 });
  const contact = [...(shop?.addressLines || []), [shop?.phone, shop?.website].filter(Boolean).join("  ·  "), shop?.vatNumber && `VAT ${shop.vatNumber}`].filter(Boolean);
  contact.slice(0, 5).forEach((l, i) => text(l, X + W - 230, 42 + i * 11, { size: 8, color: MUTED, width: 230, align: "right" }));
  rule(X, 102, W, CHAMPAGNE, 1.5);

  let y = 120;
  text(heading, X, y, { font: "serif", size: 25 });
  text(reportTitle(report), X, y + 32, { font: "bold", size: 11, color: GREEN });
  if (now < new Date(report.end)) text(`Period not finished: figures up to ${fmtDateTime(now)}`, X, y + 33, { size: 8.5, color: MUTED, align: "right" });
  y += 60;

  // --- headline figures
  const kpis = [
    ["TOTAL SALES", gbp(s.sales), `VAT included ${gbp(s.vat)}`],
    ["MONEY TAKEN", signedGbp(s.taken), "received in this period"],
    ["ORDERS", s.orders, `average ${gbp(averageOrder(s))}`],
    ["COLLECTED", report.collected, "orders picked up"],
  ];
  const kw = (W - 30) / 4;
  kpis.forEach(([k, v, n], i) => {
    const x = X + i * (kw + 10);
    const first = i === 0;
    doc.roundedRect(x, y, kw, 72, 5).fill(first ? INK : PANEL);
    text(k, x + 11, y + 11, { font: "bold", size: 6.5, color: first ? CHAMPAGNE : MUTED, width: kw - 22 });
    text(v, x + 11, y + 24, { font: "serif", size: 22, color: first ? "#FFFFFF" : INK, width: kw - 22 });
    text(n, x + 11, y + 54, { size: 7.5, color: first ? LINEN : MUTED, width: kw - 22 });
  });
  y += 94;

  // --- sales by day chart
  const days = allDays(report);
  const monthly = report.period === "monthly";
  const max = Math.max(...days.map((d) => d.sales));
  const H = monthly ? 120 : 85; // the weekly report is kept to one page
  text("Sales by day", X, y, { font: "serif", size: 16 });
  y += 34;
  const slot = W / days.length;
  const bar = slot * (monthly ? 0.66 : 0.5);
  if (max > 0) {
    days.forEach((d, i) => {
      if (!d.sales) return;
      const h = Math.max(2, (d.sales / max) * H);
      const x = X + i * slot;
      doc.rect(x + (slot - bar) / 2, y + H - h, bar, h).fill(GREEN);
      // A month has no room for 31 amounts: mark only the best day; the table has the rest.
      if (!monthly) text(gbp(d.sales), x, y + H - h - 11, { size: 7.5, width: slot, align: "center" });
    });
    if (monthly) {
      const best = days.findIndex((d) => d.sales === max);
      const x = Math.min(Math.max(X + best * slot + slot / 2 - 35, X), X + W - 70);
      text(gbp(max), x, y - 11, { size: 7.5, width: 70, align: "center" });
    }
  } else text("No sales in this period.", X, y + H / 2 - 6, { color: MUTED, align: "center" });
  rule(X, y + H, W, INK, 0.8);
  days.forEach((d, i) =>
    text(fmtDate(d.date, monthly ? { day: "numeric" } : { weekday: "short", day: "numeric" }), X + i * slot, y + H + 6, { size: monthly ? 6.5 : 8, color: MUTED, width: slot, align: "center" })
  );
  y += H + 34;

  // --- tables. cols: [label, width share, align]
  const ROW = monthly ? 18 : 15.5;
  const table = (x, top, w, cols, rows, foot) => {
    let ty = top;
    const cells = (vals, opts) => {
      let cx = x;
      vals.forEach((v, i) => {
        const cw = w * cols[i][1];
        text(v, cx + 7, ty + (ROW - 8.5) / 2, { size: 8.5, width: cw - 14, align: cols[i][2], ...opts });
        cx += cw;
      });
      ty += ROW;
    };
    const head = () => { doc.rect(x, ty, w, ROW).fill(LINEN); cells(cols.map((c) => c[0]), { font: "bold", size: 7.5 }); };
    const room = () => { if (ty + ROW > BOTTOM) { doc.addPage(); ty = 48; head(); } };
    head();
    for (const row of rows) { room(); cells(row); rule(x, ty, w); }
    if (foot) { room(); rule(x, ty, w, INK, 0.8); cells(foot, { font: "bold" }); }
    return ty;
  };
  const section = (title, x, top) => { text(title, x, top, { font: "serif", size: 16, width: 240 }); return top + 25; };
  const fits = (rows) => { if (y + 25 + rows * ROW > BOTTOM) { doc.addPage(); y = 48; } };

  const cats = report.byCategory;
  const money = [...report.byPayment.map((p) => [METHOD_LABEL[p._id] || p._id, signedGbp(p.taken)])];
  const kinds = report.byPaymentKind.map((k) => [KIND_LABEL[k._id] || k._id, signedGbp(k.taken)]);
  fits(Math.max(cats.length + 4, money.length + kinds.length + 4));
  const lw = W * 0.55, rx = X + lw + 22, rw = W - lw - 22;
  const top = section("By service type", X, y);
  section("Money taken", rx, y);
  let ly = table(
    X, top, lw, [["Category", 0.5, "left"], ["Items", 0.18, "right"], ["Before discount", 0.32, "right"]],
    cats.length ? cats.map((c) => [c._id, c.items, gbp(c.gross)]) : [["No sales", "", ""]],
    ["Total", cats.reduce((n, c) => n + c.items, 0), gbp(s.gross)]
  );
  for (const [l, v, font] of [["Discounts given", signedGbp(-s.discounts), "body"], ["Total sales", gbp(s.sales), "bold"]]) {
    text(l, X + 7, ly + (ROW - 8.5) / 2, { font, size: 8.5, width: lw / 2 });
    text(v, X + 7, ly + (ROW - 8.5) / 2, { font, size: 8.5, width: lw - 14, align: "right" });
    ly += ROW;
  }
  let ry = table(rx, top, rw, [["Method", 0.6, "left"], ["Amount", 0.4, "right"]], money.length ? money : [["Nothing taken", ""]], ["Total taken", signedGbp(s.taken)]);
  for (const [l, v] of [...kinds, ["Still owed on these orders", gbp(report.owed)]]) {
    text(l, rx + 7, ry + 4, { size: 8, color: MUTED, width: rw * 0.65 });
    text(v, rx + 7, ry + 4, { size: 8, color: MUTED, width: rw - 14, align: "right" });
    ry += 14;
  }
  y = Math.max(ly, ry) + 16;

  if (s.orders) {
    fits(days.length + 2);
    table(
      X, section("Day by day", X, y), W, [["Day", 0.4, "left"], ["Orders", 0.15, "right"], ["Average order", 0.2, "right"], ["Sales", 0.25, "right"]],
      days.map((d) => [fmtDate(d.date, { weekday: "long", day: "numeric", month: "long" }), d.orders || "–", d.orders ? gbp(averageOrder(d)) : "–", d.sales ? gbp(d.sales) : "–"]),
      ["Total", s.orders, gbp(averageOrder(s)), gbp(s.sales)]
    );
  }

  // --- footer on every page
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    rule(X, 797, W, CHAMPAGNE, 0.8);
    text("Prices include VAT. Sales exclude cancelled and refunded orders. Money taken is counted on the day it was received.", X, 804, { size: 6.5, color: MUTED, width: W - 140 });
    text(`Created ${fmtDateTime(now)}  ·  Page ${i + 1} of ${count}`, X + W - 135, 804, { size: 6.5, color: MUTED, width: 135, align: "right" });
  }
  doc.end();
  return done;
}
