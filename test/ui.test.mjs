// The till's screens in a real Chrome, at the shop screen's size (1920x1080 at
// 125% = 1536x864 CSS pixels): a screenshot of every page, nothing cut off or
// running off the side, everything staff tap at least 44px, nothing opening a
// new tab, and the A5/A4 receipts and A4 reports saved as PDFs.
//
// Uses the Chrome already installed on this computer (playwright-core, no download).
// Output: test-output/screens/*.png and test-output/pdf/*.pdf
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, existsSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { startDb, startApp, startAgent, Till, seed, newRef, OUT, PASSWORD, sleep } from "./helpers/stack.mjs";
import { startFakePrinter } from "./helpers/fake-printer.mjs";
import { startFakeWebsite, WEBSITE_TOKEN } from "./helpers/fake-website.mjs";

const CHROME = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe"),
].find((p) => p && existsSync(p));

const SHOTS = join(OUT, "screens");
const PDFS = join(OUT, "pdf");
mkdirSync(SHOTS, { recursive: true });
mkdirSync(PDFS, { recursive: true });

let dbs, app, agent, printer, website, browser, ctx, page, till, data;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

before(async () => {
  printer = await startFakePrinter({ port: 9101, msPerLine: 1 });
  dbs = await startDb({ port: 27039, name: "ui" });
  website = await startFakeWebsite({ port: 3199 });
  app = await startApp({ dbUri: dbs.uri, port: 3130, smtpPort: 2527, label: "ui", extraEnv: { WEBSITE_API_URL: website.url, WEBSITE_API_TOKEN: WEBSITE_TOKEN } });
  agent = startAgent({ base: app.base, printerPort: 9101, label: "ui-agent" });
  till = await new Till(app.base).login();
  const svc = await seed(till);
  // A believable morning: a few customers, paid, deposit, refunded orders.
  const people = [];
  for (const [name, phone, email, notes] of [
    ["Margaret Okonkwo-Henderson", "07700 900 431", "margaret@example.com", "Prefers WhatsApp"],
    ["James Patel", "07700 900 118", "", ""],
    ["Zoë Ångström", "07700 900 776", "zoe@example.com", "Bride - fitting on Saturdays only"],
  ]) people.push((await till.post("/api/customers", { name, phone, email, notes })).data);
  const mk = async (c, items, extra) => (await till.post("/api/orders", { clientRef: newRef(), customerId: c._id, items, paymentMethod: "card", ...extra })).data;
  const o1 = await mk(people[2], [{ serviceId: svc["Wedding dress alteration"], qty: 1, unitPrice: 450, note: "Take in bodice 2cm, bustle" }, { serviceId: svc["Zip replacement (jacket, long name to test wrapping on the roll)"], qty: 1 }], { paymentMethod: "on_collection", paid: "100", depositMethod: "card", garmentNotes: "Ivory silk. Pins left in. Customer brings shoes to next fitting.", discount: { type: "percent", value: "10", reason: "Wedding package" } });
  const o2 = await mk(people[0], [{ serviceId: svc["Trouser shortening"], qty: 3 }, { serviceId: svc["Two-piece suit"], qty: 1 }], { paymentMethod: "cash" });
  const o3 = await mk(people[1], [{ serviceId: svc["Curtains per panel"], qty: 4 }], { paymentMethod: "card" });
  await till.post(`/api/orders/${o3._id}/refund`, { reason: "Customer changed mind", method: "card" });
  for (let i = 0; i < 8; i++) await mk(people[i % 3], [{ serviceId: svc["Trouser shortening"], qty: 1 + (i % 3) }], { paymentMethod: i % 2 ? "cash" : "card" });
  data = { people, o1, o2, o3 };
  // Let the 11 sample orders' receipts finish printing before the screens are tested.
  for (let i = 0; i < 240 && printer.slips.length < 22; i++) await sleep(250);
  assert.equal(printer.slips.length, 22);

  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  ctx = await browser.newContext({ viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25, hasTouch: true, locale: "en-GB", timezoneId: "Europe/London" });
  // Kiosk printing, as on the till: window.print() goes straight to the default
  // printer. Here it is recorded instead, and the sheet is kept on the page so
  // it can be saved as a PDF exactly as the printer would get it.
  await ctx.addInitScript(() => {
    window.__prints = 0;
    window.print = () => { window.__prints++; };
    const st = window.setTimeout;
    window.setTimeout = (fn, ms, ...a) => (ms === 1500 && window.__prints > 0 ? 0 : st(fn, ms, ...a));
  });
  page = await ctx.newPage();
  // A page that tries to open a new tab or window is a failure on the till.
  ctx.on("page", (p) => newTabs.push(p.url() || "a new tab"));
});

after(async () => {
  await browser?.close();
  await agent?.stop();
  await app?.stop();
  await dbs?.stop();
  await printer?.stop();
  await website?.stop();
});

const newTabs = [];
const problems = { overflow: [], small: [] };

// Everything that sticks out past the screen, and every tap target under 44px.
async function audit(name) {
  const r = await page.evaluate(() => {
    const W = innerWidth, H = innerHeight, out = [], small = [];
    const doc = document.scrollingElement;
    if (doc.scrollWidth > W + 1) out.push(`page scrolls sideways (${doc.scrollWidth}px wide)`);
    const visible = (el) => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return s.visibility !== "hidden" && s.display !== "none" && b.width > 0 && b.height > 0; };
    const inScroller = (el, axis = "overflowX") => { for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s[axis]) && p !== document.body && p !== document.documentElement) return true; } return false; };
    const pageScrolls = doc.scrollHeight > H + 1 && getComputedStyle(document.body).overflowY !== "hidden" && getComputedStyle(document.documentElement).overflowY !== "hidden";
    for (const el of document.querySelectorAll("body *")) {
      if (!visible(el) || el.closest(".print-doc, .sr-only")) continue; // .sr-only: labels for screen readers, deliberately off screen
      const b = el.getBoundingClientRect();
      // Below the bottom of the screen with no way to scroll to it.
      if (b.top < H && b.bottom > H + 1 && !pageScrolls && !inScroller(el, "overflowY") && getComputedStyle(el).position !== "fixed")
        out.push(`${el.tagName.toLowerCase()}.${el.className || ""} "${(el.textContent || "").trim().slice(0, 30)}" cut off at the bottom (${Math.round(b.bottom)}px)`);
      if (b.right > W + 1 && !inScroller(el)) out.push(`${el.tagName.toLowerCase()}.${el.className || ""} "${(el.textContent || "").trim().slice(0, 30)}" ends at ${Math.round(b.right)}px`);
      // Text cut off with no way to see it (ellipsis is allowed where a title shows it).
      const s = getComputedStyle(el);
      if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 2 && s.overflowX === "hidden" && s.textOverflow !== "ellipsis" && !["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))
        out.push(`text cut off: "${el.textContent.trim().slice(0, 40)}"`);
    }
    const targets = document.querySelectorAll("button, a[href], select, input:not([type=hidden]), textarea, [role=button], summary, label:has(> input[type=checkbox])");
    for (const el of targets) {
      if (!visible(el) || el.closest(".print-doc, .sheet, .slip, .doc")) continue;
      if (el.matches("input[type=checkbox], input[type=radio]") && el.closest("label")) continue; // the label is the target
      if (el.matches("input[type=file].sr-only")) continue; // hidden; its visible label/button is the target
      const b = el.getBoundingClientRect();
      if (b.height < 43.5 || b.width < 43.5) small.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || el.placeholder || "").trim().slice(0, 30)}" ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
    return { out, small };
  });
  r.out.forEach((x) => problems.overflow.push(`${name}: ${x}`));
  r.small.forEach((x) => problems.small.push(`${name}: ${x}`));
}

async function shot(name, { full = false } = {}) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await sleep(300);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: full });
  await audit(name);
}

async function go(path) {
  await page.goto(app.base + path, { waitUntil: "networkidle" });
}

// Saves what the laser printer would get: the print stylesheet, the page's own
// @page size and margins, nothing else on the page.
async function savePdf(name) {
  await page.waitForFunction(() => window.__prints > 0 && document.querySelector(".print-doc")?.children.length > 0, null, { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  const file = join(PDFS, `${name}.pdf`);
  await page.emulateMedia({ media: "print" });
  await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: "screen" });
  const pdf = (await import("node:fs")).readFileSync(file, "latin1");
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(pdf);
  const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
  return { file, size: statSync(file).size, w: box && Math.round(Number(box[1]) / 72 * 25.4), h: box && Math.round(Number(box[2]) / 72 * 25.4), pages };
}

test("signed out: every page sends you to sign in", async () => {
  await go("/orders");
  assert.match(page.url(), /\/login\?next=%2Forders/);
  await shot("01-login");
  await page.fill("input[type=password]", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL(/\/orders$/);
});

test("till: empty, with a customer and basket, and after Take order", async () => {
  await go("/");
  await shot("02-till-empty");
  await page.fill("#cust-search", "Marg");
  await page.waitForSelector(".suggest li button");
  await shot("03-till-customer-search");
  await page.click(".suggest li button");
  await page.click("text=Trouser shortening");
  await page.click("text=Trouser shortening");
  await page.click("button.pill:has-text('Dry cleaning')");
  await page.click("text=Two-piece suit");
  await page.click("button.pill:has-text('Bridal')");
  await page.click("text=Wedding dress alteration");
  await page.waitForSelector(".modal");
  await shot("04-till-quote-price");
  await page.fill(".modal input", "385");
  await page.click(".modal button.dark");
  await page.waitForSelector(".modal", { state: "detached" });
  await page.click("button[aria-pressed]:has-text('%')").catch(() => {});
  await shot("05-till-basket");
  const before = printer.slips.length;
  await page.click("button:has-text('Take order')");
  await page.waitForSelector("text=Print garment tags");
  await shot("06-till-after-take-order");
  // The receipts print by themselves; the tags only on the button.
  for (let i = 0; i < 60 && printer.slips.length < before + 2; i++) await sleep(250);
  assert.equal(printer.slips.length, before + 2, "customer copy and shop copy");
  await sleep(1500);
  assert.equal(printer.slips.length, before + 2, "no tags yet");
  await page.click("button:has-text('Print garment tags')");
  for (let i = 0; i < 60 && printer.slips.length < before + 6; i++) await sleep(250);
  assert.equal(printer.slips.length, before + 6, "4 garment tags after the tap");
  await shot("07-till-tags-sent");
});

const card = (no) => `article.job:has(.job-no:text-is("${no}"))`;
async function more(no) {
  await page.click(`${card(no)} button:has-text("More")`);
  await page.waitForSelector("#job-title");
}

test("orders job board: a column per stage, cards move along, and the list is one tap away", async () => {
  await go("/orders");
  await page.waitForSelector(".board");
  await shot("08-orders-board");
  const columns = await page.$$eval(".board-col h2", (hs) => hs.map((h) => h.textContent.replace(/\d+$/, "").trim()));
  assert.deepEqual(columns, ["Received", "In progress", "Ready to collect", "Collected"]);
  // o2 was paid in cash and is still Received; the refunded curtains (o3) are cancelled and not on the board.
  assert.equal(await page.locator(`.col-received ${card(data.o2.orderNo)}`).count(), 1);
  assert.equal(await page.locator(card(data.o3.orderNo)).count(), 0);
  // Every card fits its column: nothing spills sideways.
  const spill = await page.$$eval("article.job", (cards) => cards.filter((c) => c.scrollWidth > c.clientWidth + 1).length);
  assert.equal(spill, 0);
  await more(data.o2.orderNo);
  await shot("08b-orders-card-more");
  await page.click(".modal button:has-text('Close')");
  // Search narrows the board.
  await page.fill("#q", "Patel");
  await page.waitForFunction(() => [...document.querySelectorAll("article.job .job-name")].every((n) => n.textContent.includes("Patel")));
  await page.fill("#q", "");
  // The list is still there for filters such as Refunded and Cancelled.
  await page.click(".seg button:has-text('List')");
  await page.waitForSelector("table");
  await page.click("button.pill:has-text('Refunded')");
  await page.waitForSelector(`tr:has-text("${data.o3.orderNo}")`);
  await shot("08c-orders-list");
  await page.click(".seg button:has-text('Job board')");
  await page.waitForSelector(".board");
});

test("orders, reprint on the laser printer: A5 and A4", async () => {
  await go("/orders");
  await page.waitForSelector(".board");
  // Reprint a receipt from a card.
  await more(data.o1.orderNo);
  await page.click(".modal button:has-text('Print receipt')");
  await page.waitForSelector(".paper-choice");
  await shot("09-orders-reprint-choose-paper");
  await page.click(".paper-btn:has-text('Print A5')");
  const a5 = await savePdf("receipt-A5");
  assert.equal(a5.w, 148, `A5 width ${a5.w}mm`);
  assert.equal(a5.h, 210);
  await go("/orders");
  await more(data.o2.orderNo);
  await page.click(".modal button:has-text('Print receipt')");
  await page.click(".paper-btn:has-text('Print A4')");
  const a4 = await savePdf("receipt-A4");
  assert.equal(a4.w, 210);
  assert.equal(a4.h, 297);
  writeFileSync(join(PDFS, "sizes.json"), JSON.stringify({ a5, a4 }, null, 2));
});

test("dialogs: new customer, refund, collect with a balance due, edit customer, edit price", async () => {
  await go("/");
  await page.click("button:has-text('+ New customer')");
  await page.waitForSelector(".modal");
  await shot("23-dialog-new-customer");
  await go("/orders");
  await more(data.o2.orderNo);
  await page.click(".modal button:has-text('Refund')");
  await page.waitForSelector("#rf-reason");
  await shot("24-dialog-refund");
  // The deposit order moves across the board: Received → In progress → Ready,
  // then Collected asks how the balance was paid.
  await go("/orders");
  const row = card(data.o1.orderNo);
  await page.click(`.col-received ${row} button:has-text("Start work")`);
  await page.waitForSelector(`.col-in_progress ${row} button:has-text("Mark ready")`);
  await page.click(`.col-in_progress ${row} button:has-text("Mark ready")`);
  await page.waitForSelector(`.col-ready ${row} button:has-text("Collected")`);
  await page.waitForSelector(`.col-ready ${row} a:has-text("WhatsApp")`);
  await shot("08d-orders-board-ready");
  await page.click(`.col-ready ${row} button:has-text("Collected")`);
  await page.waitForSelector(".modal");
  await shot("25-dialog-collect-balance");
  await go(`/customers/${data.people[0]._id}`);
  await page.click("button:has-text('Edit details')");
  await sleep(400);
  await shot("26-customer-edit");
  await go("/prices");
  await page.click("button.btn.sm:has-text('Edit')");
  await sleep(400);
  await shot("27-price-edit");
});

test("customers, customer page and reprint from there", async () => {
  await go("/customers");
  await shot("10-customers");
  await go(`/customers/${data.people[2]._id}`);
  await shot("11-customer-page");
  // Measurements: add them on the profile, then the till shows them for that customer.
  await page.click("section[aria-labelledby='meas-h'] button");
  await page.waitForSelector("#ms-waist");
  await page.fill("#ms-waist", "32");
  await page.fill("#ms-insideLeg", "31.5");
  await page.fill("#ms-chest", "40");
  await page.fill("#ms-sleeve", "25");
  await page.fill("#ms-notes", "Slim fit on trousers. Left arm slightly longer.");
  await shot("11b-customer-measurements-dialog");
  await page.click(".modal button:has-text('Save measurements')");
  await page.waitForSelector(".modal", { state: "detached" });
  await page.waitForSelector("text=Inside leg");
  await shot("11c-customer-page-measurements");
  const person = data.people[2];
  await go("/");
  await page.fill("#cust-search", person.name.split(" ")[0]);
  await page.click(`.suggest li button:has-text("${person.name}")`);
  await page.waitForSelector("text=Inside leg 31.5");
  await page.click(".cust button:has-text('Measurements')");
  await page.waitForSelector("#ms-waist");
  assert.equal(await page.inputValue("#ms-insideLeg"), "31.5");
  await shot("11d-till-customer-measurements");
  await page.click(".modal button:has-text('Cancel')");
  await go(`/customers/${person._id}`);
  await page.click("button:has-text('Print receipt')");
  await page.waitForSelector(".paper-choice");
  await page.click(".paper-btn:has-text('Print A4')");
  const r = await savePdf("receipt-A4-from-customer-page");
  assert.equal(r.w, 210);
  // "New order" on a customer's page opens the till with that customer already chosen.
  const james = data.people[1];
  await go(`/customers/${james._id}`);
  await page.click("header a:has-text('New order')");
  await page.waitForSelector(`.cust:has-text("${james.customerNo}")`);
  assert.match(await page.textContent(".cust"), /James Patel/);
  assert.equal(new URL(page.url()).search, "", "the customer id leaves the address bar");
  await shot("11e-till-from-customer-page");
  await page.click("button.pill:has-text('Alterations')");
  await page.click("text=Trouser shortening");
  await page.click("button:has-text('Take order')");
  await page.waitForSelector("text=Print garment tags");
  assert.match(await page.textContent(".modal"), new RegExp(`James Patel · ${james.customerNo}`));
  await page.click(".modal button:has-text('Done')");
});

test("reports: daily on the roll, weekly and monthly on A4", async () => {
  await go("/reports");
  await shot("12-reports-daily");
  const moneyText = await page.textContent("body");
  assert.doesNotMatch(moneyText, /in the drawer/i, "no 'Total in the drawer' label");
  assert.match(moneyText, /Total taken/);
  assert.match(moneyText, /Cash\s*£/);
  const before = printer.slips.length;
  await page.click("button:has-text('Print daily report')");
  for (let i = 0; i < 60 && printer.slips.length < before + 1; i++) await sleep(250);
  assert.equal(printer.slips.length, before + 1, "daily report printed on the roll");
  for (const [period, label] of [["weekly", "Weekly"], ["monthly", "Monthly"]]) {
    await go("/reports");
    await page.click(`.seg button:has-text('${label}'), .seg a:has-text('${label}')`);
    await sleep(800);
    await shot(`13-reports-${period}`);
    await page.click("button:has-text('Print A4')");
    const r = await savePdf(`report-${period}-A4`);
    assert.equal(r.w, 210);
    assert.equal(r.h, 297);
  }
  await go("/reports");
  await page.click("button:has-text('Print A4')");
  const d = await savePdf("report-daily-A4");
  assert.equal(d.w, 210);
});

test("print pages (preview / fallback) open in the same tab", async () => {
  await go(`/print/${data.o1.orderNo}`);
  await shot("14-print-receipt-preview-a5");
  await page.click("a:has-text('A4')");
  await page.waitForURL(/paper=a4/);
  await shot("15-print-receipt-preview-a4");
  await page.click("a:has-text('Shop copy')").catch(() => {});
  await shot("16-print-receipt-preview-shop-copy");
  await go(`/print/report/${today}`);
  await shot("17-print-daily-report-preview", { full: true });
});

test("prices, settings, partners, website", async () => {
  await go("/prices");
  await shot("18-prices");
  await go("/settings");
  await shot("19-settings");
  await go("/partners");
  await shot("20-partners");
  await go("/website");
  await page.waitForSelector("text=Priya Shah");
  await page.waitForSelector("text=Email working");
  await shot("21-website-quotes");
  await page.click("button:has-text('Send a test email')");
  await page.waitForSelector("text=Test email sent to owner@example.com");

  // The website's customer list: search, add, edit, merge duplicates, copy into the shop.
  await page.click("header button:has-text('Customers')");
  await page.waitForSelector("text=P. Shah");
  await shot("21-website-customers");
  await page.click("button:has-text('+ Add customer')");
  await page.fill("#wc-name", "Grace Adeyemi");
  await page.fill("#wc-phone", "07700 900 444");
  await page.fill("#wc-comment", "Asked about curtain prices by phone");
  await shot("21-website-customer-add");
  await page.click(".modal button:has-text('Save')");
  await page.waitForSelector(".modal", { state: "detached" });
  await page.waitForSelector("text=Grace Adeyemi");
  // The same phone again is refused by the website, with its own message.
  await page.click("button:has-text('+ Add customer')");
  await page.fill("#wc-name", "Grace A");
  await page.fill("#wc-phone", "07700900444");
  await page.click(".modal button:has-text('Save')");
  await page.waitForSelector(".modal .error:has-text('already on the list')");
  await page.click(".modal button:has-text('Cancel')");
  await page.fill("input[aria-label='Search website customers']", "grace");
  assert.equal(await page.locator("article").count(), 1, "search finds one");
  await page.click("article button:has-text('Edit')");
  await page.fill("#wc-email", "grace@example.com");
  await page.click(".modal button:has-text('Save')");
  await page.waitForSelector("text=grace@example.com");
  await page.click("article button:has-text('Save as shop customer')");
  await page.waitForSelector("#cf-name");
  assert.equal(await page.inputValue("#cf-name"), "Grace Adeyemi");
  await page.click(".modal button:has-text('Save customer')");
  await page.waitForSelector("article a:has-text('Open C-')");
  await page.fill("input[aria-label='Search website customers']", "");
  const before = await page.locator("article").count();
  await page.click("button:has-text('Merge duplicates')");
  await page.click("button:has-text('Tap again to merge')");
  await page.waitForSelector("text=duplicate folded in");
  for (let i = 0; i < 20 && (await page.locator("article").count()) !== before - 1; i++) await sleep(250);
  assert.equal(await page.locator("article").count(), before - 1, "Priya's two records became one");
  await go("/website");
  await page.waitForSelector("text=Priya Shah");
  await page.click("button:has-text('Messages')");
  await page.waitForSelector("text=Ana Lima");
  await shot("21-website-messages");
  await page.click("button:has-text('Blog')");
  await page.waitForSelector("text=How to care for a wool coat");
  await shot("21-website-blog");
  await page.click("button:has-text('+ New post')");
  await page.waitForSelector("text=New post");
  await shot("21-website-blog-new-post", { full: true });
  await go("/website");
  await page.click("button:has-text('Text & pictures')");
  await page.waitForSelector("text=Show customer reviews");
  await shot("21-website-pages-home", { full: true });
  await page.click(".site-nav button:has-text('Opening hours')");
  await page.waitForSelector(".hours-row");
  await shot("21-website-pages-hours", { full: true });
});

test("the printer warning bar", async () => {
  printer.setState("paper_out");
  await sleep(4000);
  await go("/");
  await page.waitForSelector("text=OUT OF PAPER", { timeout: 20000 });
  await shot("22-warning-paper-out");
  printer.setState("ok");
});

test("nothing cut off, nothing off the side of the screen", () => {
  writeFileSync(join(OUT, "ui-audit.txt"), ["OVERFLOW", ...problems.overflow, "", "UNDER 44px", ...problems.small].join("\n") + "\n");
  assert.deepEqual(problems.overflow, []);
});

test("everything staff tap is at least 44px", () => {
  assert.deepEqual(problems.small, []);
});

test("nothing opened a new tab or window, and no link targets a new tab", async () => {
  assert.deepEqual(newTabs, []);
  for (const p of ["/", "/orders", `/customers/${data.people[0]._id}`, "/reports", "/website", "/settings"]) {
    await go(p);
    const blank = await page.$$eval("a[target=_blank], form[target=_blank]", (els) => els.map((e) => e.outerHTML.slice(0, 80)));
    assert.deepEqual(blank, [], p);
  }
});
