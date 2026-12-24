"use client";
import { useState } from "react";
import { api } from "@/lib/http";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { MEASUREMENTS, FIELD_KEYS, FIELD_LABEL, NOTES_MAX, hasMeasurements } from "@/lib/measurements";

const unitShort = (m) => (m?.unit === "cm" ? "cm" : "in");

// Read-only list of a customer's saved measurements (customer page, till).
export function MeasurementsView({ m, compact = false }) {
  if (!hasMeasurements(m)) return <div className="small">No measurements saved yet.</div>;
  const filled = MEASUREMENTS.map((g) => ({ group: g.group, fields: g.fields.filter(([k]) => m.values?.[k]) })).filter((g) => g.fields.length);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
      {filled.map((g) => (
        <div key={g.group}>
          <div className="sub" style={{ marginBottom: 4 }}>{g.group}</div>
          <div className="meas-grid" style={{ gridTemplateColumns: compact ? "repeat(2,minmax(0,1fr))" : undefined }}>
            {g.fields.map(([k, label]) => (
              <div key={k} className="between meas-row"><span>{label}</span><b>{m.values[k]} {unitShort(m)}</b></div>
            ))}
          </div>
        </div>
      ))}
      {m.notes && <div className="note" style={{ whiteSpace: "pre-wrap" }}>{m.notes}</div>}
      <div className="small">Measured {fmtDate(m.updatedAt, { day: "numeric", month: "short", year: "numeric" })}</div>
    </div>
  );
}

// Dialog to view and change a customer's measurements.
// onSaved(customer) gets the updated customer from the server.
export default function MeasurementsDialog({ customer, onClose, onSaved }) {
  const cur = customer.measurements || {};
  const [unit, setUnit] = useState(cur.unit === "cm" ? "cm" : "in");
  const [values, setValues] = useState(() => Object.fromEntries(FIELD_KEYS.map((k) => [k, cur.values?.[k] || ""])));
  const [notes, setNotes] = useState(cur.notes || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const history = customer.measurementsHistory || [];

  async function save(e) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    const res = await api(`/api/customers/${customer._id}/measurements`, { method: "PUT", body: { unit, values, notes } });
    setSaving(false);
    if (!res.ok) return setError(res.error || "Could not save");
    onSaved(res.data);
  }

  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal wide" onSubmit={save} aria-labelledby="ms-title">
        <div className="between">
          <h2 id="ms-title" className="title">Measurements · {customer.name}</h2>
          <div className="seg" aria-label="Unit">
            {[["in", "Inches"], ["cm", "cm"]].map(([v, l]) => (
              <button key={v} type="button" aria-pressed={unit === v} onClick={() => setUnit(v)}>{l}</button>
            ))}
          </div>
        </div>
        {cur.updatedAt && <div className="small">Last measured {fmtDateTime(cur.updatedAt)}. Saving keeps the old set under “Earlier measurements”.</div>}
        {error && <div className="error">{error}</div>}
        {MEASUREMENTS.map((g) => (
          <fieldset key={g.group} className="meas-set">
            <legend className="lbl">{g.group}</legend>
            <div className="meas-inputs">
              {g.fields.map(([k, label]) => (
                <div key={k} className="field">
                  <label className="lbl" htmlFor={`ms-${k}`}>{label}</label>
                  <input
                    id={`ms-${k}`}
                    className="input"
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={10}
                    placeholder={unit === "cm" ? "cm" : "in"}
                    value={values[k]}
                    onChange={(e) => setValues({ ...values, [k]: e.target.value })}
                  />
                </div>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="field">
          <label className="lbl" htmlFor="ms-notes">Fitting notes</label>
          <textarea id="ms-notes" className="textarea" rows={2} maxLength={NOTES_MAX} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Prefers a loose fit. Left arm 1cm longer. Wears 3in heels with the dress." />
        </div>
        {history.length > 0 && (
          <div>
            <button type="button" className="btn sm" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
              {showHistory ? "Hide" : "Show"} earlier measurements ({history.length})
            </button>
            {showHistory && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                {history.map((h, i) => (
                  <div key={i} className="note" style={{ fontSize: 12 }}>
                    <b>{fmtDateTime(h.updatedAt)}</b>
                    {" · "}
                    {FIELD_KEYS.filter((k) => h.values?.[k]).map((k) => `${FIELD_LABEL[k]} ${h.values[k]}`).join(" · ") || "no measurements"}
                    {" "}({unitShort(h)}){h.notes ? ` · ${h.notes}` : ""}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn dark" disabled={saving}>{saving ? "Saving…" : "Save measurements"}</button>
        </div>
      </form>
    </div>
  );
}
