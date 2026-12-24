# Going live in the shop

This is the list for opening day: what to set up, what to check with the real
printers and screen, what staff do when something fails, a one-week trial, and
what the owner has to arrange. Technical background is in `OPERATIONS.md`.

---

## 1. Settings

### Vercel (where the shop system runs)

1. Import the **alteriqueshop** repository (not the AlteriqueUk website).
2. `vercel.json` already sets the region to **London (lhr1)** and calls the
   watchdog (`/api/cron/monitor`) **every 2 minutes**.
   - A cron every 2 minutes needs the **Vercel Pro** plan. On the free (Hobby)
     plan Vercel only allows one run a day, and fault emails would arrive late.
3. Project → Settings → Environment Variables (Production):

| Name | What to put |
|---|---|
| `MONGODB_URI` | The Atlas connection string (below) |
| `AUTH_SECRET` | A long random string: `openssl rand -hex 32` |
| `STAFF_PASSWORD_HASH` | From `npm run hash-password` (the staff password is never stored itself) |
| `PRINT_AGENT_TOKEN` | Another random string. The same value goes in `agent/.env.agent` on the till PC |
| `CRON_SECRET` | Another random string. Vercel sends it to the watchdog by itself |
| `MONITOR_IN_PROCESS` | `0` |
| `ALERT_EMAIL` | The owner's email, for fault alerts |
| `APP_URL` | The shop system's address, e.g. `https://alterique-shop.vercel.app` (used for the link in alert emails) |
| `ALERT_HOURS`, `ALERT_DAYS` | Shop hours, e.g. `08:30-18:30` and `1-6` (no alerts at night) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | The mail account that sends receipts and alerts |
| `WEBSITE_API_URL`, `WEBSITE_API_TOKEN` | Only if the website admin is used |

Do **not** set `COOKIE_INSECURE` on Vercel.

4. Deploy, then on a computer with this folder, create a file `.env.local` containing one
   line, `MONGODB_URI="…the Atlas connection string…"`, and run (in PowerShell or cmd):
   `npm run ensure-indexes`. This makes duplicates impossible at database level. The same
   file is used by `npm run backup` and `npm run restore`. Keep it private; delete it from
   any computer that is not the owner's.

### MongoDB Atlas (the database)

1. Create the cluster in **London: AWS eu-west-2**.
2. Use a paid tier (**M10 or above**) and turn on **Cloud Backup with continuous
   backup / point-in-time restore**. The free tier has no backups.
3. Database user with a long password, access to the `alterique` database only.
4. Network Access: allow Vercel (Atlas → Network Access; for Vercel this is usually
   `0.0.0.0/0` with a strong password, or Vercel's static IPs on Pro).
5. Also keep your own copy: `npm run backup` weekly (with the `.env.local` above), stored
   off the PC (see OPERATIONS.md §3).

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
- Paper: 76mm **plain** paper, not thermal. Ribbon faint: change the ribbon.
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
      **card**, **cash**, **total taken** (shown as "Total in the drawer": it is card + cash
      together, not the notes in the drawer), **still owed**.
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
- [ ] Vercel **Pro** plan (for the 2-minute watchdog) and Atlas **M10+** with backups.
- [ ] A spare roll of 76mm plain paper and a spare ribbon at the till, toner for the Brother.
- [ ] Who is told about faults: set `ALERT_EMAIL`.
