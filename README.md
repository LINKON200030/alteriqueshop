# Alterique Shop System

Till, orders, customers (CRM) and sales reports for Alterique.
Next.js 15 (App Router, JavaScript) · Tailwind CSS 4 · MongoDB (Mongoose).

## Run it on your computer

1. Install Node.js 20.6 or newer.
2. In this folder: `npm install`
3. Copy `.env.example` to `.env.local` and fill it in:
   - `MONGODB_URI` — your MongoDB Atlas connection string (database name `alterique`)
   - `STAFF_PASSWORD` — the password staff type to sign in
   - `AUTH_SECRET` — a long random string (`openssl rand -hex 32`)
4. Load the starter price list (sample prices — replace them): `npm run seed`
5. Start: `npm run dev` and open http://localhost:3000

## What works now

- **Till** (`/`) — live customer search (name, phone, email or C-number), add a new
  customer, services by category (repairs are inside Alterations), quantities and
  item notes, garment notes, ready-by date, discount (% or £, with a reason),
  card / cash / pay on collection with a deposit.
- **One customer number for life** — adding a customer whose phone is already saved
  returns the existing customer and their C-number instead of making a new one.
- **Printing** — after "Take order" a popup lets you choose: customer copy, shop copy,
  garment tags (one numbered tag per garment). Opens `/print/A-10001` formatted for an
  80mm thermal printer.
- **Orders** (`/orders`) — filter by status, search, move jobs through
  Received → In progress → Ready → Collected, WhatsApp "ready to collect" message
  (opens WhatsApp with the text filled in), takes the balance on collection.
- **Customers** (`/customers`) — live search, full profile, edit details, full order
  history with items and values, lifetime totals.
- **Reports** (`/reports`) — daily, weekly (Mon–Sun) and monthly, any date; sales,
  discounts, VAT, by service type, money taken by payment type; print button.
- **Retail partners** (`/partners`) — layout only, sample data. Logic comes later.
- Staff sign-in protects every page and API.

## Thermal printer setup

The print page uses `@page { size: 80mm auto; margin: 0 }`. In Chrome's print dialog
pick the thermal printer, set margins to None, and tick "Background graphics" off.
For no dialog at all, run Chrome with `--kiosk-printing` on the till computer.

## Going live

- Host on Vercel; add the three env variables in the project settings.
- Database: MongoDB Atlas on a **paid tier** (M10+) with continuous backup /
  point-in-time restore turned on. Also keep your own nightly copy elsewhere
  (`mongodump` to Cloudflare R2 or similar).
- Keep a phone hotspot in the shop as an internet backup.
