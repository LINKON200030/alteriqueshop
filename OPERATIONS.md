# Running Alterique in the shop

Everything here assumes the agreed setup: **MongoDB Atlas** for the database, the
app **hosted over HTTPS**, and the shop laptop acting only as a browser.

---

## 1. First-time setup

### Database (Atlas)

1. Create a cluster and a database called `alterique`.
2. Create a database user with **`readWrite` on `alterique` only** — not an admin
   user. If the app's credentials ever leak, the damage is limited to this one
   database.
3. Under **Network Access**, add only your host's egress IPs. Do **not** leave
   `0.0.0.0/0` in place.
4. Turn on Atlas backups (see §3).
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
| `BACKUP_DIR` | no | Defaults to `./backups` |
| `BACKUP_KEEP` | no | Defaults to 14 archives |
| `PRINT_AGENT_TOKEN` | yes, to print | Shared with the shop's print agent (§5) |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` `MAIL_FROM` | for email | Emailed receipts and alerts (§4b). Gmail: app password, port 465 |
| `ALERT_EMAIL` | recommended | Who gets technical-fault emails. Comma-separate several |
| `ALERT_HOURS` / `ALERT_DAYS` | no | Default `08:30-18:30`, `1-6` (Mon–Sat), UK time |
| `MONITOR_IN_PROCESS` / `CRON_SECRET` | serverless only | Set `MONITOR_IN_PROCESS=0` and call `/api/cron/monitor` with `Bearer CRON_SECRET` |

After every deploy or restore run `npm run ensure-indexes` (it also fills in the
payment stage on orders made before it existed).

Set the staff password:

```bash
npm run hash-password
```

Paste the printed `STAFF_PASSWORD_HASH=...` line in, and **delete any
`STAFF_PASSWORD` line**. The plaintext password is then stored nowhere.

> Changing `STAFF_PASSWORD_HASH` *or* `AUTH_SECRET` signs every till out
> immediately. That is the kill switch if a laptop is lost or someone leaves.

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

### If a laptop is lost or stolen

1. Change `AUTH_SECRET` **and** `STAFF_PASSWORD_HASH`.
2. Redeploy / restart.

Every existing session stops working the moment that redeploy lands.

---

## 3. Backups

**Two independent layers. Do not rely on only one.**

### Layer 1 — Atlas snapshots

Turn on automated backups in Atlas. This covers the cluster being lost and
supports point-in-time restore. It does **not** protect against someone with
valid credentials deleting data, if the snapshot retention is short.

### Layer 2 — your own archives

```bash
npm run backup
```

Writes a single compressed, dated archive of **every collection** to
`BACKUP_DIR` (default `./backups`), and prunes to the newest `BACKUP_KEEP`.

It uses Extended JSON, so `ObjectId`s and `Date`s round-trip exactly. A naive
`JSON.stringify` backup would silently turn these into strings and produce an
archive that restores into a subtly broken database.

No `mongodump` binary is needed.

**Keep a copy off the machine.** A backup sitting only on the laptop does not
survive theft, drive failure, or ransomware. Copy `backups/` to an external
drive or cloud folder on a schedule.

### Scheduling it (Windows Task Scheduler)

Daily at 19:00, after the shop closes:

```
Program:   C:\Program Files\nodejs\npm.cmd
Arguments: run backup
Start in:  C:\path\to\alterique-app
```

Tick **Run whether user is logged on or not**.

### Restoring

```bash
npm run restore -- --list                         # what have I got?
npm run restore -- backups/alterique-....json.gz --dry-run   # what would change?
npm run restore -- backups/alterique-....json.gz --yes       # do it
```

Restore **replaces** the collections in the archive. It refuses to run without
`--yes`, and `--dry-run` prints a before/after document count per collection.

> **Test your restore.** An untested backup is a guess. Restore into a scratch
> database once, confirm the order count, and you will know it works before the
> day you need it. This project's restore path has been exercised end to end: a
> deliberate wipe of all orders and customers was fully recovered, with
> `ObjectId` and `Date` types intact.

---

## 4. Money and the daily cash-up

The `Payment` collection records every movement of money as its own row, dated
when it was taken. This is what makes the daily report match the drawer:

- A **deposit** at order time is recorded with the method it was handed over as
  (the till asks Cash or Card next to the deposit box).
- A **balance** settled at collection is recorded on **that** day, not the day
  the order was written.
- The report's "Total in the drawer" is the sum of payments **in the period**,
  split by method and by kind.
- "Still owed" is a separate figure about orders, not cash.
- Taking a balance at collection asks **Paid cash / Paid card**, so card
  balances are not counted as cash in the drawer.

### Printing and saving reports

- **Daily**: *Print daily report* sends an 80mm slip to the thermal printer, through
  the same queue as receipts. *Preview* shows it on screen, with a browser-print fallback.
- **Weekly / monthly**: *Save as PDF* downloads an A4 report. The letterhead comes from Settings.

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

## 5. The 80mm thermal printer

Staff click **Print** and it prints. No dialog, no Chrome settings, no browser
involvement at all.

### How it works

```
  till (browser)                hosted app                 shop laptop
  ──────────────                ──────────                 ───────────
  click Print  ──POST job──▶  PrintJob queued
                                    ▲                      print agent
                                    └──────poll────────────  (node)
                                   returns ESC/POS bytes         │
                                                                 ▼
                                                          thermal printer
```

**Why an agent is needed.** The app is hosted in a datacentre; the printer is on
a cable in the shop. There is no route from one to the other. A small program on
the shop laptop bridges that gap by pulling work from the queue.

A queue rather than a direct call also means a receipt survives a paper jam, a
closed browser, or the laptop rebooting mid-order. Nothing is silently lost.

The **server** renders the receipt into ESC/POS bytes; the agent only writes
bytes to the printer. Changing the receipt layout therefore never means
reinstalling anything in the shop.

### Setting it up

**1. Generate a shared token** and put the *same* value in both places:

```bash
openssl rand -hex 32
```

- server environment: `PRINT_AGENT_TOKEN=...`
- shop laptop: `agent/.env.agent` → `PRINT_AGENT_TOKEN=...`

Rotating this token revokes the agent **without** signing any till out.

**2. Connect the printer by IP address.** The printer must be on the shop
network (Ethernet cable or WiFi model) — USB is no longer supported, because a
network printer can report *why* it is not printing.

1. Find its IP: switch the printer **off**, hold **FEED**, switch it **on**. It
   prints a settings page with its IP address.
2. In the router, give that printer a **fixed IP** (a "DHCP reservation").
   Otherwise the address can change after a power cut and printing stops.
3. In `agent/.env.agent`: `PRINTER_IP=192.168.1.50` and `PRINTER_PORT=9100`.

The agent asks the printer for its status before each job (paper, cover,
errors) and only sends receipts while it is ready, so a receipt sent while the
paper is out simply waits and prints once the roll is changed.

**3. Copy the config and start the agent** on the shop laptop:

```bash
cp agent/.env.agent.example agent/.env.agent    # then edit it
node agent/print-agent.mjs
```

It needs nothing but Node — no npm install, no native modules.

**4. Prove it works.** Open **Settings** in the app. The Thermal printer panel
shows whether the agent is online, and **Print a test page** sends a real job.

### Keeping the agent running

The agent must be running whenever the shop is open. Simplest: put a shortcut
to `agent\start-printer-agent.bat` in the Startup folder (Win+R → `shell:startup`).
It restarts the agent if it ever stops. Or use Task Scheduler:

```
Program:   C:\Program Files
odejs
ode.exe
Arguments: agent\print-agent.mjs
Start in:  C:\path	olterique-app
Trigger:   At log on
```

Tick **Restart the task if it fails**, every 1 minute.

### When something goes wrong

The Settings page is the first place to look.

| What you see | What it means |
|---|---|
| "Agent never seen" | The agent has never run. Start it |
| "Agent offline · last seen …" | It has stopped, or the laptop is offline. Restart it. The agent checks in every couple of seconds even with nothing to print, so this is never a false alarm from a quiet spell |
| "N jobs failed" | Printer off, out of paper, or jammed. Fix it, then **Retry failed** |
| Printer chip: Out of paper / Cover open / Not answering | Shown on Settings and in the staff bar, with steps. The agent window shows the same steps in a box |
| Jobs waiting, agent online | Printer is reachable but slow — check for a jam |

A failed job is **not** lost. Clear the fault and press **Retry failed** in
Settings; the receipt prints without re-taking the order.

### Fallback if the agent is down

Every order can still be printed through the browser:

```
/print/A-10001?copies=customer,shop,tags
```

That page previews the slip at 80mm and has a **Print via browser** button
(this is also how to check the letterhead after editing Settings). It does not
open a dialog on its own; add `&autoprint=1` if you want it to.

For browser printing to look right, set Chrome's margins to **None**, scale to
**100%**, and turn **headers and footers off**.

### Cash drawer

If a cash drawer is wired to the printer, `escpos.js` already has the standard
kick command (`Receipt.kick()`). It is not called yet — say the word and it can
fire on cash payments.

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

The **Website** page manages the public site, which is a separate project
(AlteriqueUk) with its own server and database. This system only talks to its API.

| Tab | What it does |
|---|---|
| Quote requests | Requests from the website form, with photos. Set the status, call / WhatsApp / email, or save the sender as a customer |
| Messages | Messages from the contact page |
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
- **Not yet run against a real printer.** The whole path has been tested end to
  end against a simulated 80mm printer — the ESC/POS output was captured and
  decoded, and column alignment, the `£` symbol, bold/double-height, cuts, the
  offline-failure path and the retry-recovery path all behave. But only real
  hardware proves the physical alignment. Print a test page from Settings first.
- **No per-staff logins.** One shared password means the system cannot tell you
  *who* took an order. That is CLAUDE.md next-step 7.
- **Garment photos** are not implemented; the button is a placeholder.
