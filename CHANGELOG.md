# Changelog

## 2026-12-24 — Ready for Vercel Pro

- `package.json` pins Node.js **24.x** (what Vercel builds and runs with) and skips the test
  database download during install, so Vercel builds stay small and fast.
- Checked on a fresh copy with no settings at all: installs and builds. Every missing
  secret makes the app refuse with a clear message instead of running unsafely.
- New `SETUP.md`: the whole set-up step by step, with a one-page sheet for staff.

## 2026-12-24 — New order from a customer's page; customer number on every slip

- **New order** on a customer's page opens the till with that customer already chosen.
- The customer's own number (C-00005) is **bold** on the customer receipt, the shop copy, every
  garment tag and the A5/A4 receipt, and is now in the "ready to collect" WhatsApp message too.

## 2026-12-24 — Orders as a job board

- **Orders opens as a job board:** four columns — Received, In progress, Ready to collect,
  Collected (latest 30) — with a small box per order: ticket, customer, work and price, payment
  (Paid / Owes £x), due date or **Overdue** in red, soonest due at the top.
- Each box has its next step as one big button (Start work → Mark ready → Collected, which still
  asks cash or card when a balance is owed), **WhatsApp** on ready jobs, and **More** for the full
  order, print, send receipt and refund/cancel. Search narrows the board.
- **List** (one tap, remembered on that till) keeps the old table and its filters, e.g. Refunded,
  Cancelled, Payment due.

## 2026-12-24 — alterique.co.uk managed entirely from the Website page

- **Customers tab:** the website's own customer list (everyone who sent a quote request, plus any
  added by hand). Search, add, edit, remove, merge duplicates, and copy one into the shop's
  customers. The website still refuses a second record with the same phone or email.
- **Email check** above the quote requests: whether the website's quote emails reach the owner,
  and **Send a test email**.
- With these, everything the website's own admin page did is here, next to the blog and every
  piece of text and every picture on the site: one place to run alterique.co.uk.
- Checked against the real AlteriqueUk server (on a throwaway local database); no change was
  needed on the website side.

## 2026-12-24 — Customer measurements

- **Each customer keeps their measurements on their profile** (neck, chest/bust, under bust,
  shoulder, sleeve, upper arm, back and jacket length, waist, hips, inside and outside leg,
  thigh, trouser hem width, dress and skirt length), in inches or cm, plus fitting notes.
  Add or update them on the customer page (**Measurements**), or from the till with the
  **Measurements** button once a customer is chosen; the till shows a one-line summary.
- Every save keeps the previous set (last 10, with dates) under *Earlier measurements*, so
  earlier fittings are never lost. Two tills saving at once lose nothing (one atomic update).

## 2026-12-24 — Go-live changes (paper, reports, hosting, backups, email)

- **Roll paper: 76mm wet-strength only, never plain paper.** Receipts and garment tags share one
  roll and the tags go through cleaning. The till's red bar, Settings, the print agent's window
  and the out-of-paper email all say so; GO-LIVE.md adds a wash test for a tag.
- **Reports say "Total taken"** (card + cash) instead of "Total in the drawer", on screen, A4 and
  the roll. **Card** and **Cash** are always on their own lines, even at £0.00, so the drawer is
  counted against Cash.
- **Hosting in Ireland:** Vercel region `dub1`, beside MongoDB Atlas Flex in AWS eu-west-1. No
  Vercel Static IPs: Atlas allows access from anywhere, protected by a long random password and a
  user that can only use the `alterique` database.
- **Automatic backups to a private Cloudflare R2 bucket:** an hourly Vercel cron
  (`/api/cron/backup`) saves one every 2 hours while the shop is open and once after closing,
  keeps 30 days, and emails the owner if one fails ("Resolved" when the next works). Runs on
  the server, so the database password is never on the shop PC. Same archive format as
  `npm run backup`; `npm test` restores one from a fake R2 bucket into an empty database.
- **Email through Brevo SMTP (port 587).** Docs say to turn off Brevo's IP blocking for SMTP
  keys, because Vercel's address changes.

## 2026-12-24 — Ready for the shop (go-live)

- **Roll printer is now the Bixolon SRP-275III** (impact, 76mm paper): 40 characters a
  line in font B, big text with ESC ! (it has no GS !), shortened names and long tag lists
  fit the paper, no barcodes. Every byte is checked against the Bixolon manual in `npm test`.
- **Take order prints the customer receipt and then the shop copy by itself.** They are queued
  with the order in one write, so a double tap or retry never prints twice. Garment tags print
  only from the *Print garment tags* button, once per tap.
- **Lost receipts reprint on the laser printer as A5 or A4** from the order list or customer
  page; weekly and monthly reports print on A4 with proper margins. No print window.
- Nothing opens a new tab (WhatsApp opens the app); every button staff tap is at least 44px.
- Order numbers no longer skip when the same order is sent twice at once.
- The print agent waits through a paper-out and finishes the same receipt; staff see steps.
- `vercel.json` (region, watchdog every 2 minutes); fault emails are sent with `after()`.
- `install-till.bat` / `uninstall-till.bat` set up the till PC in one go. See `GO-LIVE.md`.
- `npm test`: money to the penny, 200 orders from 3 tills, outages, backup/restore, sign-in,
  screenshots and PDFs.

## 2026-12-21 — Website managed from the shop system

- New **Website** page: quote requests with photos and status, contact messages,
  blog posts, and the website's text, pictures, opening hours, gallery and reviews.
- A quote's sender can be saved as a customer in one step.
- Photos are shrunk before upload, which also removes their location data.
- Two people editing the same section cannot overwrite each other.
- Needs the matching AlteriqueUk release, `WEBSITE_API_URL` and `WEBSITE_API_TOKEN`.

## 2026-12-18 — Report printing

- **Daily report prints on the thermal printer** as an 80mm slip, via the receipt queue,
  with an on-screen preview.
- **Weekly and monthly reports save as a branded A4 PDF** with headline figures, a
  sales-by-day chart, service types, money taken and a day-by-day table.
- Screen, slip and PDF share one calculation. Refunds show as `-£5.00`, not `£-5.00`.
- New dependency: `pdfkit`. Run `npm install` when deploying.

## 2026-12-17 — Payment stages, refunds, sending receipts, printer by IP, fault alerts

Verified end to end (38 automated checks) against the built app on a replica set,
with a simulated network printer and a local mail catcher; the earlier 36
reliability checks still pass.

- **Three payment stages on every order: Due, Paid, Refunded.** A deposit keeps the
  order Due with the balance delayed to collection; taking the balance makes it Paid.
  Shown on the till pop-up, orders list (new "Payment due" and "Refunded" filters),
  customer page and printed receipt.
- **Refund / cancel with a reason.** Cash or card, written to the cash-up on the day,
  excluded from sales. Four simultaneous clicks refund exactly once.
- **Send the receipt** after taking an order: Email (server-sent), WhatsApp or text
  message. Every send is logged on the order.
- **Printer connects by IP address** (`PRINTER_IP`). The agent reads the printer's
  status and only prints when it is ready; receipts wait through paper-out and
  print by themselves afterwards. USB/Windows-share printing removed.
- **Staff warnings with steps** at the top of every page: out of paper, cover open,
  printer not answering (switch off/on…), agent not running, receipts failed (Retry),
  **network dropped**, server down. Same steps in the agent's window.
- **Email alerts to the owner** for technical faults (agent down, printer fault,
  failed/stuck receipts, database down, server errors) during shop hours, once per
  problem with 2-hourly reminders and a "Resolved" email. Test button in Settings.
- `npm run dev:db` for a local database; `ensure-indexes` backfills payment stages.

## 2026-12-17 — Reliability review for heavy, multi-till use

A full review of the system for real-time use: several tills, shop wifi, years of data.
Every fix below was verified end to end against the built app on a MongoDB replica
set **and** a standalone server (36 automated checks, including concurrent requests).
The same checks run against the previous code failed 19 of 36.

### Money and duplicates (most serious)
- **Dropped wifi no longer duplicates orders.** Each till ticket sends a `clientRef`;
  a retry returns the same order instead of a second order and second payment.
  Previously 5 retries made 5 orders and counted the money 5 times.
- **Double-clicking "Collected" no longer double-counts the balance.** The balance
  is taken with a conditional update (only while `paid < total`).
- **Balances at collection ask Cash or Card.** They were always recorded as cash,
  so card takings showed up in the cash drawer total.
- **Order + payment are written in one transaction** on Atlas, so the cash-up can
  never disagree with the orders after a partial failure.
- **One customer per phone is enforced by a unique index**, so two tills (or a
  double-clicked Save) cannot create two customer numbers. Previously 6 concurrent
  saves made 6 customers.
- Invalid input (a deposit of "5,00", a bad date, a 150% discount, a blank name)
  is refused with a clear message instead of a NaN total or a 500 error.
- A rejected ticket no longer uses up an order number.

### Staying usable under load and over time
- All API routes return JSON errors (`src/lib/route.js`); the till shows a message
  instead of freezing on "Saving…" when the server or wifi fails (`src/lib/http.js`).
- Orders list: collected orders show newest first (the newest used to be unreachable
  past 200), with "Show more" paging and a "Showing X of Y" count. Auto-refreshes
  every 30s and when the tab regains focus, so two tills see the same status.
- Indexes for the orders screen, collections report and customer list; report
  queries run in parallel; customer history totals use an aggregate and the list is capped.
- Customer search cancels superseded requests, so a slow early answer cannot
  overwrite the results for what was typed last.
- `crypto.randomUUID` replaced with `uid()`: on a till opened over plain HTTP the
  former does not exist, and adding a service to the ticket would throw.
- Database connection fails fast (8s) instead of hanging for 30s.

### Printing
- Agent heartbeat on every poll, so Settings shows "offline" only when it really is,
  not after any 5 quiet minutes. The till warns when a print is queued while the
  agent is offline.
- Agent: request timeouts (a stalled connection used to hang it forever), retried
  acknowledgements (a lost ack caused a duplicate receipt), survives unexpected errors.
- Printed jobs expire after 90 days.

### New
- `npm run ensure-indexes` — builds the indexes and lists any customers sharing a
  phone that block the unique rule. Run after this deploy and after any restore.

---

## 2026-12-15 — POS layout, security, admin features, direct thermal printing

A single working session. Everything below was built and verified against the
running app; where something is untested, it says so.

---

### 1. Got the app running

`node_modules` was missing and there was no database. Installed dependencies and
stood up MongoDB locally (no Atlas URI, no local `mongod`, no Docker), seeded the
23-service sample price list, and drove a full order through the till.

Verified at the time: money maths with a discount and a pay-on-collection
deposit (subtotal £25.00 → 10% discount → £22.50, VAT £3.75, balance £17.50),
one tag per garment (`A-10001-1`…`-5`), item price snapshots, duplicate phone
returning the existing customer rather than creating a second record, and the
server ignoring browser-supplied prices.

---

### 2. Rebuilt the till as a real POS (laptop, not a till computer)

`CLAUDE.md` said "till computer", but the owner uses a **laptop**. On the old
layout the *Take order* button fell below the fold.

- **Fixed-height app shell** — `.app` is `height:100dvh; overflow:hidden`. The
  page itself never scrolls; panels scroll inside themselves.
- **Left nav collapsed to a 58px icon rail**, expanding to a labelled drawer that
  floats *over* the content so the till never reflows. Reclaims ~162px.
- **Ticket panel pinned** — header / scrolling item list / pinned foot. Totals,
  payment buttons and the CTA can never scroll out of reach.
- Type and control scale tightened for 1366×768 (~660px usable height), with a
  `max-height:820px` block trimming further on short screens and a
  `min-width:1600px` block giving back room on large ones.

Brand kept: Cormorant Garamond headings, Raleway body, linen/black/green. Added
the missing `--champagne` token.

---

### 3. Security hardening

The old session cookie was `SHA256(password + secret)` — one value that never
changed, never expired, and could not be revoked.

| Area | Before | After |
|---|---|---|
| Session | Static hash, valid forever | HMAC-signed token, 12h sliding expiry (`src/lib/auth.js`) |
| Password | Plaintext in env, `!==` compare | scrypt hash, constant-time (`src/lib/password.js`) |
| Brute force | 800ms delay only | DB-backed lockout: 8 fails → 15 min, doubling to 1h cap |
| Headers | none | CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, HSTS in prod |

Verified: wrong password 401, correct 200, tampered signature 401, tampered
payload 401, no cookie 401, logout invalidates, old-format cookie rejected,
lockout triggers at 8 and refuses even the correct password.

**Gotcha found:** Next.js runs dotenv **expansion** on `.env.local`, so a
standard PHC hash (`scrypt$16384$8$1$…`) has its `$16384` read as a variable and
silently blanked. The hash format therefore uses `.` separators and base64url.

`npm run hash-password` generates a hash. Changing it or `AUTH_SECRET` signs
every till out — the kill switch if a laptop is lost.

---

### 4. Backups

- `npm run backup` — one compressed, dated archive of every collection, with
  retention. Extended JSON, so `ObjectId`s and `Date`s round-trip exactly; a
  naive `JSON.stringify` backup restores into a subtly broken database.
- `npm run restore -- --list | --dry-run | --yes` — refuses to run without
  `--yes`; dry run prints before/after counts per collection.
- No `mongodump` binary needed.

**The restore was tested for real**, not just the backup: all orders, all
customers and 6 services were deleted, then recovered — with `_id` and
`createdAt` verified as genuine `ObjectId`/`Date` types.

---

### 5. Admin features (CLAUDE.md next-steps 1–3)

- **Price list** (`/prices`) — add / edit / hide / delete. A service used on any
  order is *hidden*, never deleted. Confirmed that editing Trouser shortening
  £22 → £24 left order A-10001 still showing £22.00.
- **Settings** (`/settings`) — shop name, address, phone, VAT, receipt footer,
  with a live receipt preview. The print path reads these instead of hardcoded
  placeholders.
- **Payments** (`src/models/Payment.js`) — every movement of money is its own
  row, dated when taken. Reports count the drawer from Payments, never from
  `order.paid`, so a balance settled today lands on today.

**Migration gap found and fixed:** orders written before the Payment collection
had `paid` amounts but no payment rows, so the report showed £30 taken when the
true figure was £194 — the shop's whole history would have read as zero takings.
`npm run backfill-payments` fixes it and is idempotent.

---

### 6. Direct thermal printing — no browser involved

Staff click **Print** and it prints. No Chrome dialog, no print settings.

**The constraint:** the app is hosted; the printer is on a cable in the shop.
There is no route between them. So a small **print agent** runs on the shop
laptop and pulls jobs from a server-side queue.

```
till (browser)              hosted app              shop laptop
click Print ──POST job──▶  queue ◀──poll──  print agent ──▶ printer
                           returns ESC/POS bytes
```

- `src/lib/escpos.js` — the **server** renders the receipt into ESC/POS bytes
  (bold, double-height, 48-column alignment, `£` via CP437, auto-cut). The agent
  only writes bytes, so changing a receipt never means reinstalling in the shop.
- `src/models/PrintJob.js` + `/api/print-jobs` — queue with atomic claiming, so
  two tills cannot double-print. A job survives a jam, a closed browser, or a
  reboot mid-order.
- `/api/agent/next` + `/api/agent/ack` — bearer `PRINT_AGENT_TOKEN`, rotatable
  **without** signing any till out.
- `agent/print-agent.mjs` — dependency-free, Node built-ins only. Network
  printer (raw TCP 9100) or a shared USB printer.
- Settings panel shows agent status, **Print a test page**, and **Retry failed**.

Tested end to end against a **simulated 80mm printer** that decoded the ESC/POS:
column alignment, `£`, bold/double-height, cuts, bad-token rejection, the
printer-offline path (3 attempts, error recorded, agent kept running), and
recovery (a stranded receipt printed after Retry).

**Bug fixed along the way:** `.slip{break-after:page}` applied to the last slip
too, so every browser print job ended with a blank page — a wasted cut on every
order on an auto-cut printer.

Browser printing survives as a **fallback** at `/print/A-10001` (preview at
80mm, with a Print via browser button).

---

### 7. Fixed vs variable prices

Each service is now one or the other:

- **Fixed** — the till always charges the list price; the browser cannot change
  it.
- **Variable** — tapping it on the till opens a modal asking staff for the price
  of *this* job. For bridal, curtains, leather repair. Any list price is only a
  suggestion that prefills the prompt.

A quoted price can be corrected by tapping the amount on the ticket. Each quote
is its own line, so two jobs at different prices never merge.

**Trust boundary:** `CLAUDE.md` says never trust browser prices, and variable
pricing necessarily bends that. The exception is scoped so the **service's own
`priceType`** decides which path runs, never the browser:

| Test | Result |
|---|---|
| Send `£0.01` for a fixed £22 service | charged 2200p — browser ignored |
| Variable, staff quote £85 | charged 8500p, `priceType: "variable"` recorded |
| Variable, `£99,999` | 400 — over £10,000 |
| Variable, `-£50` | 400 — rejected |

Marked variable in the database: Leather repair, Bridal consultation, Bodice
take-in, Layered hem, Curtain shortening.

---

### Still outstanding

- **No real printer has been used yet.** Everything was proved against a
  simulated 80mm printer. Only hardware proves physical alignment — print a test
  page from Settings first.
- Per-staff logins (next-step 7) — one shared password means the system cannot
  say *who* took an order.
- Cancel/refund (next-step 5) — `Payment` supports negative `refund` rows, but
  nothing writes them.
- Garment photos (next-step 4) — the button is still a placeholder.
- Retail partners page is still a static layout.

---

### New commands

```bash
npm run hash-password        # generate STAFF_PASSWORD_HASH
npm run backup               # dated, compressed, type-faithful archive
npm run restore -- --list    # then --dry-run, then --yes
npm run backfill-payments    # one-off, idempotent
node agent/print-agent.mjs   # on the shop laptop
```
