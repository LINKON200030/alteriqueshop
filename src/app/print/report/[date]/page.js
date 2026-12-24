"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, uid } from "@/lib/http";
import { gbp, signedGbp } from "@/lib/money";
import { fmtDateTime } from "@/lib/dates";
import { toast } from "@/components/Toaster";
import { averageOrder, KIND_LABEL, METHOD_LABEL, reportTitle } from "@/lib/reportText";
import { PrintSheet } from "@/components/PaperPrint";
import ReportDoc from "@/components/ReportDoc";
import Toaster from "@/components/Toaster";

// Preview of the daily report as the 76mm roll printer prints it, opened in the
// SAME tab with Back. The real slip is renderDailyReport() in src/lib/escpos.js —
// keep the two in step. If the roll printer is down it can go on A4 instead.
const Row = ({ l, v, big }) => <div className={"r" + (big ? " big" : "")}><span>{l}</span><span>{v}</span></div>;

export default function DailyReportSlip() {
  const { date } = useParams();
  const router = useRouter();
  const [r, setR] = useState(null);
  const [shop, setShop] = useState(null);
  const [error, setError] = useState("");
  const [a4, setA4] = useState(false);
  const [busy, setBusy] = useState(false);
  const tapRef = useRef(uid());

  useEffect(() => {
    api(`/api/reports?period=daily&date=${encodeURIComponent(date)}`, { timeoutMs: 30000 }).then((res) => (res.ok ? setR(res.data) : setError(res.error)));
    // Best-effort: the slip still prints if settings fail.
    api("/api/settings").then((res) => res.ok && setShop(res.data));
  }, [date]);

  const back = () => (window.history.length > 1 ? router.back() : router.push("/reports"));

  async function printRoll() {
    if (busy) return;
    setBusy(true);
    const res = await api("/api/print-jobs", { method: "POST", body: { kind: "report", date, requestRef: tapRef.current } });
    setBusy(false);
    if (res.ok) tapRef.current = uid();
    toast(res.ok ? "Daily report sent to the roll printer" : res.error || "Could not send to the printer");
  }

  if (error) return <div className="print-wrap"><div className="bar"><button type="button" className="btn" onClick={back}>← Back</button></div><div className="error">{error}</div></div>;
  if (!r) return <div className="print-wrap"><div className="small">Loading…</div></div>;
  const s = r.summary;

  return (
    <div className="print-wrap">
      <div className="bar no-print">
        <button type="button" className="btn" onClick={back}>← Back</button>
        <button type="button" className="btn dark" onClick={printRoll} disabled={busy}>{busy ? "Sending…" : "Print on the roll printer"}</button>
        <button type="button" className="btn" onClick={() => setA4(true)} disabled={a4}>Print A4 instead</button>
        <span className="small">Preview of the 76mm roll slip.</span>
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
        <Row l="Still owed on these orders" v={gbp(r.owed)} />
        <hr />
        <div style={{ textAlign: "center" }}>Printed {fmtDateTime(new Date())}</div>
      </div>
      {a4 && <PrintSheet paper="A4" onDone={() => setA4(false)}><ReportDoc report={r} shop={shop} /></PrintSheet>}
      <Toaster />
    </div>
  );
}
