"use client";
import { useState } from "react";
import { toast } from "@/components/Toaster";
import { fmtDateTime } from "@/lib/dates";
import Fields from "./Fields";
import { siteApi, useSiteList, Loading, ConfirmButton, useLeaveWarning } from "./shared";

// Website text and pictures, one section at a time. Unsaved edits are kept per
// section, so looking at another section does not lose them.
export default function PagesTab({ onDirty }) {
  const { data, setData, error, reload } = useSiteList("content");
  const [key, setKey] = useState("home");
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState("");
  useLeaveWarning(Object.keys(drafts).length > 0);

  if (!data) return <Loading error={error} reload={reload} />;
  const section = data.find((s) => s.key === key) || data[0];
  const edited = drafts[section.key] !== undefined;
  const value = edited ? drafts[section.key] : section.value;
  const busy = saving || uploading;

  function setDraft(k, v) {
    const next = { ...drafts };
    if (v === undefined) delete next[k];
    else next[k] = v;
    setDrafts(next);
    onDirty(Object.keys(next).length > 0);
  }

  async function send(opts, done) {
    setSaving(true);
    setProblem("");
    const r = await siteApi(`content/${section.key}`, opts);
    setSaving(false);
    if (!r.ok) return setProblem(r.error);
    setData(data.map((s) => (s.key === section.key ? r.data : s)));
    setDraft(section.key, undefined);
    toast(done);
  }

  function save(e) {
    e.preventDefault();
    send({ method: "PUT", body: { value, version: section.version } }, "Saved — the website updates within a few minutes");
  }

  // Drops the unsaved edits and fetches the latest saved version.
  function discard() {
    setProblem("");
    setDraft(section.key, undefined);
    reload();
  }

  const groups = [...new Set(data.map((s) => s.group || ""))];
  return (
    <div className="split">
      <nav className="card site-nav" aria-label="Website sections">
        {groups.map((g) => (
          <div key={g} className="field">
            {g && <span className="eyebrow">{g}</span>}
            {data.filter((s) => (s.group || "") === g).map((s) => (
              <button key={s.key} type="button" disabled={busy} aria-pressed={s.key === section.key} onClick={() => { setKey(s.key); setProblem(""); }}>
                {s.title}
                {drafts[s.key] !== undefined && <span className="chip fit">Not saved</span>}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <form className="grow" onSubmit={save} key={section.key}>
        <div>
          <h2 className="serif" style={{ fontSize: 28 }}>{section.title}</h2>
          <div className="small">{section.help} {section.updatedAt ? `Last changed ${fmtDateTime(section.updatedAt)}.` : "Showing the original text."}</div>
        </div>
        <fieldset disabled={busy} className="site-form">
          <Fields fields={section.fields} value={value} onChange={(v) => setDraft(section.key, v)} onBusy={setUploading} />
        </fieldset>
        <div className="site-save">
          {(problem || error) && <div className="error" role="alert" style={{ flexBasis: "100%" }}>{problem || error}</div>}
          <button type="submit" className="btn dark" disabled={busy || !edited}>{saving ? "Saving…" : uploading ? "Uploading picture…" : "Save to website"}</button>
          {edited && <button type="button" className="btn" disabled={busy} onClick={discard}>Undo my changes</button>}
          {section.version > 0 && !edited && (
            <ConfirmButton disabled={busy} ask="Tap again to lose all edits here" onConfirm={() => send({ method: "DELETE" }, "Back to the original")}>Go back to the original</ConfirmButton>
          )}
        </div>
      </form>
    </div>
  );
}
