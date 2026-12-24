"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/Toaster";
import { api, uid } from "@/lib/http";
import { gbp } from "@/lib/money";
import { paymentStatusOf, paymentSummary, PAYMENT_LABEL } from "@/lib/paymentStatus";
import SendReceipt from "@/components/SendReceipt";

const CHIP = { due: "fit", paid: "ready", refunded: "late" };

// The printer problem staff need to hear about straight away, if any.
async function printerProblem() {
  const status = await api("/api/status", { timeoutMs: 8000 });
  return status.ok ? status.data.warnings?.find((w) => w.key === "agent" || (w.key === "printer" && w.severity === "error")) : null;
}

// Pops up after "Take order". The customer receipt and the shop copy are already
// on their way to the roll printer: the server queued them when it saved the
// order. Garment tags print only when staff tap the button. Staff can also send
// the receipt by email / WhatsApp / text. Stays open until Done.
export default function PrintChooser({ order, customer, onClose }) {
  const tagCount = order.items.reduce((n, i) => n + i.qty, 0);
  const [busy, setBusy] = useState(false);
  const [tagsSent, setTagsSent] = useState(false);
  const [problem, setProblem] = useState(null);
  // One id per tap: a double tap, or a retry after the wifi dropped, sends the
  // same id and the server hands back the job it already has.
  const tapRef = useRef(uid());
  const pstatus = paymentStatusOf(order);

  useEffect(() => {
    let live = true;
    printerProblem().then((p) => live && setProblem(p || null));
    return () => { live = false; };
  }, []);

  async function printTags() {
    if (busy) return;
    setBusy(true);
    const res = await api("/api/print-jobs", { method: "POST", body: { orderNo: order.orderNo, copies: ["tags"], requestRef: tapRef.current } });
    if (!res.ok) { setBusy(false); return toast(res.error || "Could not send the tags to the printer. Tap again."); }
    const p = await printerProblem();
    setBusy(false);
    setTagsSent(true);
    setProblem(p || null);
    tapRef.current = uid(); // the next tap is a new request: "Print tags again"
    toast(p ? `Tags are queued but will NOT print yet: ${p.title}` : `${tagCount} garment tag${tagCount === 1 ? "" : "s"} sent to the printer`);
  }

  return (
    <div className="modal-back">
      <div className="modal" role="dialog" aria-labelledby="pc-title" aria-modal="true">
        <h2 id="pc-title" className="title">Order {order.orderNo} saved</h2>
        <div className="between" style={{ fontSize: 14 }}>
          <span className="small">{order.customerName} · {order.customerNo} · {gbp(order.total)}</span>
          <span className={"chip " + CHIP[pstatus]}>{PAYMENT_LABEL[pstatus]}</span>
        </div>
        <div className="small"><b>{paymentSummary(order, gbp)}</b></div>

        <div className={problem ? "error" : "note"} role="status">
          {problem
            ? <>The customer receipt and shop copy are saved and waiting, but will <b>not</b> print yet: {problem.title}. See the warning at the top of the screen.</>
            : <>The <b>customer receipt</b> is printing, then the <b>shop copy</b>.</>}
        </div>

        <button type="button" className={"btn block" + (tagsSent ? "" : " dark")} onClick={printTags} disabled={busy}>
          {busy ? "Sending…" : tagsSent ? `Print garment tags again (${tagCount})` : `Print garment tags (${tagCount})`}
        </button>

        <SendReceipt order={order} customer={customer} />

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn dark" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
