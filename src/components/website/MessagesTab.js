"use client";
import { useState } from "react";
import { toast } from "@/components/Toaster";
import { fmtDateTime } from "@/lib/dates";
import { ContactLinks } from "./QuotesTab";
import { siteApi, useSiteList, Loading, ConfirmButton } from "./shared";

// Messages sent from the website's contact page.
export default function MessagesTab() {
  const { data, setData, error, reload } = useSiteList("messages");
  const [busy, setBusy] = useState("");
  if (!data) return <Loading error={error} reload={reload} />;

  async function remove(m) {
    setBusy(m._id);
    const r = await siteApi(`messages/${m._id}`, { method: "DELETE" });
    setBusy("");
    if (!r.ok) return toast(r.error);
    setData((all) => all.filter((x) => x._id !== m._id));
    toast("Message deleted");
  }

  if (!data.length) return <div className="empty">No messages.</div>;
  return data.map((m) => (
    <article className="card white" key={m._id}>
      <div>
        <h2 style={{ fontSize: 18 }}>{m.name}</h2>
        <div className="small">{fmtDateTime(m.createdAt)}</div>
      </div>
      <div style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{m.message}</div>
      <div className="row">
        <ContactLinks name={m.name} phone={m.phone} email={m.email} />
        <ConfirmButton disabled={busy === m._id} ask="Tap again to delete" onConfirm={() => remove(m)}>Delete</ConfirmButton>
      </div>
    </article>
  ));
}
