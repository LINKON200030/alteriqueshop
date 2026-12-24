// The same rush on a standalone MongoDB (no replica set, so no transactions):
// the app falls back to plain writes and must still never duplicate anything.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startDb, startApp, Till, openDb, seed, newRef } from "./helpers/stack.mjs";

let dbs, app, db, svc;
before(async () => {
  dbs = await startDb({ port: 27038, standalone: true, name: "standalone" });
  app = await startApp({ dbUri: dbs.uri, port: 3120, smtpPort: 2526, label: "standalone" });
  db = await openDb(dbs.uri);
  svc = await seed(await new Till(app.base).login());
});
after(async () => {
  await app?.stop();
  await db?.close();
  await dbs?.stop();
});

test("standalone database: 150 orders from 3 tills with double taps, refunds and balances tapped twice", { timeout: 300000 }, async () => {
  const tills = await Promise.all([1, 2, 3].map(() => new Till(app.base).login()));
  const same = await Promise.all(tills.map((t) => t.post("/api/customers", { name: "Same Person", phone: "07700 111 222" })));
  assert.equal(new Set(same.map((s) => String(s.data._id))).size, 1, "one customer per phone");
  const c = same[0].data;

  const tickets = Array.from({ length: 150 }, (_, i) => ({
    clientRef: newRef(),
    customerId: c._id,
    items: [{ serviceId: svc["Trouser shortening"], qty: 1 + (i % 2) }],
    paymentMethod: ["card", "cash", "on_collection"][i % 3],
    ...(i % 3 === 2 ? { paid: "5", depositMethod: "cash" } : {}),
  }));
  const results = await Promise.all(tills.map(async (t, ti) => {
    const out = [];
    for (let i = ti; i < tickets.length; i += 3) out.push(await Promise.all([t.post("/api/orders", tickets[i]), t.post("/api/orders", tickets[i])]));
    return out;
  }));
  const all = results.flat();
  assert.deepEqual(all.flat().filter((r) => !r.ok).map((r) => r.data), []);
  const orders = all.map((a) => a[0].data);
  for (const a of all) assert.equal(a[0].data.orderNo, a[1].data.orderNo);
  assert.equal(await db.db.collection("orders").countDocuments(), 150);
  assert.equal(await db.db.collection("payments").countDocuments(), 150, "every order took card, cash or a deposit: one payment each");
  assert.equal(await db.db.collection("printjobs").countDocuments({ key: /^receipts:/ }), 150);

  // Balance and refund, each tapped on two tills at once.
  const t = tills[0];
  const due = orders.filter((o) => o.paymentStatus === "due").slice(0, 10);
  for (const o of due) {
    for (const s of ["in_progress", "ready"]) await t.patch(`/api/orders/${o._id}`, { status: s });
    const taps = await Promise.all(tills.slice(0, 2).map((x) => x.patch(`/api/orders/${o._id}`, { status: "collected", payBalance: true, method: "cash" })));
    assert.equal(taps.reduce((n, r) => n + (r.data.balanceTaken || 0), 0), o.total - o.paid);
  }
  const paid = orders.filter((o) => o.paymentStatus === "paid").slice(0, 10);
  for (const o of paid) {
    const r = await Promise.all(tills.slice(0, 2).map((x) => x.post(`/api/orders/${o._id}/refund`, { reason: "test", method: "card" })));
    assert.equal(r.filter((x) => x.ok).length, 1);
  }
  const balances = await db.db.collection("payments").countDocuments({ kind: "balance" });
  const refunds = await db.db.collection("payments").countDocuments({ kind: "refund" });
  assert.equal(balances, 10);
  assert.equal(refunds, 10);
});
