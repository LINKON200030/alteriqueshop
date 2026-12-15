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

**2. Connect the printer.** Two supported routes:

| | Config | Notes |
|---|---|---|
| **Network / WiFi printer** | `PRINTER_HOST`, `PRINTER_PORT=9100` | **Recommended.** Raw TCP. No Windows driver needed at all |
| **USB printer** | `PRINTER_SHARE` | Share it in Windows (Printer properties → Sharing), then use `\localhost\ShareName` |

Most 80mm printers (Epson TM-T82/T88, Xprinter XP-N160II, Bixolon) have an
Ethernet or WiFi model. If you are still buying one, **buy the network version** —
it avoids Windows driver problems entirely.

**3. Copy the config and start the agent** on the shop laptop:

```bash
cp agent/.env.agent.example agent/.env.agent    # then edit it
node agent/print-agent.mjs
```

It needs nothing but Node — no npm install, no native modules.

**4. Prove it works.** Open **Settings** in the app. The Thermal printer panel
shows whether the agent is online, and **Print a test page** sends a real job.

### Keeping the agent running

The agent must be running whenever the shop is open. On Windows, the simplest
reliable option is Task Scheduler:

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
| "Agent last seen N min ago" | It has stopped, or the laptop is offline. Restart it |
| "N jobs failed" | Printer off, out of paper, or jammed. Fix it, then **Retry failed** |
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

## 7. Still outstanding

These are known gaps, not oversights:

- **Not yet run against a real printer.** The whole path has been tested end to
  end against a simulated 80mm printer — the ESC/POS output was captured and
  decoded, and column alignment, the `£` symbol, bold/double-height, cuts, the
  offline-failure path and the retry-recovery path all behave. But only real
  hardware proves the physical alignment. Print a test page from Settings first.
- **No per-staff logins.** One shared password means the system cannot tell you
  *who* took an order. That is CLAUDE.md next-step 7.
- **No cancel/refund flow.** The `Payment` model already supports negative
  `refund` rows, but nothing writes them yet.
- **Garment photos** are not implemented; the button is a placeholder.
