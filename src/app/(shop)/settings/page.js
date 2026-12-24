"use client";
import { useEffect, useState } from "react";
import { toast } from "@/components/Toaster";
import { api } from "@/lib/http";
import { printerHelp } from "@/lib/printerHelp";
import { fmtDateTime } from "@/lib/dates";

// Technical alerts emailed to the owner, and a button to prove email works.
function AlertsCard() {
  const [a, setA] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => api("/api/alerts").then((r) => r.ok && setA(r.data));
  useEffect(() => { load(); }, []);
  async function test() {
    setBusy(true);
    const r = await api("/api/alerts", { method: "POST", body: { test: true }, timeoutMs: 30000 });
    setBusy(false);
    toast(r.ok ? "Test alert sent — check the inbox" : r.error);
  }
  if (!a) return null;
  const active = a.alerts.filter((x) => x.active);
  return (
    <div className="card">
      <div className="between">
        <span className="lbl">Technical alerts by email</span>
        <span className={"chip " + (a.mail.configured && a.mail.recipients.length ? "ready" : "late")}>
          {a.mail.configured && a.mail.recipients.length ? `On · ${a.mail.recipients.join(", ")}` : !a.mail.recipients.length ? "No ALERT_EMAIL set" : "Email (SMTP) not set up"}
        </span>
      </div>
      <div className="small">
        Printer and agent problems are emailed during shop hours ({a.mail.hours}); database and server faults at any time.
        One email when it starts, a reminder every 2 hours, and one when it is fixed.
      </div>
      {active.length > 0 ? (
        active.map((x) => <div key={x._id} className="error"><b>{x.subject}</b> · since {fmtDateTime(x.since)}</div>)
      ) : (
        <div className="small">No problems right now.</div>
      )}
      <div className="row"><button type="button" className="btn outline" onClick={test} disabled={busy}>{busy ? "Sending…" : "Send a test alert"}</button></div>
    </div>
  );
}

// The agent checks in every couple of seconds whether or not there is work, so
// a minute of silence means it has stopped — prints would pile up unnoticed.
function PrinterStatus({ p }) {
  if (!p) return <span className="chip">Checking…</span>;
  const seen = p.agentLastSeen ? new Date(p.agentLastSeen).getTime() : 0;
  const mins = seen ? Math.round((Date.now() - seen) / 60000) : null;
  if (!seen) return <span className="chip late">Agent never seen</span>;
  if (Date.now() - seen > 60_000) return <span className="chip late">Agent offline · last seen {mins < 1 ? "under a minute" : `${mins} min`} ago</span>;
  const help = printerHelp(p.printerState);
  return (
    <span className="row" style={{ gap: 6 }}>
      <span className="chip ready">Agent online{p.agentName ? ` · ${p.agentName}` : ""}</span>
      <span className={"chip " + (help.severity === "ok" ? "ready" : help.severity === "warn" ? "fit" : "late")}>{help.title}{p.printerAddress ? ` · ${p.printerAddress}` : ""}</span>
    </span>
  );
}

export default function SettingsPage() {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [printer, setPrinter] = useState(null);

  async function loadPrinter() {
    const res = await fetch("/api/print-jobs");
    if (res.ok) setPrinter(await res.json());
  }
  useEffect(() => {
    loadPrinter();
    const t = setInterval(loadPrinter, 5000); // keep the agent status live
    return () => clearInterval(t);
  }, []);

  async function retryFailed() {
    const res = await fetch("/api/print-jobs/retry", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast("Could not requeue");
    toast(d.requeued ? `${d.requeued} job${d.requeued === 1 ? "" : "s"} back in the queue` : "Nothing to retry");
    loadPrinter();
  }

  async function testPrint() {
    const res = await fetch("/api/print-jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "test" }),
    });
    if (!res.ok) return toast("Could not queue the test page");
    toast("Test page queued — it should print within a couple of seconds");
    loadPrinter();
  }

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => setS({ ...d, addressText: (d.addressLines || []).join("\n") }))
      .catch(() => toast("Could not load settings"));
  }, []);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...s, addressLines: s.addressText.split("\n") }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return toast(data.error || "Could not save");
    setS({ ...data, addressText: (data.addressLines || []).join("\n") });
    toast("Shop details saved — receipts will use them straight away");
  }

  if (!s) return <div className="small">Loading…</div>;
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value });

  return (
    <>
      <header className="head">
        <div>
          <div className="eyebrow">Settings</div>
          <h1 className="serif">Shop details</h1>
        </div>
        <div className="small">These appear at the top and bottom of every printed slip.</div>
      </header>

      <form className="split" onSubmit={save} style={{ alignItems: "flex-start" }}>
        <section className="grow">
          <div className="card">
            <div className="field">
              <label className="lbl" htmlFor="shopName">Shop name</label>
              <input id="shopName" className="input" required value={s.shopName || ""} onChange={set("shopName")} />
            </div>
            <div className="field">
              <label className="lbl" htmlFor="address">Address — one line per row</label>
              <textarea id="address" className="textarea" rows={4} value={s.addressText} onChange={set("addressText")} placeholder={"12 High Street\nLondon\nSE16 1AA"} />
            </div>
            <div className="grid2">
              <div className="field">
                <label className="lbl" htmlFor="phone">Phone</label>
                <input id="phone" className="input" value={s.phone || ""} onChange={set("phone")} placeholder="020 7946 0123" />
              </div>
              <div className="field">
                <label className="lbl" htmlFor="email">Email</label>
                <input id="email" className="input" type="email" value={s.email || ""} onChange={set("email")} />
              </div>
            </div>
            <div className="grid2">
              <div className="field">
                <label className="lbl" htmlFor="website">Website</label>
                <input id="website" className="input" value={s.website || ""} onChange={set("website")} placeholder="alterique.co.uk" />
              </div>
              <div className="field">
                <label className="lbl" htmlFor="vat">VAT number</label>
                <input id="vat" className="input" value={s.vatNumber || ""} onChange={set("vatNumber")} placeholder="GB 123 4567 89" />
              </div>
            </div>
          </div>

          <div className="card">
            <div className="field">
              <label className="lbl" htmlFor="notice">Collection notice (customer copy)</label>
              <input id="notice" className="input" value={s.collectionNotice || ""} onChange={set("collectionNotice")} />
            </div>
            <div className="field">
              <label className="lbl" htmlFor="footer">Receipt footer</label>
              <textarea id="footer" className="textarea" rows={2} value={s.receiptFooter || ""} onChange={set("receiptFooter")} />
            </div>
          </div>

          <div className="row">
            <button type="submit" className="btn dark" disabled={busy}>{busy ? "Saving…" : "Save shop details"}</button>
          </div>

          <div className="card">
            <div className="between">
              <span className="lbl">Roll printer (receipts, tags, daily report)</span>
              <PrinterStatus p={printer} />
            </div>
            <div className="small">
              The shop&apos;s print agent collects jobs from here and prints them directly — staff never see a print dialog.
            </div>
            {printer?.failed > 0 && (
              <div className="error">
                {printer.failed} print job{printer.failed === 1 ? "" : "s"} failed. Check the printer has paper and is switched on, then put them back in the queue.
              </div>
            )}
            <div className="row">
              <button type="button" className="btn outline" onClick={testPrint}>Print a test page</button>
              {printer?.failed > 0 && <button type="button" className="btn" onClick={retryFailed}>Retry {printer.failed} failed</button>}
              {printer?.waiting > 0 && <span className="small">{printer.waiting} waiting in the queue</span>}
            </div>
          </div>

          <AlertsCard />
        </section>

        {/* Live preview of the slip head, so the owner sees the result before printing */}
        <aside className="aside" aria-label="Receipt preview">
          <h2 className="serif" style={{ fontSize: 24 }}>Receipt preview</h2>
          <div className="slip" style={{ width: "100%", border: "1px solid var(--line)" }}>
            <div style={{ textAlign: "center" }}>
              <div className="big">{s.shopName || "Alterique"}</div>
              {(s.addressText || "").split("\n").filter(Boolean).map((l, i) => <div key={i}>{l}</div>)}
              {s.phone && <div>{s.phone}</div>}
              {s.website && <div>{s.website}</div>}
              {s.vatNumber && <div>VAT {s.vatNumber}</div>}
            </div>
            <hr />
            <div className="r"><span>A-10001</span><span>Tue 15 Dec</span></div>
            <div className="r"><span>1× Trouser shortening</span><span>£22.00</span></div>
            <hr />
            <div className="r"><strong>Total</strong><strong>£22.00</strong></div>
            <hr />
            {s.collectionNotice && <div style={{ textAlign: "center" }}>{s.collectionNotice}</div>}
            {s.receiptFooter && <div style={{ textAlign: "center" }}>{s.receiptFooter}</div>}
          </div>
        </aside>
      </form>
    </>
  );
}
