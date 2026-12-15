"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/components/Toaster";
import { gbp } from "@/lib/money";
import { displayPhone, whatsappLink } from "@/lib/phone";
import { fmtDate } from "@/lib/dates";

const FILTERS = [["open", "All open"], ["received", "Received"], ["in_progress", "In progress"], ["ready", "Ready to collect"], ["overdue", "Overdue"], ["collected", "Collected"]];
const CHIP = { received: ["", "Received"], in_progress: ["prog", "In progress"], ready: ["ready", "Ready to collect"], collected: ["done", "Collected"], cancelled: ["done", "Cancelled"] };
const NEXT = { received: ["in_progress", "Start work"], in_progress: ["ready", "Mark ready"], ready: ["collected", "Collected"] };

export default function Orders() {
  const [filter, setFilter] = useState("open");
  const [q, setQ] = useState("");
  const [data, setData] = useState({ orders: [], counts: {} });

  const load = useCallback(async () => {
    const res = await fetch(`/api/orders?status=${filter}&q=${encodeURIComponent(q)}`);
    if (res.ok) setData(await res.json());
  }, [filter, q]);

  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  async function advance(o) {
    const [status, label] = NEXT[o.status];
    const body = { status };
    if (status === "collected" && o.paid < o.total) {
      if (!confirm(`Balance of ${gbp(o.total - o.paid)} due. Mark as paid and collected?`)) return;
      body.payBalance = true;
    }
    const res = await fetch(`/api/orders/${o._id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return toast("Could not update");
    toast(`${o.orderNo}: ${label}`);
    load();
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
          <input id="q" className="input" type="search" placeholder="Search ticket, name or phone…" style={{ width: 280 }} value={q} onChange={(e) => setQ(e.target.value)} />
          <Link href="/" className="btn dark">+ New order</Link>
        </div>
      </header>

      <div className="kpis">
        <div className="kpi"><div className="k">Received today</div><div className="v">{c.receivedToday ?? "–"}</div></div>
        <div className="kpi"><div className="k">In the workroom</div><div className="v">{c.inProgress ?? "–"}</div></div>
        <div className="kpi"><div className="k">Ready to collect</div><div className="v">{c.ready ?? "–"}</div></div>
        <div className={"kpi" + (c.overdue ? " alert" : "")}><div className="k">Overdue</div><div className="v">{c.overdue ?? "–"}</div></div>
      </div>

      <div className="row" aria-label="Filter by status">
        {FILTERS.map(([v, l]) => (
          <button key={v} type="button" className="pill" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}</button>
        ))}
      </div>

      <div className="table-wrap">
        <table style={{ minWidth: 900 }}>
          <thead><tr>
            <th scope="col" style={{ width: "11%" }}>Ticket</th>
            <th scope="col" style={{ width: "19%" }}>Customer</th>
            <th scope="col" style={{ width: "25%" }}>Work</th>
            <th scope="col" style={{ width: "12%" }}>Ready by</th>
            <th scope="col" style={{ width: "14%" }}>Status</th>
            <th scope="col" className="num" style={{ width: "19%" }}>Action</th>
          </tr></thead>
          <tbody>
            {!data.orders.length && <tr><td colSpan={6} className="empty">No orders here.</td></tr>}
            {data.orders.map((o) => {
              const [cls, label] = late(o) ? ["late", "Overdue"] : CHIP[o.status];
              return (
                <tr key={o._id}>
                  <th scope="row"><Link className="rowlink" href={`/print/${o.orderNo}?copies=customer,shop,tags`} target="_blank">{o.orderNo}</Link></th>
                  <td><Link className="rowlink" href={`/customers/${o.customer}`}>{o.customerName}</Link><div className="sub">{o.customerNo} · {displayPhone(o.customerPhone)}</div></td>
                  <td>{o.items.map((i) => (i.qty > 1 ? `${i.name} ×${i.qty}` : i.name)).join(", ")}<div className="sub">{gbp(o.total)}{o.paid < o.total ? ` · ${gbp(o.total - o.paid)} to pay` : " · paid"}</div></td>
                  <td>{fmtDate(o.readyBy) || "—"}</td>
                  <td><span className={"chip " + cls}>{label}</span></td>
                  <td className="num">
                    <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
                      {o.status === "ready" && o.customerPhone && (
                        <a className="btn sm" href={whatsappLink(o.customerPhone, readyText(o))} target="_blank" rel="noopener">WhatsApp</a>
                      )}
                      {NEXT[o.status] && <button type="button" className={"btn sm" + (o.status === "ready" ? " dark" : "")} onClick={() => advance(o)}>{NEXT[o.status][1]}</button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
