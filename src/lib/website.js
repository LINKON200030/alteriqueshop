import { HttpError } from "@/lib/route";

// Server-side link to the public website's API (the separate AlteriqueUk project).
//
// The website keeps its own database: its customers and quotes are shaped
// differently from ours, so the two are never mixed. We only call its API, from
// the server, with a shared token — the browser never sees the token or the address.
//
//   WEBSITE_API_URL    e.g. https://alterique-api.onrender.com
//   WEBSITE_API_TOKEN  same value as POS_API_TOKEN on the website server

// A sleeping free-tier host can take most of a minute to answer the first request.
const TIMEOUT_MS = 65000;

export async function websiteApi(path, { method = "GET", json, form } = {}) {
  const base = (process.env.WEBSITE_API_URL || "").replace(/\/+$/, "");
  const token = process.env.WEBSITE_API_TOKEN || "";
  if (!base || !token) throw new HttpError(503, "The website is not connected yet. Set WEBSITE_API_URL and WEBSITE_API_TOKEN (see OPERATIONS.md).");

  let res;
  try {
    res = await fetch(`${base}/api/admin/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(json !== undefined && { "Content-Type": "application/json" }) },
      body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error("[website] unreachable:", err.message);
    throw new HttpError(502, "The website server is not answering. Wait a minute and try again.");
  }

  const data = await res.json().catch(() => null);
  if (res.ok) return data;
  // Never pass a 401 on: the till would think the staff session had ended.
  if (res.status === 401) throw new HttpError(502, "The website refused the connection. WEBSITE_API_TOKEN must match POS_API_TOKEN on the website server.");
  if (res.status === 404 && !data) throw new HttpError(502, "The website server needs updating before this will work.");
  if (res.status >= 500 && res.status !== 503) console.error("[website]", method, path, res.status, data?.error);
  throw new HttpError(res.status >= 500 ? 502 : res.status, data?.error || "The website could not do that. Please try again.");
}
