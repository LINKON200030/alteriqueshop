"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import CustomerForm from "@/components/CustomerForm";
import { toast } from "@/components/Toaster";
import { gbp } from "@/lib/money";
import { displayPhone, whatsappLink } from "@/lib/phone";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { api } from "@/lib/http";
import { paymentStatusOf, paymentSummary, PAYMENT_LABEL } from "@/lib/paymentStatus";
import SendReceipt from "@/components/SendReceipt";
import ReceiptPrint from "@/components/ReceiptPrint";
import MeasurementsDialog, { MeasurementsView } from "@/components/Measurements";

const PAY_CHIP = { due: "fit", paid: "ready", refunded: "late" };

const STATUS = { received: "Received", in_progress: "In progress", ready: "Ready", collected: "Collected", cancelled: "Cancelled" };
const CONTACT = { whatsapp: "WhatsApp", sms: "Text message", phone: "Phone call", email: "Email" };

export default function CustomerDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(null);
  const [printing, setPrinting] = useState(null);
  const [measuring, setMeasuring] = useState(false);

  const load = useCallback(async () => {
    const res = await api(`/api/customers/${id}`);
    setData(res.ok ? res.data : { error: res.status === 404 ? "Customer not found." : res.error });
  }, [id]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <div className="small">Loading…</div>;
  if (data.error) return <div className="error">{data.error} <button type="button" className="btn sm" onClick={() => { setData(null); load(); }}>Try again</button></div>;
  const { customer: c, orders, stats } = data;

  return (
    <>
      <header className="head">
        <div>
          <div className="eyebrow"><Link className="rowlink" href="/customers">← Customers</Link> · {c.customerNo}</div>
          <h1>{c.name}</h1>
        </div>
        <div className="row">
          {c.phone && <a className="btn" href={whatsappLink(c.phone, `Hi ${c.name.split(" ")[0]}, `)}>WhatsApp</a>}
          <button type="button" className="btn" onClick={() => setEditing(true)}>Edit details</button>
          <button type="button" className="btn" onClick={() => setMeasuring(true)}>Measurements</button>
          <Link className="btn dark" href={`/?customer=${c._id}`}>New order</Link>
        </div>
      </header>

      <div className="kpis">
        <div className="kpi"><div className="k">Visits</div><div className="v">{stats.visits}</div></div>
        <div className="kpi"><div className="k">Total spent</div><div className="v">{gbp(stats.spent)}</div></div>
        <div className="kpi"><div className="k">Last visit</div><div className="v" style={{ fontSize: 28 }}>{fmtDate(stats.lastVisit, { day: "numeric", month: "short", year: "numeric" }) || "—"}</div></div>
        <div className="kpi"><div className="k">Open orders</div><div className="v">{stats.open}</div></div>
      </div>

      <div className="split">
        <section className="grow">
          <h2>Order history{data.orderCount > orders.length ? ` · latest ${orders.length} of ${data.orderCount}` : ""}</h2>
          {!orders.length && <div className="empty">No orders yet.</div>}
          {orders.map((o) => (
            <div key={o._id} className="card white" style={{ gap: 8 }}>
              <div className="between">
                <b>{o.orderNo} <span className="sub" style={{ fontWeight: 400 }}>· {fmtDateTime(o.createdAt)}</span></b>
                <span className="row" style={{ gap: 6 }}>
                  <span className="chip">{STATUS[o.status]}</span>
                  {!(o.status === "cancelled" && paymentStatusOf(o) !== "refunded") && <span className={"chip " + PAY_CHIP[paymentStatusOf(o)]}>{PAYMENT_LABEL[paymentStatusOf(o)]}</span>}
                </span>
              </div>
              <table style={{ fontSize: 13 }}>
                <tbody>
                  {o.items.map((i) => (
                    <tr key={i.tagNo}><td style={{ padding: "6px 0" }}>{i.qty}× {i.name}{i.note ? <span className="sub"> · {i.note}</span> : null}</td><td className="num" style={{ padding: "6px 0" }}>{gbp(i.unitPrice * i.qty)}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="between" style={{ fontSize: 14 }}>
                <span className="small">{o.discountAmount ? `Discount −${gbp(o.discountAmount)} · ` : ""}{paymentSummary(o, gbp)}{o.refundReason ? ` · ${o.refundReason}` : ""}</span>
                <b>{gbp(o.total)}</b>
              </div>
              <div className="row">
                <button type="button" className="btn sm" onClick={() => setPrinting(o)}>Print receipt</button>
                <button type="button" className="btn sm" onClick={() => setSending(o)}>Send receipt</button>
              </div>
            </div>
          ))}
        </section>

        <aside className="aside" aria-label="Customer details">
          <div className="grid2" style={{ fontSize: 13 }}>
            <div><div className="sub">Customer no.</div><b>{c.customerNo}</b></div>
            <div><div className="sub">Contact by</div><b>{CONTACT[c.contactBy]}</b></div>
            <div><div className="sub">Phone</div><b>{displayPhone(c.phone) || "—"}</b></div>
            <div><div className="sub">Email</div><b style={{ wordBreak: "break-all" }}>{c.email || "—"}</b></div>
          </div>
          <div style={{ fontSize: 13 }}><div className="sub">Home address</div><b>{c.address || "—"}</b></div>
          <div className="note"><strong>Comments &amp; instructions</strong><br />{c.notes || "None yet."}</div>
          <section aria-labelledby="meas-h" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="between">
              <h2 id="meas-h" style={{ fontSize: 16 }}>Measurements</h2>
              <button type="button" className="btn sm" onClick={() => setMeasuring(true)}>{c.measurements ? "Update" : "Add"}</button>
            </div>
            <MeasurementsView m={c.measurements} />
          </section>
          <div className="small">Customer since {fmtDate(c.createdAt, { month: "short", year: "numeric" })}</div>
        </aside>
      </div>

      {sending && (
        <div className="modal-back" onClick={(e) => e.target === e.currentTarget && setSending(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="cs-title">
            <h2 id="cs-title" className="title">Receipt {sending.orderNo}</h2>
            <SendReceipt order={sending} customer={c} />
            <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn dark" onClick={() => { setSending(null); load(); }}>Done</button></div>
          </div>
        </div>
      )}
      {measuring && (
        <MeasurementsDialog
          customer={c}
          onClose={() => setMeasuring(false)}
          onSaved={() => { setMeasuring(false); toast("Measurements saved"); load(); }}
        />
      )}
      {printing && <ReceiptPrint order={printing} onClose={() => setPrinting(null)} />}
      {editing && (
        <CustomerForm
          initial={c}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); toast("Customer updated"); load(); }}
        />
      )}
    </>
  );
}
