// The receipt as plain text (WhatsApp / text message) and as HTML (email).
// Safe to import in the browser. The thermal printer layout lives in escpos.js.

import { gbp } from "@/lib/money";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { paymentStatusOf, paymentSummary, PAYMENT_LABEL } from "@/lib/paymentStatus";

export function receiptText(o, shop) {
  const name = shop?.shopName || "Alterique";
  const lines = [
    `${name} — receipt ${o.orderNo}`,
    fmtDateTime(o.createdAt),
    `Customer: ${o.customerName} (${o.customerNo})`,
    "",
    ...o.items.map((i) => `${i.qty} x ${i.name} — ${gbp(i.unitPrice * i.qty)}`),
    "",
  ];
  if (o.discountAmount > 0) lines.push(`Discount: -${gbp(o.discountAmount)}`);
  lines.push(`Total: ${gbp(o.total)} (incl. VAT ${gbp(o.vatIncluded)})`);
  lines.push(`Payment: ${PAYMENT_LABEL[paymentStatusOf(o)]} — ${paymentSummary(o, gbp)}`);
  if (o.readyBy) lines.push(`Ready: ${fmtDate(o.readyBy, { weekday: "long", day: "numeric", month: "long" })}`);
  lines.push("", "Please bring this receipt (or your order number) to collect.");
  if (shop?.phone) lines.push(`${name}: ${shop.phone}`);
  return lines.join("\n");
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function receiptHtml(o, shop) {
  const name = esc(shop?.shopName || "Alterique");
  const row = (l, r, bold) =>
    `<tr><td style="padding:4px 0;${bold ? "font-weight:700;" : ""}">${l}</td><td style="padding:4px 0;text-align:right;${bold ? "font-weight:700;" : ""}">${r}</td></tr>`;
  const status = paymentStatusOf(o);
  const colour = { due: "#9a5b00", paid: "#2f6b3b", refunded: "#8a1f1f" }[status];
  return `<!doctype html><html><body style="margin:0;background:#EAE7DC;font-family:Arial,Helvetica,sans-serif;color:#111">
<div style="max-width:480px;margin:24px auto;background:#fff;padding:28px;border-radius:6px">
  <div style="text-align:center;font-family:Georgia,serif;font-size:28px">${name}</div>
  <div style="text-align:center;font-size:12px;color:#555;margin-top:4px">${(shop?.addressLines || []).map(esc).join(" · ")}</div>
  <hr style="border:0;border-top:1px solid #ddd;margin:18px 0">
  <table style="width:100%;font-size:14px;border-collapse:collapse">
    ${row("Order", `<b>${esc(o.orderNo)}</b>`)}
    ${row("Date", esc(fmtDateTime(o.createdAt)))}
    ${row("Customer", `${esc(o.customerName)} (${esc(o.customerNo)})`)}
    ${o.readyBy ? row("Ready", esc(fmtDate(o.readyBy, { weekday: "short", day: "numeric", month: "short" })), true) : ""}
  </table>
  <hr style="border:0;border-top:1px solid #ddd;margin:14px 0">
  <table style="width:100%;font-size:14px;border-collapse:collapse">
    ${o.items.map((i) => row(`${i.qty} × ${esc(i.name)}${i.note ? `<br><span style="color:#777;font-size:12px">${esc(i.note)}</span>` : ""}`, gbp(i.unitPrice * i.qty))).join("")}
  </table>
  <hr style="border:0;border-top:1px solid #ddd;margin:14px 0">
  <table style="width:100%;font-size:14px;border-collapse:collapse">
    ${o.discountAmount > 0 ? row("Subtotal", gbp(o.subtotal)) + row(`Discount${o.discount?.reason ? ` (${esc(o.discount.reason)})` : ""}`, `-${gbp(o.discountAmount)}`) : ""}
    ${row("VAT included (20%)", gbp(o.vatIncluded))}
    ${row("Total", gbp(o.total), true)}
    ${row("Payment", `<span style="color:${colour};font-weight:700">${PAYMENT_LABEL[status]}</span>`)}
    <tr><td colspan="2" style="padding:4px 0;font-size:13px;color:#555;text-align:right">${esc(paymentSummary(o, gbp))}</td></tr>
  </table>
  <p style="font-size:12px;color:#555;text-align:center;margin-top:22px">${esc(shop?.collectionNotice || "")}<br>${esc(shop?.receiptFooter || "Please bring this receipt to collect.")}</p>
  ${shop?.phone || shop?.website ? `<p style="font-size:12px;color:#555;text-align:center">${esc([shop?.phone, shop?.website].filter(Boolean).join(" · "))}</p>` : ""}
</div></body></html>`;
}
