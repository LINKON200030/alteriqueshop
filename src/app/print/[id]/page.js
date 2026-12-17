"use client";
import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { gbp } from "@/lib/money";
import { displayPhone } from "@/lib/phone";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { paymentStatusOf, PAYMENT_LABEL } from "@/lib/paymentStatus";

const PAY = { card: "Card", cash: "Cash", on_collection: "Pay on collection" };

// Shop details come from Settings (/settings), so the owner can change the
// address or VAT number without a code change.
function Header({ shop }) {
  const contact = [shop?.phone, shop?.website].filter(Boolean).join(" · ");
  return (
    <div style={{ textAlign: "center" }}>
      <div className="serif" style={{ fontSize: 28, lineHeight: 1 }}>{shop?.shopName || "alterique"}</div>
      <div style={{ fontSize: 10, letterSpacing: ".14em", textTransform: "uppercase", marginTop: 4 }}>
        Alterations · Tailoring · Garment care
      </div>
      <div style={{ fontSize: 11, marginTop: 4 }}>
        {(shop?.addressLines || []).map((l, i) => <span key={i}>{l}<br /></span>)}
        {contact}
        {shop?.vatNumber ? <><br />VAT {shop.vatNumber}</> : null}
      </div>
    </div>
  );
}

function Slip({ o, c, copy, shop: shopInfo }) {
  const shop = copy === "shop";
  const balance = o.total - o.paid;
  return (
    <div className="slip">
      <div className="copy">{shop ? "Shop copy" : "Customer copy"}</div>
      {!shop && <Header shop={shopInfo} />}
      <hr />
      <div className="r"><span>Order</span><span className="big">{o.orderNo}</span></div>
      <div className="r"><span>Date</span><span>{fmtDateTime(o.createdAt)}</span></div>
      <div className="r"><span>Customer</span><span>{o.customerName}</span></div>
      <div className="r"><span>Customer no.</span><b>{o.customerNo}</b></div>
      {shop && c?.phone && <div className="r"><span>Phone</span><span>{displayPhone(c.phone)}</span></div>}
      {shop && c?.address && <div className="r"><span>Address</span><span style={{ textAlign: "right" }}>{c.address}</span></div>}
      {o.readyBy && <div className="r"><span>Ready by</span><b>{fmtDate(o.readyBy, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</b></div>}
      <hr />
      {o.items.map((i) => (
        <div key={i.tagNo} className="r">
          <span>{i.qty}× {i.name}<br /><span style={{ fontSize: 10 }}>{(i.tagNos?.length || 1) > 1 ? "Tags" : "Tag"} {(i.tagNos?.length ? i.tagNos : [i.tagNo]).join(", ")}{i.note ? ` · ${i.note}` : ""}</span></span>
          <span>{gbp(i.unitPrice * i.qty)}</span>
        </div>
      ))}
      <hr />
      {o.discountAmount > 0 && <div className="r"><span>Subtotal</span><span>{gbp(o.subtotal)}</span></div>}
      {o.discountAmount > 0 && <div className="r"><span>Discount{o.discount?.reason ? ` (${o.discount.reason})` : ""}</span><span>−{gbp(o.discountAmount)}</span></div>}
      <div className="r"><span>VAT included (20%)</span><span>{gbp(o.vatIncluded)}</span></div>
      <div className="r big"><span>Total</span><span>{gbp(o.total)}</span></div>
      <div className="r"><span>Paid · {PAY[o.paymentMethod]}</span><span>{gbp(o.paid)}</span></div>
      {paymentStatusOf(o) === "refunded" ? (
        <div className="r"><b>Refunded</b><b>{gbp(o.refundedAmount || 0)}</b></div>
      ) : (
        <div className="r"><b>Balance due</b><b>{gbp(balance)}</b></div>
      )}
      <div className="r"><b>Payment</b><b>{PAYMENT_LABEL[paymentStatusOf(o)].toUpperCase()}</b></div>
      {shop && o.garmentNotes && (<><hr /><div><b>Garment notes</b><br />{o.garmentNotes}</div></>)}
      {shop && c?.notes && <div><b>Customer notes</b><br />{c.notes}</div>}
      {!shop && (
        <>
          <hr />
          <div style={{ textAlign: "center", fontSize: 11 }}>
            {shopInfo?.collectionNotice && <>{shopInfo.collectionNotice}<br /></>}
            {shopInfo?.receiptFooter || "Please bring this receipt to collect."}
          </div>
        </>
      )}
    </div>
  );
}

function Tag({ o, item, tagNo, n, of }) {
  return (
    <div className="slip" style={{ gap: 4 }}>
      <div className="r"><span className="big">{tagNo}</span><span>{n}/{of}</span></div>
      <div style={{ fontWeight: 700 }}>{item.name}</div>
      {item.note && <div>{item.note}</div>}
      <div>{o.customerName} · {o.customerNo}</div>
      {o.readyBy && <div>Ready {fmtDate(o.readyBy)}</div>}
    </div>
  );
}

function PrintView() {
  const { id } = useParams();
  const sp = useSearchParams();
  const copies = (sp.get("copies") || "customer,shop,tags").split(",");
  const [data, setData] = useState(null);
  const [shop, setShop] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/orders/${id}`)
      .then(async (r) => (r.ok ? r.json() : Promise.reject((await r.json()).error)))
      .then(setData)
      .catch((e) => setError(String(e || "Could not load order")));
    // Shop details are best-effort: a slip must still print if settings fail.
    fetch("/api/settings").then((r) => (r.ok ? r.json() : null)).then(setShop).catch(() => setShop(null));
  }, [id]);

  // Printing normally goes through the shop's print agent (see OPERATIONS.md),
  // so this page no longer opens a dialog by itself. It is kept as a preview and
  // as a fallback for when the agent is down — add ?autoprint=1 to force it.
  const autoprint = sp.get("autoprint") === "1";

  // Wait for the shop details too, or the first slip prints without a letterhead.
  useEffect(() => {
    if (!autoprint) return;
    if (data && shop !== null) setTimeout(() => window.print(), 400);
  }, [data, shop, autoprint]);

  if (error) return <div className="print-wrap"><div className="error">{error}</div></div>;
  if (!data) return <div className="print-wrap"><div className="small">Loading…</div></div>;
  const { order: o, customer: c } = data;

  // One tag per garment (qty 3 = 3 tags, each with its own number)
  const tags = o.items.flatMap((item) => (item.tagNos?.length ? item.tagNos : [item.tagNo]).map((tagNo) => ({ item, tagNo })));

  return (
    <div className="print-wrap">
      <div className="row no-print">
        <button type="button" className="btn" onClick={() => window.close()}>Close</button>
        <button type="button" className="btn dark" onClick={() => window.print()}>Print via browser</button>
        <span className="small">Preview at 80mm. Normal printing goes straight to the thermal printer — use this only if the print agent is down.</span>
      </div>
      {copies.includes("customer") && <Slip o={o} c={c} copy="customer" shop={shop} />}
      {copies.includes("shop") && <Slip o={o} c={c} copy="shop" shop={shop} />}
      {copies.includes("tags") && tags.map(({ item, tagNo }, i) => <Tag key={tagNo} o={o} item={item} tagNo={tagNo} n={i + 1} of={tags.length} />)}
    </div>
  );
}

// useSearchParams needs a Suspense boundary in Next.js 15
export default function PrintPage() {
  return (
    <Suspense fallback={<div className="print-wrap"><div className="small">Loading…</div></div>}>
      <PrintView />
    </Suspense>
  );
}
