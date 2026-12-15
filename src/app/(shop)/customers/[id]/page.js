"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import CustomerForm from "@/components/CustomerForm";
import { toast } from "@/components/Toaster";
import { gbp } from "@/lib/money";
import { displayPhone, whatsappLink } from "@/lib/phone";
import { fmtDate, fmtDateTime } from "@/lib/dates";

const STATUS = { received: "Received", in_progress: "In progress", ready: "Ready", collected: "Collected", cancelled: "Cancelled" };
const CONTACT = { whatsapp: "WhatsApp", sms: "Text message", phone: "Phone call", email: "Email" };

export default function CustomerDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/customers/${id}`);
    setData(res.ok ? await res.json() : { error: true });
  }, [id]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <div className="small">Loading…</div>;
  if (data.error) return <div className="error">Customer not found.</div>;
  const { customer: c, orders, stats } = data;

  return (
    <>
      <header className="head">
        <div>
          <div className="eyebrow"><Link href="/customers">Customers</Link> · {c.customerNo}</div>
          <h1>{c.name}</h1>
        </div>
        <div className="row">
          {c.phone && <a className="btn" href={whatsappLink(c.phone, `Hi ${c.name.split(" ")[0]}, `)} target="_blank" rel="noopener">WhatsApp</a>}
          <button type="button" className="btn" onClick={() => setEditing(true)}>Edit details</button>
          <Link className="btn dark" href="/">New order</Link>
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
          <h2>Order history</h2>
          {!orders.length && <div className="empty">No orders yet.</div>}
          {orders.map((o) => (
            <div key={o._id} className="card white" style={{ gap: 8 }}>
              <div className="between">
                <b>{o.orderNo} <span className="sub" style={{ fontWeight: 400 }}>· {fmtDateTime(o.createdAt)}</span></b>
                <span className="chip">{STATUS[o.status]}</span>
              </div>
              <table style={{ fontSize: 13 }}>
                <tbody>
                  {o.items.map((i) => (
                    <tr key={i.tagNo}><td style={{ padding: "6px 0" }}>{i.qty}× {i.name}{i.note ? <span className="sub"> · {i.note}</span> : null}</td><td className="num" style={{ padding: "6px 0" }}>{gbp(i.unitPrice * i.qty)}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="between" style={{ fontSize: 14 }}>
                <span className="small">{o.discountAmount ? `Discount −${gbp(o.discountAmount)} · ` : ""}{o.paid < o.total ? `${gbp(o.total - o.paid)} to pay` : "Paid"}</span>
                <b>{gbp(o.total)}</b>
              </div>
              <div className="row"><Link className="btn sm" href={`/print/${o.orderNo}?copies=customer`} target="_blank">Reprint receipt</Link></div>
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
          <div className="small">Customer since {fmtDate(c.createdAt, { month: "short", year: "numeric" })}</div>
        </aside>
      </div>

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
