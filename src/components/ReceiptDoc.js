"use client";
import { gbp } from "@/lib/money";
import { displayPhone } from "@/lib/phone";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { paymentStatusOf, PAYMENT_LABEL } from "@/lib/paymentStatus";

const PAY = { card: "Card", cash: "Cash", on_collection: "Pay on collection" };
const tagsOf = (i) => (i.tagNos?.length ? i.tagNos : [i.tagNo].filter(Boolean));

// The receipt on A5 or A4 paper, for the laser printer — used when a customer
// has lost the roll receipt. Same figures as the roll slip (src/lib/escpos.js).
export default function ReceiptDoc({ order: o, customer: c, shop, copy = "customer", paper = "A5" }) {
  const isShop = copy === "shop";
  const pstatus = paymentStatusOf(o);
  const balance = o.total - (o.paid || 0);
  const contact = [shop?.phone, shop?.website].filter(Boolean).join(" · ");

  return (
    <article className={"doc receipt-doc " + paper.toLowerCase()}>
      <header className="doc-head">
        <div>
          <div className="doc-brand">{shop?.shopName || "Alterique"}</div>
          <div className="doc-tagline">Alterations · Tailoring · Garment care</div>
        </div>
        <div className="doc-addr">
          {(shop?.addressLines || []).map((l, i) => <div key={i}>{l}</div>)}
          {contact && <div>{contact}</div>}
          {shop?.vatNumber && <div>VAT {shop.vatNumber}</div>}
        </div>
      </header>

      <div className="doc-title">
        <div>
          <div className="doc-kicker">{isShop ? "Shop copy" : "Receipt"}</div>
          <div className="doc-no">{o.orderNo}</div>
        </div>
        <div className={"doc-stamp " + pstatus}>{PAYMENT_LABEL[pstatus]}</div>
      </div>

      <dl className="doc-facts">
        <div><dt>Date</dt><dd>{fmtDateTime(o.createdAt)}</dd></div>
        <div><dt>Customer</dt><dd>{o.customerName}</dd></div>
        <div><dt>Customer no.</dt><dd><b>{o.customerNo}</b></dd></div>
        {o.readyBy && <div><dt>Ready by</dt><dd><b>{fmtDate(o.readyBy, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</b></dd></div>}
        {isShop && c?.phone && <div><dt>Phone</dt><dd>{displayPhone(c.phone)}</dd></div>}
      </dl>

      <table className="doc-table">
        <thead><tr><th>Item</th><th>Tag numbers</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {o.items.map((i, n) => (
            <tr key={n}>
              <td>{i.name}{i.note ? <div className="doc-note">{i.note}</div> : null}</td>
              <td className="doc-tags">{tagsOf(i).join(", ")}</td>
              <td className="num">{i.qty}</td>
              <td className="num">{gbp(i.unitPrice)}</td>
              <td className="num">{gbp(i.unitPrice * i.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="doc-totals">
        {o.discountAmount > 0 && <div><span>Subtotal</span><span>{gbp(o.subtotal)}</span></div>}
        {o.discountAmount > 0 && <div><span>Discount{o.discount?.reason ? ` (${o.discount.reason})` : ""}</span><span>−{gbp(o.discountAmount)}</span></div>}
        <div><span>VAT included (20%)</span><span>{gbp(o.vatIncluded)}</span></div>
        <div className="grand"><span>Total</span><span>{gbp(o.total)}</span></div>
        <div><span>{o.paid > 0 && o.paid < o.total ? "Deposit paid" : `Paid${PAY[o.paymentMethod] && o.paymentMethod !== "on_collection" ? ` · ${PAY[o.paymentMethod]}` : ""}`}</span><span>{gbp(o.paid || 0)}</span></div>
        {pstatus === "refunded"
          ? <div className="strong"><span>Refunded</span><span>{gbp(o.refundedAmount || 0)}</span></div>
          : balance > 0 && <div className="strong"><span>Balance due on collection</span><span>{gbp(balance)}</span></div>}
      </div>

      {isShop && o.garmentNotes && <div className="doc-box"><b>Garment notes</b><br />{o.garmentNotes}</div>}

      <footer className="doc-foot">
        {shop?.collectionNotice && <div>{shop.collectionNotice}</div>}
        <div>{shop?.receiptFooter || "Please bring this receipt to collect."}</div>
        <div className="doc-printed">Copy printed {fmtDateTime(new Date())}</div>
      </footer>
    </article>
  );
}
