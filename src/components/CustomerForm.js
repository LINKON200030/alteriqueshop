"use client";
import { useState } from "react";
import { displayPhone } from "@/lib/phone";

// Modal for adding a new customer or editing one.
// onSaved(customer, { existing }) — existing=true when the phone matched someone already saved.
export default function CustomerForm({ initial, onSaved, onClose }) {
  const editing = Boolean(initial?._id);
  const [f, setF] = useState({
    name: initial?.name || "",
    phone: initial?.phone ? displayPhone(initial.phone) : "",
    email: initial?.email || "",
    address: initial?.address || "",
    notes: initial?.notes || "",
    contactBy: initial?.contactBy || "whatsapp",
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const res = await fetch(editing ? `/api/customers/${initial._id}` : "/api/customers", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) return setError(data.error || "Could not save");
    onSaved(data, { existing: Boolean(data.existing) });
  }

  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={save} aria-labelledby="cf-title">
        <h2 id="cf-title" className="title">{editing ? "Edit customer" : "New customer"}</h2>
        {editing && <div className="small">Customer number {initial.customerNo} stays the same.</div>}
        {error && <div className="error">{error}</div>}
        <div className="field">
          <label className="lbl" htmlFor="cf-name">Full name *</label>
          <input id="cf-name" className="input" value={f.name} onChange={set("name")} required autoFocus />
        </div>
        <div className="grid2">
          <div className="field">
            <label className="lbl" htmlFor="cf-phone">Phone</label>
            <input id="cf-phone" className="input" type="tel" value={f.phone} onChange={set("phone")} placeholder="07700 900123" />
          </div>
          <div className="field">
            <label className="lbl" htmlFor="cf-email">Email</label>
            <input id="cf-email" className="input" type="email" value={f.email} onChange={set("email")} />
          </div>
        </div>
        <div className="field">
          <label className="lbl" htmlFor="cf-address">Home address</label>
          <input id="cf-address" className="input" value={f.address} onChange={set("address")} />
        </div>
        <div className="field">
          <label className="lbl" htmlFor="cf-contact">Contact by</label>
          <select id="cf-contact" className="input" value={f.contactBy} onChange={set("contactBy")}>
            <option value="whatsapp">WhatsApp</option>
            <option value="sms">Text message</option>
            <option value="phone">Phone call</option>
            <option value="email">Email</option>
          </select>
        </div>
        <div className="field">
          <label className="lbl" htmlFor="cf-notes">Comments &amp; instructions</label>
          <textarea id="cf-notes" className="textarea" rows={3} value={f.notes} onChange={set("notes")} placeholder="e.g. Inside leg 31in. Keep original hem on wool." />
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn dark" disabled={saving}>{saving ? "Saving…" : "Save customer"}</button>
        </div>
      </form>
    </div>
  );
}
