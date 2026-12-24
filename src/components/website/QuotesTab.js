"use client";
import { useState } from "react";
import Link from "next/link";
import CustomerForm from "@/components/CustomerForm";
import { toast } from "@/components/Toaster";
import { fmtDateTime } from "@/lib/dates";
import { displayPhone, normalisePhone, whatsappLink } from "@/lib/phone";
import { siteApi, useSiteList, Loading, ConfirmButton } from "./shared";
import MailCheck from "./MailCheck";

const STATUS = { new: ["New", "late"], quoted: ["Quoted", "fit"], accepted: ["Accepted", "ready"], closed: ["Closed", "done"] };
const FILTERS = [["open", "Open"], ...Object.entries(STATUS).map(([k, [label]]) => [k, label]), ["all", "All"]];
const match = (q, f) => f === "all" || (f === "open" ? q.status !== "closed" : q.status === f);

export function ContactLinks({ name, phone, email }) {
  return (
    <>
      {phone && <a className="btn sm" href={`tel:+${normalisePhone(phone)}`}>Call {displayPhone(normalisePhone(phone))}</a>}
      {phone && <a className="btn sm" href={whatsappLink(phone, `Hello ${name}, thank you for contacting Alterique. `)}>WhatsApp</a>}
      {email && <a className="btn sm" href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("Your enquiry to Alterique")}`}>Email {email}</a>}
    </>
  );
}

// Quote requests sent from the website's form.
export default function QuotesTab() {
  const { data, setData, error, reload } = useSiteList("quotes");
  const [filter, setFilter] = useState("open");
  const [adding, setAdding] = useState(null); // the quote whose sender is being saved as a customer
  const [saved, setSaved] = useState({}); // quote id -> the customer it was saved as
  const [busy, setBusy] = useState("");
  const [viewing, setViewing] = useState(null); // photo shown full size, in the page (no new tab on the till)

  if (!data) return <Loading error={error} reload={reload} />;

  async function setStatus(q, status) {
    setBusy(q._id);
    const r = await siteApi(`quotes/${q._id}`, { method: "PATCH", body: { status } });
    setBusy("");
    if (!r.ok) return toast(r.error);
    setData((all) => all.map((x) => (x._id === q._id ? { ...x, status } : x)));
  }

  async function remove(q) {
    setBusy(q._id);
    const r = await siteApi(`quotes/${q._id}`, { method: "DELETE" });
    setBusy("");
    if (!r.ok) return toast(r.error);
    setData((all) => all.filter((x) => x._id !== q._id));
    toast("Quote request deleted");
  }

  const shown = data.filter((q) => match(q, filter));
  return (
    <>
      <MailCheck />
      <div className="row">
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" className="pill" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} · {data.filter((q) => match(q, k)).length}</button>
        ))}
        <button type="button" className="btn" onClick={reload}>Refresh</button>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {shown.length === 0 && <div className="empty">No quote requests here.</div>}
      {shown.map((q) => (
        <article className="card white" key={q._id}>
          <div className="between">
            <div>
              <h2 style={{ fontSize: 18 }}>{q.name}</h2>
              <div className="small">{q.service} · {fmtDateTime(q.createdAt)}</div>
            </div>
            <div className="row">
              <span className={"chip " + (STATUS[q.status]?.[1] || "")}>{STATUS[q.status]?.[0] || q.status}</span>
              <select className="input" style={{ width: 150 }} aria-label={`Status for ${q.name}`} value={q.status} disabled={busy === q._id} onChange={(e) => setStatus(q, e.target.value)}>
                {Object.entries(STATUS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </div>
          </div>
          <div style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{q.description}</div>
          {q.photoUrls?.length > 0 && (
            <div className="row">
              {q.photoUrls.map((u, i) => (
                <button key={i} type="button" className="site-thumb" onClick={() => setViewing({ src: u, alt: `Photo ${i + 1} from ${q.name}` })}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt={`Photo ${i + 1} from ${q.name}`} loading="lazy" />
                </button>
              ))}
            </div>
          )}
          <div className="row">
            <ContactLinks name={q.name} phone={q.phone} email={q.email} />
            {saved[q._id]
              ? <Link className="btn sm outline" href={`/customers/${saved[q._id]._id}`}>Open {saved[q._id].customerNo}</Link>
              : <button type="button" className="btn sm outline" onClick={() => setAdding(q)}>Save as customer</button>}
            <ConfirmButton disabled={busy === q._id} ask="Tap again to delete" onConfirm={() => remove(q)}>Delete</ConfirmButton>
          </div>
        </article>
      ))}
      {adding && (
        <CustomerForm
          initial={{ name: adding.name, phone: adding.phone ? normalisePhone(adding.phone) : "", email: adding.email }}
          onClose={() => setAdding(null)}
          onSaved={(c, { existing }) => {
            setSaved((s) => ({ ...s, [adding._id]: c }));
            setAdding(null);
            toast(existing ? `Already a customer: ${c.customerNo}` : `Saved as ${c.customerNo}`);
          }}
        />
      )}
      {viewing && (
        <div className="modal-back" onClick={() => setViewing(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={viewing.alt} style={{ maxWidth: 900 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={viewing.src} alt={viewing.alt} style={{ width: "100%", maxHeight: "70vh", objectFit: "contain" }} />
            <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn dark" onClick={() => setViewing(null)}>Close</button></div>
          </div>
        </div>
      )}
    </>
  );
}
