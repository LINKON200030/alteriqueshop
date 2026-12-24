// Browser-side fetch helper for the till.
//
// Never throws. Always resolves to { ok, status, data, error } so a dropped wifi
// connection, a timeout, or a server error shows a message instead of leaving a
// button stuck on "Saving…".

export async function api(url, { method = "GET", body, raw, timeoutMs = 15000, signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException("timeout", "TimeoutError")), timeoutMs);
  // Let a caller cancel too (e.g. a newer search superseding an older one).
  const onAbort = () => ctrl.abort(signal.reason);
  signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetch(url, {
      method,
      // `raw` is a Blob, sent as it is; the browser sets its type.
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal: ctrl.signal,
    });
    let data = null;
    if (res.status !== 204) data = await res.json().catch(() => null);
    if (res.status === 401 && typeof window !== "undefined" && !url.startsWith("/api/login")) {
      // Session expired: send staff to sign in rather than failing silently.
      window.location.href = "/login?next=" + encodeURIComponent(window.location.pathname);
    }
    return { ok: res.ok, status: res.status, data, error: res.ok ? null : data?.error || `Server error (${res.status})` };
  } catch (err) {
    if (signal?.aborted) return { ok: false, status: 0, data: null, error: null, aborted: true };
    const timedOut = err?.name === "TimeoutError" || ctrl.signal.reason?.name === "TimeoutError";
    return {
      ok: false,
      status: 0,
      data: null,
      error: timedOut ? "The server took too long to answer. Check the connection and try again." : "No connection to the server. Check the internet and try again.",
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

// Saves a file from the server (e.g. a PDF report) to this computer. Like api(),
// it never throws: resolves to { ok, error }.
export async function download(url, { timeoutMs = 60000 } = {}) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 401) window.location.href = "/login?next=" + encodeURIComponent(window.location.pathname);
    if (!res.ok) return { ok: false, error: (await res.json().catch(() => null))?.error || `Server error (${res.status})` };
    const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "download";
    const href = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
    return { ok: true, error: null };
  } catch {
    return { ok: false, error: "Could not download the file. Check the connection and try again." };
  }
}

// Random id for ticket lines and order requests. crypto.randomUUID() exists only
// on HTTPS or localhost; a till opened over plain HTTP on the shop network would
// throw. getRandomValues works everywhere.
export function uid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
