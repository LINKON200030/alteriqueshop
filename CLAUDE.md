# CLAUDE.md — Alterique Shop System

Point-of-sale and CRM for Alterique (alterations, dry cleaning, bridal, curtains), London.
Owner-facing, used on a till computer with an 80mm thermal printer.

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
- IDs: customers `C-00001` (one per person, never changes — duplicate phone returns the existing customer),
  orders `A-10001`, garment tags `A-10001-1`, `-2`… one per garment. Numbers come from `nextNumber()` in `src/models/Counter.js`.
- Auth: shared staff password, stored as a **scrypt hash** in `STAFF_PASSWORD_HASH` (`npm run hash-password`).
  The session cookie is an HMAC-signed token with a 12h sliding expiry (`src/lib/auth.js`, Web Crypto so it
  runs on the Edge). `src/middleware.js` guards every page and `/api/*` except `/login` and `/api/login`.
  Login is rate limited per IP in MongoDB (`src/models/LoginAttempt.js`). Security headers live in `next.config.mjs`.
  Password checking is Node-only (`src/lib/password.js`) — never import it from middleware.
- **Money taken** is recorded in `src/models/Payment.js`, one row per movement, dated when it was taken.
  Reports count the drawer from Payments, never from `order.paid`. See `OPERATIONS.md`.
- **Printing** does not use the browser. The server renders ESC/POS in `src/lib/escpos.js`; jobs queue in
  `src/models/PrintJob.js`; the shop laptop runs `agent/print-agent.mjs`, which polls `/api/agent/next`
  with a bearer `PRINT_AGENT_TOKEN` and writes the bytes to the printer. Keep receipt layout in `escpos.js`
  so the agent never needs reinstalling. `src/app/print/[id]` is now only a preview/fallback.

## Layout
- `src/app/(shop)/` — pages with the sidebar: till (`page.js`), `orders`, `customers`, `customers/[id]`, `reports`, `partners`.
- `src/app/print/[id]` — 80mm slips: `?copies=customer,shop,tags`.
- `src/app/api/` — `customers`, `customers/[id]`, `services`, `orders`, `orders/[id]`, `reports`, `login`, `logout`.
- `src/app/(shop)/prices` — price list admin; `src/app/(shop)/settings` — shop details.
- `src/models/` — Customer, Service, Order, Counter, Payment, Settings, LoginAttempt.
- `scripts/` — `seed.mjs` (sample prices), `hash-password.mjs`, `backup.mjs`, `restore.mjs`,
  `backfill-payments.mjs`. Scripts are `.mjs` because the package is CommonJS; do **not**
  import from `src/` in them (Node would parse those `.js` files as CJS and fail).

## Agreed scope (Phase 1)
Till with customer search/new customer, services by category (repairs inside Alterations), discount,
print popup (customer copy / shop copy / garment tags), orders and status, WhatsApp ready message,
customers with full history, daily/weekly/monthly reports that print.
Retail partners page stays as a static layout until its logic is designed. Website editor and online booking come later.

## Done
1. ~~Price list admin page~~ — `/prices`. Editing a price never rewrites past orders (items keep a snapshot);
   a service used on any order is hidden rather than deleted.
2. ~~Settings collection~~ — `/settings`, used by `src/app/print/[id]`. Live receipt preview on the page.
3. ~~`Payment` collection~~ — cash-up counts money on the day taken, including balances at collection.
   Run `npm run backfill-payments` once on an existing database.
- Security hardening: scrypt password, expiring signed sessions, login lockout, CSP + security headers.
- Backups: `npm run backup` / `npm run restore` (Extended JSON, type-faithful). Restore tested end to end.
- Direct thermal printing via a queue + on-site print agent — no Chrome dialog.

## Next steps (in order)
4. Garment photos: upload to Cloudflare R2 with signed URLs (same pattern as the Surrey Quays project).
5. Cancel/refund an order (with reason), and edit an order before work starts.
   `Payment` already supports negative `refund` rows — nothing writes them yet.
6. Report print layout to the owner's sample (he will provide it).
7. Per-staff logins and roles (owner vs staff) if he wants to see who took each order.
8. Later: retail partner billing, online booking, website content editor.

## Testing
`npm run build` must pass. Operations, security and backup/restore are documented in `OPERATIONS.md`. For a local DB without Atlas, `mongodb-memory-server` works for quick tests.
Check money maths with a discount and a pay-on-collection order before shipping changes to orders or reports.
