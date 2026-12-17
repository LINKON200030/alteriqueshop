"use client";
import { useEffect, useRef, useState } from "react";
import { displayPhone } from "@/lib/phone";
import { api } from "@/lib/http";

// Search box that suggests customers as you type (name, phone, email or C-number).
export default function CustomerSearch({ onPick, placeholder = "Search name or phone…", id = "cust-search" }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const timer = useRef();

  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 2) { setList([]); return; }
    // Each keystroke cancels the previous search, so a slow answer for "sa"
    // can never overwrite the results for "sarah".
    const ctrl = new AbortController();
    timer.current = setTimeout(async () => {
      const res = await api("/api/customers?q=" + encodeURIComponent(q.trim()), { signal: ctrl.signal });
      if (res.ok) { setList(res.data); setActive(0); setOpen(true); }
    }, 180);
    return () => { clearTimeout(timer.current); ctrl.abort(); };
  }, [q]);

  function pick(c) {
    onPick(c);
    setQ("");
    setList([]);
    setOpen(false);
  }

  function onKey(e) {
    if (!open || !list.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, list.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === "Enter") { e.preventDefault(); pick(list[active]); }
    if (e.key === "Escape") setOpen(false);
  }

  return (
    <div className="suggest">
      <label htmlFor={id} className="sr-only">Search customers</label>
      <input
        id={id}
        className="input"
        type="search"
        autoComplete="off"
        placeholder={placeholder}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKey}
        onFocus={() => list.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        role="combobox"
        aria-expanded={open}
        aria-controls={id + "-list"}
      />
      {open && (
        <ul id={id + "-list"} role="listbox">
          {list.length === 0 && <li className="small" style={{ padding: "10px 12px" }}>No customer found — add a new one.</li>}
          {list.map((c, i) => (
            <li key={c._id}>
              <button type="button" role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
                <span><b>{c.name}</b> <span className="sub">{c.customerNo}</span></span>
                <span className="sub">{displayPhone(c.phone) || c.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
