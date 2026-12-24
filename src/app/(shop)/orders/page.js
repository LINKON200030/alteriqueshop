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

const COLUMNS = [
  ["received", "Received", "Booked in, not started"],
  ["in_progress", "In progress", "In the workroom"],
  ["ready", "Ready to collect", "Tell the customer"],
  ["collected", "Collected", "Latest handed back"],
];
const COLLECTED_SHOWN = 30;
const short = (o) => o.items.map((i) => (i.qty > 1 ? `${i.qty}× ${i.name}` : i.name)).join(", ");
// Soonest due first; orders with no date after those with one; then oldest first.
const byDue = (a, b) => (a.readyBy ? new Date(a.readyBy) : Infinity) - (b.readyBy ? new Date(b.readyBy) : Infinity) || new Date(a.createdAt) - new Date(b.createdAt);

// One small box per order on the job board.
function JobCard({ o, late, busy, onNext, onMore, waLink }) {
  const pay = paymentStatusOf(o);
  const showPay = !(o.status === "cancelled" && pay !== "refunded");
  return (
    <article className={"job" + (late ? " late" : "")} aria-label={`${o.orderNo} ${o.customerName}`}>
      <div className="job-top">
        <b className="job-no">{o.orderNo}</b>
        <span className="job-tags">
          {late ? <span className="chip late">Overdue</span> : o.readyBy && o.status !== "collected" ? <span className="small">Due {fmtDate(o.readyBy, { day: "numeric", month: "short" })}</span> : null}
          {showPay && <span className={"chip " + PAY_CHIP[pay]}>{pay === "due" ? `Owes ${gbp(o.total - (o.paid || 0))}` : PAYMENT_LABEL[pay]}</span>}
        </span>
      </div>
      <div className="job-name">{o.customerName}</div>
      <div className="job-work" title={short(o)}>{gbp(o.total)} · {short(o)}</div>
      <div className="job-actions">
        {NEXT[o.status] && (
          <button type="button" className={"btn sm job-next" + (o.status === "ready" ? " dark" : "")} disabled={busy} onClick={() => onNext(o)}>
            {busy ? "Saving…" : NEXT[o.status][1]}
          </button>
        )}
        {waLink && <a className="btn sm" href={waLink}>WhatsApp</a>}
        <button type="button" className="btn sm job-more" aria-label={`More for ${o.orderNo}`} onClick={() => onMore(o)}>More</button>
      </div>
    </article>
  );
}

// Everything else about one order, opened from the card's "More".
function JobDialog({ o, late, onClose, onPrint, onSend, onRefund, onNext, waLink }) {
  const [cls, label] = late ? ["late", "Overdue"] : CHIP[o.status];
  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="job-title">
        <div className="between">
          <h2 id="job-title" className="title">{o.orderNo}</h2>
          <span className={"chip " + cls}>{label}</span>
        </div>
        <div>
          <Link className="rowlink" href={`/customers/${o.customer}`} style={{ fontWeight: 600 }}>{o.customerName}</Link>
          <div className="small">{o.customerNo} · {displayPhone(o.customerPhone) || "no phone"}</div>
        </div>
        <table style={{ fontSize: 14 }}>
          <tbody>
            {o.items.map((i, n) => (
              <tr key={n}><td style={{ padding: "6px 0" }}>{i.qty}× {i.name}{i.note ? <div className="sub">{i.note}</div> : null}</td><td className="num" style={{ padding: "6px 0" }}>{gbp(i.unitPrice * i.qty)}</td></tr>
            ))}
          </tbody>
        </table>
        {o.garmentNotes && <div className="note">{o.garmentNotes}</div>}
        <div className="small">
          Total {gbp(o.total)} · {paymentSummary(o, gbp)}{o.readyBy ? ` · ready by ${fmtDate(o.readyBy, { weekday: "short", day: "numeric", month: "short" })}` : ""}
          {o.refundReason ? ` · ${o.refundReason}` : ""}
        </div>
        <div className="row">
          {NEXT[o.status] && <button type="button" className="btn dark" onClick={() => { onClose(); onNext(o); }}>{NEXT[o.status][1]}</button>}
          {waLink && <a className="btn" href={waLink}>WhatsApp: ready</a>}
          <button type="button" className="btn" onClick={() => { onClose(); onPrint(o); }}>Print receipt</button>
          <button type="button" className="btn" onClick={() => { onClose(); onSend(o); }}>Send receipt</button>
          {o.status !== "cancelled" && paymentStatusOf(o) !== "refunded" && (
            <button type="button" className="btn" onClick={() => { onClose(); onRefund(o); }}>{o.paid > 0 ? "Refund" : "Cancel order"}</button>
          )}
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

const PAGE = 100;
const REFRESH_MS = 30_000;

export default function Orders() {
  const [view, setView] = useState("board"); // board | list
  const [board, setBoard] = useState(null); // { open: [...], collected: [...], counts }
  const [more, setMore] = useState(null); // order opened from a card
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
    const qs = `q=${encodeURIComponent(q)}`;
    if (view === "board") {
      // Every open job, plus the latest collected ones.
      const [open, done] = await Promise.all([
        api(`/api/orders?status=open&${qs}&limit=500`),
        api(`/api/orders?status=collected&${qs}&limit=${COLLECTED_SHOWN}`),
      ]);
      if (mine !== seq.current) return;
      if (open.ok && done.ok) setBoard({ open: open.data.orders, openTotal: open.data.total, collected: done.data.orders, collectedTotal: done.data.total, counts: open.data.counts });
      else if (!quiet) toast(open.error || done.error);
      return;
    }
    const res = await api(`/api/orders?status=${filter}&${qs}&limit=${limit}`);
    if (mine !== seq.current) return; // a newer search already answered
    if (res.ok) setData(res.data);
    else if (!quiet) toast(res.error);
  }, [view, filter, q, limit]);

  useEffect(() => {
    const saved = typeof localStorage !== "undefined" && localStorage.getItem("orders-view");
    if (saved === "list") setView("list");
  }, []);
  function chooseView(v) {
    setView(v);
    try { localStorage.setItem("orders-view", v); } catch {}
  }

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

  const readyText = (o) => `Hi ${o.customerName.split(" ")[0]}, your order ${o.orderNo} at Alterique is ready to collect (customer no. ${o.customerNo}). Please bring your receipt. Thank you!`;
  const late = (o) => o.readyBy && new Date(o.readyBy) < new Date() && ["received", "in_progress"].includes(o.status);
  const c = (view === "board" ? board?.counts : data.counts) || {};
  const waFor = (o) => (o.status === "ready" && o.customerPhone ? whatsappLink(o.customerPhone, readyText(o)) : null);

  return (
    <>
      <header className="head">
        <div><div className="eyebrow">Workroom</div><h1>Orders &amp; job status</h1></div>
        <div className="row">
          <label htmlFor="q" className="sr-only">Search orders</label>
          <input id="q" className="input" type="search" placeholder="Search ticket, name or phone…" style={{ width: 280 }} value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
          <div className="seg" aria-label="How to show orders">
            <button type="button" aria-pressed={view === "board"} onClick={() => chooseView("board")}>Job board</button>
            <button type="button" aria-pressed={view === "list"} onClick={() => chooseView("list")}>List</button>
          </div>
          <Link href="/" className="btn dark">+ New order</Link>
        </div>
      </header>

      {view === "board" && (
        <>
          <div className="row board-sum" aria-label="Today">
            <span className="chip">Received today · {c.receivedToday ?? "–"}</span>
            <span className={"chip " + (c.overdue ? "late" : "")}>Overdue · {c.overdue ?? "–"}</span>
            <span className={"chip " + (c.due ? "fit" : "")}>Payment due · {c.due ?? "–"}</span>
            <span className="small">Soonest due at the top of each column. Tap the button on a card to move it on.</span>
          </div>
          {!board ? <div className="small">Loading…</div> : (
            <div className="board">
              {COLUMNS.map(([status, title, hint]) => {
                const jobs = status === "collected" ? board.collected : board.open.filter((o) => o.status === status).sort(byDue);
                const total = status === "collected" ? board.collectedTotal : jobs.length;
                return (
                  <section key={status} className={"board-col col-" + status} aria-labelledby={`col-${status}`}>
                    <header className="board-head">
                      <h2 id={`col-${status}`}>{title} <span className="board-count">{total}</span></h2>
                      <div className="small">{status === "collected" && total > jobs.length ? `Latest ${jobs.length} · use List for older` : hint}</div>
                    </header>
                    <div className="board-cards">
                      {!jobs.length && <div className="board-empty">Nothing here</div>}
                      {jobs.map((o) => (
                        <JobCard key={o._id} o={o} late={late(o)} busy={busy === o._id} onNext={advance} onMore={setMore} waLink={waFor(o)} />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
          {board && board.openTotal > board.open.length && <div className="small">Showing the first {board.open.length} of {board.openTotal} open orders. Search to find the rest.</div>}
        </>
      )}

      {view === "list" && (<>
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
      </>)}

      {more && (
        <JobDialog
          o={more}
          late={late(more)}
          waLink={waFor(more)}
          onClose={() => setMore(null)}
          onPrint={setPrinting}
          onSend={setSending}
          onRefund={setRefunding}
          onNext={advance}
        />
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
