"use client";
import { useEffect, useState } from "react";
import { gbp } from "@/lib/money";
import { fmtDate } from "@/lib/dates";
import { api } from "@/lib/http";

const PERIODS = [["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]];
const PAY = { card: "Card", cash: "Cash", transfer: "Bank transfer" };
const KIND = { deposit: "Deposits", balance: "Balances at collection", full: "Paid in full", refund: "Refunds" };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }); // YYYY-MM-DD

export default function Reports() {
  const [period, setPeriod] = useState("daily");
  const [date, setDate] = useState(today());
  const [r, setR] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setR(null);
    setError("");
    api(`/api/reports?period=${period}&date=${date}`, { signal: ctrl.signal, timeoutMs: 30000 }).then((res) => {
      if (res.ok) setR(res.data);
      else if (!res.aborted) setError(res.error);
    });
    return () => ctrl.abort();
  }, [period, date, attempt]);

  const title = r
    ? period === "daily"
      ? fmtDate(r.start, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      : period === "weekly"
        ? `Week of ${fmtDate(r.start, { day: "numeric", month: "long", year: "numeric" })}`
        : fmtDate(r.start, { month: "long", year: "numeric" })
    : "";
  const s = r?.summary;
  const max = r ? Math.max(1, ...r.byDay.map((d) => d.sales)) : 1;

  return (
    <>
      <header className="head">
        <div><div className="eyebrow">{title || "…"}</div><h1>Sales report</h1></div>
        <div className="row no-print">
          <div className="seg" aria-label="Report period">
            {PERIODS.map(([v, l]) => <button key={v} type="button" aria-pressed={period === v} onClick={() => setPeriod(v)}>{l}</button>)}
          </div>
          <label htmlFor="rd" className="sr-only">Date</label>
          <input id="rd" className="input" type="date" style={{ width: 170 }} value={date} onChange={(e) => setDate(e.target.value || today())} />
          <button type="button" className="btn dark" onClick={() => window.print()}>Print report</button>
        </div>
      </header>

      {!r && !error && <div className="small">Loading…</div>}
      {error && <div className="error">{error} <button type="button" className="btn sm" onClick={() => setAttempt((n) => n + 1)}>Try again</button></div>}
      {r && (
        <>
          <div className="kpis">
            <div className="kpi"><div className="k">Sales</div><div className="v">{gbp(s.sales)}</div><div className="n">VAT included {gbp(s.vat)}</div></div>
            <div className="kpi"><div className="k">Orders</div><div className="v">{s.orders}</div><div className="n">Avg {gbp(s.orders ? Math.round(s.sales / s.orders) : 0)}</div></div>
            <div className="kpi"><div className="k">Discounts given</div><div className="v">{gbp(s.discounts)}</div></div>
            <div className="kpi"><div className="k">Collected</div><div className="v">{r.collected}</div><div className="n">orders picked up</div></div>
          </div>

          {period !== "daily" && (
            <div className="card white">
              <h2>Sales by day</h2>
              <div className="chart" role="img" aria-label="Sales by day">
                {r.byDay.map((d) => (
                  <div key={d._id} className="bar"><span>{gbp(d.sales)}</span><i style={{ height: Math.round((d.sales / max) * 170) }} /></div>
                ))}
                {!r.byDay.length && <div className="small" style={{ alignSelf: "center", margin: "0 auto" }}>No sales in this period.</div>}
              </div>
              <div className="labels">{r.byDay.map((d) => <span key={d._id}>{d._id.slice(8)}/{d._id.slice(5, 7)}</span>)}</div>
            </div>
          )}

          <div className="split" style={{ gap: 16 }}>
            <div style={{ flex: "2 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
              <h2>By service type</h2>
              <div className="table-wrap">
                <table>
                  <thead><tr><th scope="col" style={{ width: "50%" }}>Category</th><th scope="col" className="num" style={{ width: "20%" }}>Items</th><th scope="col" className="num" style={{ width: "30%" }}>Before discount</th></tr></thead>
                  <tbody>
                    {!r.byCategory.length && <tr><td colSpan={3} className="empty">No sales.</td></tr>}
                    {r.byCategory.map((c) => <tr key={c._id}><th scope="row" style={{ fontWeight: 500 }}>{c._id}</th><td className="num">{c.items}</td><td className="num">{gbp(c.gross)}</td></tr>)}
                  </tbody>
                  <tfoot><tr><th scope="row">Total</th><td className="num">{r.byCategory.reduce((n, c) => n + c.items, 0)}</td><td className="num">{gbp(s.gross)}</td></tr></tfoot>
                </table>
              </div>
            </div>
            <div className="card white" style={{ flex: "1 1 260px", fontSize: 14, gap: 10 }}>
              <h2>Money taken</h2>
              {!r.byPayment.length && <div className="small">Nothing taken in this period.</div>}
              {r.byPayment.map((p) => <div key={p._id} className="between"><span>{PAY[p._id] || p._id}</span><strong>{gbp(p.taken)}</strong></div>)}
              <div className="between" style={{ paddingTop: 10, borderTop: "1px solid var(--line-2)" }}><span style={{ fontWeight: 600 }}>Total in the drawer</span><strong>{gbp(s.taken)}</strong></div>
              {r.byPaymentKind?.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingTop: 8, borderTop: "1px solid var(--line-2)" }}>
                  {r.byPaymentKind.map((k) => <div key={k._id} className="between small"><span>{KIND[k._id] || k._id}</span><span>{gbp(k.taken)}</span></div>)}
                </div>
              )}
              <div className="between small" style={{ paddingTop: 8, borderTop: "1px solid var(--line-2)" }}><span>Still owed on orders taken in this period</span><span>{gbp(r.owed || 0)}</span></div>
              <p className="small" style={{ margin: 0, fontSize: 12 }}>Counted on the day the money was taken, so a balance settled today appears today even if the order was written earlier.</p>
            </div>
          </div>
        </>
      )}
    </>
  );
}
