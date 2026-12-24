"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/http";

// The website server may be asleep, so allow it a minute to answer.
export const siteApi = (path, opts) => api(`/api/website/${path}`, { timeoutMs: 75000, ...opts });

// Loads one list from the website: { data, setData, error, reload }.
export function useSiteList(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    setError("");
    const r = await siteApi(path);
    if (r.ok) setData(r.data);
    else setError(r.error);
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, setData, error, reload };
}

export function Loading({ error, reload }) {
  if (!error) return <div className="small">Loading from the website… this can take up to a minute the first time.</div>;
  return (
    <div className="card">
      <div className="error" role="alert">{error}</div>
      <div className="row"><button type="button" className="btn outline" onClick={reload}>Try again</button></div>
    </div>
  );
}

// Deleting takes two taps: the button asks, and forgets after a few seconds.
export function ConfirmButton({ children, ask, onConfirm, disabled }) {
  const [armed, setArmed] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  function click() {
    clearTimeout(timer.current);
    if (armed) {
      setArmed(false);
      return onConfirm();
    }
    setArmed(true);
    timer.current = setTimeout(() => setArmed(false), 4000);
  }
  return (
    <button type="button" className={"btn sm" + (armed ? " armed" : "")} onClick={click} disabled={disabled}>
      {armed ? ask : children}
    </button>
  );
}

// Warns before unsaved edits are lost: closing or reloading the page, or
// following a link such as the side menu (which does not reload the page).
export function useLeaveWarning(dirty) {
  useEffect(() => {
    if (!dirty) return;
    const stop = (e) => e.preventDefault();
    const onLink = (e) => {
      const a = e.target.closest?.("a[href]");
      if (!a || a.target === "_blank" || a.origin !== window.location.origin) return;
      if (window.confirm("You have changes that are not saved. Leave and lose them?")) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("beforeunload", stop);
    window.addEventListener("click", onLink, true); // before Next.js follows the link
    return () => {
      window.removeEventListener("beforeunload", stop);
      window.removeEventListener("click", onLink, true);
    };
  }, [dirty]);
}
