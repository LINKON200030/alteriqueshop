"use client";
import { useState } from "react";
import { toast } from "@/components/Toaster";
import { api } from "@/lib/http";
import { gbp } from "@/lib/money";
import { paymentStatusOf, paymentSummary, PAYMENT_LABEL } from "@/lib/paymentStatus";
import SendReceipt from "@/components/SendReceipt";

const CHIP = { due: "fit", paid: "ready", refunded: "late" };

// Pops up after "Take order": print the slips, and/or send the receipt by
// email / WhatsApp / text. Stays open until Done, so staff can do both.
//
// Clicking Print queues a job on the server; the shop's print agent collects it
// and drives the printer directly. No browser print dialog, and no tab opens.
export default function PrintChooser({ order, customer, onClose }) {
  const tagCount = order.items.reduce((n, i) => n + i.qty, 0);
  const [sel, setSel] = useState({ customer: true, shop: true, tags: true });
  const [busy, setBusy] = useState(false);
  const [printed, setPrinted] = useState(false);
  const toggle = (k) => setSel({ ...sel, [k]: !sel[k] });
  const pstatus = paymentStatusOf(order);

  async function print() {
    const copies = Object.keys(sel).filter((k) => sel[k]);
    if (!copies.length) return toast("Pick at least one copy");
    if (busy) return;
    setBusy(true);
    const res = await api("/api/print-jobs", { method: "POST", body: { orderNo: order.orderNo, copies } });
    if (!res.ok) { setBusy(false); return toast(res.error || "Could not send to the printer"); }
    // Warn straight away if the print agent is not running — otherwise staff
    // wait at a silent printer with the customer standing there.
    const status = await api("/api/status");
    setBusy(false);
    setPrinted(true);
    const problem = status.ok && status.data.warnings?.find((w) => w.key === "agent" || (w.key === "printer" && w.severity === "error"));
    if (problem) toast(`${order.orderNo} is queued but will NOT print yet: ${problem.title}. See the warning at the top of the screen.`);
    else toast(`${order.orderNo} sent to the printer`);
  }

  const Opt = ({ k, title, sub }) => (
    <label className="check">
      <input type="checkbox" checked={sel[k]} onChange={() => toggle(k)} />
      <span><b>{title}</b><br /><span className="small">{sub}</span></span>
    </label>
  );

  return (
    <div className="modal-back">
      <div className="modal" role="dialog" aria-labelledby="pc-title" aria-modal="true">
        <h2 id="pc-title" className="title">Order {order.orderNo} saved</h2>
        <div className="between" style={{ fontSize: 14 }}>
          <span className="small">{order.customerName} · {order.customerNo} · {gbp(order.total)}</span>
          <span className={"chip " + CHIP[pstatus]}>{PAYMENT_LABEL[pstatus]}</span>
        </div>
        <div className="small"><b>{paymentSummary(order, gbp)}</b></div>

        <Opt k="customer" title="Customer copy" sub="Receipt the customer takes away" />
        <Opt k="shop" title="Shop copy" sub="Kept with the work, includes notes and contact details" />
        <Opt k="tags" title={`Garment tags (${tagCount})`} sub="One tag to attach to each garment" />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className={printed ? "btn" : "btn dark"} onClick={print} disabled={busy}>
            {busy ? "Sending…" : printed ? "Print again" : "Print"}
          </button>
        </div>

        <SendReceipt order={order} customer={customer} />

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn dark" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
