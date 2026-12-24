# Running Alterique in the shop

Everything here assumes the agreed setup: **MongoDB Atlas Flex** in Ireland (AWS
eu-west-1) for the database, the app **hosted over HTTPS** on Vercel in Dublin (`dub1`,
beside the database), email through **Brevo** SMTP, backups in a private **Cloudflare
R2** bucket, and the till PC acting only as a browser
plus the print agent. Setting up the shop itself is in `GO-LIVE.md`.

---

## 1. First-time setup

### Database (Atlas)

1. Create a **Flex** cluster in **Ireland (AWS eu-west-1)**, beside the Vercel
   region `dub1`, and a database called `alterique`.
2. Create a database user with **`readWrite` on `alterique` only** — not an admin
   user — and a **long random password** (Atlas's *Autogenerate Secure Password*).
   If the app's credentials ever leak, the damage is limited to this one database.
3. **Network Access: allow access from anywhere (`0.0.0.0/0`).** Vercel's outgoing
   addresses change all the time, and its fixed addresses (Static IPs) cost $100 a
   month, which we do not use. The database is protected instead by that long random
   password and by the user only being able to use the `alterique` database. If the
   connection string ever leaks, change the user's password in Atlas and in Vercel.
4. Backups: Flex's daily snapshot plus the 2-hourly R2 archives (see §3).
5. After every deploy of a new version, and after any restore, run:

   ```bash
   npm run ensure-indexes
   ```

   It builds the indexes the app depends on, including the rule **one customer
   per phone number**. If older data already has two customers sharing a phone,
   that rule cannot be switched on: the script lists them by customer number.
   Give one a different phone (or clear it) on the Customers page and run it again.
   Until it prints "All indexes in place", duplicate customers are still possible.

### Environment variables

Copy `.env.example` to `.env.local` locally, or paste the same keys into your
host's environment settings.

| Variable | Required | Notes |
|---|---|---|
| `MONGODB_URI` | yes | Scoped Atlas user, not admin |
| `STAFF_PASSWORD_HASH` | yes | Generate with `npm run hash-password` |
| `AUTH_SECRET` | yes | `openssl rand -hex 32` |
| `COOKIE_INSECURE` | no | **Only** for a local HTTP till. Never set this when hosted |
| `BACKUP_DIR` / `BACKUP_KEEP` | no | Manual `npm run backup` only: folder (`./backups`) and how many to keep (14) |
| `R2_ACCOUNT_ID` `R2_BUCKET` `R2_ACCESS_KEY_ID` `R2_SECRET_ACCESS_KEY` | yes, hosted | The private Cloudflare R2 bucket for the automatic backups (§3) |
| `BACKUP_KEEP_DAYS` | no | Days of R2 backups to keep. Default 30 |
| `PRINT_AGENT_TOKEN` | yes, to print | Shared with the shop's print agent (§5) |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` `MAIL_FROM` | for email | Emailed receipts and alerts (§4b). **Brevo**: `smtp-relay.brevo.com`, port `587` (STARTTLS), the Brevo SMTP login and an SMTP key. Brevo's **IP blocking for SMTP keys must be off** (Security → Authorised IPs), because Vercel's address changes; with it on, every email is refused |
| `ALERT_EMAIL` | recommended | Who gets technical-fault emails. Comma-separate several |
| `ALERT_HOURS` / `ALERT_DAYS` | no | Default `08:30-18:30`, `1-6` (Mon–Sat), UK time |
| `MONITOR_IN_PROCESS` / `CRON_SECRET` | serverless only | Set `MONITOR_IN_PROCESS=0`; Vercel Cron calls `/api/cron/monitor` and `/api/cron/backup` with `Bearer CRON_SECRET` |

After every deploy or restore run `npm run ensure-indexes` (it also fills in the
payment stage on orders made before it existed).

Set the staff password:

```bash
npm run hash-password
```

Paste the printed `STAFF_PASSWORD_HASH=...` line in, and **delete any
`STAFF_PASSWORD` line**. The plaintext password is then stored nowhere.

> Changing `STAFF_PASSWORD_HASH` *or* `AUTH_SECRET` signs every till out
> immediately. That is the kill switch if a till PC is lost or someone leaves.

---

## 2. How sign-in works

- One shared staff password, hashed with **scrypt** (N=16384). Verified in
  constant time, so a wrong password leaks nothing through timing.
- The session cookie is an **HMAC-signed token carrying an expiry**, not a
  fixed hash. It is `httpOnly`, `sameSite=lax`, and `Secure` when hosted.
- Sessions last **12 hours** and slide forward while the till is in use, so staff
  are not signed out mid-shift, but an abandoned session dies on its own.
- Failed logins are rate limited **per IP, in the database** (so it survives
  restarts and works across multiple instances): 8 failures in 15 minutes
  triggers a lockout, doubling on repeat offences up to one hour. While locked,
  even the correct password is refused.
- Security headers (CSP, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy,
  Permissions-Policy, HSTS in production) are set in `next.config.mjs`.

### If a till PC or laptop is lost or stolen

1. Change `AUTH_SECRET` **and** `STAFF_PASSWORD_HASH`.
2. Redeploy / restart.

Every existing session stops working the moment that redeploy lands.

---

## 3. Backups

**Two independent layers. Do not rely on only one.**

### Layer 1: Atlas Flex's daily snapshot

The database is an Atlas **Flex** cluster in Ireland (AWS eu-west-1). Flex takes
**one snapshot a day** by itself, which covers the cluster being lost. On its own
that could lose up to a day of orders, and it does not protect against someone
with valid credentials deleting data.

### Layer 2: automatic archives in Cloudflare R2 (every 2 hours)

Vercel Cron calls `GET /api/cron/backup` (with `Bearer CRON_SECRET`) **every hour**
(`vercel.json`). The route (`src/app/api/cron/backup/route.js`) decides by UK shop
hours (`ALERT_HOURS` / `ALERT_DAYS`, the same ones the alerts use) whether a backup
is due (`src/lib/backupSchedule.js`):

- **while the shop is open:** when the last good backup is 2 hours old;
- **after closing:** once, so the day's last orders are saved; then nothing more until
  the shop opens again (closed days add no copies).

Each backup is one gzipped Extended JSON archive of **every collection**, written
server-side on Vercel to the **private** R2 bucket as
`backups/alterique-YYYY-MM-DD-HHMM.json.gz` (UTC). It is the same format as
`npm run backup`, so `npm run restore` reads it. Archives older than
`BACKUP_KEEP_DAYS` (default **30**) are deleted after each upload; anything outside
`backups/` in the bucket is never touched.

- **Failure:** the owner (`ALERT_EMAIL`) gets one email "Backup FAILED" with the reason
  and the last good backup, a reminder every 2 hours while it lasts, and "Resolved"
  when one works again. The hourly call retries by itself.
- **Two calls at once** (a manual run during the cron): a 10-minute lock in the
  `backupstates` collection lets only one run.
- **Run one now:** Vercel → Settings → Cron Jobs → `/api/cron/backup` → Run (the first
  one ever always runs), or call it with `?force=1` and the bearer secret.
- The state (last good backup, last error) is in the `backupstates` collection.

**The database password is never on the shop PC.** The backup runs on Vercel, which
already has `MONGODB_URI`; the R2 keys are only in Vercel too. The till PC only has
the print agent's token.

Settings (Vercel): `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY` (an R2 API token with *Object Read & Write* on that one
bucket), `BACKUP_KEEP_DAYS`. Setup steps: GO-LIVE.md, "Backups (Cloudflare R2)".

### A manual archive (owner's computer)

```bash
npm run backup
```

Writes the same archive to `BACKUP_DIR` (default `./backups`) and keeps the newest
`BACKUP_KEEP`. Useful before a risky change. It needs `MONGODB_URI` in `.env.local`,
so run it on the owner's computer, **never the till PC**, and delete `.env.local`
afterwards.

It uses Extended JSON, so `ObjectId`s and `Date`s round-trip exactly. No `mongodump`
binary is needed.

### Restoring

1. Cloudflare → R2 → the bucket → `backups/` → pick the archive → **Download**.
2. On the owner's computer, put the target's connection string in `.env.local`
   (`MONGODB_URI=…`): a new, empty database to check a backup, the live one only to recover.
3. Then:

```bash
npm run restore -- --list                                    # archives in ./backups
npm run restore -- C:\Downloads\alterique-....json.gz --dry-run   # what would change?
npm run restore -- C:\Downloads\alterique-....json.gz --yes       # do it
npm run ensure-indexes
```

Restore **replaces** the collections in the archive. It refuses to run without
`--yes`, and `--dry-run` prints a before/after document count per collection.
Delete `.env.local` afterwards.

> **Test your restore.** An untested backup is a guess. `npm test`
> (`test/backup.test.mjs`) takes a backup through the cron route into a fake R2
> bucket, then restores that exact object into an empty database and checks every
> collection's count and that the payments are identical. Do it once for real
> before the trial week: restore the latest R2 archive into a new, empty Atlas
> database and compare the counts with the shop's Orders and Customers pages.

---

## 4. Money and the daily cash-up

The `Payment` collection records every movement of money as its own row, dated
when it was taken. This is what makes the daily report match the drawer:

- A **deposit** at order time is recorded with the method it was handed over as
  (the till asks Cash or Card next to the deposit box).
- A **balance** settled at collection is recorded on **that** day, not the day
  the order was written.
- The report's **Total taken** is the sum of payments **in the period** (card and
  cash together), split by method and by kind. **Card** and **Cash** are always on
  their own lines: count the cash drawer against **Cash**, and the card machine's
  end-of-day total against **Card**.
- "Still owed" is a separate figure about orders, not cash.
- Taking a balance at collection asks **Paid cash / Paid card**, so card
  balances are not counted as cash in the drawer.

### Printing and saving reports

- **Daily**: *Print daily report* prints it on the roll printer, through the same
  queue as receipts. *Print A4* prints it on the laser printer. *Preview* shows the roll version.
- **Weekly / monthly**: *Print A4* prints on the laser printer; *Save as PDF* downloads it.
  The letterhead comes from Settings.

### Safe against double clicks and dropped wifi

- Every ticket on the till carries its own request id. If the connection drops
  after the order was saved, pressing *Take order* again returns the **same**
  order (the till says "Already saved as A-…") instead of a second order and a
  second payment. If the save really failed, the ticket stays filled in. Just retry.
- Taking a balance is a conditional update: it only happens while the order is
  unpaid, so double clicks or two tills at once record it exactly once.
- On Atlas, an order and its payment row are written in **one transaction**. They
  land together or not at all, so the cash-up cannot drift from the orders.

If you upgraded an existing database, run the one-off migration so historical
takings are not invisible:

```bash
npm run backfill-payments -- --dry-run
npm run backfill-payments -- --yes
```

It is idempotent — orders that already have a payment row are skipped. Orders
originally marked "pay on collection" have no recorded method, so they are
assumed **cash** and flagged in the output.

---

## 4b. Payment stages, refunds, receipts and alerts

**Every order is in exactly one payment stage**, shown as a coloured chip on the
orders list, the customer page, the receipt and the pop-up after taking an order:

| Stage | Meaning |
|---|---|
| **Due** | Not fully paid. A deposit may have been taken; the rest is due on collection ("Deposit £10.00 paid · £36.00 due on collection") |
| **Paid** | Paid in full — at the counter, or when the balance was taken at collection |
| **Refunded** | The money taken was given back. The order is also cancelled (unless already collected) |

- **Refund**: Orders → the order → **Refund**. A reason is required, and whether
  the money went back as cash or card. It writes a negative row to the cash-up on
  the day of the refund, and the order leaves the sales figures. Clicking twice,
  or on two tills, refunds once.
- An order with nothing paid shows **Cancel** instead — no money moves.
- An order can no longer be set to "cancelled" without going through Refund/Cancel.

**Sending the receipt.** After taking an order (and from Orders / the customer
page) staff can **Email** it (sent by the server, needs SMTP), open **WhatsApp**
with the receipt typed in, or open a **text message**. Each send is recorded on
the order. Typing an email for a customer with none on file saves it.

**Technical alerts by email.** A watchdog checks every minute and emails
`ALERT_EMAIL` when, during shop hours:

- the print agent has not checked in for 3 minutes,
- the printer has been out of paper / cover open / off / unreachable for 2 minutes,
- receipts have failed, or one has waited more than 5 minutes,
- the database is unreachable, or the server hits an unexpected error.

Each problem is emailed once, reminded every 2 hours while it lasts, and a
"Resolved:" email follows when it clears. **Settings → Alerts** shows what is
active and has **Send a test alert**. Without SMTP the alerts go to the server log.

**Staff warnings on screen.** Every page has a bar at the top that appears only
when something is wrong, in plain words with steps: printer out of paper / cover
open / off, printer agent not running, receipts failed (with **Retry printing**),
**network dropped** (this till lost its connection — check the wifi), or the shop
system not answering. It turns green ("Connection is back") when it recovers.

## 5. Printers

The shop has two printers:

| Printer | What it prints | How |
|---|---|---|
| **Bixolon SRP-275III** roll printer (impact, 76mm **wet-strength** paper, cutter), wired network | Customer receipt and shop copy (by themselves on *Take order*), garment tags (on the button), the daily report | Server renders ESC/POS → queue → print agent on the till PC → printer |
| **Brother HL-L2445DW** laser printer, shop Wi-Fi, the Windows **default printer** | Lost receipts reprinted on A5 or A4, weekly and monthly reports on A4 (and the daily report on A4 if wanted) | The browser, with no print window (`--kiosk-printing`) |

If the laser printer is off or jammed, Windows holds the page in its queue and
the till carries on as normal. Taking orders never depends on it.

### How the roll printer works

```
  till (browser)                hosted app                 till PC
  ──────────────                ──────────                 ───────
  Take order   ──POST order──▶  order + payment + receipt job
                                written together (one transaction)
                                    ▲                      print agent
                                    └──────poll────────────  (node)
                                   returns ESC/POS bytes         │
                                                                 ▼
                                                    Bixolon SRP-275III (port 9100)
```

**Why an agent is needed.** The app is hosted in a datacentre; the printer is on
a cable in the shop. There is no route from one to the other. A small program on
the till PC bridges that gap by pulling work from the queue.

- The two receipts are queued **by the server in the same write as the order**,
  keyed on the order number, so a double tap, a retry after the wifi drops, or two
  tills cannot print them twice, and an order that did not save never prints.
- *Print garment tags* sends one job per tap, with its own id: a double tap prints
  the tags once.
- The **server** renders the bytes (`src/lib/escpos.js`); the agent only copies
  them to the printer. Changing the receipt layout never means reinstalling anything.

**The paper is 76mm and the printer uses font B (7x9): 40 characters a line.**
Every job starts by selecting font B and code page 437 (for £). Big text uses
`ESC !` (this printer has no `GS !`), and there are no barcodes or QR codes. The
test suite checks every byte against the commands in the Bixolon manual.

**Paper out, cover open.** The agent asks the printer for its status before and
during each job. If the roll ends half way through a receipt, the printer stops
and the agent waits; staff see *Printer is OUT OF PAPER* with steps on every
till; when the new roll is in, the printer finishes the same receipt. A receipt
is only printed again if the printer was switched off part way, and then the
whole job is reprinted (better a duplicate than a missing receipt).

**Paper: 76mm wet-strength rolls only, never plain paper.** Receipts and garment
tags come off the same roll, and the tags go through dry cleaning and wet cleaning
pinned to the garment. A plain-paper tag falls apart and the garment loses its
number. Thermal paper does not print at all (this is an impact printer). The paper
warnings on the till, in Settings, in the print agent's window and in the fault
emails all say this (`src/lib/printerHelp.js`, `agent/print-agent.mjs`).

**Ribbon.** It is an impact printer: the print gets faint as the ribbon wears.
Keep a spare ribbon (Bixolon ribbon for the SRP-275) in the drawer.

### Setting it up

The one-click installer (`install-till.bat`, see `GO-LIVE.md`) does all of this
on the till PC. By hand:

**1. Generate a shared token** and put the *same* value in both places:

```bash
openssl rand -hex 32
```

- server environment (Vercel): `PRINT_AGENT_TOKEN=...`
- till PC: `agent/.env.agent` → `PRINT_AGENT_TOKEN=...`

Rotating this token revokes the agent **without** signing any till out.

**2. Give the roll printer a fixed IP address.**

1. Find its IP: switch the printer **off**, hold **FEED**, switch it **on**. It
   prints a settings page with its IP address.
2. In the router, give that printer a **fixed IP** (a "DHCP reservation").
   Otherwise the address can change after a power cut and printing stops.
3. In `agent/.env.agent`: `PRINTER_IP=192.168.1.50` and `PRINTER_PORT=9100`.

Do the same for the Brother (fixed IP in the router), so Windows always finds it.

**3. Start the agent** on the till PC: `install-till.bat` sets it to start with
Windows, minimised. By hand: `node agent/print-agent.mjs`. It needs nothing but
Node: no npm install, no native modules.

**4. Prove it works.** Open **Settings** in the app. The roll printer panel shows
whether the agent is online, and **Print a test page** prints a 40-character ruler
and the big and bold text samples. The ruler must fit the paper exactly.

### When something goes wrong

The Settings page is the first place to look. The same warnings show in a red bar
on every till page, with steps.

| What you see | What it means |
|---|---|
| "Agent never seen" | The agent has never run. Start it (restart the till PC) |
| "Agent offline · last seen …" | It has stopped, or the till PC is off or offline. Restart the till PC. The agent checks in every couple of seconds, so this is never a false alarm from a quiet spell |
| "N jobs failed" | Fix the printer, then **Retry failed** |
| Out of paper / Cover open / Not answering | Steps are shown on screen; waiting receipts print by themselves once fixed |
| Jobs waiting, agent online | Printer reachable but slow. Check for a jam |

A failed job is **not** lost. Clear the fault and press **Retry failed** in
Settings; the receipt prints without re-taking the order.

### Lost receipts and A4 reports (laser printer)

- **Orders** list or the **customer page** → **Print** → **Print A5** or **Print A4**.
  The page sets its own paper size and margins, so there is nothing to choose in a
  print window (there is none on the till).
- **Reports** → Weekly or Monthly → **Print A4** (or **Save as PDF**). Daily has
  **Print daily report** (roll) and **Print A4**.
- `/print/A-10001` is a preview of a receipt as A5 or A4, customer or shop copy.
  It opens in the same tab and has a **Back** button.

### Cash drawer

If a cash drawer is wired to the printer, `escpos.js` already has the standard
kick command (`Receipt.kick()`). It is not called yet. Ask if you want it to
open on cash payments.

## 6. Day-to-day admin

| Task | Where |
|---|---|
| Add, edit, hide or delete a service | **Price list** page |
| Set a service to quoted-at-the-counter pricing | **Price list** -> Fixed / **Variable** |
| Shop name, address, phone, VAT, receipt footer | **Settings** page |
| Daily / weekly / monthly takings | **Reports** page |
| Website quotes, messages, blog, text and pictures | **Website** page (§6b) |

### Fixed vs variable prices

Each service is one or the other:

- **Fixed** — the till always charges the price in the list. The browser cannot
  change it; a tampered request is ignored and the list price is used.
- **Variable** — tapping it on the till opens a prompt asking staff for the
  price of *this* job, which then goes on the ticket. Use it for bridal,
  curtains and leather repair. Any price set in the list is only a suggestion
  that prefills the prompt.

A quoted price can be corrected before the order is taken by tapping the amount
on the ticket. Quoted amounts are bounded server-side to £0-£10,000, and each
quote becomes its own ticket line so two jobs at different prices never merge.

Editing a price **never** rewrites past orders — every order item keeps a
snapshot of the name, category and price it was sold at, so an old receipt
reprints exactly as issued.

A service that has appeared on any order cannot be deleted; it is hidden
instead, so history stays readable. Only a never-sold service is truly removed.

---

## 6b. The public website

The **Website** page manages alterique.co.uk **completely**, so the owner never
needs the website's own admin page (alterique.co.uk/admin). The site is a separate
project (AlteriqueUk) with its own server and database; this system only talks to its
API, server to server.

| Tab | What it does |
|---|---|
| Quote requests | Requests from the website form, with photos. Set the status, call / WhatsApp / email, or save the sender as a customer. At the top: whether the website's quote emails are reaching the owner, with **Send a test email** |
| Messages | Messages from the contact page |
| Customers | The website's own customer list (its CRM): everyone who sent a quote request, plus any added by hand. Search, add, edit, remove, **Merge duplicates** (same phone or email), and **Save as shop customer** to copy one into the till's customers |
| Blog | Write, edit, hide or delete posts, with a picture |
| Text & pictures | Contact details, opening hours, home page, service pages, gallery, reviews |

Changes show on the website within a few minutes. **Go back to the original**
restores a section's first text. Everyone who can sign in to the till can use
this page, because there is one shared password. The contact details here are the
website's; the ones printed on receipts are in **Settings**.

**Connecting it (once):**

1. Make a token: `openssl rand -hex 32`.
2. On the website's API server set `POS_API_TOKEN` to it, and the `R2_*` picture
   storage settings if they are not there yet. Pictures cannot be uploaded without them.
3. Here set `WEBSITE_API_TOKEN` to the same value and `WEBSITE_API_URL` to the
   API server's address. If the picture bucket has its own domain, also set
   `WEBSITE_IMAGE_HOST` before building.

---

## 7. Still outstanding

These are known gaps, not oversights:

- **Email needs SMTP settings.** Until `SMTP_*` are set, emailed receipts are
  refused with a clear message and alerts only go to the server log.
- **Not yet run against the real printers.** `npm test` runs the whole path
  against a simulated SRP-275III on port 9100: every byte is checked against the
  Bixolon manual's command list, no line is over 40 characters, and paper-out,
  agent-stopped and database-down are exercised. Only the real printer proves the
  physical alignment: follow the shop checks in `GO-LIVE.md`.
- **No per-staff logins.** One shared password means the system cannot tell you
  *who* took an order. That is CLAUDE.md next-step 7.
- **Garment photos** are not implemented; the button is a placeholder.
