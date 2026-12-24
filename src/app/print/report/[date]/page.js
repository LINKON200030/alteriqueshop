"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/http";
import { gbp, signedGbp } from "@/lib/money";
import { fmtDateTime } from "@/lib/dates";
import { averageOrder, KIND_LABEL, METHOD_LABEL, reportTitle } from "@/lib/reportText";

// 80mm preview of the daily report, and the fallback when the print agent is
// down. The real slip is renderDailyReport() in src/lib/escpos.js — keep in step.
const Row = ({ l, v, big }) => <div className={"r" + (big ? " big" : "")}><span>{l}</span><span>{v}</span></div>;

export default function DailyReportSlip() {
  const { date } = useParams();
  const [r, setR] = useState(null);
  const [shop, setShop] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/api/reports?period=daily&date=${encodeURIComponent(date)}`, { timeoutMs: 30000 }).then((res) => (res.ok ? setR(res.data) : setError(res.error)));
    // Best-effort: the slip still prints if settings fail.
    api("/api/settings").then((res) => res.ok && setShop(res.data));
  }, [date]);

  if (error) return <div className="print-wrap"><div className="error">{error}</div></div>;
  if (!r) return <div className="print-wrap"><div className="small">Loading…</div></div>;
  const s = r.summary;

  return (
    <div className="print-wrap">
      <div className="row no-print">
        <button type="button" className="btn" onClick={() => window.close()}>Close</button>
        <button type="button" className="btn dark" onClick={() => window.print()}>Print via browser</button>
        <span className="small">Preview at 80mm. Use this button only if the print agent is down.</span>
      </div>
      <div className="slip">
        <div style={{ textAlign: "center" }}>
          <div className="serif" style={{ fontSize: 28, lineHeight: 1, marginBottom: 8 }}>{shop?.shopName || "Alterique"}</div>
          <b>DAILY SALES REPORT</b><br />{reportTitle(r)}
        </div>
        <hr />
        <b>SALES</b>
        <Row l="Orders taken" v={s.orders} />
        <Row l="Average order" v={gbp(averageOrder(s))} />
        <Row l="Before discount" v={gbp(s.gross)} />
        <Row l="Discounts" v={signedGbp(-s.discounts)} />
        <Row big l="Total sales" v={gbp(s.sales)} />
        <Row l="VAT included (20%)" v={gbp(s.vat)} />
        <hr />
        <b>BY SERVICE TYPE (before discount)</b>
        {!r.byCategory.length && <div>No sales.</div>}
        {r.byCategory.map((c) => <Row key={c._id} l={`${c.items}× ${c._id}`} v={gbp(c.gross)} />)}
        <hr />
        <b>MONEY TAKEN</b>
        {!r.byPayment.length && <div>Nothing taken.</div>}
        {r.byPayment.map((p) => <Row key={p._id} l={METHOD_LABEL[p._id] || p._id} v={signedGbp(p.taken)} />)}
        <Row big l="Total taken" v={signedGbp(s.taken)} />
        {r.byPaymentKind.length > 0 && <div>Made up of:</div>}
        {r.byPaymentKind.map((k) => <Row key={k._id} l={<>&nbsp;&nbsp;{KIND_LABEL[k._id] || k._id}</>} v={signedGbp(k.taken)} />)}
        <hr />
        <Row l="Orders collected" v={r.collected} />
        <Row l="Still owed on this day's orders" v={gbp(r.owed)} />
        <hr />
        <div style={{ textAlign: "center" }}>Printed {fmtDateTime(new Date())}</div>
      </div>
    </div>
  );
}
