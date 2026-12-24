// The roll printer's bytes (src/lib/escpos.js), checked against the Bixolon
// SRP-275III manual: only its commands, font B, at most 40 characters a line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, slipText } from "./helpers/escpos-check.mjs";
import { OUT } from "./helpers/stack.mjs";

const { renderJob, renderSlip, renderTag, renderDailyReport, renderTestPage, Receipt, COLS, fit, wrapText } = await import("../src/lib/escpos.js");

const shop = {
  shopName: "Alterique",
  addressLines: ["12 Lower Road, Rotherhithe, London SE16 2XB — the very long address line"],
  phone: "020 7946 0000",
  website: "alterique.co.uk",
  vatNumber: "GB 123 4567 89",
  collectionNotice: "Items not collected within 90 days may be donated to charity…",
  receiptFooter: "Thank you — please bring this receipt to collect.",
};

// The awkward order: long names, accents, a £ in a note, 7 garments on one line,
// a discount with a long reason, and a deposit.
const order = {
  orderNo: "A-10234",
  createdAt: new Date("2026-12-24T10:15:00Z"),
  customerName: "Zoë Ångström-Fitzgerald-Montgomery-Smythe",
  customerNo: "C-00042",
  readyBy: new Date("2026-12-29T16:00:00Z"),
  items: [
    { name: "Zip replacement (jacket, long name to test wrapping on the roll)", qty: 1, unitPrice: 3450, tagNo: "A-10234-1", tagNos: ["A-10234-1"], note: "Use the brass zip – customer's own, worth £40" },
    { name: "Trouser shortening", qty: 7, unitPrice: 2200, tagNo: "A-10234-2", tagNos: ["A-10234-2", "A-10234-3", "A-10234-4", "A-10234-5", "A-10234-6", "A-10234-7", "A-10234-8"] },
    { name: "Wedding dress alteration", qty: 1, unitPrice: 125000, priceType: "variable", tagNo: "A-10234-9", tagNos: ["A-10234-9"] },
  ],
  subtotal: 3450 + 15400 + 125000,
  discount: { type: "percent", value: 10, reason: "Regular customer since the shop opened in 2019" },
  discountAmount: 14385,
  total: 129465,
  vatIncluded: 21578,
  paymentMethod: "on_collection",
  paid: 5000,
  paymentStatus: "due",
  garmentNotes: "Pins in left hem. Small stain on cuff — customer aware. Bring back on Tuesday for a fitting at 10am.",
};
const customer = { phone: "447700900123", notes: "Prefers WhatsApp. Very particular about hems." };

function check(bytes, label) {
  const { slips, errors, commands } = parse(bytes);
  writeFileSync(join(OUT, `roll-${label}.txt`), slips.map((s, i) => `----- slip ${i + 1} -----\n` + slipText(s)).join("\n\n") + "\n");
  assert.deepEqual(errors, [], `${label}: ${errors.join("; ")}`);
  for (const s of slips) for (const l of s.lines) assert.ok(l.cols <= 40, `${label}: "${l.text}" is ${l.cols} wide`);
  assert.ok(!commands.includes("GS !"), "GS ! must never be sent");
  return { slips, commands };
}

test("the roll is 40 columns wide", () => {
  assert.equal(COLS, 40);
});

test("shortened text ends in '...' and still fits (the old version printed 2 too many)", () => {
  assert.equal(fit("Zip replacement (jacket, long name)", 20), "Zip replacement (...");
  assert.equal(fit("Zip replacement (jacket, long name)", 20).length, 20);
  assert.equal(fit("short", 20), "short");
  const r = new Receipt().init();
  r.pair("A very long service name that cannot possibly fit on one line of the roll", "£1,250.00");
  const { slips, errors } = parse(r.cut().build());
  assert.deepEqual(errors, []);
  assert.equal(slips[0].lines[0].cols, 40);
  assert.match(slips[0].lines[0].text, /\.\.\. £1,250\.00$/);
});

test("lines with 4 or more tag numbers wrap instead of running off the paper", () => {
  const lines = wrapText("   Tags A-10234-2, A-10234-3, A-10234-4, A-10234-5, A-10234-6", 40, "     ");
  assert.ok(lines.length >= 2);
  for (const l of lines) assert.ok(l.length <= 40, l);
});

test("customer copy then shop copy: only manual commands, font B, nothing over 40", () => {
  const { slips } = check(renderJob({ order, customer, shop, copies: ["customer", "shop"] }), "receipts");
  assert.equal(slips.length, 2, "two slips, each cut");
  assert.match(slipText(slips[0]), /CUSTOMER COPY/);
  assert.match(slipText(slips[1]), /SHOP COPY/);
  assert.match(slipText(slips[0]), /£1,294\.65/, "total with £ sign");
  assert.match(slipText(slips[0]), /BALANCE DUE ON COLLECTION\s+£1,244\.65/);
  assert.match(slipText(slips[1]), /Pins in left hem/);
  assert.match(slipText(slips[1]), /07700 900123/);
  // Every tag number is on the receipt.
  for (const t of order.items.flatMap((i) => i.tagNos)) assert.ok(slipText(slips[0]).includes(t), t);
});

test("each job starts with ESC @, code page 437 and font B; cuts with GS V 66", () => {
  const bytes = renderSlip({ order, customer, shop, copy: "customer" });
  assert.deepEqual([...bytes.subarray(0, 7)], [0x1b, 0x40, 0x1b, 0x74, 0x00, 0x1b, 0x21]);
  assert.equal(bytes[7] & 0x01, 1, "font B bit set in the first ESC !");
  assert.deepEqual([...bytes.subarray(-4)], [0x1d, 0x56, 66, 0]);
});

test("big text uses ESC ! (not GS !) and keeps font B and bold in step", () => {
  const r = new Receipt().init();
  r.bold(true).size(3).line("A-10001").size(0).line("still bold").bold(false).line("plain");
  const { slips, errors } = parse(r.build());
  assert.deepEqual(errors, []);
  const [big, bold, plain] = slips[0].lines;
  assert.ok(big.wide && big.tall && big.bold && big.fontB);
  assert.ok(!bold.wide && !bold.tall && bold.bold && bold.fontB, "size(0) must not drop bold");
  assert.ok(!plain.bold && plain.fontB);
  assert.equal(big.cols, 14, "double width counts twice");
});

test("garment tags: one per garment, all within 40 columns", () => {
  const { slips } = check(renderJob({ order, customer, shop, copies: ["tags"] }), "tags");
  assert.equal(slips.length, 9);
  assert.match(slipText(slips[0]), /A-10234-1/);
  assert.match(slipText(slips[8]), /9 of 9/);
});

test("every receipt and every tag shows the customer's own number, in bold", () => {
  const { slips } = check(renderJob({ order, customer, shop, copies: ["customer", "shop", "tags"] }), "customer-number");
  assert.equal(slips.length, 11, "customer copy, shop copy, 9 tags");
  for (const [n, slip] of slips.entries()) {
    const line = slip.lines.find((l) => l.text.includes(order.customerNo));
    assert.ok(line, `slip ${n + 1} has ${order.customerNo}`);
    assert.ok(line.bold, `slip ${n + 1}: the customer number is bold`);
  }
});

test("the printer cuts after every slip: receipts, shop copy, each tag, report and test page", () => {
  const report = { period: "daily", start: new Date("2026-12-24T00:00:00Z"), end: new Date("2026-12-25T00:00:00Z"),
    summary: { orders: 1, gross: 100, discounts: 0, sales: 100, vat: 17, taken: 100 }, byCategory: [], byPayment: [], byPaymentKind: [], owed: 0, collected: 0 };
  const jobs = {
    "customer receipt": [renderSlip({ order, customer, shop, copy: "customer" }), 1],
    "shop copy": [renderSlip({ order, customer, shop, copy: "shop" }), 1],
    "both receipts": [renderJob({ order, customer, shop, copies: ["customer", "shop"] }), 2],
    "garment tags": [renderJob({ order, customer, shop, copies: ["tags"] }), 9],
    "daily report": [renderDailyReport({ report, shop }), 1],
    "test page": [renderTestPage(shop), 1],
  };
  for (const [name, [bytes, n]] of Object.entries(jobs)) {
    const { slips } = parse(bytes);
    assert.equal(slips.length, n, `${name}: ${n} slip(s)`);
    assert.ok(slips.every((s) => !s.uncut), `${name}: every slip ends with a cut`);
    const buf = Buffer.from(bytes);
    assert.deepEqual([...buf.subarray(-4)], [0x1d, 0x56, 66, 0], `${name}: the job ends with GS V 66 (feed to the cutter, cut)`);
  }
});

test("no barcodes or QR codes anywhere", () => {
  const all = Buffer.concat([
    renderJob({ order, customer, shop, copies: ["customer", "shop", "tags"] }),
    renderTestPage(shop),
  ]);
  for (let i = 0; i < all.length - 1; i++) {
    if (all[i] === 0x1d) assert.ok(![0x21, 0x6b, 0x28, 0x48, 0x77, 0x68].includes(all[i + 1]), `GS 0x${all[i + 1].toString(16)} at ${i}`);
  }
});

test("refunded order and a paid-in-full order print correctly", () => {
  const refunded = { ...order, paymentStatus: "refunded", refundedAmount: 5000 };
  const { slips } = check(renderSlip({ order: refunded, customer, shop, copy: "customer" }), "refunded");
  assert.match(slipText(slips[0]), /REFUNDED\s+£50\.00/);
  assert.match(slipText(slips[0]), /PAYMENT\s+REFUNDED/);
  const paid = { ...order, discountAmount: 0, discount: { type: "none" }, total: 143850, vatIncluded: 23975, paid: 143850, paymentStatus: "paid", paymentMethod: "card" };
  const r2 = check(renderSlip({ order: paid, customer, shop, copy: "customer" }), "paid");
  assert.match(slipText(r2.slips[0]), /PAYMENT\s+PAID/);
  assert.doesNotMatch(slipText(r2.slips[0]), /BALANCE DUE/);
});

test("daily report on the roll", () => {
  const report = {
    period: "daily",
    start: new Date("2026-12-24T00:00:00Z"),
    end: new Date("2026-12-25T00:00:00Z"),
    summary: { orders: 143, gross: 1234567, discounts: 23456, sales: 1211111, vat: 201852, taken: 1198765 },
    byCategory: [{ _id: "Curtains & interiors with a long category name", items: 1234, gross: 987654 }, { _id: "Alterations", items: 12, gross: 24600 }],
    byPayment: [{ _id: "card", taken: 1000000 }, { _id: "cash", taken: 210000 }, { _id: "transfer", taken: -11235 }],
    byPaymentKind: [{ _id: "full", taken: 1100000 }, { _id: "deposit", taken: 50000 }, { _id: "balance", taken: 60000 }, { _id: "refund", taken: -11235 }],
    owed: 123456,
    collected: 77,
  };
  const { slips } = check(renderDailyReport({ report, shop }), "daily-report");
  const text = slipText(slips[0]);
  assert.match(text, /TOTAL SALES\s+£12,111\.11/);
  assert.match(text, /TOTAL TAKEN\s+£11,987\.65/);
  assert.match(text, /Cash\s+£2,100\.00/, "cash on its own line");
  assert.doesNotMatch(text, /drawer/i);
  assert.match(text, /Refunds\s+-£112\.35/);
});

test("test page", () => {
  const { slips } = check(renderTestPage(shop), "test-page");
  assert.ok(slips[0].lines.some((l) => l.text === "1234567890123456789012345678901234567890"));
});
