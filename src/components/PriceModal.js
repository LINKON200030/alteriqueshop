"use client";
import { useEffect, useRef, useState } from "react";
import { gbp } from "@/lib/money";

// Asks staff for the price of a variable-price service (bridal, curtains,
// leather) before it goes on the ticket. Also used to correct a price already
// on the ticket, because mistyping at a counter is routine.
export default function PriceModal({ service, initial = "", onSave, onClose }) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  // Autofocus and select, so staff can type straight over a suggested price.
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function submit(e) {
    e.preventDefault();
    const n = Number(String(value).replace(/[£,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0) return setError("Enter a price, for example 85 or 85.50");
    if (n > 10000) return setError("That is over £10,000 — check the figure");
    onSave(Math.round(n * 100) / 100);
  }

  const preview = (() => {
    const n = Number(String(value).replace(/[£,\s]/g, ""));
    return Number.isFinite(n) && String(value).trim() !== "" ? gbp(Math.round(n * 100)) : null;
  })();

  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" style={{ maxWidth: 400 }} onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="pm-title">
        <div>
          <div className="eyebrow">Price on the day</div>
          <h2 id="pm-title" className="title">{service.name}</h2>
        </div>
        {service.turnaround && <div className="small">{service.turnaround}</div>}

        {error && <div className="error">{error}</div>}

        <div className="field">
          <label className="lbl" htmlFor="pm-price">Price for this job (£)</label>
          <input
            id="pm-price"
            ref={inputRef}
            className="input"
            style={{ fontSize: 22, height: 56, fontWeight: 600 }}
            inputMode="decimal"
            placeholder="0.00"
            value={value}
            onChange={(e) => { setValue(e.target.value); setError(""); }}
          />
          {preview && <div className="small">Goes on the ticket as <strong>{preview}</strong></div>}
        </div>

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn dark">Save to ticket</button>
        </div>
      </form>
    </div>
  );
}
