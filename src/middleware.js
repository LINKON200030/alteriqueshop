import { NextResponse } from "next/server";
import { COOKIE, readSessionToken, createSessionToken, sessionCookie, REFRESH_AFTER_MS } from "@/lib/auth";

// Everything needs a staff login except the login page itself.
export async function middleware(req) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/login") || pathname.startsWith("/api/login")) return NextResponse.next();
  // The print agent is a machine with no staff session; it presents a bearer
  // token instead, checked inside those routes by src/lib/agentAuth.js.
  if (pathname.startsWith("/api/agent/")) return NextResponse.next();
  // The scheduler that runs the watchdog presents CRON_SECRET, checked in the route.
  if (pathname.startsWith("/api/cron/")) return NextResponse.next();

  const session = await readSessionToken(req.cookies.get(COOKIE)?.value);

  if (session) {
    const res = NextResponse.next();
    // Slide the window while the till is in use, so staff are not signed out
    // mid-shift, but an abandoned session still expires on its own.
    if (Date.now() - session.iat > REFRESH_AFTER_MS) {
      res.cookies.set(COOKIE, await createSessionToken(), sessionCookie());
    }
    return res;
  }

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("next", pathname);
  const res = NextResponse.redirect(url);
  // Drop whatever stale cookie we were sent so the browser stops presenting it.
  res.cookies.set(COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

export const config = { matcher: ["/((?!_next/|favicon.ico).*)"] };
