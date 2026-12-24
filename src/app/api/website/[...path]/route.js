import { NextResponse } from "next/server";
import { route, HttpError } from "@/lib/route";
import { websiteApi } from "@/lib/website";

export const dynamic = "force-dynamic";
export const maxDuration = 70; // the website server may be waking up

// Only these calls are passed on to the website; anything else is a 404 here.
const ID = "[a-f0-9]{24}";
const ALLOWED = {
  GET: /^(quotes|messages|journal|content|customers|mail)$/,
  POST: /^(journal|customers|customers\/merge-duplicates|mail\/test)$/,
  PUT: new RegExp(`^((journal|customers)/${ID}|content/[a-z-]{1,60})$`),
  PATCH: new RegExp(`^quotes/${ID}$`),
  DELETE: new RegExp(`^((quotes|messages|journal|customers)/${ID}|content/[a-z-]{1,60})$`),
};

const handler = route(async (req, { params }) => {
  const path = (await params).path.join("/");
  if (!ALLOWED[req.method]?.test(path)) throw new HttpError(404, "Not found");
  let json;
  if (["POST", "PUT", "PATCH"].includes(req.method)) {
    json = await req.json().catch(() => null);
    if (!json || typeof json !== "object") throw new HttpError(400, "Nothing to save");
  }
  return NextResponse.json(await websiteApi(path, { method: req.method, json }));
});

export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE };
