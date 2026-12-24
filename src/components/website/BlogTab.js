"use client";
import { useState } from "react";
import { toast } from "@/components/Toaster";
import { londonYMD } from "@/lib/dates";
import { bodyToText, textToBody, slugify, readTime } from "@/lib/blogText";
import { PictureField } from "./Fields";
import { siteApi, useSiteList, Loading, ConfirmButton, useLeaveWarning } from "./shared";

const SERVICES = [
  ["", "None"],
  ["alterations", "Clothing alterations"],
  ["dry-cleaning", "Dry cleaning"],
  ["bridal", "Bridal"],
  ["curtains", "Curtains"],
  ["soft-furnishings", "Soft furnishings"],
];

const today = () => {
  const { y, m, d } = londonYMD();
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

const toForm = (p) => ({
  title: p?.title || "",
  category: p?.category || "",
  date: p?.date || today(),
  excerpt: p?.excerpt || "",
  image: p?.image?.src || p?.image?.key ? p.image : null,
  relatedService: p?.relatedService || "",
  published: p ? p.published !== false : true,
  text: bodyToText(p?.body),
});

// Always the whole post: the website replaces every field it is sent.
const toPost = (f, post) => ({
  // The web address is fixed once saved, so links people have shared keep working.
  slug: post?.slug || slugify(f.title),
  title: f.title.trim(),
  category: f.category.trim(),
  date: f.date,
  excerpt: f.excerpt.trim(),
  readTime: readTime(f.text),
  image: f.image || { src: "", key: "", label: "", tone: "linen" },
  relatedService: f.relatedService,
  published: f.published,
  body: textToBody(f.text),
});

function Editor({ post, onSaved, onClose, onDirty }) {
  const [f, setF] = useState(() => toForm(post));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const busy = saving || uploading;
  useLeaveWarning(dirty);

  function put(k, v) {
    setF((x) => ({ ...x, [k]: v }));
    setDirty(true);
    onDirty(true);
  }
  const set = (k) => (e) => put(k, e.target.value);

  async function save(e) {
    e.preventDefault();
    const body = toPost(f, post);
    if (!body.slug) return setError("The title needs some letters or numbers");
    if (!body.body.length) return setError("Write something in the post first");
    setSaving(true);
    setError("");
    const r = await siteApi(post ? `journal/${post._id}` : "journal", { method: post ? "PUT" : "POST", body });
    setSaving(false);
    if (!r.ok) return setError(/slug/i.test(r.error || "") ? "There is already a post with this title — change the title a little" : r.error);
    toast(f.published ? "Saved — on the website within a few minutes" : "Saved as a draft");
    onSaved(r.data);
  }

  return (
    <form className="grow" onSubmit={save} style={{ flex: "0 0 auto" }}>
      <h2 className="serif" style={{ fontSize: 28 }}>{post ? "Edit post" : "New post"}</h2>
      <fieldset disabled={busy} className="site-form">
        <div className="field">
          <label className="lbl" htmlFor="bp-title">Title *</label>
          <input id="bp-title" className="input" required maxLength={200} value={f.title} onChange={set("title")} />
        </div>
        <div className="grid2">
          <div className="field">
            <label className="lbl" htmlFor="bp-cat">Category</label>
            <input id="bp-cat" className="input" maxLength={60} placeholder="Garment care" value={f.category} onChange={set("category")} />
          </div>
          <div className="field">
            <label className="lbl" htmlFor="bp-date">Date *</label>
            <input id="bp-date" className="input" type="date" required value={f.date} onChange={set("date")} />
          </div>
        </div>
        <PictureField label="Picture" value={f.image} onChange={(v) => put("image", v)} onBusy={setUploading} optional />
        <div className="field">
          <label className="lbl" htmlFor="bp-ex">Short summary (shown in the list and on Google)</label>
          <textarea id="bp-ex" className="textarea" rows={2} maxLength={500} value={f.excerpt} onChange={set("excerpt")} />
        </div>
        <div className="field">
          <label className="lbl" htmlFor="bp-text">Post *</label>
          <textarea id="bp-text" className="textarea" rows={18} value={f.text} onChange={set("text")} aria-describedby="bp-help" />
          <span id="bp-help" className="small">Leave an empty line between paragraphs. Start a line with ## to make it a heading.</span>
        </div>
        <div className="field">
          <label className="lbl" htmlFor="bp-svc">Link to service page</label>
          <select id="bp-svc" className="input" value={f.relatedService} onChange={set("relatedService")}>
            {SERVICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <label className="row" style={{ fontSize: 14 }}>
          <input type="checkbox" checked={f.published} onChange={(e) => put("published", e.target.checked)} /> Show on the website (untick to keep it as a draft)
        </label>
      </fieldset>
      <div className="site-save">
        {error && <div className="error" role="alert" style={{ flexBasis: "100%" }}>{error}</div>}
        <button type="submit" className="btn dark" disabled={busy}>{saving ? "Saving…" : uploading ? "Uploading picture…" : "Save post"}</button>
        {dirty
          ? <ConfirmButton disabled={busy} ask="Tap again to lose your changes" onConfirm={onClose}>Cancel</ConfirmButton>
          : <button type="button" className="btn sm" disabled={busy} onClick={onClose}>Back</button>}
      </div>
    </form>
  );
}

// Blog posts (the website calls this the Journal).
export default function BlogTab({ onDirty }) {
  const { data, setData, error, reload } = useSiteList("journal");
  const [editing, setEditing] = useState(null); // null | "new" | a post
  const [busy, setBusy] = useState("");
  if (!data) return <Loading error={error} reload={reload} />;

  const close = () => { setEditing(null); onDirty(false); };
  const saved = (p) => {
    setData((all) => [p, ...all.filter((x) => x._id !== p._id)].sort((a, b) => (b.date || "").localeCompare(a.date || "")));
    close();
  };
  if (editing) return <Editor post={editing === "new" ? null : editing} onDirty={onDirty} onClose={close} onSaved={saved} />;

  async function remove(p) {
    setBusy(p._id);
    const r = await siteApi(`journal/${p._id}`, { method: "DELETE" });
    setBusy("");
    if (!r.ok) return toast(r.error);
    setData((all) => all.filter((x) => x._id !== p._id));
    toast("Post deleted");
  }

  return (
    <>
      <div><button type="button" className="btn dark" onClick={() => setEditing("new")}>+ New post</button></div>
      {data.length === 0 && <div className="empty">No posts yet.</div>}
      {data.length > 0 && (
        <div className="table-wrap" style={{ flex: "0 0 auto" }}>
          <table>
            <thead><tr><th scope="col">Post</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col" className="num">Actions</th></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p._id}>
                  <th scope="row">{p.title}<div className="sub">{p.category}</div></th>
                  <td style={{ whiteSpace: "nowrap" }}>{p.date ? p.date.split("-").reverse().join("/") : "—"}</td>
                  <td><span className={"chip " + (p.published ? "ready" : "done")}>{p.published ? "On website" : "Draft"}</span></td>
                  <td>
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                      <button type="button" className="btn sm outline" onClick={() => setEditing(p)}>Edit</button>
                      <ConfirmButton disabled={busy === p._id} ask="Tap again to delete" onConfirm={() => remove(p)}>Delete</ConfirmButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
