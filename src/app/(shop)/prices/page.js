"use client";
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/components/Toaster";
import { gbp } from "@/lib/money";

const CATEGORIES = ["Alterations", "Dry cleaning", "Bridal", "Curtains & interiors"];
const blank = { name: "", category: CATEGORIES[0], priceType: "fixed", price: "", turnaround: "", sort: 0 };

export default function Prices() {
  const [rows, setRows] = useState(null);
  const [cat, setCat] = useState(CATEGORIES[0]);
  const [showHidden, setShowHidden] = useState(false);
  const [draft, setDraft] = useState(blank);
  const [editing, setEditing] = useState(null); // { _id, name, category, price, turnaround }
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/services?all=1");
    if (!res.ok) return toast("Could not load the price list");
    setRows(await res.json());
  }
  useEffect(() => { load(); }, []);

  const shown = useMemo(
    () => (rows || []).filter((s) => s.category === cat && (showHidden || s.active)),
    [rows, cat, showHidden]
  );
  const hiddenCount = useMemo(
    () => (rows || []).filter((s) => s.category === cat && !s.active).length,
    [rows, cat]
  );

  async function send(url, method, body) {
    setBusy(true);
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      toast(data.error || "That did not save");
      return null;
    }
    return data;
  }

  async function add(e) {
    e.preventDefault();
    const saved = await send("/api/services", "POST", { ...draft, category: cat });
    if (!saved) return;
    toast(`Added ${saved.name}`);
    setDraft(blank);
    load();
  }

  async function saveEdit(e) {
    e.preventDefault();
    const saved = await send(`/api/services/${editing._id}`, "PATCH", {
      name: editing.name,
      category: editing.category,
      price: editing.price,
      priceType: editing.priceType || "fixed",
      turnaround: editing.turnaround,
    });
    if (!saved) return;
    toast(`Saved ${saved.name}`);
    setEditing(null);
    load();
  }

  async function toggle(s) {
    const saved = await send(`/api/services/${s._id}`, "PATCH", { active: !s.active });
    if (!saved) return;
    toast(saved.active ? `${saved.name} is back on the till` : `${saved.name} hidden from the till`);
    load();
  }

  async function remove(s) {
    const data = await send(`/api/services/${s._id}`, "DELETE");
    if (!data) return;
    toast(data.message || `Deleted ${s.name}`);
    load();
  }

  return (
    <>
      <header className="head">
        <div>
          <div className="eyebrow">Price list</div>
          <h1 className="serif">Services &amp; prices</h1>
        </div>
        <div className="small">Changing a price never alters past orders — each receipt keeps the price it was sold at.</div>
      </header>

      <div className="row" aria-label="Category">
        {CATEGORIES.map((c) => (
          <button key={c} type="button" className="pill" aria-pressed={c === cat} onClick={() => { setCat(c); setEditing(null); }}>{c}</button>
        ))}
      </div>

      {/* Add */}
      <form className="card" onSubmit={add}>
        <span className="lbl">Add to {cat}</span>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ flex: "3 1 220px" }}>
            <label className="lbl" htmlFor="n">Name</label>
            <input id="n" className="input" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Trouser shortening" />
          </div>
          <div className="field" style={{ flex: "0 0 auto" }}>
            <span className="lbl">Price</span>
            <div className="seg" aria-label="Price type">
              {[["fixed", "Fixed"], ["variable", "Variable"]].map(([v, l]) => (
                <button key={v} type="button" aria-pressed={draft.priceType === v} onClick={() => setDraft({ ...draft, priceType: v })}>{l}</button>
              ))}
            </div>
          </div>
          <div className="field" style={{ flex: "1 1 120px" }}>
            <label className="lbl" htmlFor="p">{draft.priceType === "variable" ? "Suggested (£)" : "Price (£)"}</label>
            <input
              id="p"
              className="input"
              required={draft.priceType === "fixed"}
              inputMode="decimal"
              value={draft.price}
              onChange={(e) => setDraft({ ...draft, price: e.target.value })}
              placeholder={draft.priceType === "variable" ? "optional" : "22.00"}
            />
          </div>
          <div className="field" style={{ flex: "1 1 130px" }}>
            <label className="lbl" htmlFor="t">Turnaround</label>
            <input id="t" className="input" value={draft.turnaround} onChange={(e) => setDraft({ ...draft, turnaround: e.target.value })} placeholder="2 days" />
          </div>
          <button type="submit" className="btn dark" disabled={busy}>Add</button>
        </div>
        <div className="small">
          {draft.priceType === "variable"
            ? "Variable: the till asks staff for a price each time. Use for bridal, curtains and leather, where the job decides the price. Any figure here just prefills that prompt."
            : "Fixed: the till always charges this price, and the browser can never change it."}
        </div>
      </form>

      <div className="between">
        <h2>{cat}</h2>
        {hiddenCount > 0 && (
          <button type="button" className="btn sm" onClick={() => setShowHidden((v) => !v)}>
            {showHidden ? "Hide" : "Show"} {hiddenCount} hidden
          </button>
        )}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col" style={{ width: "40%" }}>Service</th>
              <th scope="col" style={{ width: "18%" }}>Turnaround</th>
              <th scope="col" className="num" style={{ width: "18%" }}>Price</th>
              <th scope="col" style={{ width: "27%" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows === null && <tr><td colSpan={4} className="empty">Loading…</td></tr>}
            {rows !== null && !shown.length && <tr><td colSpan={4} className="empty">Nothing in {cat} yet.</td></tr>}
            {shown.map((s) => (
              <tr key={s._id} style={s.active ? undefined : { opacity: 0.55 }}>
                <th scope="row" style={{ fontWeight: 600 }}>
                  {s.name}
                  {!s.active && <span className="chip done" style={{ marginLeft: 8 }}>Hidden</span>}
                </th>
                <td className="small">{s.turnaround || "—"}</td>
                <td className="num">
                  {s.priceType === "variable"
                    ? <span title="Staff are asked for a price at the till">{s.price ? `~${gbp(s.price)}` : "—"} <span className="chip fit" style={{ marginLeft: 4 }}>Variable</span></span>
                    : gbp(s.price)}
                </td>
                <td>
                  <div className="row" style={{ gap: 6 }}>
                    <button type="button" className="btn sm" onClick={() => setEditing({ ...s, price: (s.price / 100).toFixed(2) })}>Edit</button>
                    <button type="button" className="btn sm" onClick={() => toggle(s)}>{s.active ? "Hide" : "Show"}</button>
                    <button type="button" className="btn sm" onClick={() => remove(s)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="modal-back" onClick={(e) => e.target === e.currentTarget && setEditing(null)}>
          <form className="modal" onSubmit={saveEdit}>
            <h2 className="title">Edit service</h2>
            <div className="field">
              <label className="lbl" htmlFor="en">Name</label>
              <input id="en" className="input" required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </div>
            <div className="grid2">
              <div className="field">
                <label className="lbl" htmlFor="ec">Category</label>
                <select id="ec" className="input" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="lbl" htmlFor="ep">{editing.priceType === "variable" ? "Suggested price (£)" : "Price (£)"}</label>
                <input id="ep" className="input" required={editing.priceType !== "variable"} inputMode="decimal" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} />
              </div>
            </div>
            <div className="field">
              <span className="lbl">Price type</span>
              <div className="seg" aria-label="Price type">
                {[["fixed", "Fixed"], ["variable", "Variable"]].map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={(editing.priceType || "fixed") === v} onClick={() => setEditing({ ...editing, priceType: v })}>{l}</button>
                ))}
              </div>
            </div>
            <div className="field">
              <label className="lbl" htmlFor="et">Turnaround</label>
              <input id="et" className="input" value={editing.turnaround || ""} onChange={(e) => setEditing({ ...editing, turnaround: e.target.value })} />
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn dark" disabled={busy}>Save</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
