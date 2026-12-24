"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Prints a document on the shop's laser printer (the Windows default printer)
// through the browser, WITHOUT opening a tab or a print window.
//
// The till runs Chrome with --kiosk-printing, so window.print() sends the page
// straight to the default printer. To print just one document, it is drawn into
// a sheet at the end of <body>, and while printing everything else on the page
// is hidden. The page size is set here, per document (A5 or A4), with real
// margins, because there is no print window in which anyone could choose it.
//
// If the laser printer is off or jammed, Windows just holds the job in its queue;
// window.print() still returns at once, so nothing on the till waits for it.

export const PAPER = {
  A5: { size: "A5 portrait", margin: "12mm 12mm 14mm" },
  A4: { size: "A4 portrait", margin: "16mm 16mm 18mm" },
};

export function PrintSheet({ paper = "A4", children, onDone }) {
  const [host, setHost] = useState(null);
  const done = useRef(false);

  useEffect(() => {
    const el = document.createElement("div");
    el.className = "print-doc paper-" + paper.toLowerCase();
    document.body.append(el);
    const style = document.createElement("style");
    style.textContent = `@page { size: ${PAPER[paper].size}; margin: ${PAPER[paper].margin}; }`;
    document.head.append(style);
    document.documentElement.classList.add("printing-doc");
    setHost(el);

    const finish = () => {
      if (done.current) return;
      done.current = true;
      onDone?.();
    };
    window.addEventListener("afterprint", finish);
    let cancelled = false;
    // Wait for React to draw the sheet and for the fonts, then print.
    const go = async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      try { await document.fonts?.ready; } catch {}
      if (cancelled) return;
      window.print();
      // Some browsers never fire afterprint in kiosk mode; tidy up anyway.
      setTimeout(finish, 1500);
    };
    go();

    return () => {
      cancelled = true;
      window.removeEventListener("afterprint", finish);
      document.documentElement.classList.remove("printing-doc");
      style.remove();
      el.remove();
    };
  }, [paper]); // eslint-disable-line react-hooks/exhaustive-deps

  return host ? createPortal(children, host) : null;
}

// "Print on paper" dialog: choose A5 or A4, then it prints. `render(paper)`
// returns the document to print.
export function PaperDialog({ title, sub, render, onClose, papers = ["A5", "A4"] }) {
  const [printing, setPrinting] = useState(null);
  return (
    <div className="modal-back no-print" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="pp-title">
        <h2 id="pp-title" className="title">{title}</h2>
        {sub && <div className="small">{sub}</div>}
        <div className="small">Prints on the office laser printer. Choose the paper size:</div>
        <div className="paper-choice">
          {papers.map((p) => (
            <button key={p} type="button" className="btn dark paper-btn" disabled={Boolean(printing)} onClick={() => setPrinting(p)}>
              <span className={"paper-icon " + p.toLowerCase()} aria-hidden="true" />
              {printing === p ? "Printing…" : `Print ${p}`}
            </button>
          ))}
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
      {printing && (
        <PrintSheet paper={printing} onDone={() => { setPrinting(null); onClose(); }}>
          {render(printing)}
        </PrintSheet>
      )}
    </div>
  );
}
