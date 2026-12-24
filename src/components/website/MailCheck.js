"use client";
import { useState } from "react";
import { toast } from "@/components/Toaster";
import { fmtDateTime } from "@/lib/dates";
import { siteApi, useSiteList } from "./shared";

// Are the website's quote-request emails reaching the owner? Shown above the
// quote requests, with a button that sends a real test email the same way.
export default function MailCheck() {
  const { data, error, reload } = useSiteList("mail");
  const [sending, setSending] = useState(false);
  if (error) return null; // the quote list below already explains a connection problem
  if (!data) return null;

  async function test() {
    setSending(true);
    const r = await siteApi("mail/test", { method: "POST", body: {} });
    setSending(false);
    if (!r.ok) return toast(`Test email failed: ${r.error}`);
    toast(`Test email sent to ${r.data?.to || data.notify}. Check the inbox.`);
    reload();
  }

  const ok = data.configured && !data.problem && !data.lastError;
  return (
    <div className={"card " + (ok ? "" : "white")} style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12, padding: "12px 16px" }} aria-label="Website email">
      <span className={"chip " + (ok ? "ready" : "late")}>{ok ? "Email working" : data.configured ? "Email problem" : "Email not set up"}</span>
      <span className="small" style={{ flex: "1 1 300px" }}>
        {data.configured
          ? <>New quote requests are emailed to <b>{data.notify || "—"}</b>{data.provider ? ` through ${data.provider}` : ""}.
              {data.lastSentAt ? ` Last sent ${fmtDateTime(data.lastSentAt)}.` : ""}
              {data.lastError || data.problem ? ` Last problem: ${data.lastError || data.problem}` : ""}</>
          : <>The website cannot email you about new quote requests yet{data.problem ? `: ${data.problem}` : ""}. They still appear here.</>}
      </span>
      {data.configured && <button type="button" className="btn sm" disabled={sending} onClick={test}>{sending ? "Sending…" : "Send a test email"}</button>}
    </div>
  );
}
