// Wording shared by the report on screen, the roll slip, the A4 print and the PDF.
// Safe for the browser: no database imports here.
import { fmtDate } from "@/lib/dates";

export const PERIOD_LABEL = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
export const METHOD_LABEL = { card: "Card", cash: "Cash", transfer: "Bank transfer" };
export const KIND_LABEL = { deposit: "Deposits", balance: "Balances at collection", full: "Paid in full", refund: "Refunds" };

const LONG = { day: "numeric", month: "long", year: "numeric" };

export function reportTitle({ period, start, end }) {
  if (period === "monthly") return fmtDate(start, { month: "long", year: "numeric" });
  if (period === "weekly") {
    const last = new Date(new Date(end).getTime() - 1); // end is exclusive
    return `${fmtDate(start, LONG)} – ${fmtDate(last, LONG)}`;
  }
  return fmtDate(start, { weekday: "long", ...LONG });
}

export const averageOrder = (s) => (s.orders ? Math.round(s.sales / s.orders) : 0);
