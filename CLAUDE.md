# CLAUDE.md — Alterique Shop System

Point-of-sale and CRM for Alterique (alterations, dry cleaning, bridal, curtains), London.
Owner-facing, used on a Windows 11 till PC (15.6" touchscreen, no keyboard, Chrome in kiosk mode at
1536x864 CSS px) with a Bixolon SRP-275III roll printer (impact, 76mm wet-strength paper shared by receipts and garment tags, cutter, network) and a
Brother HL-L2445DW laser printer (Wi-Fi, Windows default). 100-200 customers a day.

## Stack and conventions
- Next.js 15 App Router, **JavaScript only (no TypeScript)**, Tailwind CSS 4, MongoDB via Mongoose 8.
- Styling: the shop look lives in plain CSS classes in `src/app/globals.css`
  (`.btn`, `.card`, `.pill`, `.table-wrap`, `.slip`…). Reuse them; Tailwind utilities are fine for one-offs.
  Brand: linen `#EAE7DC`, black `#111`, green `#5f6f64`, champagne `#C9B28A`;
  Cormorant Garamond for headings (`.serif`), Raleway for body.
- **Money is always integer pence.** Use `gbp()`, `toPence()`, `calcTotals()` from `src/lib/money.js`.
  Prices include VAT; `vatIncluded = total / 6`.
- **Dates use UK time** via `src/lib/dates.js` (`periodRange`, `fmtDate`). Never use server-local midnight.
- Phones are stored normalised (`447700900123`) via `src/lib/phone.js`; display with `displayPhone()`.
- The server always recalculates prices and totals from the database; never trust prices from the browser.
  **One scoped exception:** a Service with `priceType: "variable"` (bridal, curtains, leather) has no usable
  database price because staff quote it at the counter, so `/api/orders` accepts the submitted `unitPrice`
  for those — bounded to 0…£10,000. The *service's* priceType decides which path runs, never the browser,
  so a tampered request still cannot discount a fixed-price service.
- Order items keep a snapshot (name, category, unitPrice, priceType) so old receipts never change.
- **Reliability rules** (several tills, shop wifi, double clicks):
  - Every API handler is wrapped in `route()` from `src/lib/route.js`; throw `HttpError(status, msg)` for
    user-facing errors. Errors always come back as JSON `{ error }`, never an HTML 500.
  - Pages call the server through `api()` from `src/lib/http.js`: it never throws, has a timeout, and
    returns `{ ok, data, error }`. Use `uid()` from the same file, not `crypto.randomUUID()` (HTTP tills).
  - Writes that move money use `withTransaction()` from `src/lib/db.js` and **conditional updates**
    (e.g. take the balance only while `paid < total`), never read-modify-`save()`.
  - `POST /api/orders` is idempotent on `clientRef` (one per till ticket). Customers are unique per
    phone via the `phone_unique` index. After deploy or restore run `npm run ensure-indexes`.
- IDs: customers `C-00001` (one per person, never changes — duplicate phone returns the existing customer),
  orders `A-10001`, garment tags `A-10001-1`, `-2`… one per garment. Numbers come from `nextNumber()` in `src/models/Counter.js`.
- Auth: shared staff password, stored as a **scrypt hash** in `STAFF_PASSWORD_HASH` (`npm run hash-password`).
  The session cookie is an HMAC-signed token with a 12h sliding expiry (`src/lib/auth.js`, Web Crypto so it
  runs on the Edge). `src/middleware.js` guards every page and `/api/*` except `/login` and `/api/login`.
  Login is rate limited per IP in MongoDB (`src/models/LoginAttempt.js`). Security headers live in `next.config.mjs`.
  Password checking is Node-only (`src/lib/password.js`) — never import it from middleware.
- **Payment stage** (`order.paymentStatus`): `due` | `paid` | `refunded`, via `src/lib/paymentStatus.js`.
  A deposit leaves the order `due` until the balance is taken. Refunds go through
  `POST /api/orders/[id]/refund` only (reason + cash/card, atomic, writes a negative `refund` Payment);
  refunded orders are excluded from sales.
- **Measurements**: `customer.measurements` ({unit, values, notes, updatedAt}) + `measurementsHistory`
  (last 10). Fields and checks in `src/lib/measurements.js`; saved only via `PUT /api/customers/[id]/measurements`
  (one pipeline update); UI in `src/components/Measurements.js` (customer page + till).
- **Receipts out**: `POST /api/orders/[id]/send` (email via `src/lib/mailer.js`; WhatsApp/SMS logged).
- **Hosting**: Vercel `dub1` (Dublin) beside Atlas **Flex** in eu-west-1; Atlas open to `0.0.0.0/0`
  (no Vercel Static IPs) with a long random password and a user limited to `alterique`. Email: Brevo SMTP 587.
- **Backups**: `/api/cron/backup` (hourly Vercel cron; due rule in `src/lib/backupSchedule.js`, upload/prune in
  `src/lib/backup.js`) writes the `npm run backup` archive format to a private Cloudflare R2 bucket every 2h
  while open + once after closing, keeps 30 days, alerts on failure. Never put `MONGODB_URI` on the till PC.
- **Faults**: `src/lib/monitor.js` (started by `src/instrumentation.js`, or `/api/cron/monitor`) emails
  `ALERT_EMAIL` via `src/lib/alerts.js` (de-duplicated in the `Alert` collection). Staff see
  `/api/status` warnings in `StatusBanner`; plain-English steps live in `src/lib/printerHelp.js`.
  Keep Node-only imports inside the `NEXT_RUNTIME === "nodejs"` check in instrumentation.
- **Money taken** is recorded in `src/models/Payment.js`, one row per movement, dated when it was taken.
  Reports count the drawer from Payments, never from `order.paid`. See `OPERATIONS.md`.
- **Roll printing** does not use the browser. The server renders ESC/POS in `src/lib/escpos.js`; jobs queue in
  `src/models/PrintJob.js`; the till PC runs `agent/print-agent.mjs`, which polls `/api/agent/next`
  with a bearer `PRINT_AGENT_TOKEN` and writes the bytes to the printer. Keep receipt layout in `escpos.js`
  so the agent never needs reinstalling. `src/app/print/[id]` is now only an A5/A4 preview.
  - SRP-275III rules: **40 columns** (font B, 7x9, selected at the start of every job with code page 437).
    Big/bold/underline only via **ESC !** (it has no GS !), and every ESC ! re-sends ESC t and ESC a.
    Use `fit()`/`wrapText()` so nothing passes 40; no barcodes or QR codes. `npm test` checks the bytes
    against the manual's command list (`test/helpers/escpos-check.mjs`).
  - `POST /api/orders` queues the customer + shop receipts **inside the order transaction**
    (PrintJob `key: receipts:<orderNo>`, unique). Tags only print from the *Print garment tags* button;
    `/api/print-jobs` takes a `requestRef` per tap (`key: req:<ref>`) so a double tap prints once.
- **Laser printing** (lost receipts A5/A4, A4 reports) goes through the browser: `PrintSheet`/`PaperDialog`
  in `src/components/PaperPrint.js` draw the document at the end of <body>, set `@page` size and margins
  for that document, and call `window.print()` (the till runs `--kiosk-printing`, so no dialog).
  Documents: `ReceiptDoc.js`, `ReportDoc.js`; `ReceiptPrint.js` loads an order and offers A5/A4.
- **Nothing opens a new tab** on the till (no `target="_blank"`, no `window.open`): staff cannot close a tab
  in kiosk mode. WhatsApp/SMS use `whatsapp://` / `sms:` links. **Everything tappable is at least 44px.**
- **Reports**: figures come only from `buildReport()` in `src/lib/report.js`; wording from `src/lib/reportText.js`.
  Daily prints on the roll printer (`PrintJob` kind `report`, `renderDailyReport()` in `escpos.js`, preview at
  `/print/report/[date]`). Weekly and monthly are A4 PDFs from `/api/reports/pdf` (`src/lib/reportPdf.js`, pdfkit,
  fonts in `src/assets/fonts`).
- **Website** (`/website`): manages ALL of alterique.co.uk (quotes + email check, messages, website customers/CRM,
  blog, text & pictures), so the website's own /admin is never needed. Separate AlteriqueUk repo, own MongoDB, through its API,
  server to server: `src/lib/website.js` + the allow-list in `src/app/api/website/[...path]`. Never share the two
  databases (both have a `customers` collection). Editable fields are defined in that repo's
  `server/utils/siteContent.js`; `src/components/website/Fields.js` draws whatever it describes.
  Never return the website's 401 to the browser: `api()` treats 401 as a till sign-out.

## Layout
- `src/app/(shop)/` — pages with the sidebar: till (`page.js`), `orders` (job board by status; List view for filters), `customers`, `customers/[id]`, `reports`, `partners`.
- `src/app/print/[id]` — receipt preview on A5/A4: `?paper=a5|a4&copy=customer|shop`.
- `agent/windows/` — the till PC installer (`install-till.bat` / `uninstall-till.bat` at the root call these).
- `src/app/api/` — `customers`, `customers/[id]`, `services`, `orders`, `orders/[id]`, `reports`, `login`, `logout`.
- `src/app/(shop)/prices` — price list admin; `src/app/(shop)/settings` — shop details.
- `src/models/` — Customer, Service, Order, Counter, Payment, Settings, LoginAttempt, PrintJob, Alert, BackupState.
- `scripts/` — `seed.mjs` (sample prices), `hash-password.mjs`, `backup.mjs`, `restore.mjs`,
  `backfill-payments.mjs`, `ensure-indexes.mjs` (keep its index list in step with the models). Scripts are `.mjs` because the package is CommonJS; do **not**
  import from `src/` in them (Node would parse those `.js` files as CJS and fail).

## Agreed scope (Phase 1)
Till with customer search/new customer, services by category (repairs inside Alterations), discount,
print popup (customer copy / shop copy / garment tags), orders and status, WhatsApp ready message,
customers with full history, daily/weekly/monthly reports that print.
Retail partners page stays as a static layout until its logic is designed. Online booking comes later.

## Done
1. ~~Price list admin page~~ — `/prices`. Editing a price never rewrites past orders (items keep a snapshot);
   a service used on any order is hidden rather than deleted.
2. ~~Settings collection~~ — `/settings`, used by `src/app/print/[id]`. Live receipt preview on the page.
3. ~~`Payment` collection~~ — cash-up counts money on the day taken, including balances at collection.
   Run `npm run backfill-payments` once on an existing database.
- Security hardening: scrypt password, expiring signed sessions, login lockout, CSP + security headers.
- Backups: `npm run backup` / `npm run restore` (Extended JSON, type-faithful). Restore tested end to end.
- Direct roll printing via a queue + on-site print agent — no Chrome dialog.
- Go-live for the real shop (see `GO-LIVE.md`): SRP-275III layout, receipts queued with the order,
  A5/A4 laser printing, 44px tap targets, no new tabs, Vercel config (`vercel.json`, `after()` for alerts),
  one-click till PC installer, `npm test`.
- Website admin inside the shop system (`/website`): quotes, messages, blog, page text and pictures.
- Printer by IP with live status (paper/cover/off), staff warning bar incl. network drop,
  email alerts on faults, payment stages Due/Paid/Refunded, refund/cancel with reason,
  receipts by email/WhatsApp/text.

## Next steps (in order)
4. Garment photos: upload to Cloudflare R2 with signed URLs (same pattern as the Surrey Quays project).
5. Edit an order before work starts (cancel/refund is done).
6. Report print layout to the owner's sample (he will provide it).
7. Per-staff logins and roles (owner vs staff) if he wants to see who took each order.
8. Later: retail partner billing, online booking.

## Testing
`npm test` = build + everything in `test/` (local DB copy on its own port and folder, fake SMTP, fake SRP-275III
on port 9100, the real print agent, Chrome via playwright-core for screenshots/PDFs in `test-output/`).
Local: `npm run dev:db` (persistent replica set on port 27027, data in `.localdb/`) then `npm run dev`.
`npm run build` must pass. Operations, security and backup/restore are documented in `OPERATIONS.md`;
the full set-up in order (services, Vercel, website, printers, till PC, staff sheet) is `SETUP.md`. For a local DB without Atlas, `mongodb-memory-server` works for quick tests.
Check money maths with a discount and a pay-on-collection order before shipping changes to orders or reports.
For changes to orders/payments/customers, also fire the same request several times **concurrently** and
check that only one order / payment / customer results. Test on a replica set (`MongoMemoryReplSet`) so
transactions are exercised, and on a standalone too (the app falls back to no transactions there).
