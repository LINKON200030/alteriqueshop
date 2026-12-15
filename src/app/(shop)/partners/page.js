// Retail partners — layout only for now (sample data). The billing logic comes in a later phase.
// Plan: a Partner collection, partner orders taken on the till with the store's reference,
// and a monthly invoice built from completed, not-yet-invoiced partner orders.
export default function Partners() {
  const rows = [
    ["A-10402", "Trouser hem ×3", "2 Dec", "£54.00"],
    ["A-10418", "Jacket sleeve shortening ×2", "5 Dec", "£64.00"],
    ["A-10433", "Waist take-in ×2, taper ×1", "9 Dec", "£76.00"],
    ["A-10440", "Coat lining repair", "11 Dec", "£58.00"],
  ];
  return (
    <>
      <header className="head">
        <div><div className="eyebrow">Monthly billing · sample data</div><h1>Retail partners</h1></div>
        <button type="button" className="btn outline" disabled>+ Add partner</button>
      </header>

      <div className="row" style={{ gap: 12 }}>
        <div className="partner" aria-pressed="true"><b>Oliver Spencer</b><span>9 garments to bill · £252.00</span></div>
        <div className="partner"><b>Favourbrook</b><span>4 garments to bill · £186.00</span></div>
      </div>

      <div className="split">
        <div className="grow" style={{ gap: 12 }}>
          <div className="between"><h2>Oliver Spencer · completed work not yet invoiced</h2><span className="small">December</span></div>
          <div className="table-wrap">
            <table style={{ minWidth: 600 }}>
              <thead><tr><th scope="col" style={{ width: "16%" }}>Ticket</th><th scope="col" style={{ width: "18%" }}>Store ref</th><th scope="col" style={{ width: "36%" }}>Work</th><th scope="col" style={{ width: "14%" }}>Returned</th><th scope="col" className="num" style={{ width: "16%" }}>Price</th></tr></thead>
              <tbody>
                {rows.map(([t, w, d, p]) => <tr key={t}><th scope="row">{t}</th><td>[Store order no.]</td><td>{w}</td><td>{d}</td><td className="num">{p}</td></tr>)}
              </tbody>
              <tfoot><tr><th scope="row">Total</th><td></td><td>9 garments</td><td></td><td className="num">£252.00</td></tr></tfoot>
            </table>
          </div>
        </div>
        <aside className="aside" aria-label="Invoice" style={{ maxWidth: 400 }}>
          <div className="eyebrow">Draft invoice</div>
          <h2 className="serif" style={{ fontSize: 30, lineHeight: 1.05 }}>INV-2026-12 · Oliver Spencer</h2>
          <div className="totals">
            <div><span>Net</span><span>£210.00</span></div>
            <div><span>VAT (20%)</span><span>£42.00</span></div>
            <div className="grand"><span style={{ fontWeight: 600 }}>Total due</span><b>£252.00</b></div>
          </div>
          <button type="button" className="btn dark block" disabled>Create invoice (PDF) — coming later</button>
        </aside>
      </div>
    </>
  );
}
