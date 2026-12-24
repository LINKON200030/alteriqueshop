"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "@/components/Toaster";
import { api } from "@/lib/http";
import { gbp } from "@/lib/money";
import { displayPhone, whatsappLink } from "@/lib/phone";
import { fmtDate } from "@/lib/dates";
import { paymentStatusOf, paymentSummary, PAYMENT_LABEL } from "@/lib/paymentStatus";
import SendReceipt from "@/components/SendReceipt";
import ReceiptPrint from "@/components/ReceiptPrint";

const FILTERS = [["open", "All open"], ["received", "Received"], ["in_progress", "In progress"], ["ready", "Ready to collect"], ["overdue", "Overdue"], ["collected", "Collected"], ["due", "Payment due"], ["refunded", "Refunded"], ["cancelled", "Cancelled"]];
const PAY_CHIP = { due: "fit", paid: "ready", refunded: "late" };
const CHIP = { received: ["", "Received"], in_progress: ["prog", "In progress"], ready: ["ready", "Ready to collect"], collected: ["done", "Collected"], cancelled: ["done", "Cancelled"] };
const NEXT = { received: ["in_progress", "Start work"], in_progress: ["ready", "Mark ready"], ready: ["collected", "Collected"] };

// Gives back everything paid and cancels the order (or keeps it collected).
function RefundDialog({ order: o, onDone, onClose }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const paid = o.paid || 0;
  async function go(method) {
    if (busy) return;
    if (reason.trim().length < 3) return toast("Give a reason first");
    setBusy(true);
    const res = await api(`/api/orders/${o._id}/refund`, { method: "POST", body: { reason, method } });
    setBusy(false);
    if (!res.ok) return toast(res.error);
    toast(paid > 0 ? `${o.orderNo}: refunded ${gbp(res.data.refundTaken)} (${method})` : `${o.orderNo}: cancelled`);
    onDone();
  }
  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="rf-title">
        <h2 id="rf-title" className="title">{paid > 0 ? "Refund" : "Cancel"} {o.orderNo}</h2>
        <div className="small">{o.customerName} · total {gbp(o.total)} · {paymentSummary(o, gbp)}</div>
        {paid > 0 && <div className="serif" style={{ fontSize: 40, lineHeight: 1 }}>{gbp(paid)} back to the customer</div>}
        <div className="small">{o.status === "collected" ? "The order stays marked as collected." : "The order will be cancelled."} {paid > 0 ? "The refund comes off today's cash-up." : "No money was taken, so nothing is given back."}</div>
        <div className="field">
          <label className="lbl" htmlFor="rf-reason">Reason *</label>
          <input id="rf-reason" className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. customer changed their mind" />
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Back</button>
          {paid > 0 ? (
            <>
              <button type="button" className="btn dark" disabled={busy} onClick={() => go("cash")}>Refund cash</button>
              <button type="button" className="btn dark" disabled={busy} onClick={() => go("card")}>Refund card</button>
            </>
          ) : (
            <button type="button" className="btn dark" disabled={busy} onClick={() => go(null)}>Cancel order</button>
          )}
        </div>
      </div>
    </div>
  );
}

// Loads the customer's current email/phone, then offers email / WhatsApp / text.
function SendDialog({ order, onClose }) {
  const [customer, setCustomer] = useState(undefined);
  useEffect(() => { api(`/api/orders/${order._id}`).then((r) => setCustomer(r.ok ? r.data.customer : null)); }, [order._id]);
  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="sd-title">
        <h2 id="sd-title" className="title">Receipt {order.orderNo}</h2>
        {customer === undefined ? <div className="small">Loading…</div> : <SendReceipt order={order} customer={customer} />}
        <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn dark" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}

const PAGE = 100;
const REFRESH_MS = 30_000;

export default function Orders() {
  const [filter, setFilter] = useState("open");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState({ orders: [], counts: {}, total: 0 });
  const [busy, setBusy] = useState(null); // id of the order being updated
  const [collecting, setCollecting] = useState(null); // order whose balance is being taken
  const [refunding, setRefunding] = useState(null);
  const [sending, setSending] = useState(null);
  const [printing, setPrinting] = useState(null); // order being reprinted on paper
  const seq = useRef(0);

  // `quiet` is the background refresh: it must not spam toasts while offline.
  const load = useCallback(async (quiet = false) => {
    const mine = ++seq.current;
    const res = await api(`/api/orders?status=${filter}&q=${encodeURIComponent(q)}&limit=${limit}`);
    if (mine !== seq.current) return; // a newer search already answered
    if (res.ok) setData(res.data);
    else if (!quiet) toast(res.error);
  }, [filter, q, limit]);

  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  // Several tills share this list: refresh it while it is on screen, and as soon
  // as staff come back to the tab, so nobody works from a stale status.
  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && load(true);
    const t = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [load]);

  async function update(o, body, label) {
    if (busy) return; // one change at a time — no double-click double payments
    setBusy(o._id);
    const res = await api(`/api/orders/${o._id}`, { method: "PATCH", body });
    setBusy(null);
    if (!res.ok) return toast(res.error || "Could not update");
    const took = res.data.balanceTaken ? ` · ${gbp(res.data.balanceTaken)} taken` : "";
    toast(`${o.orderNo}: ${label}${took}`);
    load();
  }

  function advance(o) {
    const [status, label] = NEXT[o.status];
    // A balance is due: ask how it was paid, so the cash-up splits correctly.
    if (status === "collected" && o.paid < o.total) return setCollecting(o);
    update(o, { status }, label);
  }

  function collect(method) {
    const o = collecting;
    setCollecting(null);
    update(o, { status: "collected", payBalance: true, method }, "Collected");
  }

  const readyText = (o) => `Hi ${o.customerName.split(" ")[0]}, your order ${o.orderNo} at Alterique is ready to collect. Please bring your receipt. Thank you!`;
  const late = (o) => o.readyBy && new Date(o.readyBy) < new Date() && ["received", "in_progress"].includes(o.status);
  const c = data.counts;

  return (
    <>
      <header className="head">
        <div><div className="eyebrow">Workroom</div><h1>Orders &amp; job status</h1></div>
        <div className="row">
          <label htmlFor="q" className="sr-only">Search orders</label>
          <input id="q" className="input" type="search" placeholder="Search ticket, name or phone…" style={{ width: 280 }} value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
          <Link href="/" className="btn dark">+ New order</Link>
        </div>
      </header>

      <div className="kpis kpis-5">
        <div className="kpi"><div className="k">Received today</div><div className="v">{c.receivedToday ?? "–"}</div></div>
        <div className="kpi"><div className="k">In the workroom</div><div className="v">{c.inProgress ?? "–"}</div></div>
        <div className="kpi"><div className="k">Ready to collect</div><div className="v">{c.ready ?? "–"}</div></div>
        <div className={"kpi" + (c.overdue ? " alert" : "")}><div className="k">Overdue</div><div className="v">{c.overdue ?? "–"}</div></div>
        <div className="kpi"><div className="k">Payment due</div><div className="v">{c.due ?? "–"}</div></div>
      </div>

      <div className="row" aria-label="Filter by status">
        {FILTERS.map(([v, l]) => (
          <button key={v} type="button" className="pill" aria-pressed={filter === v} onClick={() => { setFilter(v); setLimit(PAGE); }}>{l}</button>
        ))}
      </div>

      <div className="table-wrap">
        <table style={{ minWidth: 1020 }}>
          <thead><tr>
            <th scope="col" style={{ width: "10%" }}>Ticket</th>
            <th scope="col" style={{ width: "17%" }}>Customer</th>
            <th scope="col" style={{ width: "22%" }}>Work</th>
            <th scope="col" style={{ width: "10%" }}>Ready by</th>
            <th scope="col" style={{ width: "11%" }}>Status</th>
            <th scope="col" style={{ width: "10%" }}>Payment</th>
            <th scope="col" className="num" style={{ width: "20%" }}>Action</th>
          </tr></thead>
          <tbody>
            {!data.orders.length && <tr><td colSpan={7} className="empty">No orders here.</td></tr>}
            {data.orders.map((o) => {
              const [cls, label] = late(o) ? ["late", "Overdue"] : CHIP[o.status];
              return (
                <tr key={o._id}>
                  <th scope="row"><button type="button" className="rowlink" title="Print this receipt" onClick={() => setPrinting(o)}>{o.orderNo}</button></th>
                  <td><Link className="rowlink" href={`/customers/${o.customer}`}>{o.customerName}</Link><div className="sub">{o.customerNo} · {displayPhone(o.customerPhone)}</div></td>
                  <td>{o.items.map((i) => (i.qty > 1 ? `${i.name} ×${i.qty}` : i.name)).join(", ")}<div className="sub">{gbp(o.total)} · {paymentSummary(o, gbp)}</div></td>
                  <td>{fmtDate(o.readyBy) || "—"}</td>
                  <td><span className={"chip " + cls}>{label}</span></td>
                  <td>{o.status === "cancelled" && paymentStatusOf(o) !== "refunded" ? <span className="sub">—</span> : <span className={"chip " + PAY_CHIP[paymentStatusOf(o)]}>{PAYMENT_LABEL[paymentStatusOf(o)]}</span>}</td>
                  <td className="num">
                    <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
                      {o.status === "ready" && o.customerPhone && (
                        <a className="btn sm" href={whatsappLink(o.customerPhone, readyText(o))}>WhatsApp</a>
                      )}
                      {NEXT[o.status] && <button type="button" className={"btn sm" + (o.status === "ready" ? " dark" : "")} disabled={busy === o._id} onClick={() => advance(o)}>{busy === o._id ? "Saving…" : NEXT[o.status][1]}</button>}
                    </div>
                    <div className="row" style={{ justifyContent: "flex-end", gap: 6, marginTop: 6 }}>
                      <button type="button" className="btn sm" onClick={() => setPrinting(o)}>Print</button>
                      <button type="button" className="btn sm" onClick={() => setSending(o)}>Send receipt</button>
                      {o.status !== "cancelled" && paymentStatusOf(o) !== "refunded" && (
                        <button type="button" className="btn sm" onClick={() => setRefunding(o)}>{o.paid > 0 ? "Refund" : "Cancel"}</button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {data.total > data.orders.length && (
        <div className="row" style={{ justifyContent: "center" }}>
          <span className="small">Showing {data.orders.length} of {data.total}</span>
          <button type="button" className="btn sm" onClick={() => setLimit((n) => Math.min(n + PAGE, 500))} disabled={limit >= 500}>
            {limit >= 500 ? "Search to narrow the list" : "Show more"}
          </button>
        </div>
      )}

      {refunding && <RefundDialog order={refunding} onClose={() => setRefunding(null)} onDone={() => { setRefunding(null); load(); }} />}
      {sending && <SendDialog order={sending} onClose={() => setSending(null)} />}
      {printing && <ReceiptPrint order={printing} onClose={() => setPrinting(null)} />}

      {collecting && (
        <div className="modal-back" onClick={(e) => e.target === e.currentTarget && setCollecting(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="col-title">
            <h2 id="col-title" className="title">Collect {collecting.orderNo}</h2>
            <div className="small">{collecting.customerName} · balance due</div>
            <div className="serif" style={{ fontSize: 40, lineHeight: 1 }}>{gbp(collecting.total - collecting.paid)}</div>
            <div className="small">How did they pay? This goes on today&apos;s cash-up.</div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setCollecting(null)}>Cancel</button>
              <button type="button" className="btn dark" onClick={() => collect("cash")}>Paid cash</button>
              <button type="button" className="btn dark" onClick={() => collect("card")}>Paid card</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
