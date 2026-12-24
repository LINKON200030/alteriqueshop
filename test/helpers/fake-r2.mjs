// A stand-in for a Cloudflare R2 bucket (S3 API, path style), enough for the
// backup code: PutObject, ListObjectsV2, DeleteObjects, GetObject.
//   const r2 = await startFakeR2({ port: 9300, bucket: "alterique-backups" })
//   r2.objects -> Map(key -> { body: Buffer, lastModified: Date })
//   r2.failTimes = 10   -> the next 10 requests answer 500 (a store that is down;
//                          the S3 client retries a few times by itself)
//   r2.delayMs = 500    -> slow uploads (to overlap two cron calls)
import { createServer } from "node:http";

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function startFakeR2({ port = 9300, bucket = "alterique-backups" } = {}) {
  const objects = new Map();
  const r2 = { objects, failTimes: 0, delayMs: 0, puts: 0, url: `http://127.0.0.1:${port}`, bucket };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, r2.url);
    const [, b, ...rest] = url.pathname.split("/");
    const key = decodeURIComponent(rest.join("/"));
    const send = (status, text = "", type = "application/xml") => res.writeHead(status, { "Content-Type": type }).end(text);
    if (r2.failTimes > 0) {
      r2.failTimes--;
      return send(500, "<Error><Code>InternalError</Code><Message>Fake R2 is down</Message></Error>");
    }
    if (b !== bucket) return send(404, "<Error><Code>NoSuchBucket</Code><Message>No such bucket</Message></Error>");
    if (!req.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ")) return send(403, "<Error><Code>AccessDenied</Code><Message>Unsigned</Message></Error>");

    if (req.method === "PUT" && key) {
      if (r2.delayMs) await new Promise((r) => setTimeout(r, r2.delayMs));
      objects.set(key, { body, lastModified: new Date() });
      r2.puts++;
      return res.writeHead(200, { ETag: '"fake"' }).end();
    }
    if (req.method === "GET" && key) {
      const o = objects.get(key);
      return o ? res.writeHead(200, { "Content-Type": "application/gzip" }).end(o.body) : send(404, "<Error><Code>NoSuchKey</Code></Error>");
    }
    if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
      const prefix = url.searchParams.get("prefix") || "";
      const list = [...objects].filter(([k]) => k.startsWith(prefix)).sort(([a], [b2]) => a.localeCompare(b2));
      return send(200, `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${bucket}</Name><Prefix>${xml(prefix)}</Prefix><KeyCount>${list.length}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>${list
        .map(([k, o]) => `<Contents><Key>${xml(k)}</Key><LastModified>${o.lastModified.toISOString()}</LastModified><Size>${o.body.length}</Size><ETag>"fake"</ETag></Contents>`)
        .join("")}</ListBucketResult>`);
    }
    if (req.method === "POST" && url.searchParams.has("delete")) {
      const keys = [...body.toString().matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
      for (const k of keys) objects.delete(k);
      return send(200, `<?xml version="1.0" encoding="UTF-8"?><DeleteResult></DeleteResult>`);
    }
    return send(400, "<Error><Code>NotImplemented</Code></Error>");
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  r2.stop = () => new Promise((r) => server.close(r));
  return r2;
}
