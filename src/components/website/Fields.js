"use client";
import { useId, useState } from "react";
import { uploadPicture } from "@/lib/picture";

// Draws the editing form for a website section. The website's API describes its
// own fields (server/utils/siteContent.js in the website project), so a field
// added there appears here without changing the shop system.
//
// While a picture uploads, onBusy(true) lets the parent lock the form: rows
// cannot move and nothing else can be typed until the picture has landed.

export function PictureField({ label, value, onChange, onBusy, optional }) {
  const id = useId();
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);

  async function choose(e) {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same file can be chosen again
    if (!file) return;
    setError("");
    setUploading(true);
    onBusy(true);
    const r = await uploadPicture(file);
    setUploading(false);
    onBusy(false);
    if (!r.ok) return setError(r.error);
    onChange({ tone: value?.tone || "linen", label: value?.label || "", key: r.data.key, src: r.data.src });
  }

  const has = Boolean(value?.key || value?.src);
  return (
    <div className="field">
      <span className="lbl">{label}</span>
      <div className="site-pic">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {value?.src ? <img src={value.src} alt="" /> : <div className="none">{has ? "Saved" : "No picture"}</div>}
        <div className="grow" style={{ flexBasis: 200, gap: 8 }}>
          <div className="row">
            <input id={id} className="sr-only" type="file" accept="image/*" onChange={choose} />
            <label className="btn sm outline" htmlFor={id}>{uploading ? "Uploading…" : has ? "Change picture" : "Choose picture"}</label>
            {optional && has && <button type="button" className="btn sm" onClick={() => onChange(null)}>Remove</button>}
          </div>
          {has && (
            <input
              className="input"
              aria-label={`${label}: describe the picture`}
              placeholder="Describe the picture"
              maxLength={200}
              value={value.label || ""}
              onChange={(e) => onChange({ ...value, label: e.target.value })}
            />
          )}
          {error && <div className="error" role="alert">{error}</div>}
        </div>
      </div>
    </div>
  );
}

// An empty value of the right shape, for "Add" on a list.
function blank(field) {
  switch (field.type) {
    case "checkbox": return false;
    case "select": return field.options[0].value;
    case "image": return null;
    case "list": case "paragraphs": case "choices": return [];
    case "group": return blankRow(field.fields);
    default: return "";
  }
}
const blankRow = (fields) => Object.fromEntries(fields.map((f) => [f.name, blank(f)]));

function useRows(value, onChange) {
  const rows = value || [];
  return {
    rows,
    set: (i, v) => onChange(rows.map((r, j) => (j === i ? v : r))),
    add: (v) => onChange([...rows, v]),
    remove: (i) => onChange(rows.filter((_, j) => j !== i)),
    move: (from, to) => {
      const next = [...rows];
      next.splice(to, 0, ...next.splice(from, 1));
      onChange(next);
    },
  };
}

function RowTools({ i, count, move, remove, name }) {
  return (
    <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
      <button type="button" className="qty" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${name} up`}>↑</button>
      <button type="button" className="qty" disabled={i === count - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${name} down`}>↓</button>
      <button type="button" className="x" onClick={() => remove(i)} aria-label={`Remove ${name}`}>×</button>
    </span>
  );
}

function ListField({ field, value, onChange, onBusy }) {
  const { rows, set, add, remove, move } = useRows(value, onChange);
  return (
    <div className="field" style={{ gap: 10 }}>
      <span className="lbl">{field.label}</span>
      {rows.map((row, i) => {
        const name = `${field.itemLabel} ${i + 1}`;
        return (
          <div className="card white" key={i}>
            <div className="between">
              <span className="small">{name}</span>
              <RowTools i={i} count={rows.length} move={move} remove={remove} name={name} />
            </div>
            <Fields fields={field.fields} value={row} onChange={(v) => set(i, v)} onBusy={onBusy} />
          </div>
        );
      })}
      {rows.length < field.max && (
        <div><button type="button" className="btn sm dashed" onClick={() => add(blankRow(field.fields))}>+ Add {field.itemLabel.toLowerCase()}</button></div>
      )}
    </div>
  );
}

function ParagraphsField({ field, value, onChange }) {
  const { rows, set, add, remove, move } = useRows(value, onChange);
  return (
    <div className="field">
      <span className="lbl">{field.label}</span>
      {rows.map((text, i) => (
        <div className="row" key={i} style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
          <textarea className="textarea" aria-label={`${field.label} ${i + 1}`} rows={Math.min(6, 1 + Math.ceil(text.length / 80))} value={text} onChange={(e) => set(i, e.target.value)} />
          <RowTools i={i} count={rows.length} move={move} remove={remove} name={`paragraph ${i + 1}`} />
        </div>
      ))}
      {rows.length < field.max && <div><button type="button" className="btn sm dashed" onClick={() => add("")}>+ Add paragraph</button></div>}
    </div>
  );
}

function HoursField({ field, value, onChange }) {
  const { rows, set } = useRows(value, onChange);
  return (
    <div className="field">
      <span className="lbl">{field.label}</span>
      {rows.map((row, i) => (
        <div className="hours-row" key={row.day}>
          <b>{row.day}</b>
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={!row.closed} onChange={(e) => set(i, { ...row, closed: !e.target.checked })} /> Open
          </label>
          <span className="row" style={{ gap: 6, visibility: row.closed ? "hidden" : "visible" }}>
            <input className="input" style={{ width: 120 }} type="time" aria-label={`${row.day} opens`} value={row.open} onChange={(e) => set(i, { ...row, open: e.target.value })} />
            to
            <input className="input" style={{ width: 120 }} type="time" aria-label={`${row.day} closes`} value={row.close} onChange={(e) => set(i, { ...row, close: e.target.value })} />
          </span>
        </div>
      ))}
    </div>
  );
}

function ChoicesField({ field, value, onChange }) {
  const chosen = value || [];
  return (
    <div className="field">
      <span className="lbl">{field.label}</span>
      <div className="row" style={{ gap: 14, fontSize: 14 }}>
        {field.options.map((o) => (
          <label key={o.value} className="row" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={chosen.includes(o.value)}
              onChange={(e) => onChange(e.target.checked ? [...chosen, o.value] : chosen.filter((v) => v !== o.value))}
            /> {o.label}
          </label>
        ))}
      </div>
    </div>
  );
}

function Field({ field, value, onChange, onBusy }) {
  const id = useId();
  const labelled = (control) => (
    <div className="field">
      <label className="lbl" htmlFor={id}>{field.label}</label>
      {control}
    </div>
  );
  const type = (e) => onChange(e.target.value);
  switch (field.type) {
    case "group":
      return (
        <section className="card">
          <h2>{field.label}</h2>
          <Fields fields={field.fields} value={value} onChange={onChange} onBusy={onBusy} />
        </section>
      );
    case "list": return <ListField field={field} value={value} onChange={onChange} onBusy={onBusy} />;
    case "paragraphs": return <ParagraphsField field={field} value={value} onChange={onChange} />;
    case "hours": return <HoursField field={field} value={value} onChange={onChange} />;
    case "choices": return <ChoicesField field={field} value={value} onChange={onChange} />;
    case "image": return <PictureField label={field.label} value={value} onChange={onChange} onBusy={onBusy} optional={!field.required} />;
    case "checkbox":
      return (
        <label className="row" style={{ fontSize: 14 }}>
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /> {field.label}
        </label>
      );
    case "select":
      return labelled(
        <select id={id} className="input" value={value} onChange={type}>
          {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    case "textarea": return labelled(<textarea id={id} className="textarea" rows={field.max <= 120 ? 2 : 3} maxLength={field.max} value={value || ""} onChange={type} />);
    case "text": return labelled(<input id={id} className="input" maxLength={field.max} value={value || ""} onChange={type} />);
    default: return null; // a newer website may have field types this version does not know
  }
}

export default function Fields({ fields, value, onChange, onBusy }) {
  return fields.map((f) => (
    <Field key={f.name} field={f} value={value?.[f.name]} onChange={(v) => onChange({ ...value, [f.name]: v })} onBusy={onBusy} />
  ));
}
