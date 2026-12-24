"use client";
import { useState } from "react";
import Link from "next/link";
import CustomerForm from "@/components/CustomerForm";
import { toast } from "@/components/Toaster";
import { fmtDate } from "@/lib/dates";
import { normalisePhone } from "@/lib/phone";
import { ContactLinks } from "./QuotesTab";
import { siteApi, useSiteList, Loading, ConfirmButton } from "./shared";

// The website's own customer list (people who sent a quote or message through
// alterique.co.uk, plus any added by hand). It lives in the website's database,
// not ours: "Save as shop customer" copies one into the shop's customers.
const EMPTY = { name: "", phone: "", email: "", address: "", comment: "" };
const has = (c, q) => [c.name, c.phone, c.email, c.address, c.comment].some((v) => String(v || "").toLowerCase().includes(q));

export default function CustomersTab({ onDirty }) {
  const { data, setData, error, reload } = useSiteList("customers");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(null); // {} for a new one, or the customer being edited
  const [copying, setCopying] = useState(null); // website customer being saved into the shop
  const [saved, setSaved] = useState({}); // website id -> shop customer
  const [busy, setBusy] = useState("");

  if (!data) return <Loading error={error} reload={reload} />;

  async function remove(c) {
    setBusy(c._id);
    const r = await siteApi(`customers/${c._id}`, { method: "DELETE" });
    setBusy("");
    if (!r.ok) return toast(r.error);
    setData((all) => all.filter((x) => x._id !== c._id));
    toast("Removed from the website's list");
  }

  async function merge() {
    setBusy("merge");
    const r = await siteApi("customers/merge-duplicates", { method: "POST", body: {} });
    setBusy("");
    if (!r.ok) return toast(r.error);
    toast(r.data?.removed ? `Merged: ${r.data.removed} duplicate${r.data.removed === 1 ? "" : "s"} folded in` : "No duplicates found");
    reload();
  }

  const needle = q.trim().toLowerCase();
  const shown = needle ? data.filter((c) => has(c, needle)) : data;
  return (
    <>
      <div className="row">
        <input className="input" style={{ flex: "1 1 320px" }} placeholder="Search name, phone or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search website customers" />
        <button type="button" className="btn dark" onClick={() => setEditing({})}>+ Add customer</button>
        <ConfirmButton disabled={busy === "merge"} ask="Tap again to merge" onConfirm={merge}>Merge duplicates</ConfirmButton>
        <button type="button" className="btn" onClick={reload}>Refresh</button>
      </div>
      <div className="small">
        {data.length} on the website&apos;s list. People who send a quote request are added by themselves; the same phone or email is never added twice.
      </div>
      {!shown.length && <div className="empty">{needle ? "No one matches that search." : "No website customers yet."}</div>}
      {shown.map((c) => (
        <article className="card white" key={c._id}>
          <div className="between">
            <div>
              <h2 style={{ fontSize: 18 }}>{c.name}</h2>
              <div className="small">{[c.phone, c.email, c.address].filter(Boolean).join(" · ") || "No contact details"} · added {fmtDate(c.createdAt, { day: "numeric", month: "short", year: "numeric" })}</div>
            </div>
          </div>
          {c.comment === "website"
            ? <div className="small">Added by the website when they sent a quote request.</div>
            : c.comment && <div className="note" style={{ whiteSpace: "pre-line" }}>{c.comment}</div>}
          <div className="row">
            <ContactLinks name={c.name} phone={c.phone} email={c.email} />
            <button type="button" className="btn sm" onClick={() => setEditing(c)}>Edit</button>
            {saved[c._id]
              ? <Link className="btn sm outline" href={`/customers/${saved[c._id]._id}`}>Open {saved[c._id].customerNo}</Link>
              : <button type="button" className="btn sm outline" onClick={() => setCopying(c)}>Save as shop customer</button>}
            <ConfirmButton disabled={busy === c._id} ask="Tap again to remove" onConfirm={() => remove(c)}>Remove</ConfirmButton>
          </div>
        </article>
      ))}
      {editing && (
        <SiteCustomerForm
          initial={editing}
          onDirty={onDirty}
          onClose={() => { setEditing(null); onDirty?.(false); }}
          onSaved={(c) => {
            setData((all) => (editing._id ? all.map((x) => (x._id === c._id ? c : x)) : [c, ...all]));
            setEditing(null);
            onDirty?.(false);
            toast(editing._id ? "Saved on the website" : "Added to the website's list");
          }}
        />
      )}
      {copying && (
        <CustomerForm
          initial={{ name: copying.name, phone: copying.phone ? normalisePhone(copying.phone) : "", email: copying.email, address: copying.address, notes: copying.comment && copying.comment !== "website" ? copying.comment : "From the website" }}
          onClose={() => setCopying(null)}
          onSaved={(c, { existing }) => {
            setSaved((s) => ({ ...s, [copying._id]: c }));
            setCopying(null);
            toast(existing ? `Already a shop customer: ${c.customerNo}` : `Saved as ${c.customerNo}`);
          }}
        />
      )}
    </>
  );
}

function SiteCustomerForm({ initial, onSaved, onClose, onDirty }) {
  const editing = Boolean(initial._id);
  const [f, setF] = useState({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, initial[k] || ""])) });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); onDirty?.(true); };

  async function save(e) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    const r = await siteApi(editing ? `customers/${initial._id}` : "customers", { method: editing ? "PUT" : "POST", body: f });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved(r.data);
  }

  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={save} aria-labelledby="wc-title">
        <h2 id="wc-title" className="title">{editing ? "Edit website customer" : "Add website customer"}</h2>
        {error && <div className="error" role="alert">{error}</div>}
        <div className="field">
          <label className="lbl" htmlFor="wc-name">Name *</label>
          <input id="wc-name" className="input" value={f.name} onChange={set("name")} required maxLength={200} autoFocus />
        </div>
        <div className="grid2">
          <div className="field">
            <label className="lbl" htmlFor="wc-phone">Phone</label>
            <input id="wc-phone" className="input" type="tel" value={f.phone} onChange={set("phone")} maxLength={40} />
          </div>
          <div className="field">
            <label className="lbl" htmlFor="wc-email">Email</label>
            <input id="wc-email" className="input" type="email" value={f.email} onChange={set("email")} maxLength={200} />
          </div>
        </div>
        <div className="field">
          <label className="lbl" htmlFor="wc-address">Address</label>
          <input id="wc-address" className="input" value={f.address} onChange={set("address")} maxLength={500} />
        </div>
        <div className="field">
          <label className="lbl" htmlFor="wc-comment">Comment</label>
          <textarea id="wc-comment" className="textarea" rows={3} value={f.comment} onChange={set("comment")} maxLength={2000} />
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn dark" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </div>
  );
}
