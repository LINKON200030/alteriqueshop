// The whole shop system end to end, on this computer only: a local database,
// the built app, a fake mail server, a fake Bixolon on port 9100 and the real
// print agent. Nothing here touches live data or sends a real email.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

// Runs a script without freezing this process: the test database's log is piped
// through it, and a blocked pipe would stall the database.
function run(args, env) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, args, { cwd: ROOT, env });
    let out = "", err = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    c.on("close", (status) => resolve({ status, stdout: out, stderr: err }));
  });
}
import { createServer } from "node:http";
import { rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { startDb, startApp, startAgent, Till, openDb, seed, sleep, newRef, OUT, CRON_SECRET, AGENT_TOKEN, ROOT } from "./helpers/stack.mjs";
import { startFakePrinter } from "./helpers/fake-printer.mjs";
import { startFakeSmtp } from "./helpers/fake-smtp.mjs";
import { slipText } from "./helpers/escpos-check.mjs";

const { api } = await import("../src/lib/http.js");
const nodeFetch = globalThis.fetch; // the real one, for the test's own plumbing

let dbs, app, agent, printer, mail, till, svc, db;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

before(async () => {
  mail = await startFakeSmtp({ port: 2525 });
  printer = await startFakePrinter({ port: 9100, msPerLine: 1 });
  dbs = await startDb({ port: 27037, name: "test" });
  app = await startApp({ dbUri: dbs.uri, port: 3100, smtpPort: 2525, label: "shop" });
  agent = startAgent({ base: app.base, printerPort: 9100 });
  till = await new Till(app.base).login();
  svc = await seed(till);
  db = await openDb(dbs.uri);
});

after(async () => {
  await agent?.stop();
  await app?.stop();
  await db?.close();
  await dbs?.stop();
  await printer?.stop();
  await mail?.stop();
});

let phoneN = 7700900100;
async function customer(name = "Test Customer") {
  const r = await till.post("/api/customers", { name, phone: "0" + phoneN++ });
  assert.ok(r.status === 201 || r.status === 200, JSON.stringify(r.data));
  return r.data;
}
const line = (name, qty = 1, unitPrice) => ({ serviceId: svc[name], qty, note: "", ...(unitPrice !== undefined ? { unitPrice } : {}) });
const order = (c, items, extra = {}) => ({ clientRef: newRef(), customerId: c._id, items, paymentMethod: "card", ...extra });
const count = (coll, q = {}) => db.db.collection(coll).countDocuments(q);
async function waitForOrder(orderNo, n = 2, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) if (slipsFor(orderNo).length >= n) return;
  throw new Error(`${orderNo}: ${slipsFor(orderNo).length} of ${n} slips printed`);
}
async function settle() {
  // Wait until nothing is waiting to print, so one test's receipts never count in the next.
  for (let i = 0; i < 120; i++) {
    if (!(await count("printjobs", { status: { $in: ["queued", "printing"] } }))) return sleep(1500);
    await sleep(500);
  }
}
const slipsFor = (orderNo) => printer.slips.filter((s) => slipText(s).includes(orderNo) && /COPY/.test(slipText(s)));

test("measurements: saved on the customer, checked, old sets kept, two tills saving at once lose nothing", async () => {
  const c = await customer("Measured Person");
  const put = (body) => till.call("PUT", `/api/customers/${c._id}/measurements`, body);

  const first = await put({ unit: "in", values: { waist: "32", insideLeg: "31 1/2", chest: "40,5", neck: "" }, notes: "Likes a slim fit" });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.deepEqual(first.data.measurements.values, { waist: "32", insideLeg: "31 1/2", chest: "40.5" }, "blank left out, comma read as a point");
  assert.equal(first.data.measurements.unit, "in");
  assert.equal(first.data.measurements.notes, "Likes a slim fit");
  assert.equal(first.data.measurementsHistory.length, 0);
  // The customer record (and so the till's search) carries them.
  const got = (await till.get(`/api/customers/${c._id}`)).data.customer;
  assert.equal(got.measurements.values.insideLeg, "31 1/2");

  // Nonsense and unknown fields are refused or ignored; nothing changes.
  const bad = await put({ unit: "in", values: { waist: "thirty two" } });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /Waist/);
  const odd = await put({ unit: "cm", values: { waist: "81", $where: "1", "a.b": "2" } });
  assert.deepEqual(odd.data.measurements.values, { waist: "81" });
  assert.equal(odd.data.measurements.unit, "cm");
  assert.equal(odd.data.measurementsHistory[0].values.waist, "32", "the old set moved to history");
  assert.equal((await till.call("PUT", "/api/customers/000000000000000000000000/measurements", { values: {} })).status, 404);

  // History keeps the last 10, newest first.
  for (let i = 0; i < 12; i++) await put({ unit: "cm", values: { waist: String(60 + i) } });
  const after = (await till.get(`/api/customers/${c._id}`)).data.customer;
  assert.equal(after.measurements.values.waist, "71");
  assert.equal(after.measurementsHistory.length, 10);
  assert.deepEqual(after.measurementsHistory.slice(0, 3).map((h) => h.values.waist), ["70", "69", "68"]);

  // Two tills (several taps) saving at once: every set ends up current or in history.
  const d = await customer("Busy Fitting");
  const waists = ["30", "31", "32", "33", "34", "35"];
  const results = await Promise.all(waists.map((w) => till.call("PUT", `/api/customers/${d._id}/measurements`, { values: { waist: w } })));
  assert.ok(results.every((r) => r.status === 200));
  const fin = (await till.get(`/api/customers/${d._id}`)).data.customer;
  const seen = [fin.measurements.values.waist, ...fin.measurementsHistory.map((h) => h.values.waist)].sort();
  assert.deepEqual(seen, waists, "no save was lost");

  // Editing the customer's details never touches the measurements.
  await till.call("PATCH", `/api/customers/${d._id}`, { notes: "VIP" });
  assert.equal((await till.get(`/api/customers/${d._id}`)).data.customer.measurements.values.waist, fin.measurements.values.waist);
});

// ---------------------------------------------------------------------------------
test("signed-out people cannot open any page or any customer data", async () => {
  const c = await customer("Private Person");
  const anon = new Till(app.base);
  const pages = ["/", "/orders", "/customers", `/customers/${c._id}`, "/reports", "/prices", "/settings", "/partners", "/website", "/print/A-10001", `/print/report/${today()}`];
  for (const p of pages) {
    const r = await anon.get(p);
    assert.equal(r.status, 307, `${p} should redirect to sign-in, got ${r.status}`);
    assert.match(r.headers.get("location"), /\/login\?next=/, p);
    assert.doesNotMatch(String(r.data), /Private Person|7700/, `${p} leaked data`);
  }
  const apis = [
    ["GET", "/api/customers"], ["GET", `/api/customers/${c._id}`], ["GET", "/api/customers?q=Private"], ["GET", "/api/orders"], ["GET", "/api/orders/A-10001"],
    ["GET", "/api/reports?period=daily"], ["GET", "/api/reports/pdf?period=weekly"], ["GET", "/api/settings"], ["GET", "/api/status"], ["GET", "/api/print-jobs"],
    ["GET", "/api/services"], ["GET", "/api/alerts"], ["PUT", `/api/customers/${c._id}/measurements`], ["POST", "/api/orders"], ["POST", "/api/print-jobs"], ["POST", "/api/customers"], ["GET", "/api/website/quotes"], ["GET", "/api/website/customers"], ["POST", "/api/website/mail/test"], ["POST", "/api/website/customers/merge-duplicates"],
  ];
  for (const [m, p] of apis) {
    const r = await anon.call(m, p, m === "GET" ? undefined : {});
    assert.equal(r.status, 401, `${m} ${p} should be 401, got ${r.status}`);
    assert.doesNotMatch(JSON.stringify(r.data), /Private Person|7700/);
  }
  // A forged cookie is no better than none.
  const forged = new Till(app.base);
  forged.cookie = "alterique_session=eyJmYWtlIjp0cnVlfQ.deadbeef";
  assert.equal((await forged.get("/api/customers")).status, 401);
  // The machine endpoints need their own secrets.
  assert.equal((await anon.get("/api/agent/next")).status, 401);
  assert.equal((await anon.call("GET", "/api/agent/next", undefined, { headers: { Authorization: "Bearer wrong" } })).status, 401);
  assert.equal((await anon.get("/api/cron/monitor")).status, 401);
  // Only the listed website calls are passed on, even when signed in.
  for (const [m, p] of [["GET", "/api/website/login"], ["POST", "/api/website/login"], ["GET", "/api/website/customers/merge-duplicates"], ["DELETE", "/api/website/customers"], ["PUT", "/api/website/customers/not-an-id"], ["GET", "/api/website/mail/test"]]) {
    assert.equal((await till.call(m, p, m === "GET" || m === "DELETE" ? undefined : {})).status, 404, `${m} ${p} must not reach the website`);
  }
  // Signed in, the same customer is visible.
  assert.equal((await till.get(`/api/customers/${c._id}`)).status, 200);
});

// ---------------------------------------------------------------------------------
test("Take order: the customer copy prints by itself, then the shop copy; tags only when tapped", async () => {
  const c = await customer("Receipt Order");
  const before = printer.slips.length;
  const r = await till.post("/api/orders", order(c, [line("Trouser shortening", 3), line("Two-piece suit")]));
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const no = r.data.orderNo;
  await printer.waitForSlips(before + 2, 30000);
  const mine = printer.slips.slice(before);
  assert.match(slipText(mine[0]), /CUSTOMER COPY/);
  assert.match(slipText(mine[0]), new RegExp(no));
  assert.match(slipText(mine[1]), /SHOP COPY/);
  assert.match(slipText(mine[1]), new RegExp(no));
  await sleep(3000);
  assert.equal(printer.slips.length, before + 2, "no tags until staff ask");

  // Tags: one tap, sent as a double tap plus a retry with the same id.
  const tap = newRef();
  const answers = await Promise.all([1, 2, 3].map(() => till.post("/api/print-jobs", { orderNo: no, copies: ["tags"], requestRef: tap })));
  assert.ok(answers.every((a) => a.ok), JSON.stringify(answers.map((a) => a.data)));
  assert.equal(new Set(answers.map((a) => String(a.data._id))).size, 1, "one job for one tap");
  await printer.waitForSlips(before + 6, 30000);
  await sleep(2000);
  const tags = printer.slips.slice(before + 2);
  assert.equal(tags.length, 4, "4 garments = 4 tags, printed once");
  assert.deepEqual(tags.map((t) => t.lines[0].text), [`${no}-1`, `${no}-2`, `${no}-3`, `${no}-4`]);
  assert.equal(await count("printjobs", { orderNo: no, copies: "tags" }), 1);

  // The roll printer only ever saw commands from its manual, and no line over 40.
  assert.deepEqual(printer.commandErrors, []);
  assert.deepEqual(printer.errors, []);
  assert.ok(!printer.commandsSeen.has("GS !"));
});

// ---------------------------------------------------------------------------------
test("money: card, cash, deposit then balance, discount and refund match to the penny", async () => {
  const date = today();
  const reportBefore = (await till.get(`/api/reports?period=daily&date=${date}`)).data;
  // Card and Cash are always listed on their own lines, even before any cash is taken.
  assert.deepEqual(reportBefore.byPayment.slice(0, 2).map((p) => p._id), ["card", "cash"]);
  const c = await customer("Money Test");
  const P = { trouser: 2200, zip: 3450, suit: 1895, curtain: 1240 };

  // a) card, paid in full: 2 x trouser = £44.00
  const a = (await till.post("/api/orders", order(c, [line("Trouser shortening", 2)], { paymentMethod: "card" }))).data;
  // b) cash with 10% off: suit + 3 curtains = £56.15, discount £5.62 (rounded), total £50.53
  const b = (await till.post("/api/orders", order(c, [line("Two-piece suit"), line("Curtains per panel", 3)], { paymentMethod: "cash", discount: { type: "percent", value: "10", reason: "regular" } }))).data;
  // c) quoted bridal £850 + zip £34.50, £4.50 off, £100 cash deposit; balance later by card
  const cc = (await till.post("/api/orders", order(c, [line("Wedding dress alteration", 1, 850), line("Zip replacement (jacket, long name to test wrapping on the roll)")], { paymentMethod: "on_collection", paid: "100", depositMethod: "cash", discount: { type: "amount", value: "4.50" } }))).data;
  // d) card order that is refunded the same day
  const d = (await till.post("/api/orders", order(c, [line("Zip replacement (jacket, long name to test wrapping on the roll)")], { paymentMethod: "card" }))).data;
  // e) pay on collection, nothing taken yet: £22.00 owed
  const e = (await till.post("/api/orders", order(c, [line("Trouser shortening")], { paymentMethod: "on_collection" }))).data;

  assert.equal(a.total, 2 * P.trouser);
  assert.equal(b.subtotal, P.suit + 3 * P.curtain);
  assert.equal(b.discountAmount, Math.round((P.suit + 3 * P.curtain) * 0.1));
  assert.equal(b.total, 5053);
  assert.equal(cc.total, 85000 + P.zip - 450);
  assert.equal(cc.paid, 10000);
  assert.equal(cc.paymentStatus, "due");
  assert.equal(e.paid, 0);

  // Balance at collection: two tills tap "Paid card" at the same moment -> taken once.
  for (const s of ["in_progress", "ready"]) await till.patch(`/api/orders/${cc._id}`, { status: s });
  const balanceTaps = await Promise.all([1, 2, 3].map(() => till.patch(`/api/orders/${cc._id}`, { status: "collected", payBalance: true, method: "card" })));
  assert.equal(balanceTaps.reduce((n, r) => n + (r.data.balanceTaken || 0), 0), cc.total - 10000, "balance taken exactly once");
  // Refund: double tap -> refunded once.
  const refunds = await Promise.all([1, 2].map(() => till.post(`/api/orders/${d._id}/refund`, { reason: "changed mind", method: "card" })));
  assert.equal(refunds.filter((r) => r.ok).length, 1, JSON.stringify(refunds.map((r) => r.data)));

  // Payments in the database, one row per movement of money.
  const pays = await db.db.collection("payments").find({ orderNo: { $in: [a.orderNo, b.orderNo, cc.orderNo, d.orderNo, e.orderNo] } }).toArray();
  const by = (no) => pays.filter((p) => p.orderNo === no).map((p) => `${p.kind}:${p.method}:${p.amount}`).sort();
  assert.deepEqual(by(a.orderNo), ["full:card:4400"]);
  assert.deepEqual(by(b.orderNo), ["full:cash:5053"]);
  assert.deepEqual(by(cc.orderNo), [`balance:card:${cc.total - 10000}`, "deposit:cash:10000"]);
  assert.deepEqual(by(d.orderNo), ["full:card:3450", "refund:card:-3450"]);
  assert.deepEqual(by(e.orderNo), []);

  // Orders, payments and the daily report agree, to the penny.
  const r = (await till.get(`/api/reports?period=daily&date=${date}`)).data;
  const delta = (k) => r.summary[k] - reportBefore.summary[k];
  const sales = [a, b, cc, e]; // d is refunded, so it is not a sale
  assert.equal(delta("orders"), 4);
  assert.equal(delta("gross"), sales.reduce((n, o) => n + o.subtotal, 0));
  assert.equal(delta("discounts"), 562 + 450);
  assert.equal(delta("sales"), 4400 + 5053 + cc.total + 2200);
  assert.equal(delta("vat"), sales.reduce((n, o) => n + Math.round(o.total / 6), 0));
  assert.equal(delta("taken"), 4400 + 5053 + 10000 + (cc.total - 10000) + 3450 - 3450);
  const method = (rep, m) => rep.byPayment.find((p) => p._id === m)?.taken || 0;
  assert.equal(method(r, "card") - method(reportBefore, "card"), 4400 + (cc.total - 10000) + 3450 - 3450);
  assert.equal(method(r, "cash") - method(reportBefore, "cash"), 5053 + 10000);
  assert.equal(r.owed - reportBefore.owed, 2200, "only order e still owes");
  // "Total taken" equals the sum of the Payment rows for the day, independently counted.
  const dayPays = await db.db.collection("payments").aggregate([{ $match: { at: { $gte: new Date(r.start), $lt: new Date(r.end) } } }, { $group: { _id: null, t: { $sum: "$amount" } } }]).toArray();
  assert.equal(r.summary.taken, dayPays[0].t);

  // The daily report printed on the roll shows the same figures.
  const n0 = printer.slips.length;
  await till.post("/api/print-jobs", { kind: "report", date, requestRef: newRef() });
  let roll;
  for (let i = 0; i < 60 && !roll; i++) {
    await sleep(500);
    roll = printer.slips.slice(n0).map(slipText).find((t) => /TOTAL SALES/.test(t));
  }
  assert.ok(roll, "daily report printed");
  const money = (p) => "£" + (p / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 });
  assert.match(roll, new RegExp(`TOTAL SALES\\s+${money(r.summary.sales).replace(/[.$]/g, "\\$&")}`));
  assert.match(roll, new RegExp(`TOTAL TAKEN\\s+${money(r.summary.taken).replace(/[.$]/g, "\\$&")}`));
  assert.deepEqual(printer.errors, []);
});

// ---------------------------------------------------------------------------------
test("200 orders from 3 tills at once, with double taps: no duplicate orders, payments or receipts", { timeout: 600000 }, async () => {
  const tills = await Promise.all([1, 2, 3].map(() => new Till(app.base).login()));
  // Three tills add the same new customer at the same moment -> one customer.
  const same = await Promise.all(tills.map((t) => t.post("/api/customers", { name: "Same Person", phone: "07700 999 888" })));
  assert.equal(new Set(same.map((s) => String(s.data._id))).size, 1, "one customer per phone");
  const people = await Promise.all(Array.from({ length: 12 }, (_, i) => customer(`Busy Day ${i}`)));

  const before = { orders: await count("orders"), payments: await count("payments"), jobs: await count("printjobs", { key: /^receipts:/ }), slips: printer.slips.length };
  const methods = ["card", "cash", "on_collection"];
  const tickets = Array.from({ length: 200 }, (_, i) => {
    const pay = methods[i % 3];
    return order(people[i % people.length], [line("Trouser shortening", 1 + (i % 3)), ...(i % 4 === 0 ? [line("Two-piece suit")] : [])], {
      paymentMethod: pay,
      ...(pay === "on_collection" && i % 2 ? { paid: "5", depositMethod: "cash" } : {}),
      ...(i % 5 === 0 ? { discount: { type: "percent", value: "10" } } : {}),
    });
  });
  const started = Date.now();
  // Each till works through its own tickets; every ticket is a double tap, and
  // every 7th is also retried a moment later (as after a dropped connection).
  const results = await Promise.all(tills.map(async (t, ti) => {
    const out = [];
    for (let i = ti; i < tickets.length; i += 3) {
      const tk = tickets[i];
      const two = await Promise.all([t.post("/api/orders", tk), t.post("/api/orders", tk)]);
      if (i % 7 === 0) two.push(await t.post("/api/orders", tk));
      out.push(two);
    }
    return out;
  }));
  const all = results.flat();
  const failures = all.flat().filter((r) => !r.ok);
  assert.deepEqual(failures.map((f) => f.data), [], "every request answered OK");
  for (const answers of all) assert.equal(new Set(answers.map((a) => a.data.orderNo)).size, 1, "a double tap returns the same order");
  const orderNos = all.map((a) => a[0].data.orderNo);
  assert.equal(new Set(orderNos).size, 200);
  console.log(`  200 orders (${all.flat().length} requests) saved in ${((Date.now() - started) / 1000).toFixed(1)}s`);

  assert.equal((await count("orders")) - before.orders, 200, "exactly 200 new orders");
  const paidOrders = all.map((a) => a[0].data).filter((o) => o.paid > 0);
  assert.equal((await count("payments")) - before.payments, paidOrders.length, "one payment per paid order");
  const dupPays = await db.db.collection("payments").aggregate([{ $match: { orderNo: { $in: orderNos } } }, { $group: { _id: "$orderNo", n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]).toArray();
  assert.deepEqual(dupPays, []);
  assert.equal((await count("printjobs", { key: /^receipts:/ })) - before.jobs, 200, "one receipt job per order");
  // Order numbers never repeat, and (on a replica set) never skip: the number is
  // taken inside the order's transaction, so a losing double tap gives it back.
  const nums = orderNos.map((n) => Number(n.slice(2)));
  assert.equal(new Set(nums).size, 200);
  assert.equal(Math.max(...nums) - Math.min(...nums), 199, "no skipped numbers");
  console.log(`  order numbers ${Math.min(...nums)}-${Math.max(...nums)}, ${Math.max(...nums) - Math.min(...nums) + 1 - 200} skipped`);

  // Every order prints its customer copy and shop copy exactly once.
  await printer.waitForSlips(before.slips + 400, 300000);
  await sleep(3000);
  const printed = printer.slips.slice(before.slips).map(slipText);
  assert.equal(printed.length, 400);
  for (const no of orderNos) {
    const re = new RegExp(`(^|\\n)${no}(\\n|$)`);
    const mine = printed.filter((t) => re.test(t));
    assert.equal(mine.length, 2, `${no} printed ${mine.length} times`);
    assert.ok(/CUSTOMER COPY/.test(mine[0]) && /SHOP COPY/.test(mine[1]), `${no}: customer copy first`);
  }
  assert.deepEqual(printer.errors, []);
  assert.deepEqual(printer.commandErrors, []);
});

// ---------------------------------------------------------------------------------
test("internet drops while saving: the till says so, the retry returns the same order, nobody pays twice", async () => {
  // A connection between the till and the shop system that is cut just after the
  // server has saved the order, before the till hears back.
  let cutNext = true;
  const proxy = createServer(async (req, res) => {
    const body = await new Promise((r) => { const parts = []; req.on("data", (d) => parts.push(d)); req.on("end", () => r(Buffer.concat(parts))); });
    const upstream = await nodeFetch(app.base + req.url, { method: req.method, headers: { "content-type": req.headers["content-type"] || "application/json", cookie: req.headers.cookie || "" }, body: body.length ? body : undefined });
    const text = await upstream.text();
    if (cutNext && req.url.startsWith("/api/orders")) { cutNext = false; req.socket.destroy(); return; }
    res.writeHead(upstream.status, { "content-type": "application/json" }).end(text);
  });
  await new Promise((r) => proxy.listen(3101, "127.0.0.1", r));
  const via = "http://127.0.0.1:3101";
  try {
    const c = await customer("Dropped Wifi");
    const ticket = order(c, [line("Two-piece suit", 2)], { paymentMethod: "cash" });
    const beforeOrders = await count("orders", { clientRef: ticket.clientRef });
    // The till's own fetch helper (src/lib/http.js), as the browser runs it, through the cut-able connection.
    const realFetch = globalThis.fetch;
    globalThis.fetch = (url, opts = {}) => nodeFetch(via + url, { ...opts, headers: { ...(opts.headers || {}), cookie: till.cookie } });
    let first, second;
    try {
      first = await api("/api/orders", { method: "POST", body: ticket });
      second = await api("/api/orders", { method: "POST", body: ticket });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(first.ok, false);
    assert.match(first.error, /No connection to the server\. Check the internet and try again\./, "staff are told what happened and what to do");
    assert.equal(second.ok, true);
    assert.equal(second.data.repeated, true, "the retry is recognised");
    assert.equal(beforeOrders, 0);
    assert.equal(await count("orders", { clientRef: ticket.clientRef }), 1, "one order");
    assert.equal(await count("payments", { orderNo: second.data.orderNo }), 1, "one payment");
    assert.equal(await count("printjobs", { key: `receipts:${second.data.orderNo}` }), 1, "one set of receipts");
  } finally {
    proxy.close();
  }
});

// ---------------------------------------------------------------------------------
test("paper runs out: receipts wait, staff see what to do, then each prints once", async () => {
  try {
  await settle();
  const c = await customer("Paper Out");
  // Out of paper before the order.
  printer.setState("paper_out");
  await sleep(1500);
  const n0 = printer.slips.length;
  const o1 = (await till.post("/api/orders", order(c, [line("Trouser shortening")]))).data;
  let warn;
  for (let i = 0; i < 30 && !warn; i++) {
    await sleep(1000);
    warn = (await till.get("/api/status")).data.warnings.find((w) => w.key === "printer");
  }
  assert.ok(warn, "warning shown");
  assert.match(warn.title, /OUT OF PAPER/);
  assert.ok(warn.steps.some((s) => /76mm WET-STRENGTH/.test(s) && /never plain paper/.test(s)), "steps say: 76mm wet-strength, never plain paper");
  // Out of paper for more than 2 minutes: the owner gets an email with the same steps.
  await db.db.collection("agentstatuses").updateMany({}, { $set: { printerSince: new Date(Date.now() - 5 * 60 * 1000) } });
  await till.call("GET", "/api/cron/monitor", undefined, { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
  const paperMail = await mail.waitFor((m) => /OUT OF PAPER/.test(m.subject));
  const paperText = paperMail.body.replace(/=\r?\n/g, ""); // undo quoted-printable line wrapping
  assert.match(paperText, /76mm WET-STRENGTH/);
  assert.match(paperText, /never plain paper/);
  assert.equal(printer.slips.length, n0, "nothing printed while out of paper");
  // Waiting: either still queued, or sent and held by the agent until paper is in.
  assert.ok(["queued", "printing"].includes((await db.db.collection("printjobs").findOne({ key: `receipts:${o1.orderNo}` })).status));
  printer.setState("ok");
  await waitForOrder(o1.orderNo);
  await settle();

  // The roll ends part way through the customer copy of the next order.
  const n1 = printer.slips.length;
  printer.runOutAfterLines = 10;
  const o2 = (await till.post("/api/orders", order(c, [line("Curtains per panel", 2)]))).data;
  let stopped = false;
  for (let i = 0; i < 30 && !stopped; i++) { await sleep(500); stopped = printer.state === "paper_out"; }
  assert.ok(stopped, "printer stopped part way");
  let warned;
  for (let i = 0; i < 20 && !warned; i++) {
    await sleep(1000);
    warned = (await till.get("/api/status")).data.warnings.find((w) => w.key === "printer" && /OUT OF PAPER/.test(w.title));
  }
  assert.ok(warned, "staff told while the job is half printed");
  await sleep(3000);
  printer.setState("ok"); // new roll in: the printer carries on where it stopped
  await waitForOrder(o2.orderNo);
  await sleep(4000);
  assert.equal(slipsFor(o1.orderNo).length, 2);
  assert.equal(slipsFor(o2.orderNo).length, 2, "the half-printed receipt was finished, not printed again");
  const extra = printer.slips.slice(n1).map((s) => s.lines.map((l) => l.text).find((t) => /^A-\d{5}$/.test(t)));
  assert.deepEqual(extra, [o2.orderNo, o2.orderNo], "nothing else printed");
  assert.equal((await db.db.collection("printjobs").findOne({ key: `receipts:${o2.orderNo}` })).status, "done");
  } finally {
    printer.runOutAfterLines = null;
    printer.setState("ok");
  }
});

// ---------------------------------------------------------------------------------
test("print agent stops: receipts wait, staff and the owner are told, nothing is lost", async () => {
  await settle();
  await agent.stop();
  const c = await customer("Agent Down");
  const n0 = printer.slips.length;
  const o1 = (await till.post("/api/orders", order(c, [line("Trouser shortening")]))).data;
  const o2 = (await till.post("/api/orders", order(c, [line("Two-piece suit")]))).data;
  // Pretend 5 minutes have passed since the agent last checked in.
  await db.db.collection("agentstatuses").updateMany({}, { $set: { lastSeen: new Date(Date.now() - 5 * 60 * 1000) } });
  const status = (await till.get("/api/status")).data;
  const w = status.warnings.find((x) => x.key === "agent");
  assert.ok(w, "staff warning shown");
  assert.match(w.title, /agent is NOT RUNNING/i);
  assert.ok(w.steps.length >= 2);
  const cron = await till.call("GET", "/api/cron/monitor", undefined, { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
  assert.equal(cron.status, 200, JSON.stringify(cron.data));
  const email = await mail.waitFor((m) => /Printer agent is not running/.test(m.subject));
  assert.match(email.body, /What staff should do/);
  assert.equal(printer.slips.length, n0, "nothing printed while the agent is stopped");

  agent = startAgent({ base: app.base, printerPort: 9100, label: "agent-restarted" });
  await printer.waitForSlips(n0 + 4, 30000);
  await sleep(3000);
  assert.equal(slipsFor(o1.orderNo).length, 2);
  assert.equal(slipsFor(o2.orderNo).length, 2);
  await till.call("GET", "/api/cron/monitor", undefined, { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
  await mail.waitFor((m) => /Resolved: Printer agent is not running/.test(m.subject));
});

// ---------------------------------------------------------------------------------
test("the database goes down: the till gets a clear error, the owner is emailed, the retry saves once", { timeout: 180000 }, async () => {
  const c = await customer("Database Down");
  const ticket = order(c, [line("Trouser shortening", 2)], { paymentMethod: "cash" });
  await dbs.down();
  const t0 = Date.now();
  const r = await till.post("/api/orders", ticket);
  assert.equal(r.status, 503, JSON.stringify(r.data));
  assert.match(r.data.error, /Cannot reach the database\. Check the internet connection and try again\./);
  assert.ok(Date.now() - t0 < 20000, "answers within 20 seconds, not hanging");
  const st = await till.get("/api/status");
  assert.equal(st.status, 503, "the warning bar switches to “the shop system cannot reach its database”");
  await mail.waitFor((m) => /cannot reach its database/i.test(m.subject), 30000);

  await dbs.up();
  let saved;
  for (let i = 0; i < 40; i++) {
    saved = await till.post("/api/orders", ticket);
    if (saved.ok) break;
    await sleep(1500);
  }
  assert.ok(saved.ok, JSON.stringify(saved.data));
  const again = await till.post("/api/orders", ticket);
  assert.equal(again.data.repeated, true);
  assert.equal(await count("orders", { clientRef: ticket.clientRef }), 1);
  assert.equal(await count("payments", { orderNo: saved.data.orderNo }), 1, "paid once");
  assert.equal(await count("printjobs", { key: `receipts:${saved.data.orderNo}` }), 1);
});

// ---------------------------------------------------------------------------------
test("back up, restore into an empty database, and the counts match", { timeout: 120000 }, async () => {
  const dir = join(OUT, "backups");
  rmSync(dir, { recursive: true, force: true });
  const env = { ...process.env, MONGODB_URI: dbs.uri, BACKUP_DIR: dir };
  const b = await run(["scripts/backup.mjs"], env);
  assert.equal(b.status, 0, b.stderr + b.stdout);
  const file = readdirSync(dir).find((f) => f.endsWith(".json.gz"));
  assert.ok(file);
  const target = dbs.uri.replace("/alterique?", "/alterique_restored?");
  const tdb = await openDb(target);
  const names = (await db.db.listCollections().toArray()).map((x) => x.name).sort();
  for (const n of names) assert.equal(await tdb.db.collection(n).countDocuments(), 0, "target starts empty");
  const r = await run(["scripts/restore.mjs", join(dir, file), "--yes"], { ...env, MONGODB_URI: target });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const table = [];
  for (const n of names) {
    const [src, dst] = [await db.db.collection(n).countDocuments(), await tdb.db.collection(n).countDocuments()];
    table.push(`${n}: ${src} -> ${dst}`);
    assert.equal(dst, src, `${n} count`);
  }
  // Types survive: an order's _id and dates are real ObjectId/Date, not strings.
  const one = await tdb.db.collection("orders").findOne({});
  assert.equal(one._id.constructor.name, "ObjectId");
  assert.ok(one.createdAt instanceof Date);
  console.log("  " + table.join("\n  "));
  // After a restore, the indexes are put back (OPERATIONS.md): no duplicates possible.
  const ix = await run(["scripts/ensure-indexes.mjs"], { ...env, MONGODB_URI: target });
  assert.equal(ix.status, 0, ix.stderr + ix.stdout);
  const names2 = (await tdb.db.collection("printjobs").indexes()).map((i) => i.name);
  assert.ok(names2.includes("key_unique"), names2.join());
  assert.ok((await tdb.db.collection("orders").indexes()).some((i) => i.unique && i.key.clientRef));
  await tdb.close();
});
