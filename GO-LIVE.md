# Going live in the shop

This is the list for opening day: what to set up, what to check with the real
printers and screen, what staff do when something fails, a one-week trial, and
what the owner has to arrange. **Start with `SETUP.md`**: the whole set-up step by step,
in order, with a one-page sheet for staff. Technical background is in `OPERATIONS.md`.

---

## 1. Settings

### Vercel (where the shop system runs)

1. Import the **alteriqueshop** repository (not the AlteriqueUk website).
2. `vercel.json` already sets:
   - the region to **Dublin (dub1)**, next to the database in Ireland, so every till
     request is a short hop;
   - the watchdog (`/api/cron/monitor`) **every 2 minutes**;
   - the backup check (`/api/cron/backup`) **every hour** (it backs up every 2 hours while
     the shop is open and once after closing; see "Backups" below).
   These need the **Vercel Pro** plan: on the free (Hobby) plan Vercel only runs a cron
   once a day, so fault emails would arrive late and backups would be daily.
   **We do not use Vercel Static IPs** (an extra $100 a month); Atlas is opened as
   described below instead.
3. Project → Settings → Environment Variables (Production):

| Name | What to put |
|---|---|
| `MONGODB_URI` | The Atlas connection string (below) |
| `AUTH_SECRET` | A long random string: `openssl rand -hex 32` |
| `STAFF_PASSWORD_HASH` | From `npm run hash-password` (the staff password is never stored itself) |
| `PRINT_AGENT_TOKEN` | Another random string. The same value goes in `agent/.env.agent` on the till PC |
| `CRON_SECRET` | Another random string. Vercel sends it to the watchdog and the backup check by itself |
| `MONITOR_IN_PROCESS` | `0` |
| `ALERT_EMAIL` | The owner's email, for fault alerts and failed backups |
| `APP_URL` | The shop system's address, e.g. `https://alterique-shop.vercel.app` (used for the link in alert emails) |
| `ALERT_HOURS`, `ALERT_DAYS` | Opening hours, e.g. `08:30-18:30` and `1-6` (Mon–Sat). Used for alerts **and** the backup times |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Brevo, see "Email" below |
| `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Cloudflare R2, see "Backups" below |
| `BACKUP_KEEP_DAYS` | `30` (the default) |
| `WEBSITE_API_URL`, `WEBSITE_API_TOKEN` | Only if the website admin is used |

Do **not** set `COOKIE_INSECURE` on Vercel.

4. Deploy, then run `npm run ensure-indexes` once against the live database (it makes
   duplicates impossible at database level). Do this **on the owner's own computer, never
   the till PC**: create a file `.env.local` in this folder with one line,
   `MONGODB_URI="…the Atlas connection string…"`, run `npm run ensure-indexes` (PowerShell
   or cmd), then delete `.env.local` again. **The database password never goes on the
   shop PC**: the till PC only has the print agent's token.

### MongoDB Atlas (the database)

1. Create a **Flex** cluster in **Ireland: AWS eu-west-1** (the Vercel region `dub1` is
   next to it). Flex is a replica set, so orders and payments are still saved together.
2. **Database Access** → add a database user with a **long random password** (use Atlas's
   *Autogenerate Secure Password*) and **only** the role *readWrite* on the database
   `alterique` (Specific Privileges → readWrite @ alterique). Not "Atlas admin", not
   "read and write to any database".
3. **Network Access** → *Allow access from anywhere* (`0.0.0.0/0`). Vercel's addresses
   change all the time, so a fixed list cannot work without paid Static IPs. The database
   is protected by the long random password and by that user only being able to use the
   `alterique` database. Never share the connection string; if it leaks, change the
   user's password in Atlas and in Vercel.
4. Backups: Flex keeps **one snapshot a day** by itself. On top of that the shop system
   saves its own backups to Cloudflare R2 every 2 hours (below).

### Backups (Cloudflare R2)

1. Cloudflare → **R2** → *Create bucket*, e.g. `alterique-backups`, location *Automatic*
   (or EU). Leave **Public access off**: the bucket stays private.
2. R2 → *Manage R2 API Tokens* → *Create API token* → permission **Object Read & Write**,
   applied to **that bucket only**. Copy the *Access Key ID* and *Secret Access Key* into
   Vercel (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`), and the bucket name (`R2_BUCKET`)
   and your Cloudflare *Account ID* (`R2_ACCOUNT_ID`, shown on the R2 page).
3. What happens then, by itself:
   - every 2 hours while the shop is open, and once after closing, a backup of the whole
     database is saved as `backups/alterique-YYYY-MM-DD-HHMM.json.gz` (time in UTC);
   - backups older than **30 days** are deleted;
   - if a backup fails, **you get an email** ("Backup FAILED"), and "Resolved" when the
     next one works. It retries every hour.
4. **Check it on day one:** Vercel → Project → Settings → Cron Jobs →
   `/api/cron/backup` → **Run** (the very first run always makes a backup). Then look in
   the R2 bucket: a new `backups/alterique-….json.gz` file should be there.
5. **Restore** (on the owner's computer, never the till PC):
   1. Cloudflare → R2 → the bucket → `backups/` → choose the file → **Download**.
   2. In this folder, put the target database's connection string in `.env.local`
      (a new, empty Atlas database to check a backup; the live one only to recover).
   3. `npm run restore -- C:\path\to\alterique-….json.gz` shows what it would do;
      add `--yes` to do it. Then `npm run ensure-indexes`. Delete `.env.local` afterwards.
   Test this once before the trial week, into an empty database, and compare the counts it
   prints with the shop's Orders and Customers pages.

### Email (Brevo)

1. Brevo → *SMTP & API* → **SMTP** tab: note the login and create an **SMTP key**.
2. Vercel: `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USER=` the Brevo SMTP
   login, `SMTP_PASS=` the SMTP key, `MAIL_FROM="Alterique <receipts@your-domain>"`
   (a sender or domain verified in Brevo → *Senders, domains & dedicated IPs*).
3. **Turn off Brevo's IP blocking for SMTP keys** (Brevo → Security → *Authorised IPs* →
   deactivate blocking of unknown IP addresses). Vercel sends from addresses that keep
   changing; with blocking on, Brevo refuses them and **every receipt email and fault
   alert is silently lost**.
4. Check: Settings in the shop system → send a test receipt to yourself, and switch the
   print agent off for 5 minutes during opening hours: an alert email should arrive.

### The till PC (Windows 11, touchscreen)

1. Install **Google Chrome** and **Node.js LTS** (nodejs.org).
2. Copy this folder to the PC, e.g. `C:\Alterique`.
3. Copy `agent\.env.agent.example` to `agent\.env.agent` and fill in:
   `APP_URL` (the Vercel address, `https://…`), `PRINT_AGENT_TOKEN`, `PRINTER_IP`.
4. Install the Brother HL-L2445DW (Settings → Bluetooth & devices → Printers → Add device).
5. **Double-click `install-till.bat`.** It:
   - checks Chrome and Node and the agent settings, and says in plain words what is missing;
   - puts an **Alterique Till** icon (shop logo) on the desktop;
   - opens the till in Chrome full screen (`--kiosk --kiosk-printing …`, its own profile,
     no "restore pages" message after a power cut);
   - starts the print agent (minimised) and the till every time Windows starts, and
     waits until the shop system answers, so staff never see an error page;
   - stops the PC and the screen going to sleep;
   - makes the Brother the default printer and stops Windows changing it;
   - ends with what worked and what is left to do by hand.
   Running it again is safe. `uninstall-till.bat` undoes it.
6. **Windows sign-in after a power cut.** So the till comes back without anyone typing:
   Settings → Accounts → Sign-in options → turn off "For improved security, only allow
   Windows Hello sign-in", then press Win+R, type `netplwiz`, untick "Users must enter a
   user name and password", and enter the shop account's password once. Use a local
   account just for the till, not the owner's personal Microsoft account.
7. Install **WhatsApp** from the Microsoft Store and link it to the shop phone.
8. **One tap on the desktop icon:** Windows opens desktop icons with two taps unless you
   change it once: File Explorer → ⋯ → Options → General → **Single-click to open an item**
   → OK. (The till opens by itself when the PC starts, so staff rarely need the icon.)
9. To leave kiosk mode for maintenance: plug in a keyboard and press **Alt+F4**.

### Fixed IP addresses for both printers

In the shop router's admin page, find **DHCP reservation** (or "static lease") and
reserve an address for each printer by its MAC address, for example:

| Printer | Address |
|---|---|
| Bixolon SRP-275III (network cable) | `192.168.1.50`, port 9100 |
| Brother HL-L2445DW (Wi-Fi) | `192.168.1.51` |

The Bixolon prints its MAC and IP if you hold **FEED** while switching it on. The
Brother shows them under Menu → Network → WLAN → TCP/IP. Put the Bixolon address in
`agent\.env.agent` (`PRINTER_IP`). Without a reservation, an address can change after
a power cut and printing stops.

---

## 2. Checks in the shop, with the real printers and screen

Tick each one. Do this before the trial week.

**Roll printer (Bixolon)**
- [ ] The roll in the printer is **76mm wet-strength** paper (it says so on the box), not
      plain paper. Receipts and garment tags come off the same roll, and the tags go
      through cleaning with the garment.
- [ ] Wash test: print a garment tag, pin it to a scrap of cloth and send it through one
      dry-clean and one wet-clean cycle. The tag must come back whole, with the number readable.
- [ ] Settings → **Print a test page**. The ruler `1234567890…` (40 characters) fits the
      paper exactly, with no wrap and nothing cut off. The `£` sign prints as £.
- [ ] Big order number and bold lines are clear; the paper cuts after each slip.
- [ ] Take a real order: the customer receipt prints, then the shop copy, without
      touching anything. Nothing else prints.
- [ ] Tap **Print garment tags**: one tag per garment, each with its own number.
      Tap twice quickly: the tags print once.
- [ ] Reports → Daily → **Print daily report**: it prints on the roll and the totals match the screen.
- [ ] Open the cover while printing: the red bar on the till says so, with steps. Close
      it: the receipt finishes. Same with the paper running out.
- [ ] Switch the printer off for a minute: the till warns; switch on: waiting receipts print.

**Laser printer (Brother)**
- [ ] Orders → **Print** on an order → **Print A4**: no print window appears, the page
      comes out with white margins and nothing cut off.
- [ ] **A5:** the Brother's tray holds A4. For A5, put A5 paper in the manual feed slot (or
      the tray set to A5) first. If the Brother shows **Size Mismatch** and stops, press Go /
      OK to clear it, and in the Brother's settings turn **Check Size** off, or simply use A4
      for reprints. Decide this in the shop before the trial.
- [ ] Customer page → **Print receipt** works the same.
- [ ] Reports → Weekly → **Print A4**; Monthly → **Print A4**.
- [ ] Switch the Brother off and take an order: the order and its roll receipts are fine.

**Screen**
- [ ] Every button is easy to hit with a finger; nothing is cut off at the right or bottom.
- [ ] WhatsApp opens the WhatsApp app with the message filled in (install it first), and
      nothing opens a new tab. **Text** and **Email** open whatever Windows has for text
      messages and email: if Windows asks "how do you want to open this?", choose the app
      once (with a keyboard plugged in), or use the **Email** button, which sends from the
      shop system itself.
- [ ] The on-screen keyboard appears when tapping a search or note box.

**Power**
- [ ] Pull the PC's power (with the UPS removed, once): it starts, signs in, and the
      till opens full screen with no "restore pages" message. The agent window is minimised.
- [ ] Leave it 30 minutes: the screen does not go off.

---

## 3. When something fails (for staff)

Print this section and keep it by the till.

**The internet is down** (red bar: *NETWORK CONNECTION LOST*)
1. The best set-up is a router with **4G failover** (or a 4G backup box plugged into the
   router): the shop network stays the same, the internet switches over by itself, and the
   roll printer keeps working. Nothing for staff to do.
   (Connecting the till PC to a phone hotspot instead also brings the till back, but then
   the PC is off the shop network and **the roll printer will not print** until it is back
   on the shop Wi-Fi/cable. Reprint those receipts later.)
2. If there is no internet at all: write orders on the paper pad (name, phone, items, price, paid how).
   Take card payments on the card machine as normal. Enter the orders on the till
   when it is back, ticking **Card** or **Cash** as they were paid.
3. If *Take order* said "No connection" during a save, just tap **Take order** again
   when it is back. It will say *Already saved* if the first one got through. It never
   charges or prints twice.

**A receipt printed twice?** Rarely, if the printer was switched off or the PC restarted in
the middle of a receipt, the whole receipt prints again. That is on purpose: a spare copy is
better than a missing one. Give the customer one and throw the other away. The order and the
payment are never doubled.

**The roll printer stops** (red bar: *Printer is…*)
- Follow the steps in the red bar (paper, cover, power). Waiting receipts print by themselves.
- Paper: only **76mm wet-strength** rolls, **never plain paper** (and never thermal). The
  garment tags come off the same roll and go through cleaning; a plain-paper tag falls
  apart and the garment loses its number. Ribbon faint: change the ribbon.
- Customer cannot wait: carry on taking orders. Reprint their receipt later on the
  Brother (Orders → Print → A5).

**The laser printer stops**
- Nothing on the till is affected. Fix it (paper, toner, jam) when there is time; the
  page waits in the Windows queue.

**The till PC fails**
1. Restart it (hold the power button 5 seconds, then press it again).
2. If it does not come back, the till works on any computer or tablet with a browser:
   open the shop system address and sign in. Orders and customers are all online.
   Receipts will not print on the roll until the till PC is back; reprint them on A4/A5.
3. Keep a paper pad for the worst case and enter the orders later.

**Something else is wrong.** The owner gets an email for printer, agent and database
faults. Staff see the same in the red bar with what to do.

---

## 4. One-week trial beside the current system

Run both systems for a week. Every order goes into both.

Every evening:
- [ ] Reports → Daily on the new till. Write down: **orders**, **total sales**,
      **card**, **cash**, **total taken** (card + cash together), **still owed**.
- [ ] Count the cash drawer. It must equal **Cash** on the daily report.
- [ ] Card machine end-of-day total. It must equal **Card** on the daily report.
- [ ] Compare orders and sales with the current system. Any difference: find the order
      and note why (missed entry, wrong price, typo).
- [ ] Check every order printed a customer receipt and a shop copy (one each).
- [ ] Note anything staff found slow or confusing.

| Day | Orders (new / old) | Sales (new / old) | Card (till / machine) | Cash (till / drawer) | Differences found |
|---|---|---|---|---|---|
| Mon | | | | | |
| Tue | | | | | |
| Wed | | | | | |
| Thu | | | | | |
| Fri | | | | | |
| Sat | | | | | |
| Sun | | | | | |

At the end of the week: Reports → Weekly → Print A4 and compare with the week's
totals from the current system. Switch over when a full week matches to the penny.

---

## 5. What the owner must arrange

- [ ] **ICO registration.** The shop keeps customer names, phone numbers and emails, so it
      must pay the data protection fee to the Information Commissioner's Office
      (ico.org.uk → "Pay the data protection fee"; tier 1 for a small business). Renew yearly.
- [ ] **A UPS** (battery backup, around 600–850VA) for the till PC, the router and the roll
      printer, so a short power cut does not stop the shop.
- [ ] **4G backup internet**: a 4G router or a phone hotspot that the till PC knows the
      password for. Test it once.
- [ ] Vercel **Pro** plan (for the 2-minute watchdog and the 2-hourly backups). No Static IPs add-on.
- [ ] MongoDB Atlas **Flex** cluster in Ireland (AWS eu-west-1).
- [ ] A **Cloudflare** account with R2 (the backups; a few pence a month at this size).
- [ ] A **Brevo** account for email, with a verified sender, and IP blocking for SMTP keys **off**.
- [ ] **76mm wet-strength rolls** for the Bixolon: a box in stock and a spare roll at the
      till, never plain paper. A spare ribbon, and toner for the Brother.
- [ ] Who is told about faults: set `ALERT_EMAIL`.
