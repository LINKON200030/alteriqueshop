// A stand-in for the public website's admin API (the AlteriqueUk repo), so the
// /website screens can be drawn and measured in tests. Just enough to render:
// quotes, messages, blog posts and one content section using every field type
// that has something to tap (tick boxes, opening hours, choices, a list).
import { createServer } from "node:http";

export const WEBSITE_TOKEN = "test-website-token-0123456789";

const now = new Date().toISOString();
const id = (n) => n.toString(16).padStart(24, "0");

const data = {
  quotes: [
    { _id: id(1), name: "Priya Shah", email: "priya@example.com", phone: "07700 900 222", service: "Bridal alterations", description: "Wedding dress needs taking in at the waist and a bustle added. Wedding is in 6 weeks.", status: "new", photoUrls: [], createdAt: now },
    { _id: id(2), name: "Tom Okafor", email: "tom@example.com", phone: "", service: "Curtains", description: "Three pairs of lined curtains shortened by 10cm.", status: "quoted", photoUrls: [], createdAt: now },
  ],
  messages: [{ _id: id(3), name: "Ana Lima", email: "ana@example.com", phone: "07700 900 333", message: "Are you open on Sunday before Christmas?", createdAt: now }],
  customers: [
    { _id: id(5), name: "Priya Shah", email: "priya@example.com", phone: "07700 900 222", comment: "website", createdAt: now },
    { _id: id(6), name: "Tom Okafor", email: "tom@example.com", phone: "", comment: "website", createdAt: now },
    { _id: id(7), name: "P. Shah", email: "", phone: "+44 7700 900222", comment: "Phoned in", createdAt: now },
  ],
  mail: { configured: true, problem: null, provider: "brevo", notify: "owner@example.com", lastSentAt: now, lastError: null },
  journal: [{ _id: id(4), title: "How to care for a wool coat", category: "Care guides", date: now, published: true, excerpt: "Brush, air, and never hang it wet.", text: "Brush, air, and never hang it wet.", image: null, relatedService: "" }],
  content: [
    {
      key: "home",
      group: "Pages",
      title: "Home page",
      updatedAt: now,
      fields: [
        { name: "headline", type: "text", label: "Headline", max: 80 },
        { name: "intro", type: "textarea", label: "Introduction", max: 400 },
        { name: "showReviews", type: "checkbox", label: "Show customer reviews on the home page" },
        { name: "layout", type: "select", label: "Banner style", options: [{ value: "photo", label: "Photo" }, { value: "plain", label: "Plain" }] },
        { name: "services", type: "choices", label: "Services to feature", options: [{ value: "bridal", label: "Bridal" }, { value: "alterations", label: "Alterations" }, { value: "curtains", label: "Curtains" }] },
      ],
      value: { headline: "Alterations and tailoring in Rotherhithe", intro: "Expert alterations, dry cleaning and bridal work.", showReviews: true, layout: "photo", services: ["bridal"] },
    },
    {
      key: "hours",
      group: "Shop details",
      title: "Opening hours",
      updatedAt: now,
      fields: [{ name: "hours", type: "hours", label: "Opening hours" }],
      value: {
        hours: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day, i) => ({ day, closed: i === 6, open: "09:00", close: i === 5 ? "17:00" : "18:30" })),
      },
    },
  ],
};

let nextId = 100;
const digits = (p) => String(p || "").replace(/\D/g, "").replace(/^0/, "44");

export function startFakeWebsite({ port = 3199 } = {}) {
  const server = createServer(async (req, res) => {
    const send = (status, body) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (req.headers.authorization !== `Bearer ${WEBSITE_TOKEN}`) return send(401, { error: "Not signed in" });
    let body = {};
    if (["POST", "PUT", "PATCH"].includes(req.method)) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    }
    // The website's customer list and email check, as the real server answers them.
    if (req.url === "/api/admin/mail") return send(200, data.mail);
    if (req.url === "/api/admin/mail/test" && req.method === "POST") { data.mail.lastSentAt = new Date().toISOString(); return send(200, { ok: true, to: data.mail.notify }); }
    if (req.url === "/api/admin/customers/merge-duplicates" && req.method === "POST") {
      const seen = new Map();
      let removed = 0;
      data.customers = data.customers.filter((c) => {
        const k = digits(c.phone) || c.email;
        if (k && seen.has(k)) { removed++; return false; }
        if (k) seen.set(k, c);
        return true;
      });
      return send(200, { groups: removed, removed });
    }
    const cm = /^\/api\/admin\/customers(?:\/([a-f0-9]{24}))?$/.exec(req.url);
    if (cm) {
      const fields = { name: String(body.name || "").trim(), phone: body.phone || "", email: body.email || "", address: body.address || "", comment: body.comment || "" };
      const dup = (exclude) => data.customers.find((c) => c._id !== exclude && ((fields.phone && digits(c.phone) === digits(fields.phone)) || (fields.email && c.email === fields.email)));
      if (req.method === "GET" && !cm[1]) return send(200, data.customers);
      if (req.method === "POST" && !cm[1]) {
        if (!fields.name) return send(400, { error: "Name is required." });
        const d = dup();
        if (d) return send(409, { error: `${d.name} is already on the list with that phone number.`, duplicateId: d._id });
        const c = { _id: id(nextId++), ...fields, createdAt: new Date().toISOString() };
        data.customers.unshift(c);
        return send(201, c);
      }
      const i = data.customers.findIndex((c) => c._id === cm[1]);
      if (i < 0) return send(404, { error: "Not found." });
      if (req.method === "PUT") {
        const d = dup(cm[1]);
        if (d) return send(409, { error: `${d.name} is already on the list with that phone number.`, duplicateId: d._id });
        data.customers[i] = { ...data.customers[i], ...fields };
        return send(200, data.customers[i]);
      }
      if (req.method === "DELETE") { data.customers.splice(i, 1); return send(200, { ok: true }); }
    }
    const m = /^\/api\/admin\/(quotes|messages|journal|content)(?:\/([^/?]+))?/.exec(req.url);
    if (!m) return send(404, { error: "Not found" });
    if (req.method === "GET" && !m[2]) return send(200, data[m[1]]);
    return send(200, (data[m[1]] || []).find((x) => x._id === m[2] || x.key === m[2]) || {});
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${port}`, stop: () => new Promise((r) => server.close(r)) })));
}
