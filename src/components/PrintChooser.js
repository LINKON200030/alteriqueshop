"use client";
import { useState } from "react";
import { toast } from "@/components/Toaster";

// Pops up after "Take order": choose which slips go to the thermal printer.
//
// Clicking Print queues a job on the server; the shop's print agent collects it
// and drives the printer directly. No browser print dialog, and no tab opens.
export default function PrintChooser({ order, onClose }) {
  const tagCount = order.items.reduce((n, i) => n + i.qty, 0);
  const [sel, setSel] = useState({ customer: true, shop: true, tags: true });
  const [busy, setBusy] = useState(false);
  const toggle = (k) => setSel({ ...sel, [k]: !sel[k] });

  async function print() {
    const copies = Object.keys(sel).filter((k) => sel[k]);
    if (!copies.length) return toast("Pick at least one copy");
    setBusy(true);
    const res = await fetch("/api/print-jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderNo: order.orderNo, copies }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return toast(data.error || "Could not send to the printer");
    toast(`${order.orderNo} sent to the printer`);
    onClose();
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
        <div className="small">{order.customerName} · {order.customerNo}. Choose what to print:</div>
        <Opt k="customer" title="Customer copy" sub="Receipt the customer takes away" />
        <Opt k="shop" title="Shop copy" sub="Kept with the work, includes notes and contact details" />
        <Opt k="tags" title={`Garment tags (${tagCount})`} sub="One tag to attach to each garment" />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Skip printing</button>
          <button type="button" className="btn dark" onClick={print} disabled={busy}>{busy ? "Sending…" : "Print"}</button>
        </div>
      </div>
    </div>
  );
}
