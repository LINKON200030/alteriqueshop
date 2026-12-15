"use client";
import { useEffect, useState } from "react";

// Call toast("Saved") from anywhere on the client.
export function toast(message) {
  window.dispatchEvent(new CustomEvent("alt-toast", { detail: message }));
}

export default function Toaster() {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let t;
    const on = (e) => {
      setMsg(e.detail);
      clearTimeout(t);
      t = setTimeout(() => setMsg(""), 2600);
    };
    window.addEventListener("alt-toast", on);
    return () => window.removeEventListener("alt-toast", on);
  }, []);
  return (
    <div className={"toast no-print" + (msg ? " show" : "")} role="status" aria-live="polite">
      {msg}
    </div>
  );
}
