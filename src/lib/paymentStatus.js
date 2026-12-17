// The three payment stages of an order. Safe to import in the browser.
//
//   due      — money still owed. Includes "deposit paid, balance on collection".
//   paid     — paid in full.
//   refunded — the money taken was given back (see /api/orders/:id/refund).
//
// Stored on the order as `paymentStatus` so lists can filter on it. Orders taken
// before the field existed are worked out from paid/total.

export const PAYMENT_STATUSES = ["due", "paid", "refunded"];
export const PAYMENT_LABEL = { due: "Due", paid: "Paid", refunded: "Refunded" };

export function paymentStatusOf(o) {
  if (!o) return "due";
  if (o.paymentStatus === "refunded") return "refunded";
  return (o.paid || 0) >= (o.total || 0) ? "paid" : "due";
}

// One line staff and customers can read: "Deposit £10.00 paid · £28.70 due on collection".
export function paymentSummary(o, gbp) {
  const status = paymentStatusOf(o);
  if (status === "refunded") return `Refunded ${gbp(o.refundedAmount || 0)}`;
  if (status === "paid") return `Paid ${gbp(o.paid || 0)}`;
  const due = (o.total || 0) - (o.paid || 0);
  return o.paid > 0 ? `Deposit ${gbp(o.paid)} paid · ${gbp(due)} due on collection` : `${gbp(due)} due on collection`;
}
