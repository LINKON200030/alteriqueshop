// All money is stored as whole pence (integers) to avoid rounding errors.
export const gbp = (pence = 0) =>
  "£" + (pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// For figures that can go negative (refunds): "-£5.00" rather than "£-5.00".
export const signedGbp = (pence = 0) => (pence < 0 ? "-" + gbp(-pence) : gbp(pence || 0)); // "|| 0" also turns -0 into 0

export const toPence = (pounds) => Math.round(Number(pounds || 0) * 100);

// Works out an order's totals from its items and discount.
// Prices include VAT; vatIncluded is the VAT share of the total (1/6 at 20%).
export function calcTotals(items, discount = { type: "none", value: 0 }) {
  const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
  let discountAmount = 0;
  if (discount?.type === "percent") discountAmount = Math.round((subtotal * Math.min(Math.max(discount.value, 0), 100)) / 100);
  if (discount?.type === "amount") discountAmount = Math.min(Math.max(Math.round(discount.value), 0), subtotal);
  const total = subtotal - discountAmount;
  return { subtotal, discountAmount, total, vatIncluded: Math.round(total / 6) };
}
