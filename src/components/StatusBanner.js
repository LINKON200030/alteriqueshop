"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/http";
import { toast } from "@/components/Toaster";
import { NETWORK_DOWN_HELP, SERVER_DOWN_HELP } from "@/lib/printerHelp";

// The warning bar at the top of every page. Tells staff, in plain words, what is
// wrong and what to do: network dropped, server down, printer agent stopped,
// printer out of paper / cover open / not answering, receipts that failed.
//
// Checks every 15s, every 5s while something is wrong, and immediately when the
// browser reports the network going down or coming back.

const NORMAL_MS = 15_000;
const PROBLEM_MS = 5_000;

const COLOURS = {
  error: { background: "#f8e1de", border: "1px solid #c0392b", color: "#5c1810" },
  warn: { background: "#fbf0d9", border: "1px solid #C9B28A", color: "#5a4210" },
};

function Warning({ w, onRetry, busy }) {
  const [open, setOpen] = useState(w.severity === "error");
  return (
    <div role={w.severity === "error" ? "alert" : "status"} style={{ ...COLOURS[w.severity] || COLOURS.warn, borderRadius: 6, padding: "10px 14px", fontSize: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <strong style={{ flex: "1 1 auto" }}>{w.severity === "error" ? "⚠ " : ""}{w.title}</strong>
        {w.action === "retry" && (
          <button type="button" className="btn sm dark" onClick={onRetry} disabled={busy}>{busy ? "Sending…" : "Retry printing"}</button>
        )}
        {w.steps?.length > 0 && (
          <button type="button" className="btn sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? "Hide steps" : "What to do"}</button>
        )}
      </div>
      {open && w.steps?.length > 0 && (
        <ol style={{ margin: "8px 0 0", paddingLeft: 22, lineHeight: 1.5 }}>
          {w.steps.map((s) => <li key={s}>{s}</li>)}
        </ol>
      )}
      {open && w.address && <div className="small" style={{ marginTop: 6 }}>Printer address: {w.address}{w.detail ? ` · ${w.detail}` : ""}</div>}
    </div>
  );
}

export default function StatusBanner() {
  const [net, setNet] = useState("ok"); // ok | offline | server
  const [warnings, setWarnings] = useState([]);
  const [retrying, setRetrying] = useState(false);
  const timer = useRef(null);
  const wasDown = useRef(false);

  const check = useCallback(async () => {
    clearTimeout(timer.current);
    let next;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      next = "offline";
    } else {
      const res = await api("/api/status", { timeoutMs: 8000 });
      if (res.status === 0) next = "offline";
      else if (res.status === 503 || res.status >= 500) next = "server";
      else {
        next = "ok";
        if (res.ok) setWarnings(res.data.warnings || []);
      }
    }
    setNet(next);
    if (next !== "ok") wasDown.current = true;
    else if (wasDown.current) {
      wasDown.current = false;
      toast("Connection is back — you can carry on");
    }
    const problem = next !== "ok";
    timer.current = setTimeout(check, problem ? PROBLEM_MS : NORMAL_MS);
  }, []);

  useEffect(() => {
    check();
    const onChange = () => check();
    window.addEventListener("online", onChange);
    window.addEventListener("offline", onChange);
    document.addEventListener("visibilitychange", onChange);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("online", onChange);
      window.removeEventListener("offline", onChange);
      document.removeEventListener("visibilitychange", onChange);
    };
  }, [check]);

  async function retry() {
    setRetrying(true);
    const res = await api("/api/print-jobs/retry", { method: "POST", body: {} });
    setRetrying(false);
    toast(res.ok ? `${res.data.requeued || 0} receipt(s) sent to the printer again` : res.error);
    check();
  }

  const shown =
    net === "offline"
      ? [{ key: "net", ...NETWORK_DOWN_HELP }]
      : net === "server"
        ? [{ key: "server", ...SERVER_DOWN_HELP }]
        : warnings;
  if (!shown.length) return null;

  return (
    <div className="no-print status-bar" aria-live="polite">
      {shown.map((w) => <Warning key={w.key + w.title} w={w} onRetry={retry} busy={retrying} />)}
    </div>
  );
}
