# Setting up the whole Alterique system, step by step

This guide goes from nothing to a working shop: the online services, the shop system,
the website connection, the till PC and both printers. It ends with a one-page sheet for
staff. Do the parts **in order**: each one needs the one before.

- **Who does what.** Parts 1–6 are for the owner or whoever sets it up (once). Part 9 is
  for staff (every day).
- **Time needed.** About half a day for Parts 1–6, plus a week of trial (Part 8).
- **More detail.** `GO-LIVE.md` holds the tick-lists for opening day and the trial week.
  `OPERATIONS.md` holds the technical background.

---

## 0. How it all fits together

```
                 THE INTERNET                                     IN THE SHOP
 ┌─────────────────────────────────────────────┐      ┌──────────────────────────────────┐
 │  Vercel (Dublin)  ── the shop system ───────┼──────┼── Till PC (touchscreen, Chrome)  │
 │     │   pages, orders, reports, alerts      │      │     │  print agent (runs by itself)│
 │     │                                       │      │     ├── cable ── Bixolon roll     │
 │     ├── MongoDB Atlas Flex (Ireland)        │      │     │            printer          │
 │     │     customers, orders, payments       │      │     └── Wi-Fi ── Brother laser    │
 │     ├── Cloudflare R2: backups (private)    │      │                  printer          │
 │     ├── Brevo: receipt + alert emails       │      │  Router (+ 4G backup), UPS       │
 │     └── Website API (Render) ── alterique.co.uk    └──────────────────────────────────┘
 │           its own database, quotes, blog, text │
 └─────────────────────────────────────────────┘
```

- The **shop system** lives online (Vercel), so all data is safe if the till PC breaks.
- The **till PC** shows the shop system full screen, and runs a small program, the
  **print agent**, that fetches receipts and sends them to the roll printer. The database
  password is **never** on the till PC.
- The **roll printer** (Bixolon SRP-275III) prints receipts, shop copies, garment tags
  and the daily report, and cuts after each one.
- The **laser printer** (Brother HL-L2445DW) prints lost receipts (A5/A4) and the weekly
  and monthly reports (A4).
- The **website** (alterique.co.uk) is a separate project with its own database. The shop
  system's **Website** page runs it: quotes, messages, website customers, blog, text and
  pictures.

### What you need

| Thing | Why | Roughly |
|---|---|---|
| **GitHub** account with the `alteriqueshop` code | Vercel builds the shop system from it | free |
| **Vercel Pro** | Hosts the shop system; Pro is needed for the 2-minute fault check and the 2-hourly backups | about $20/month |
| **MongoDB Atlas Flex**, Ireland | The database | from about $8/month |
| **Cloudflare** account (R2) | Backups every 2 hours, kept 30 days | pennies a month |
| **Brevo** account | Sends receipts by email and fault alerts | free up to 300 emails a day |
| **Render** (the website's API) | Already used by the website | free, or about $7/month to stop it "sleeping" |
| Till PC: Windows 11, touchscreen | The till | already bought |
| Bixolon SRP-275III, **network** model with **auto-cutter** | Receipts and tags | already bought |
| Brother HL-L2445DW | Lost receipts, A4 reports | already bought |
| **76mm wet-strength rolls**, ribbons, toner | Tags go through cleaning, so **never plain paper** | keep a box in stock |
| UPS (600–850VA) and a 4G backup for the router | Keeps the shop going in a power cut or internet cut | one-off |

---

## 1. Make the secret keys (10 minutes, on the owner's computer)

The system needs a few long random "keys". Make them once, keep them in a password
manager, and never put them in an email or chat.

1. Install **Node.js LTS** from nodejs.org on the owner's computer (not the till PC),
   and download the `alteriqueshop` folder from GitHub.
2. Open **PowerShell** in that folder (in File Explorer: right-click the folder →
   *Open in Terminal*).
3. Make **five** random keys. Run this five times and copy each result:
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Name them:

   | Key | Used for |
   |---|---|
   | `AUTH_SECRET` | Signs staff sign-ins |
   | `PRINT_AGENT_TOKEN` | Lets the till PC's print agent fetch receipts |
   | `CRON_SECRET` | Lets Vercel run the fault check and backups |
   | `WEBSITE_API_TOKEN` | Lets the shop system talk to the website (same value goes on the website as `POS_API_TOKEN`) |
   | (spare) | Keep one spare |

4. Choose the **staff password** (what staff type to sign in), then turn it into a hash:
   ```
   npm install
   npm run hash-password
   ```
   Type the password when asked. Copy the line that starts with `scrypt.`: that is
   `STAFF_PASSWORD_HASH`. The password itself is never stored anywhere.

---

## 2. The database: MongoDB Atlas (20 minutes)

1. Go to cloud.mongodb.com, sign up, and make an organisation and a project, e.g. *Alterique*.
2. **Create** a cluster → choose **Flex** → provider **AWS** → region **Ireland
   (eu-west-1)** → name it e.g. `alterique` → Create.
3. **Database Access** → *Add New Database User*:
   - authentication: password → **Autogenerate Secure Password**, and copy it;
   - *Database User Privileges* → *Specific Privileges* → **readWrite** on database
     **`alterique`** (and nothing else: not "Atlas admin", not "any database").
4. **Network Access** → *Add IP Address* → **Allow access from anywhere** (`0.0.0.0/0`).
   Vercel's addresses change all the time, so a fixed list cannot work. The database is
   protected by the long random password and by that user only being able to use `alterique`.
5. **Connect** → *Drivers* → copy the connection string. Put the user's password in it
   and add `alterique` before the `?`, so it looks like:
   ```
   mongodb+srv://alterique-app:<password>@alterique.xxxxx.mongodb.net/alterique?retryWrites=true&w=majority
   ```
   This is **`MONGODB_URI`**. Treat it like a bank password.

> Never use the website's database for the shop. They are separate on purpose: both have
> a `customers` collection.

---

## 3. Backups: Cloudflare R2 (15 minutes)

1. dash.cloudflare.com → sign up → **R2 Object Storage** → *Create bucket* →
   name `alterique-backups`, location *Automatic* (or EU). **Public access stays off.**
2. R2 → **Manage API tokens** → *Create API token* → permission **Object Read & Write**
   → *Apply to specific buckets only* → `alterique-backups` → Create.
3. Copy into your password manager:
   - **Access Key ID** → `R2_ACCESS_KEY_ID`
   - **Secret Access Key** → `R2_SECRET_ACCESS_KEY`
   - your **Account ID** (on the R2 overview page) → `R2_ACCOUNT_ID`
   - the bucket name → `R2_BUCKET` = `alterique-backups`

After going live, a backup is saved every 2 hours while the shop is open and once after
closing. Backups are kept 30 days, and the owner is emailed if one fails. Restoring is
in `GO-LIVE.md` → *Backups*.

---

## 4. Email: Brevo (15 minutes)

1. brevo.com → sign up (free plan).
2. **Senders, domains & dedicated IPs** → add the sender address you want on receipts,
   e.g. `receipts@alterique.co.uk`, and verify it. Verifying the whole domain is best:
   follow Brevo's DNS steps at the place alterique.co.uk is registered.
3. **SMTP & API** → **SMTP** tab → note the **login**, then *Generate a new SMTP key*.
4. **Security → Authorised IPs → turn OFF blocking of unknown IP addresses.**
   This one matters: Vercel sends from changing addresses, and with blocking on, every
   receipt email and alert is refused without any error on the till.
5. Your email settings:

   | Name | Value |
   |---|---|
   | `SMTP_HOST` | `smtp-relay.brevo.com` |
   | `SMTP_PORT` | `587` |
   | `SMTP_USER` | the Brevo SMTP login |
   | `SMTP_PASS` | the SMTP key |
   | `MAIL_FROM` | `Alterique <receipts@alterique.co.uk>` (the verified sender) |
   | `ALERT_EMAIL` | the owner's email, for faults and failed backups |

---

## 5. The shop system on Vercel (30 minutes)

1. **Put the code on GitHub's `main` branch.** All the new work is on the `go-live`
   branch. Push it and merge it into `main` (a pull request on GitHub, or ask Claude
   to do it). Check the repository is **alteriqueshop**, not the website.
2. vercel.com → sign up with GitHub → upgrade the team to **Pro**.
3. *Add New → Project* → import **alteriqueshop** → leave the build settings as they are
   (Framework *Next.js*; Node.js **24**, chosen by `package.json`).
   (`vercel.json` already picks Dublin, `dub1`, next to the database, and sets up the
   2-minute fault check and hourly backup check.)
4. Before the first deploy, open **Environment Variables** and add these
   (Production):

   | Name | Value |
   |---|---|
   | `MONGODB_URI` | from Part 2 |
   | `STAFF_PASSWORD_HASH` | from Part 1 |
   | `AUTH_SECRET` | from Part 1 |
   | `PRINT_AGENT_TOKEN` | from Part 1 |
   | `CRON_SECRET` | from Part 1 |
   | `MONITOR_IN_PROCESS` | `0` |
   | `APP_URL` | the shop system's address, e.g. `https://alterique-shop.vercel.app` (fill in after the first deploy if you don't know it yet, then redeploy) |
   | `ALERT_HOURS` | opening hours, e.g. `08:30-18:30` |
   | `ALERT_DAYS` | `1-6` (Monday–Saturday; 7 = Sunday) |
   | `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | from Part 3 |
   | `BACKUP_KEEP_DAYS` | `30` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `ALERT_EMAIL` | from Part 4 |
   | `WEBSITE_API_URL`, `WEBSITE_API_TOKEN` | from Part 6 (can be added later) |

   **Never** set `COOKIE_INSECURE` on Vercel.
5. **Deploy.** Open the address Vercel gives you and sign in with the staff password.
   (Optional: Vercel → *Domains* → add e.g. `till.alterique.co.uk`, then update `APP_URL`.)
6. **Lock in "no duplicates"** once, on the owner's computer:
   - in the `alteriqueshop` folder make a file `.env.local` containing one line:
     `MONGODB_URI="…the connection string…"`;
   - run `npm run ensure-indexes`;
   - **delete `.env.local`** afterwards.
7. **Fill in the shop's details** in the shop system:
   - **Settings**: shop name, address, phone, website, VAT number, the collection
     notice and the receipt footer. These are printed on every receipt.
   - **Prices**: enter the real services and prices by category. Bridal, curtains and
     leather can be *variable*, so staff type the quote at the counter.
     (Don't run `npm run seed` on the live database: those are sample prices.)
8. **Check backups and email now:**
   - Vercel → Project → *Settings → Cron Jobs* → `/api/cron/backup` → **Run**. A file
     `backups/alterique-….json.gz` should appear in the R2 bucket within a minute.
   - Take a test order with your own email on the customer, then **Send → Email**: the
     receipt should arrive.

---

## 6. Connecting the website (30 minutes)

The website is the **AlteriqueUk** project: the website itself, plus an API server on
Render (`server/` folder) with its own database. The shop's **Website** page talks to
that API server.

1. **Deploy the website code that the Website page needs.** The editor for text and
   pictures, website customers and the email check are in AlteriqueUk changes that are
   **not committed yet**. Commit them, push, and let Render (API) and the website host
   redeploy. Until then, the Quotes, Messages and Blog tabs work, but Customers, Text &
   pictures and the email check do not.
2. Render → the website's API service → **Environment** → add
   **`POS_API_TOKEN`** = the `WEBSITE_API_TOKEN` key from Part 1 (the same value).
   Check its picture settings (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
   `R2_BUCKET`, `R2_PUBLIC_URL`) are there. Without them pictures can't be uploaded. Use
   the website's own bucket, **not** `alterique-backups`. Save, and Render restarts.
3. Website email (quote requests to the owner): Render blocks normal email ports, so on
   Render the website must use `MAIL_PROVIDER=resend` with a Resend API key in
   `SMTP_PASS`. (The shop system uses Brevo; the website uses Resend. That's fine.)
4. Vercel (shop system) → Environment Variables:
   - `WEBSITE_API_URL` = the Render address, e.g. `https://alterique-api.onrender.com`
   - `WEBSITE_API_TOKEN` = the same key as `POS_API_TOKEN`
   - only if the website's pictures use their own domain: `WEBSITE_IMAGE_HOST`, e.g.
     `images.alterique.co.uk`
   Then **Redeploy**.
5. **Check:** the shop system → **Website**:
   - **Quote requests** loads, and **Send a test email** at the top reaches the owner.
   - **Text & pictures** → change one word on the home page → *Save* → it shows on
     alterique.co.uk within a few minutes. Change it back.
   - **Customers** lists everyone who sent a quote request.

> **Render free plan "sleeps"** after 15 minutes of no visitors, so the first open of the
> Website page (or the first quote on the website) can take about 30 seconds. The shop
> system waits for it. To remove the wait, move the API service to Render's paid
> *Starter* plan.

---

## 7. In the shop: router, printers and till PC (2 hours)

### 7.1 The router (fixed addresses for the printers)

Printers must keep the same address, or printing stops after a power cut.

1. Connect both printers first (7.2 and 7.3), then open the router's admin page
   (address and password on a sticker on the router, often `192.168.1.1`).
2. Find **DHCP reservation** (also called *static lease* or *address reservation*).
3. Reserve one address per printer, by its **MAC address**:

   | Printer | Example address |
   |---|---|
   | Bixolon roll printer | `192.168.1.50` |
   | Brother laser printer | `192.168.1.51` |

   Use addresses that start like your router's own (e.g. `192.168.1.`).
4. Switch each printer off and on, so it picks up its reserved address.

### 7.2 The roll printer: Bixolon SRP-275III

**Load the ribbon and paper**
1. Open the top cover.
2. **Ribbon:** push the ribbon cartridge in until it clicks, with the ribbon passing in
   front of the print head. Turn its knob in the arrow direction to tighten it.
3. **Paper:** use a **76mm wet-strength** roll only (check the box). Drop it in the
   way the picture inside the cover shows, and pull about 10cm out past the cutter.
4. Close the cover firmly until it clicks. The printer feeds and cuts a little.

**Connect it**
1. Plug a **network cable** from the printer's network socket into the router (or the
   shop network switch). Not USB: the print agent prints over the network.
2. Plug in the power and switch it **on** with its power switch.

**Find its MAC and IP address**
1. Switch the printer **off**.
2. Hold the **FEED** button, switch it **on**, and let go after it starts printing.
   It prints a settings page, which includes the network settings (IP address and MAC
   address). If the network part is missing, see the printer manual's *network
   interface* page: on some models it is printed by a small button next to the
   network socket.
3. Reserve that MAC in the router (7.1). Note the address, e.g. `192.168.1.50`.

If the address shown does not start like the router's (e.g. it shows `192.168.192.168`
while the router is `192.168.1.1`), the printer is set to a fixed factory address and
must be switched to **DHCP** with Bixolon's network tool or its web page. Do this once
from the owner's laptop, following the manual.

### 7.3 The laser printer: Brother HL-L2445DW

1. Load A4 paper in the tray. Switch it on.
2. Join the shop Wi-Fi on the printer's panel: **Menu → Network → WLAN (Wi-Fi) →
   Setup Wizard** → choose the shop network → type the Wi-Fi password. (Or press
   **WPS** on the router and then on the printer.)
3. **Menu → Network → WLAN → TCP/IP** shows its IP address. Reserve it in the
   router (7.1).
4. A5 reprints: put A5 paper in the manual feed slot first. If it stops with *Size
   Mismatch*, press **OK**, or simply use A4 for reprints.

### 7.4 The till PC (Windows 11, touchscreen)

**Prepare Windows (with a keyboard and mouse plugged in for now)**
1. Make a **local Windows account** just for the till, e.g. *Till*, with a password.
   Don't use the owner's personal Microsoft account.
2. Connect to the shop network (cable is best, or Wi-Fi).
3. Install **Google Chrome** (google.com/chrome) and **Node.js LTS** (nodejs.org, the
   green button, normal options).
4. Install **WhatsApp** from the Microsoft Store and link it to the shop phone.
5. Add the Brother: **Settings → Bluetooth & devices → Printers & scanners → Add
   device** → choose *Brother HL-L2445DW*.

**Install the till**
1. Copy the `alteriqueshop` folder to `C:\Alterique`. Only the code is needed. Never put
   `.env.local` or the database password on this PC.
2. In `C:\Alterique\agent`, copy `.env.agent.example` to **`.env.agent`**, open it in
   Notepad and fill in:
   ```
   APP_URL="https://alterique-shop.vercel.app"      (the shop system's address)
   PRINT_AGENT_TOKEN="…the same key as in Vercel…"
   PRINTER_IP="192.168.1.50"                         (the Bixolon's address)
   PRINTER_PORT="9100"
   AGENT_NAME="front-counter"
   ```
3. Double-click **`C:\Alterique\install-till.bat`**. It checks everything and says in
   plain words what is missing. It then:
   - puts an **Alterique Till** icon on the desktop;
   - starts the till full screen and the print agent every time Windows starts;
   - stops the screen and PC from sleeping;
   - makes the touch keyboard appear when a box is tapped;
   - makes the Brother the default printer.
   It ends with a list of what worked and what is left. Running it again is safe.
   `uninstall-till.bat` undoes it.

**So it comes back by itself after a power cut**
1. **Settings → Accounts → Sign-in options** → turn **off** "For improved security, only
   allow Windows Hello sign-in".
2. Press **Win+R**, type `netplwiz`, press Enter, untick **"Users must enter a user name
   and password"**, OK, and type the Till account's password once.
3. **Control Panel → Power Options → Choose what the power buttons do** → "When I
   press the power button": **Shut down**. Staff can then switch the PC off with one
   short press.
4. File Explorer → **⋯ → Options → General → Single-click to open an item** (so the
   desktop icon opens with one tap).
5. In the **BIOS** (if it has the option): *Restore on AC power loss* → **Power On**, so
   the PC starts by itself when the power comes back.

**Check it**
1. Restart the PC. It signs in by itself and the till opens full screen.
2. Sign in with the staff password. The till stays signed in while it is used
   (it signs out after 12 hours without use).
3. **Settings** in the shop system → the roll printer panel says **Agent online** →
   tap **Print a test page**. The ruler `1234567890…` must fit exactly across the
   paper, and the paper must cut.
4. Take a test order: the customer receipt prints, then the shop copy, each cut.
   Tap **Print garment tags**: one tag per garment.
5. Orders → **Print** → **A4**: it comes out of the Brother with no print window.

To leave full-screen mode for maintenance, plug in a keyboard and press **Alt+F4**.

### 7.5 Power and internet backup

- Plug the **till PC, the router and the Bixolon** into the **UPS**. The Brother can go
  straight into the wall (it draws too much for a small UPS, and it isn't needed to take
  orders).
- A **4G backup** for the router (a router with a SIM slot, or a 4G box): if the shop
  internet drops, the till keeps working and so does the roll printer.

---

## 8. Final checks and the trial week

1. Work through **`GO-LIVE.md` Part 2** (every printer, screen and power check), ticking
   each line. It includes the **wash test** for garment tags.
2. Run the **one-week trial** in `GO-LIVE.md` Part 4: every order goes into both the old
   and new systems, and each evening the cash drawer must match **Cash** and the card
   machine must match **Card** on the daily report.
3. Switch over when a full week matches to the penny.
4. Owner's list (`GO-LIVE.md` Part 5): ICO data protection fee, UPS, 4G backup, paper
   stock, the accounts above.

---

## 9. For staff: one page (print it and keep it by the till)

### Opening

1. Switch on the **roll printer** (its power switch), then the **till PC** (power
   button). The router and the Brother stay on.
2. Wait about a minute: the till opens by itself. Sign in with the shop password if asked.
3. Check there is enough paper on the roll and a spare roll by the till.

### Taking an order
1. **New order** → search the customer by phone or name, or **+ New customer**.
   (From a customer's page, **New order** chooses them for you.)
2. Tap the services. For bridal, curtains or leather, type the quoted price.
3. Set **Ready by**, any discount, and the garment notes.
4. Tap **Card** (after the card machine has taken the payment), **Cash**, or **On
   collection**, then **Take order**.
5. The **customer receipt** and **shop copy** print and cut by themselves.
   Tap **Print garment tags** and pin one tag to each garment.

### During the day: Orders (the job board)
- Each order is a small box: **Received → In progress → Ready to collect → Collected**.
- Tap the big button on a box to move it on: **Start work**, **Mark ready**, **Collected**.
- **WhatsApp** on a ready box sends the "ready to collect" message.
- **More** for everything else: reprint, send the receipt, refund or cancel.
- If the customer still owes money, **Collected** asks **Cash** or **Card**.

### Closing
1. **Reports → Daily → Print daily report** (it prints on the roll).
2. Count the drawer. It must equal **Cash** on the report. The card machine's total
   must equal **Card**.
3. Switch the **roll printer** off. Press the PC's power button once (short press) to
   shut it down, or leave it on: both are fine.

### Changing the paper roll
1. Open the top cover, take out the empty core.
2. New **76mm wet-strength** roll only, **never plain or thermal paper**: tags go through
   cleaning with the garment.
3. Put it in the way the picture inside the cover shows. Pull 10cm out and close the
   cover until it clicks. Waiting receipts print by themselves.

### Faint print
Change the **ribbon**: open the cover, pull the old cartridge out, click the new one
in, turn its knob to tighten, close the cover.

### A red bar at the top of the till
It says what is wrong and what to do. The usual ones:

| Red bar says | Do this |
|---|---|
| Printer paper is nearly finished | Get a new wet-strength roll ready |
| Printer is OUT OF PAPER | Load a new wet-strength roll (above) |
| Printer cover is OPEN | Close it firmly until it clicks |
| Printer paper is JAMMED (cutter error) | Switch the printer off, open the cover, gently pull out the stuck paper, close, switch on |
| Printer is offline / NOT ANSWERING on the network | Check its power switch and that its network cable is plugged in at both ends |
| The printer agent is NOT RUNNING | Restart the till PC (hold the power button 5 seconds, then press it again) |
| NETWORK CONNECTION LOST | Check the router. Keep taking orders on the paper pad, and enter them when it's back |
| The shop system cannot reach its database | Nothing to fix in the shop: use the paper pad; the owner is emailed automatically |

Receipts that were waiting print by themselves once it's fixed. Nothing is lost and
nothing is charged twice. If *Take order* said "No connection", tap it again when the
internet is back: it says **Already saved** if the first one went through.

### If the till PC won't start
Use any computer or tablet: open the shop system's address and sign in. Everything is
online. Reprint receipts later on the Brother (Orders → **More** → Print receipt).
