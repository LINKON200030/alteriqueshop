# Changelog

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
