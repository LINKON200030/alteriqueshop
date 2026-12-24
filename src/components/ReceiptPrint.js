"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/http";
import { gbp } from "@/lib/money";
import { toast } from "@/components/Toaster";
import { PaperDialog } from "@/components/PaperPrint";
import ReceiptDoc from "@/components/ReceiptDoc";

// "Print" on the orders list and the customer page: a customer has lost their
// receipt, so it is printed again on the laser printer, on A5 or A4.
// Loads the order fresh (current payment stage) and the shop letterhead first.
export default function ReceiptPrint({ order, onClose }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let live = true;
    Promise.all([api(`/api/orders/${order._id || order.orderNo}`), api("/api/settings")]).then(([o, s]) => {
      if (!live) return;
      if (!o.ok) { toast(o.error || "Could not load the order"); onClose(); return; }
      // The letterhead is best-effort: a receipt still prints without it.
      setData({ order: o.data.order, customer: o.data.customer, shop: s.ok ? s.data : null });
    });
    return () => { live = false; };
  }, [order._id, order.orderNo]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) {
    return (
      <div className="modal-back no-print">
        <div className="modal" role="dialog" aria-modal="true" aria-label="Loading receipt"><div className="small">Loading {order.orderNo}…</div></div>
      </div>
    );
  }
  return (
    <PaperDialog
      title={`Print receipt ${data.order.orderNo}`}
      sub={`${data.order.customerName} · ${data.order.customerNo} · ${gbp(data.order.total)}`}
      onClose={onClose}
      render={(paper) => <ReceiptDoc order={data.order} customer={data.customer} shop={data.shop} paper={paper} />}
    />
  );
}
