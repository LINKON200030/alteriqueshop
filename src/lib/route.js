import { NextResponse, after } from "next/server";
import { raiseAlert } from "@/lib/alerts";

// Wraps an API route handler so that any thrown error becomes a JSON answer the
// till can show, instead of an HTML 500 page that breaks `res.json()` on the client.
//
//   export const POST = route(async (req, ctx) => { ... });

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Sends the alert email after the response has gone back to the till. On Vercel a
// function is frozen as soon as it answers, so an email started without after()
// can be dropped halfway. Outside a request (scripts, tests) it just runs.
function inBackground(task) {
  try {
    after(task);
  } catch {
    Promise.resolve().then(task).catch(() => {});
  }
}

function isDbDown(err) {
  const n = err?.name || "";
  return n === "MongoServerSelectionError" || n === "MongoNetworkError" || n === "MongoNetworkTimeoutError" || n === "MongoNotConnectedError";
}

export function route(handler) {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
      if (err?.name === "ValidationError" || err?.name === "CastError") {
        const first = err.errors ? Object.values(err.errors)[0]?.message : err.message;
        return NextResponse.json({ error: first || "Some details are not valid" }, { status: 400 });
      }
      if (err?.code === 11000) {
        return NextResponse.json({ error: "That already exists — refresh and try again" }, { status: 409 });
      }
      if (isDbDown(err)) {
        console.error("[api] database unreachable:", err.message);
        // The till gets its answer immediately; the email goes after the response.
        inBackground(() =>
          raiseAlert("db-down", "Shop system cannot reach its database", [
            "Tills are getting “cannot reach the database” and cannot save orders.",
            `Error: ${err.message}`,
            "Check MongoDB Atlas: cluster status, Network Access list, and the MONGODB_URI credentials.",
          ])
        );
        return NextResponse.json({ error: "Cannot reach the database. Check the internet connection and try again." }, { status: 503 });
      }
      console.error("[api] unhandled error:", err);
      inBackground(() =>
        raiseAlert("server-error", "The shop system hit an unexpected error", [
          `Request: ${req?.method} ${req?.nextUrl?.pathname || ""}`,
          `Error: ${err?.message || err}`,
          "Staff saw “Something went wrong”. If it keeps happening, check the server logs.",
        ])
      );
      return NextResponse.json({ error: "Something went wrong on the server. Please try again." }, { status: 500 });
    }
  };
}
