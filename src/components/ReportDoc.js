"use client";
import { gbp, signedGbp } from "@/lib/money";
import { fmtDate, fmtDateTime, londonYMD } from "@/lib/dates";
import { averageOrder, KIND_LABEL, METHOD_LABEL, PERIOD_LABEL, reportTitle } from "@/lib/reportText";

// Every day of the period, including days with no sales.
function allDays(report) {
  const found = new Map((report.byDay || []).map((d) => [d._id, d]));
  const { y, m, d } = londonYMD(new Date(report.start));
  const days = [];
  for (let i = 0; i < 40; i++) {
    const date = new Date(Date.UTC(y, m, d + i, 12)); // midday: safe across the clock change
    if (date >= new Date(report.end)) break;
    const key = date.toISOString().slice(0, 10);
    days.push({ key, date, sales: found.get(key)?.sales || 0, orders: found.get(key)?.orders || 0 });
  }
  return days;
}

// A sales report on A4 paper for the laser printer. Figures come only from
// buildReport() (src/lib/report.js), the same as the screen, the roll slip and the PDF.
export default function ReportDoc({ report: r, shop }) {
  const s = r.summary;
  const days = r.period === "daily" ? [] : allDays(r);
  const contact = [shop?.phone, shop?.website].filter(Boolean).join(" · ");

  return (
    <article className="doc report-doc a4">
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
          <div className="doc-kicker">{PERIOD_LABEL[r.period]} sales report</div>
          <div className="doc-no">{reportTitle(r)}</div>
        </div>
      </div>

      <div className="doc-kpis">
        <div><span>Sales</span><b>{gbp(s.sales)}</b><small>VAT included {gbp(s.vat)}</small></div>
        <div><span>Orders</span><b>{s.orders}</b><small>Average {gbp(averageOrder(s))}</small></div>
        <div><span>Money taken</span><b>{signedGbp(s.taken)}</b><small>Counted on the day taken</small></div>
        <div><span>Collected</span><b>{r.collected}</b><small>orders picked up</small></div>
      </div>

      <div className="doc-cols">
        <section>
          <h3>Sales</h3>
          <table className="doc-table">
            <tbody>
              <tr><td>Orders taken</td><td className="num">{s.orders}</td></tr>
              <tr><td>Before discount</td><td className="num">{gbp(s.gross)}</td></tr>
              <tr><td>Discounts</td><td className="num">{signedGbp(-s.discounts)}</td></tr>
              <tr className="total"><td>Total sales</td><td className="num">{gbp(s.sales)}</td></tr>
              <tr><td>VAT included (20%)</td><td className="num">{gbp(s.vat)}</td></tr>
              <tr><td>Still owed on these orders</td><td className="num">{gbp(r.owed || 0)}</td></tr>
            </tbody>
          </table>
        </section>
        <section>
          <h3>Money taken</h3>
          <table className="doc-table">
            <tbody>
              {!r.byPayment.length && <tr><td colSpan={2}>Nothing taken.</td></tr>}
              {r.byPayment.map((p) => <tr key={p._id}><td>{METHOD_LABEL[p._id] || p._id}</td><td className="num">{signedGbp(p.taken)}</td></tr>)}
              <tr className="total"><td>Total in the drawer</td><td className="num">{signedGbp(s.taken)}</td></tr>
              {r.byPaymentKind.map((k) => <tr key={k._id} className="muted"><td>{KIND_LABEL[k._id] || k._id}</td><td className="num">{signedGbp(k.taken)}</td></tr>)}
            </tbody>
          </table>
        </section>
      </div>

      <section>
        <h3>By service type (before discount)</h3>
        <table className="doc-table">
          <thead><tr><th>Category</th><th className="num">Items</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {!r.byCategory.length && <tr><td colSpan={3}>No sales.</td></tr>}
            {r.byCategory.map((c) => <tr key={c._id}><td>{c._id}</td><td className="num">{c.items}</td><td className="num">{gbp(c.gross)}</td></tr>)}
            <tr className="total"><td>Total</td><td className="num">{r.byCategory.reduce((n, c) => n + c.items, 0)}</td><td className="num">{gbp(s.gross)}</td></tr>
          </tbody>
        </table>
      </section>

      {days.length > 0 && (
        <section className="doc-flow">
          <h3>Day by day</h3>
          <table className="doc-table doc-days">
            <thead><tr><th>Day</th><th className="num">Orders</th><th className="num">Sales</th></tr></thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.key}><td>{fmtDate(d.date, { weekday: "short", day: "numeric", month: "short" })}</td><td className="num">{d.orders}</td><td className="num">{gbp(d.sales)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <footer className="doc-foot">
        <div className="doc-printed">Printed {fmtDateTime(new Date())} · Money taken is counted on the day it changed hands; sales leave out cancelled and refunded orders.</div>
      </footer>
    </article>
  );
}
