"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import CustomerSearch from "@/components/CustomerSearch";
import CustomerForm from "@/components/CustomerForm";
import PrintChooser from "@/components/PrintChooser";
import PriceModal from "@/components/PriceModal";
import MeasurementsDialog from "@/components/Measurements";
import { measurementSummary } from "@/lib/measurements";
import { toast } from "@/components/Toaster";
import { api, uid } from "@/lib/http";
import { gbp, calcTotals, toPence } from "@/lib/money";
import { displayPhone } from "@/lib/phone";

const CATEGORIES = ["Alterations", "Dry cleaning", "Bridal", "Curtains & interiors"];
const initials = (n = "") => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

export default function Till() {
  const [services, setServices] = useState([]);
  const [cat, setCat] = useState(CATEGORIES[0]);
  const [customer, setCustomer] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const [lines, setLines] = useState([]); // { key, serviceId, name, unitPrice, qty, note }
  const [garmentNotes, setGarmentNotes] = useState("");
  const [readyBy, setReadyBy] = useState("");
  const [discType, setDiscType] = useState("none");
  const [discValue, setDiscValue] = useState("");
  const [discReason, setDiscReason] = useState("");
  const [payment, setPayment] = useState("card");
  const [deposit, setDeposit] = useState("");
  const [depositMethod, setDepositMethod] = useState("cash");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  // { service, lineKey? } — set while asking for a variable price
  const [asking, setAsking] = useState(null);
  // One id per ticket. If the connection drops after the server saved the order,
  // pressing the button again sends the same id and gets the same order back —
  // never a second order and a second payment. A new id is made once it is saved.
  const ticketRef = useRef(null);

  useEffect(() => {
    api("/api/services").then((r) => (r.ok ? setServices(r.data) : toast(r.error || "Could not load the price list")));
  }, []);

  // "New order" on a customer's page opens the till as /?customer=<id>: start the
  // ticket with that customer already chosen. The id leaves the address bar
  // straight away, so the next ticket on this till starts empty as usual.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("customer");
    if (!id) return;
    window.history.replaceState(null, "", window.location.pathname);
    api(`/api/customers/${encodeURIComponent(id)}`).then((r) => {
      if (r.ok) setCustomer((cur) => cur || r.data.customer);
      else toast(r.error || "Could not load that customer");
    });
  }, []);

  const shown = services.filter((s) => s.category === cat);
  const discNum = discType === "amount" ? toPence(discValue) : Number(discValue);
  const discount = { type: discType, value: Number.isFinite(discNum) ? discNum : 0 };
  const totals = useMemo(() => calcTotals(lines, discount), [lines, discType, discValue]); // eslint-disable-line react-hooks/exhaustive-deps

  function add(s) {
    // Variable services are quoted at the counter, so ask before adding.
    if (s.priceType === "variable") {
      setAsking({ service: s, initial: s.price ? (s.price / 100).toFixed(2) : "" });
      return;
    }
    setLines((ls) => {
      const found = ls.find((l) => l.serviceId === s._id && !l.note);
      if (found) return ls.map((l) => (l === found ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { key: uid(), serviceId: s._id, name: s.name, unitPrice: s.price, qty: 1, note: "", priceType: "fixed" }];
    });
  }

  // Saves the quoted price — either onto a new line, or onto one being corrected.
  function savePrice(pounds) {
    const unitPrice = Math.round(pounds * 100);
    const { service, lineKey } = asking;
    if (lineKey) {
      change(lineKey, { unitPrice });
    } else {
      // Each quote is its own line: two bridal jobs at different prices must not merge.
      setLines((ls) => [...ls, { key: uid(), serviceId: service._id, name: service.name, unitPrice, qty: 1, note: "", priceType: "variable" }]);
    }
    setAsking(null);
  }
  const change = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key) => setLines((ls) => ls.filter((l) => l.key !== key));

  function reset() {
    setCustomer(null); setLines([]); setGarmentNotes(""); setReadyBy("");
    setDiscType("none"); setDiscValue(""); setDiscReason(""); setPayment("card"); setDeposit(""); setDepositMethod("cash");
  }

  async function takeOrder() {
    if (saving) return;
    if (!customer) return toast("Choose or add a customer first");
    if (!lines.length) return toast("Add at least one service");
    if (discType !== "none" && String(discValue).trim() && !Number.isFinite(discNum)) return toast("The discount is not a number");
    if (payment === "on_collection" && String(deposit).trim() && !Number.isFinite(toPence(deposit))) return toast("The deposit is not a number");
    if (!ticketRef.current) ticketRef.current = uid();
    setSaving(true);
    const res = await api("/api/orders", {
      method: "POST",
      timeoutMs: 25000,
      body: {
        clientRef: ticketRef.current,
        customerId: customer._id,
        items: lines.map((l) => ({ serviceId: l.serviceId, qty: l.qty, note: l.note, unitPrice: l.unitPrice / 100 })),
        garmentNotes,
        readyBy: readyBy ? new Date(readyBy).toISOString() : undefined, // browser time -> exact moment
        discount: { type: discType, value: discValue, reason: discReason },
        paymentMethod: payment,
        paid: deposit,
        depositMethod,
      },
    });
    setSaving(false);
    // On failure the ticket stays exactly as it was, so staff can simply retry.
    if (!res.ok) return toast(res.error || "Could not save the order");
    if (res.data.repeated) toast(`Already saved as ${res.data.orderNo} — not taken twice`);
    setSaved({ order: res.data, customer });
    ticketRef.current = null;
    reset();
  }

  return (
    <div className="pos">
      {/* Left: what the counter staff touch — customer, categories, services */}
      <section className="pos-l">
        <div className="pos-bar">
          <div><div className="eyebrow">Till</div><h1 className="serif">New order</h1></div>
          <div className="small">{new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</div>
        </div>

        {/* The search collapses into a compact chip once a customer is chosen */}
        {customer ? (
          <div className="cust">
            <div className="avatar">{initials(customer.name)}</div>
            <div style={{ flex: "1 1 auto", minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{customer.name} <span className="sub">{customer.customerNo}</span></div>
              <div className="small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {[displayPhone(customer.phone), customer.email, customer.notes && `Note: ${customer.notes}`].filter(Boolean).join(" · ")}
              </div>
              {measurementSummary(customer.measurements) && (
                <div className="small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {measurementSummary(customer.measurements)}
                </div>
              )}
            </div>
            <button type="button" className="btn sm" onClick={() => setMeasuring(true)}>Measurements</button>
            <button type="button" className="btn sm" onClick={() => setCustomer(null)}>Change</button>
          </div>
        ) : (
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <CustomerSearch onPick={setCustomer} />
            <button type="button" className="btn outline" onClick={() => setShowForm(true)}>+ New customer</button>
          </div>
        )}

        <div className="pos-cats" aria-label="Service category">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" className="pill" aria-pressed={c === cat} onClick={() => setCat(c)}>{c}</button>
          ))}
        </div>

        {/* Only this scrolls — the rows above and below stay put */}
        <div className="pos-grid">
          <div className="services">
            {shown.map((s) => (
              <button key={s._id} type="button" className={s.priceType === "variable" ? "svc var" : "svc"} onClick={() => add(s)}>
                <span className="name">{s.name}</span>
                <span className="meta">
                  <span>{s.turnaround}</span>
                  <strong>{s.priceType === "variable" ? (s.price ? `~${gbp(s.price)}` : "Price?") : s.price ? gbp(s.price) : "Free"}</strong>
                </span>
              </button>
            ))}
            {!shown.length && <div className="small">No services in this category yet. Run the seed script or add them in the database.</div>}
          </div>
        </div>

        <div className="pos-notes">
          <textarea
            id="notes"
            className="textarea pos-note"
            placeholder="Garment notes — colour, fabric, pins, damage on arrival"
            aria-label="Garment notes"
            value={garmentNotes}
            onChange={(e) => setGarmentNotes(e.target.value)}
          />
          <button type="button" className="btn dashed" onClick={() => toast("Photo upload (Cloudflare R2) comes next")}>+ Photo</button>
        </div>
      </section>

      {/* Right: the ticket. Header and foot are pinned; only the item list scrolls. */}
      <aside className="ticket" aria-label="Order ticket">
        <div className="ticket-h">
          <h2>Ticket</h2>
          <span className="small">{lines.reduce((n, l) => n + l.qty, 0)} items</span>
        </div>

        <div className="ticket-b">
          {!lines.length && <div className="empty">Tap a service to add it.</div>}
          {lines.map((l) => (
            <div className="line" key={l.key} style={{ flexWrap: "wrap" }}>
              <div className="t">
                <b>{l.name}</b>
                <div className="row" style={{ gap: 8, marginTop: 6 }}>
                  <button type="button" className="qty" aria-label="One less" onClick={() => (l.qty > 1 ? change(l.key, { qty: l.qty - 1 }) : remove(l.key))}>−</button>
                  <span className="qty-n">{l.qty}</span>
                  <button type="button" className="qty" aria-label="One more" onClick={() => change(l.key, { qty: l.qty + 1 })}>+</button>
                </div>
              </div>
              {l.priceType === "variable" ? (
                <button
                  type="button"
                  className="price-edit"
                  title="Change the quoted price"
                  onClick={() => setAsking({ service: { _id: l.serviceId, name: l.name }, initial: (l.unitPrice / 100).toFixed(2), lineKey: l.key })}
                >
                  {gbp(l.unitPrice * l.qty)}
                </button>
              ) : (
                <strong>{gbp(l.unitPrice * l.qty)}</strong>
              )}
              <button type="button" className="x" aria-label={`Remove ${l.name}`} onClick={() => remove(l.key)}>×</button>
              <input className="input line-note" placeholder="Item note (optional)" value={l.note} onChange={(e) => change(l.key, { note: e.target.value })} aria-label={`Note for ${l.name}`} />
            </div>
          ))}

          <div className="field">
            <label className="lbl" htmlFor="due">Ready by</label>
            <input id="due" className="input" type="datetime-local" value={readyBy} onChange={(e) => setReadyBy(e.target.value)} />
          </div>

          <div className="field">
            <span className="lbl">Discount</span>
            <div className="row" style={{ gap: 8 }}>
              <div className="seg" aria-label="Discount type">
                {[["none", "None"], ["percent", "%"], ["amount", "£"]].map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={discType === v} onClick={() => { setDiscType(v); if (v === "none") setDiscValue(""); }}>{l}</button>
                ))}
              </div>
              {discType !== "none" && (
                <input className="input" style={{ width: 92 }} inputMode="decimal" placeholder={discType === "percent" ? "10" : "5.00"} value={discValue} onChange={(e) => setDiscValue(e.target.value)} aria-label="Discount value" />
              )}
            </div>
            {discType !== "none" && <input className="input" placeholder="Reason (e.g. regular customer)" value={discReason} onChange={(e) => setDiscReason(e.target.value)} aria-label="Discount reason" />}
          </div>
        </div>

        <div className="ticket-f">
          <div className="totals">
            <div><span>Subtotal</span><span>{gbp(totals.subtotal)}</span></div>
            {totals.discountAmount > 0 && <div><span>Discount</span><span>−{gbp(totals.discountAmount)}</span></div>}
            <div><span>VAT included (20%)</span><span>{gbp(totals.vatIncluded)}</span></div>
            <div className="grand"><span style={{ fontWeight: 600 }}>Total</span><b>{gbp(totals.total)}</b></div>
          </div>

          <div className="pays" aria-label="Payment">
            {[["card", "Card"], ["cash", "Cash"], ["on_collection", "On collection"]].map(([v, l]) => (
              <button key={v} type="button" aria-pressed={payment === v} onClick={() => setPayment(v)}>{l}</button>
            ))}
          </div>
          {payment === "on_collection" && (
            <div className="field">
              <label className="lbl" htmlFor="dep">Deposit taken now (£)</label>
              <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                <input id="dep" className="input" inputMode="decimal" placeholder="0.00" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
                {/* How the deposit arrived, so the cash-up splits correctly */}
                <div className="seg" aria-label="Deposit method">
                  {[["cash", "Cash"], ["card", "Card"]].map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={depositMethod === v} onClick={() => setDepositMethod(v)}>{l}</button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <button type="button" className="btn dark block" onClick={takeOrder} disabled={saving}>{saving ? "Saving…" : "Take order"}</button>
        </div>
      </aside>

      {showForm && (
        <CustomerForm
          onClose={() => setShowForm(false)}
          onSaved={(c, { existing }) => {
            setCustomer(c);
            setShowForm(false);
            toast(existing ? `Already a customer: ${c.name} (${c.customerNo})` : `Saved ${c.name} as ${c.customerNo}`);
          }}
        />
      )}
      {asking && (
        <PriceModal
          service={asking.service}
          initial={asking.initial}
          onSave={savePrice}
          onClose={() => setAsking(null)}
        />
      )}
      {measuring && customer && (
        <MeasurementsDialog
          customer={customer}
          onClose={() => setMeasuring(false)}
          onSaved={(c) => { setMeasuring(false); setCustomer(c); toast("Measurements saved"); }}
        />
      )}
      {saved && <PrintChooser order={saved.order} customer={saved.customer} onClose={() => setSaved(null)} />}
    </div>
  );
}
