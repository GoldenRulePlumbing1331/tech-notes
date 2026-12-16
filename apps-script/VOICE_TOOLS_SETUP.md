# Golden Rule voice tools — setup & test guide

> **Status (2026-10-14, 4:15 PM):** offline support is live — every page opens with no signal, and Job Notes
> queues and auto-sends (Job Summary script v8 dedupes by `req_id`). Direct submit to the Weinstein web store
> is built, tested against a fake store (31 backend + 9 page checks) and deployed as HCP Order v5 — needs
> `WEINSTEIN_USER`/`PASS` + a `verifyWeinstein` run (see the Weinstein section). Earlier: all three Apps Script projects are created, configured, authorized and
> deployed; `config.js` on the `voice-tools` branch has all five URLs. `verifyAccess()` passed on real HCP for
> all three (schedule/dispatch writes work with the Company key; time round-trips exactly; price book is
> searchable). The Weinstein Orders sheet exists with 443 parts from the HCP price book. Remaining: merge the
> `voice-tools` branch, update `HCP_API_KEY` in the HCP Lead Alert project and `D:\Job_Uploads\config.json`,
> delete `D:\tech-notes\apps-script\secrets.txt`, test on a phone. The step-by-step below is kept for
> reference / rebuilding.


Built overnight 2026-10-14. Three new voice tools plus a home page, each its own Apps Script project
(same pattern as Job Notes and New Job). Everything was exercised end to end against a fake HCP and a
fake Claude — 24 backend checks and 7 browser walkthroughs pass — but **nothing has touched your real
HCP yet**. That's what this morning is for.

| Tool | Page | Apps Script | What it does |
|---|---|---|---|
| Home | `home.html` | — | One access code for every tool, tiles, "recent on this phone" |
| Dispatch | `dispatch.html` | `hcp_dispatch.gs` | "Move 49370 to Thursday at 9, give it to Mike" → confirm → HCP updated. Board view per day/tech. |
| Estimate | `estimate.html` | `hcp_estimate.gs` + `weinstein_costs.gs` | Say the work → write-up by the Estimate Descriptions rules **and** the estimate by the Estimator rules: tech hours by task, materials costed from this year's Weinstein orders, margin floor, recommended lump sum, internal breakdown and customer proposal to copy. Saving to HCP is switched off for now. See "Estimate — the estimator" at the end |
| Order Material | `order.html` | `hcp_order.gs` | Say the parts + job → Weinstein part numbers matched → logged, emailed, note on the job, and a one-tap **text to the counter** + Quick Pad list |

Also updated: `index.html` and `new-job.html` now link to the home page and read their URLs from the new
`config.js`. New files: `config.js`, `manifest.webmanifest`, `icon.svg`.

---

## Before anything else (2 min)

1. **Rotate the HCP API key.** The old one is in this chat's history. HCP → Settings → API → regenerate,
   then update it in `D:\Job_Uploads\config.json`, the Job Notes and New Job script properties, and use
   the new one below.
2. Open the **New Job** Apps Script project → Project Settings → Script Properties → copy the
   **TECH_CODES** value. You'll paste it into each new project so every tech's existing code works everywhere.

---

## Step 1 — Dispatch (≈10 min)

1. script.google.com (signed in as golden.rule.calendar@gmail.com) → New project → name it **HCP Dispatch**
   → paste `hcp_dispatch.gs` over the default `Code.gs`.
2. Project Settings → tick **Show "appsscript.json"** → in the editor open `appsscript.json` and set
   `"timeZone": "America/New_York"`. Save.
3. Script Properties:
   - `HCP_API_KEY` = new key
   - `ANTHROPIC_API_KEY` = your key
   - `TECH_CODES` = pasted from New Job
   - `DISPATCHERS` = *leave unset for now* (everyone can dispatch). Later: `TJ Lasco, Office` to restrict.
4. In the editor, set `TEST_JOB_NUMBER` (top of the file) to a **scheduled, single-day** job — one of
   tomorrow's. Run **verifyAccess** → authorize → read the Execution log.
   - It re-sends that job's current time + techs with notifications **off** — nothing changes, nobody is texted.
   - ✅ on both `PUT /dispatch` and `PUT /schedule` = we're good.
   - ❌ 401/403 on the writes = our Company key can't dispatch (the spec marks these "Application key").
     Then: email apideveloper@housecallpro.com asking for Application-key access, and the Dispatch page
     stays read-only (board works) until then.
   - The log prints "Job now reads: … (was …)" — **these must match**. If they're off by 4–5 hours, tell me;
     it means HCP wants local time instead of UTC on that endpoint (one-line fix).
5. Deploy → New deployment → Web app → Execute as **Me**, Who has access **Anyone** → Deploy → copy the
   `/exec` URL → paste into `config.js` as `dispatch`.

## Step 2 — Estimate (≈8 min)

1. New project **HCP Estimate** → paste `hcp_estimate.gs`. Set the time zone as above.
2. Script Properties: `HCP_API_KEY`, `ANTHROPIC_API_KEY`, `TECH_CODES`. Optional:
   - `ESTIMATE_STYLE` = extra writing rules, one per line (defaults already say: plain language, say what's
     included/excluded, **drywall not repaired**, never invent prices/brands).
   - `BUSINESS_UNITS` = comma-separated names to offer, in order (same as New Job).
3. Run **verifyAccess** (read-only). Watch the price-book line:
   - ✅ "Price book services searchable" → prices pre-fill from the book.
   - ⚠️ not reachable → page still works; the tech types prices. (Same Application-key question as above.)
4. Run **testParse** to see a sample write-up in the log (uses Haiku; creates nothing).
5. Deploy as a web app → URL into `config.js` as `estimate`.

## Step 3 — Order Material (≈15 min)

1. New project **HCP Order** → paste `hcp_order.gs`. Set the time zone.
2. Script Properties:
   - `HCP_API_KEY`, `ANTHROPIC_API_KEY`, `TECH_CODES`
   - `ORDER_TO` = **your own email for now** (tjlasco@goldenruleph.com). Orders get emailed here while
     you test. See "Weinstein channel" below before pointing it at the branch.
   - `ORDER_CC` = optional office inbox
   - `SHOP_ADDRESS` = `1331 Pottstown Pike, West Chester, PA 19380`
3. Run **setupSheet** → authorize (Sheets + Drive + Gmail scopes) → log shows the new **"Weinstein Orders"**
   spreadsheet URL (Catalog + Log tabs).
4. Fill the catalog — run **importCatalogFromHcpPriceBook** (pulls every HCP price-book material that has
   a part number; your monthly cost refresh keyed those to Weinstein product #s, so this should be a good
   base). Optional extra: put some Weinstein *Order History Detail* CSVs in a Drive folder, set
   `CSV_FOLDER_ID` at the top of the script, run **importCatalogFromCsvFolder**. The **Aliases** column in
   the Catalog tab is free text — add words techs actually say ("sharkbite", "90", "street ell").
5. Run **verifyAccess** → it prints the top matches for "3/4 PEX ELL" so you can see the matcher working.
   Run **testParse** for a full sample order (uses Haiku; sends nothing).
6. Deploy as a web app → URL into `config.js` as `order`.

## Step 4 — GitHub (≈5 min)

In the **tech-notes** repo (GoldenRulePlumbing1331), add/replace these files from the `tech-notes/` folder:

- new: `home.html`, `dispatch.html`, `estimate.html`, `order.html`, `config.js`, `manifest.webmanifest`, `icon.svg`
- replace: `index.html`, `new-job.html` (only change: header links to home + URL read from config.js)

`config.js` already has the Job Notes and New Job URLs filled in; add the three new ones. Commit, wait a
minute for Pages, open `…/home.html` on your phone.

Tip: from the home page use the browser menu → **Add to Home screen** — it installs as "Golden Rule" with
its own icon and opens straight to the tiles.

---

## Step 5 — Test on your phone

Enter your access code once on the home page; every tool picks it up.

**Dispatch** (pick a real job you don't mind touching, e.g. a test customer):
- "Move 49370 to Thursday at 9 and give it to Mike" → check the proposed date/time/crew → **Update job**
  → open HCP's calendar and confirm the time and tech. The job gets a private note "Dispatch (voice, …)".
- "Add Dave to 49370" → only the crew changes (uses the dispatch endpoint, no time change).
- "What does Mike have tomorrow?" → board for that day. Tap a job on the board to move it.
- Type a base number of a segmented job (49040) → it lists 49040-1 / 49040-2 to pick from. Multi-day jobs
  show an appointment picker and go through the appointments endpoint.
- "Take off the schedule" asks to confirm, then the job goes back to needs-scheduling.
- Customer notification is **off** unless you tick the box (or say "let the customer know").

**Estimate**:
- "Estimate for John Smith, 123 Main Street. Option one, replace the 50 gallon gas water heater, includes
  permit and haul-away, we'll have to open the drywall behind it. Option two, Navien tankless with recirc."
- Tap **Draft it** (it doesn't auto-draft when you stop talking — estimates are long). Pick the customer,
  review each option: heading, description, qty/price/cost. A red price box = no price-book match — type it
  or tap **Search book**. **✨ Rewrite wording** re-runs Haiku on your edits.
- **Create draft estimate** → it appears in HCP as a draft; nothing goes to the customer.

**Order Material**:
- "Job 49370, pickup this afternoon: two three-quarter PEX elbows, a box of half-inch copper 90s, one 50
  gallon gas water heater" → check the job box, the part number picked for each line (dropdown shows the
  alternates), pickup/delivery, needed-by.
- **Place order** → logs to the sheet, emails `ORDER_TO`, adds a private note on the job, then shows:
  - **💬 Text the counter** — opens your SMS app to 610-436-0880 with the order already typed; you just hit send.
  - **Copy Quick Pad list** — part# + qty per line, for the SupplyZone app's Quick Pad.
- Say "truck stock" or "shop stock" instead of a job number for stock orders (PO text becomes TRUCK STOCK /
  SHOP STOCK — the same labels your weekly CSV upload already recognises). Job orders use `PO # 49370`,
  the exact format `upload_from_csv.py` matches on.

---

## Weinstein web store — direct submit (added 2026-10-14 afternoon)

The web store (shop.weinsteinwestchester.com, Epicor Eclipse) is a plain form site, so `hcp_order.gs` now
drives it the way a person would: **log in → Quickpad (`.partnumber` + qty) → cart → Standard Checkout
(PO #, ordered by, ship via, required date, instructions) → submit.** "Express Checkout" is never used.

**Script Properties (HCP Order project):**

| Property | Value |
|---|---|
| `WEINSTEIN_USER` / `WEINSTEIN_PASS` | web-store login. Best: a dedicated user made on the site (My Account → Edit Users) so the script's cart never collides with a person's. |
| `WEINSTEIN_MODE` | `off` = text/email only · `cart` = fill the cart, office checks out on the site · `submit` = hands-off, returns the Weinstein order # |
| `WEINSTEIN_CONFIRM_EMAIL` | optional extra confirmation email (defaults to `ORDER_TO`) |
| `WEINSTEIN_PHONE` | optional phone for the order (defaults to the company phone) |

**Rolling it out:**
1. Set the login + `WEINSTEIN_MODE = cart`. Run **verifyWeinstein** (logs in, reads the cart, changes nothing).
2. Run **testWeinsteinCart** → one 3/4 PEX elbow ($0.99) lands in the cart with the comment "TEST - IGNORE". Open
   the site, see it, empty the cart.
3. Place a real order from the phone in `cart` mode for a day — the office opens My Cart → Standard Checkout.
4. Flip `WEINSTEIN_MODE = submit`. (Optional dry run: `testWeinsteinSubmit` places a real $0.99 pickup order
   with PO "TEST - VOICE TOOL" once you flip the guard constant at the bottom of the script.)

**What the order carries:** PO # = `PO # <job>` / `TRUCK STOCK` / `SHOP STOCK` (same as before, so the weekly
CSV → HCP upload still matches); Ordered By = the tech; Ship Via = *PKS PICKUP SOLAR* or *Delivery (OT)* with the
job-site address when delivering to the job; Required Date from "tomorrow" / "Friday" / "10/16" (else today);
Shipping Instructions = tech, pickup/delivery, needed-by, note, and any lines that had no exact part number
("ALSO NEED …"). The done screen shows the Weinstein order # (or the cart link in `cart` mode); the Log sheet's
Status column and the HCP job note get it too. If the store is down or the login fails, the order is still
logged/emailed and the page falls back to **Text the counter**.

**Still true:** no Hajoca API; texting 610-436-0880 is the branch's own channel and stays as the backup;
SupplyZone's Quick Pad list is still offered on the done screen.

## No signal — what works offline (added 2026-10-14, 4:15 PM)

- **Every page opens with no signal** after its first visit: `sw.js` (a service worker, registered from
  `config.js`) keeps the pages + config/manifest/icon on the phone. Since 2026-10-16 pages load **network first**
  (fresh copy whenever there's signal, so an update shows up the first time a page is opened after it ships) and
  fall back to the saved copy offline or when the network takes over 4 seconds. Nothing from script.google.com is cached.
- **Job Notes queues and auto-sends.** Every note is saved to the phone's outbox before it is sent. No
  signal → "📶 No signal — saved", the form clears, and a *Waiting to send* card lists the note with
  Send now / Edit / Delete. It sends itself when the phone comes back online, when the page is reopened, and
  every minute while the page is open. Each note carries a `req_id`; the Job Summary script (v8) remembers
  answered ids for 3 days, so a note that reached HCP but never got its reply back is **not** posted twice
  (matters for "Add to details"). A real ❌ from the server (wrong job number, bad code) keeps the note in
  the card with the error until the tech fixes it with Edit. The home page shows "N waiting to send" on the
  Job Notes tile.
- **Voice typing needs a connection** — Chrome's "Tap to talk" fails offline (the page now says so and points
  to the keyboard's microphone key, which works offline once Gboard's offline English pack is downloaded).
- New Job, Estimate and Order still need signal to finish (Haiku parsing, customer/job lookup, part matching
  and the tech's review happen live). They open offline but their Build/Look up buttons say the server can't
  be reached; a "save the dictation and resume later" outbox for those is the natural next step if needed.

## Job Inputs — Weinstein CSV → HCP (added 2026-10-16)

**Live since 2026-10-19:** project "HCP Job Inputs" (owner golden.rule.calendar), setupSheet / verifyAccess / installDailyTrigger run, web app deployed, URL in config.js `jobInputs`.


Replaces `D:\Job_Uploads` (the Python scripts). Same rules, no laptop: the office opens **job-inputs.html**,
drops the Weinstein *Order History Detail* CSV on it, the page parses it in the browser (split on `","` so
unescaped inch marks don't break rows; comment rows skipped; `PO # 49040-1` → job number; `PO # return` →
original sale + job from the Comment), and **HCP Job Inputs** (`hcp_job_inputs.gs`) builds a plan:

| Line | What happens |
|---|---|
| Job finished (complete rated/unrated) | **Add** to the job's Job Inputs — name prefixed with the part #, description `Weinstein #<order> <ship date>`, unit cost = extension ÷ qty in cents |
| Vendor receipt instead of a Weinstein CSV (Amazon, Home Depot, SupplyHouse… as PDF / photo / Word .docx / Excel .xlsx / text) — added 2026-10-28 | Sent to the script, which has Claude Haiku (`ANTHROPIC_API_KEY` script property, same key as the Order tool) read it into the same line shape: vendor, order #, ship date, PO text, items. **Sales tax on the receipt is spread across the lines** so the posted cost is what was paid; shipping is not added. Dedupe tag `<Vendor> #<order> <date>`. Word / Excel files are unzipped by the script itself (`Utilities.unzip`) and turned into text — Word tables keep rows / columns, headers / footers included; every Excel sheet as tab-separated rows — before the same Claude read. Old .doc / .xls are refused with "Save As .docx / .xlsx or PDF". Items without a printed SKU get a readable stand-in part # (`AMZ-EZARC-CARBIDE-RECIPROC-SAW`). Routing for vendor receipts: a job number in the PO field → that job; **anything else** (Inventory, Office, Truck, "Drain Machines", a desk, or no PO at all) → the month's Inventory Management job, since it's stock / consumables / overhead either way. The **Amazon Business "Orders" report CSV** (Business Analytics → Orders → CSV) is read by the page directly, no Claude: per-item tax and promotions give the net cost, model / part numbers are kept (ASIN when there's none), rows repeated per payment record are reconciled against the order subtotal, the same item shipped twice becomes one line, quantity-0 (cancelled) rows are left out. |
| PO is inventory / truck / shop stock (`Inventory`, `TRUCK STOCK`, `Truck Restock`, `shop stock`, `Van 2`…) — added 2026-10-28 | **Add to the monthly job on the customer "Inventory Management"** — the customer's job whose scheduled (or created) date is in the order's ship month. Found automatically; each month just create the new job in HCP. Posts even while that job is still open; no $100 duplicate-part hold. A stock return nets on this month's inventory job, or last month's if it was bought there. No job for the month yet → waiting (retried every morning). Two jobs in a month → "type the one to use" on the page, or property `INV_2026-11 = <job #>`. Properties: `INVENTORY_CUSTOMER` (default Inventory Management; `off` disables), `INVENTORY_CUSTOMER_ID` (optional pin), `INVENTORY_START` (default 2026-10; earlier stock is only logged). `verifyAccess()` prints the customer it found and its jobs by month. |
| Job not finished / not in HCP yet | **Waiting** — saved in the sheet's *Pending* tab; `retryPending()` runs every morning and posts it once the job is complete, then emails `REPORT_TO` |
| Same order # + part # already on the job (tagged), or an untagged entry with the same part/qty/cost | **Skip** |
| Same part already on the job (any order) and the line is $100+ | **Held** — unticked; tick "upload anyway" if it really is a second one |
| Return | **Netted**: against a purchase in the same file first, then against the HCP entry (qty reduced in place, "(RETURNED)" at zero), by part # alone if there's exactly one candidate; otherwise flagged |
| Several segments (49040-1, 49040-2) for a bare 49040 | The one scheduled closest to the ship date (shown as "auto-picked segment") |
| Job canceled / no job number / unknown PO text | **Needs attention** — type the job # in the group's box and the plan refreshes |
| Stock / truck / shop PO | Listed under "not for a job", nothing posted |
| Job tagged in `WARRANTY_TAGS` (off by default) | Water-heater unit left off, accessories post |

**Apply all** is the default button: posts every ticked add/net line (one `bulk_update` per job), logs each
line in the *Posted* tab (so a re-upload or overlapping export skips it), and saves the waiting lines.
Replays are safe (`req_id`), and the script re-reads the job's inputs before posting so two tabs can't
double-add. There is still no API to delete a Job Input — fix mistakes in HCP; the description says which
order the line came from.

Morning retry (`retryPending`, 6–7 AM) works job by job: it posts each finished job as soon as it's checked, stops after ~4 minutes, saves the Pending tab in one write, and schedules `retryPendingContinue` a minute later to finish (up to 15 runs). One summary email when the whole list has been checked. (Before 2026-10-28 it checked everything first and posted at the end, so a long list hit Apps Script's 6-minute limit and nothing was saved.)

Setup: new Apps Script project **HCP Job Inputs** ← `hcp_job_inputs.gs`; properties `HCP_API_KEY`,
`TECH_CODES`, `REPORT_TO` (optional `REPORT_CC`, `WARRANTY_TAGS`); run `setupSheet()` → `verifyAccess()` →
`installDailyTrigger()`; deploy as web app (Execute as Me, Anyone) → URL into `config.js` as `jobInputs`.
Tested against a fake HCP: 7 backend checks (plan, netting, held, warranty, apply, replay, morning retry)
and 14 browser checks (real CSV parse → plan → untick → apply).

## New Job — price book line items + duplicate accounts (added 2026-10-16)

- **Line items from the price book.** The services price book is small (~105 items, checked 2026-10-16), so the
  script caches the whole list for 6 hours and hands it to Haiku with the dictation; Haiku picks items **by number**
  from your real names ("50 Gallon, Natural, Atmospheric (BW)", "Kitchen Sink Clog", "Toilet Installation - HO
  Supplied") plus up to 3 alternatives (other sizes / fuel / who supplies it). The confirm card shows them as tick
  boxes with the price: only items the tech clearly asked for are pre-ticked; alternatives are in a dropdown;
  quantity is editable; the search box matches the cached list locally and understands how techs talk ("gas" →
  Natural/Propane, "gal" → Gallon, "spigot" → Hose Bib, "backed up" → Clog, "HO" → Homeowner). On Create the job is
  made first, then `PUT /jobs/{id}/line_items/bulk_update` (append) adds the ticked items linked to the price book
  entry (`service_item_id` + `service_item_type: organizational`); if HCP rejects the link they go on as plain line
  items and the message says "(not linked to the price book entry)". There is no diagnostic / service-call item in
  the services price book today, so a "just look at it" visit gets no suggestion — add one in HCP and it shows up
  within 6 hours (or run `verifyAccess()` to refresh now).
- **Work that isn't in the price book** (added 2026-10-16, 2 PM): Haiku also returns any requested work it can't match
  (e.g. "repair a leak on a copper elbow joint") and the page shows it as a custom row with an editable name and a
  price box — entering a price ticks it. A typed search with no real match does the same. Custom rows post as plain
  line items (not linked, not taxable). The search now ignores weak partial matches (about half the words must be in
  the item name), so "gas line cap" no longer lands on a water heater.
- **Assign to** always starts on **Unassigned** (also after "Start another job"); pick a tech only when you mean to.
  The success message always says who it's assigned to, or "Unassigned".
- **ZIP is optional** (2026-10-16, 3 PM). A street + city with no ZIP is looked up — US Census address lookup
  first, then other HCP customers on the same street in the same town, then the town's ZIP when it has only one
  (zippopotam.us; e.g. Downingtown → 19335, while West Chester has several and is left blank) —  on the server when the dictation is read, on the page as soon as you leave the street/city box,
  and again on Create as a safety net. Not found → the address is sent without a ZIP (if HCP ever insists, the
  page says "type the ZIP"). Street + ZIP with no city fills the city the same way.
- **Display name** preview matches HCP: last name then first name, no spaces ("John Doe" → "DoeJohn"), even
  when a company is entered (HCP shows Jim Talarico at Parke Bank as "TalaricoJim"). HCP sets that name itself;
  the page now shows it the same way, including on the customer match cards.
- **Price book descriptions** go on the job word for word, line breaks included (the cached copy used to
  flatten them and cut them at 160 characters — 93 of the 105 services are longer than that).
- **Out-of-date pages are refused.** The page sends its version with every request (`v`); the script turns away
  anything older than `NJ.MIN_PAGE_VERSION` with "This New Job page is out of date on this phone — close it and
  open it again", and the page shows a Reload button. Job #49761 (Oct 16) was assigned to Kyle by a copy of the page
  that had been open since before that day's fixes.
- **Job tags** (2026-10-16, 4 PM). Haiku picks the 3 tags that best fit the work from the tags actually used on the
  last ~1,000 jobs (most used first), leaving out customer/office/request tags (Requested:, No Send:, Pipeline
  Automation, New Customer, neighborhoods, Website, Tenant, … — `NJ.TAG_SKIP_RE`, plus script property `TAG_SKIP`).
  The page shows them as chips (× to drop, type to add any other tag); on Create each one goes on the job with
  `POST /jobs/{id}/tags` and the message lists them. Building the tag list scans ~600 jobs (~15 s), so it's
  kept in script properties for 7 days (`NJ_TAGS_CACHE_*`); `verifyAccess()` refreshes it.
- **Display name on new customers — HCP's API can't set it** (confirmed Oct 20 on #49795: the `display_name`
  sent on create is silently ignored, and the customer object has no such field). The success message now says
  "Display name: set it to DoeJohn in HCP", with a **Copy** button and **Open the customer in HCP**.
- **Unassigned really means unassigned** (Oct 20). HCP put the creator on #49795 by itself even though the page sent
  no tech. After creating (and adding line items/tags) the script reads the job back; if anyone is on it and the
  page said Unassigned, it sends an empty dispatch list (`PUT /jobs/{id}/dispatch`) and checks again. The message
  says "(HCP added X by itself — taken back off.)", or a ⚠️ if HCP kept them. Every case is logged in script
  property `NJ_UNASSIGN_LOG` (last 20).
- **Parent / child accounts.** The public API has no field for HCP's "This customer bills to" link (checked
  2026-10-16 against the 24 Patrick Ave accounts: the customer object only carries `kind`, `tags`, `addresses`).
  What the tool can do: when two or more matches share a phone number or an address, each gets a
  "⚠️ N accounts share this phone or address" note with its created year and tags, an account tagged with one
  of `PARENT_TAGS` (default *Parent, Billing, Bill to*) is ranked first and badged "Billing account", and one
  tagged with `CHILD_TAGS` (default *Child, Sub-customer, Sub customer, Tenant*) is ranked last and badged
  "Sub-account". Tag the accounts in HCP once and the voice page will steer to the right one. Script
  properties `PARENT_TAGS` / `CHILD_TAGS` override the defaults.
- `verifyAccess()` now also refreshes the cached price book and runs a sample search. Tests: 7 backend + 10 browser checks.

## Board — the day by tech, made for a phone (added 2026-10-16)

`board.html` (tile "Board" on the home page) is a phone-sized version of HCP's desktop Schedule → Day view. It
uses the **Dispatch** web app (new action `day`), so there's nothing new to set up beyond deploying a new version
of the Dispatch script.

- **Grid**: one column per tech plus *Unassigned*, with the time down the left and a red line at the current time.
  Two columns fit across a phone; swipe sideways for the rest (the `⇔ 2/3/4` button fits more). Column headers stay
  put while you scroll and show the tech's job total, scheduled hours, stops — and, for today, **where they are**
  from the On my way / Start / Finish buttons: "● At SwoffordMichael · since 9:40", "➜ Driving to …", "Next 1p · …",
  "✓ All done". All-day items (Emergency Phone, anytime jobs) sit in a strip under the headers.
- **List**: the same day as one card per tech — easier to read on a small screen.
- **Techs ▾** opens a checklist of everyone with a check mark next to each name: tap names to switch columns on/off,
  **All** / **None** at the top, and a "Nothing scheduled" section (office staff, people off) you can tick to add an
  empty column. Choices are remembered on that phone. The chips under it are quick toggles for whoever has work that day.
- **Unassigned** is always the first column (like HCP), even on a day with none. **All unassigned (N)** opens every
  open job nobody is on: *Past — still open* (last 14 days), *Scheduled, no tech* by day for the next 90 days (a
  multi-day job's day with nobody dispatched counts), and *Needs scheduling*. Tap one for details, Move / reassign,
  or "Show that day on the board". Server action `unassigned`, cached 60 s.
- **Tap anything** for the details: customer, job #, status times, techs, address (opens Maps), phone (tap to call),
  amount, type, tags, **Open in HCP**, and **Move / reassign**, which opens Dispatch with the job already typed in
  (`dispatch.html?job=NUMBER`).
- ‹ › and the date step through days; Today jumps back. Today's board refreshes itself every 2 minutes while it's on
  screen; ⟳ forces a fresh pull. The last board is saved on the phone, so it opens instantly and still shows (marked
  "No signal") when there's no reception.
- Server side: jobs come from `/jobs?expand[]=appointments` (one entry per appointment that day, so multi-day jobs show
  "Day 2 of 3"; canceled jobs are left off; amounts are HCP cents ÷ 100), estimates from `/estimates`, and events
  (Emergency Phone, appointments, meetings) from `/events` with the repeat rule worked out (daily/weekly/monthly/yearly,
  every-N, first-Friday style, until/count; a week-long occurrence like the Emergency Phone rotation shows on every day
  it covers). The whole day is cached 60 s so several people watching don't multiply HCP calls.
- HCP holds ~1,700 events and reading them all takes ~20 s, so the script keeps a saved list (script properties
  `DP_EVENTS_*`: every repeating event + one-off events from the last 14 days on) and adds the 100 most recently
  changed events on every load. When the saved list is over 3 hours old the Board page quietly asks the script to
  re-read it (`events_sync`) and reloads. Run `syncEvents()` in the editor to force it.

## Things to watch (unverified until the real run)

1. Dispatch/schedule writes with a Company key (verifyAccess tells you).
2. Time zone on `PUT /jobs/{id}/schedule` (verifyAccess compares before/after).
3. `/api/price_book/services` reachability (verifyAccess tells you).
4. Board filtering by tech uses `employee_ids[]=` — if "Everyone" and a single tech show the same list, tell me.
5. `GmailApp` send: the first order from the deployed web app sends as golden.rule.calendar@gmail.com with
   the display name "Golden Rule Plumbing & Contracting".

The standalone `hcp_verify_voice_access.gs` from earlier is now redundant — each script has its own
`verifyAccess()`.

## Job Clock — live 2026-10-19
Project "HCP Job Clock" (owner golden.rule.calendar): setupSheet / verifyAccess / installWeeklyTrigger run (Monday 6–7 AM report), web app deployed, URL in config.js `clock`.

## End-to-end test on "Test Customer" — 2026-10-20
Every job tool was run against Test Customer (1319 Pottstown Pike) with Kyle as the tech. All passed:
New Job (unassigned kept, price-book lines, tags, schedule, new-customer display-name note), Job Notes
(replace/append), Dispatch (move/assign/unschedule), Board + Unassigned list, Job Clock (stamps, notes,
replay ignored), Estimate (with and without a visit time), Order preview (cart mode, nothing placed) and
Job Inputs (post, $150 duplicate held, re-upload skipped, return netted 2 → 1).

What HCP does on its own (not fixable from our side):
- Anything scheduled through the API gets the key owner (Kyle) put on it. New Job takes him back off
  automatically; on estimates HCP won't let go, so the Estimate tool warns instead.
- Once line items are added, HCP renames the job after the first line item. What was dictated stays in
  Private notes (the field is labelled that way in New Job now).
- The customer display name can't be set by the API — New Job shows the LastFirst name to paste in.
- Price-book matches only find parts that are in the 443-item Weinstein parts catalog (a flapper and a wax
  ring weren't).

## New Job updates — 2026-10-21
- **Customer search** casts a wider net: it also searches the house number on its own and the street with a
  run-in direction split off, and counts sound-alike names ("Krause" heard → Crouse found) and street spellings
  ("Eastwood Bank Way" = "E. Woodbank Way"). An address on the opposite side (W vs E) ranks lower. Same-name
  accounts that share a phone or address show as one card ("HCP has N accounts for this person").
- **Arrival window**: 30 min added. An 8:00 AM start defaults to 30 min (until a window is picked by hand); other
  times default to 2 hours. **Jobs are booked for 2 hours** (`DEFAULT_DURATION_MIN`).
- **+ Custom line item** (any name and price, not from the price book) and **+ Discount** ($ off, or % of the ticked
  lines). Discounts go on as HCP "fixed discount" lines; a % is worked out on the page and sent in dollars, named
  "Discount (10%)". HCP's own percent-discount lines didn't total reliably through the API (tested on #49804).
- **Billing address and display name can't be set through HCP's API** (tested Oct 21: a type sent on the address,
  an address sent with the new customer, or a display name on create/update are all ignored — every API address is
  a service address). For a new customer the success screen shows a "Finish the new customer in HCP" checklist:
  display name (with a Copy button) and tick "Set as billing" on the address, plus a button to open the customer.
- Test records from the Oct 21 checks to delete in HCP: customers "ZZBilling Test" and "ZZBilling2 Test", and the
  addresses "1 Billing Test A" / "2 Billing Test B" on Test Customer (gone when Test Customer is deleted). Job #49804
  now has ZZ test line items (also on the delete list already).

## Labor cost in HCP — the hybrid (2026-10-28)

HCP's **Labor cost** (job costing, profit margin, hours per tech) comes from one place only: each tech's
On my way / Start / Finish times in the HCP app × that tech's **fully loaded rate**. The public API can't write
those times, timesheets or labor cost, and anything posted through the API lands under Material/Service cost
instead — so HCP's buttons are the system of record and the Job Clock is the check.

**One-time setup in HCP (by hand, before trusting the numbers):**
1. Settings → Jobs → Costs & Materials: turn on **Travel and time on jobs** and **Show job costing breakdown**.
2. Team → each tech → pencil → **Pay**: base pay + Additional costs (taxes, insurance, benefits) = fully loaded
   rate. Rates are **not** applied to time tracked before they were set — do this first.
3. Techs press OMW / Start / Finish in the HCP app on every job (the page's Job Clock is a backup, not a
   replacement). Don't post labor as job inputs — it would count twice.

**What the Job Clock does now (`dailyReport` checks every morning 6–7 AM and emails every 3 business days, replacing
the Monday email):**
- Looks at every job due since the last email (at least the last 3 days) and emails REPORT_TO:
  - **No labor cost** — finished in HCP but no Start/Finish there, so it's costing $0 labor. When someone
    pressed the page buttons, the email gives the travel and job time to type into **Field Tech Details**
    (job → tech's row → Edit → Total Travel Time / Total Job Time) with a direct link; otherwise "ask the tech".
  - **Times differ** — HCP has times but a page press is 15+ min away from them.
  - **Still open** — the day is over and Finish was never pressed in HCP.
- The email's hidden `JOBCLOCK-DATA` block still feeds the Chrome `apply-job-clock-times` run if Claude is
  asked to type the times in.
- Setup: run `installDailyTrigger()` once in the Job Clock editor (it removes the Monday trigger). The last send
  date is script property `CK_LAST_REPORT`; `sendReportNow()` emails straight away and restarts the 3-day count;
  `weeklyReport()` is a manual 7-day sweep that doesn't.

## Offline for every page + shared code (2026-10-30)

Audit of all nine pages against their Apps Script backends: every action name, request field and reply key the pages
use matches the scripts (New Job page v6 ≥ server minimum v5). Nothing was broken between front and back end; the
fixes are about working with no signal and about duplicated code.

**What changed**
- **Every page now opens and stays usable with no signal.** Before, New Job, Dispatch, Estimate, Order and Job Inputs
  threw the tech back to the access-code screen with "Couldn't reach the server" when the `init` call failed. Now the
  app opens anyway, fills its lists (techs, job types, business units, tags, today's jobs) from the copy the phone saved
  on its last successful load, and shows a yellow **📶 No signal** strip at the top. The strip clears on the next call
  that gets through.
- **Dictation is never lost.** What's spoken or typed into New Job, Dispatch, Estimate, Order and Job Notes is saved on
  the phone as you go (`grDraft:*`), restored when the page is reopened ("Picked up what you dictated earlier"), and
  cleared once the job/estimate/change goes through. Tapping Look up / Go with no signal says so and keeps the text.
  Chrome's voice typing itself needs a connection; every page now says to use the keyboard's microphone key when it fails.
- **Job Notes** no longer drops a note from the outbox when Google answers with an error page instead of ✅/❌ — it stays
  queued and retries. The page now uses the same access-code card as the other tools (one code everywhere, `grTechCode`;
  the old per-tool keys are migrated automatically).
- **Shared code.** `gr.css` (look) and `gr-common.js` (storage, access code, server calls with timeout + no-signal
  detection, tap-to-talk, drafts, service-worker registration) replace nine copies of the same code. Each page keeps only
  what's its own. Page weight: 331 KB → 295 KB in total, and the shared 20 KB is cached once; typical pages are 25–35 %
  smaller. Load order on every page: `config.js` → `gr-common.js` → the page script. `config.js` is now settings only.
- **Service worker** (`sw.js`, cache `gr-tools-v4`): precaches the two shared files, the bare folder URL and the PNG icon;
  network-first timeout 3 s (was 4); a navigation that was never cached falls back to `home.html` instead of an error page.
- **Install as an app:** every page carries the manifest + Apple meta tags (before: only Home/Clock/Job Inputs), and the
  manifest now has 192/512 PNG icons plus a maskable one, which is what Android Chrome needs to offer "Install app"
  (the SVG alone only allowed "Add to Home screen"). The home-screen tip says every tool then opens with no signal.
- Home page: the "waiting to send" badges now count Board notes/line items too, and the tiles re-count when you come back
  to the page. With nothing connected it opens without a server check.

**Checked with** a Playwright harness against a mock of the seven Apps Script endpoints (`testbed/`): 47 flow checks
(code accepted/rejected everywhere, New Job dictate → match → create with the right payload, Dispatch parse → apply,
Estimate draft → create, Order review, Job Inputs CSV → plan → apply, Clock press, Board sheet + private note, then
offline: drafts restored, Notes/Clock queued, home badge, and both outboxes flushing when signal returns) and pixel
comparison of every page before/after (identical apart from the moving "now" line and the changed home-page tip).

**To ship:** commit the whole folder to the `tech-notes` repo (new files: `gr.css`, `gr-common.js`, `icon-192.png`,
`icon-512.png`, `icon-maskable-512.png`). No Apps Script changes and nothing to redeploy. Phones pick up the new pages the
first time each page is opened with signal; the service worker updates itself.

## Customer History — took the Estimate tile's place (2026-11-18)

`history.html` (tile "Customer History" on the home page, where "Estimate" was). Type or say a name, phone number
or address → pick the customer → everything HCP has on them, read-only:

- **Who they are**: display name, real name / company, phones (tap to call), email, every address (tap for Maps),
  tags, the customer notes from HCP, customer since, lead source.
- **At a glance**: jobs finished, how long since the last visit, billed on finished jobs, and what's still owed
  (red when there's a balance). A scheduled future visit is called out.
- **Jobs, newest first** (25 at a time): date, status, job name, job #, techs, total, "owed", tags. The six most
  recent finished jobs show **what was done** (the Technician's Notes line) without a tap; tap any job for its line
  items, notes, the photos already on it in HCP, and an Open-in-HCP link. Address chips appear when the customer has
  jobs at more than one address; a filter box (over 6 jobs) finds jobs by words — "water heater", "sump", "2024".
- **Estimates**: date, status (open / approved / declined / expired), each option with its total; tap an option for
  its line items.
- The last 6 customers looked up are kept on the phone ("Looked up on this phone") and open with no signal, marked
  with when they were saved. The phone's back button goes back to the search. `history.html?q=6105551212` opens
  straight to a search (one match opens the customer).

**Backend**: no new Apps Script project. The page reads through **HCP Estimate** (`hcp_estimate.gs`, same HCP key,
access codes and `/exec` URL — `config.js` is unchanged) and sends `tool: "history"` with every call; actions
`init` (light), `search`, `customer`, `job`, `option`. All GETs — it can't create or change anything. Reads used:
`/customers?q=`, `/customers/{id}`, `/jobs?customer_id=` (newest 300), `/estimates?customer_id=`,
`/jobs/{id}/line_items`, `/jobs/{id}?expand[]=attachments`, `/estimates/{id}/options/{id}/line_items`. Jobs whose
customer id doesn't match are dropped, so another customer's job can never show. Deploy = new version of the
existing HCP Estimate deployment, then run **verifyHistory()** in the editor (read-only, uses "Test Customer").

The Estimate page (`estimate.html`) and its actions are untouched and still open by direct link; only the home
tile changed. To put it back, restore its entry in `TOOLS` in `home.html`.

Checked with: 21 backend checks against a fake HCP and 17 page checks in `testbed/flows.js` (84 in all, 0 failures).

## Estimate — back on the home page, write-up and pricing kept apart (2026-12-07)

The Estimate tile is back (Customer History keeps its own tile). The page was rebuilt around three things that are
saved separately:

1. **The write-up** (what the customer reads). Written by the rules from TJ's "Estimate Descriptions" project: a title
   that ends with the supply source — **(GR Supplied)**, **(HO Supplied)** or **(Labor Only)** — a short description,
   action lines, a one-sentence condensed version, and conditions only when they apply. No hyphens or dashes: the
   script strips them as well as asking the model (part/model numbers such as `K-3658` and phone numbers are left
   alone). HO Supplied always carries the equipment disclaimer. The rules live in `ES_RULES_` in `hcp_estimate.gs`;
   the `ESTIMATE_STYLE` script property adds house rules without a code change.
2. **Pricing** (its own panel under each option, and its own save).
   - Labor: techs × hours at the labor rate, or a flat price (typed, or picked from the flat rate book). Used to work
     out the job price; it is not shown to the customer.
   - Materials: the tech **names** them. Each one is looked up in the HCP **material** price book and the matches are
     shown; the tech taps the right one or "Not in the price book". Nothing is priced on a guess, and a price always
     comes from the book on the server, never from the phone. A part that isn't in the book stays unpriced and is
     flagged (the tech can type a price if he knows it; it's marked as typed).
   - Margin check: price, cost (book cost + loaded labor cost) and margin against the floor, with the price that
     clears it. Defaults $150/hr billed, $100/hr cost, 30% floor — script properties `LABOR_RATE`, `LABOR_COST`,
     `MARGIN_FLOOR` override them. Every tech can see it (TJ, Dec 7).
3. **Private notes** (office only). Their own box. They go to the estimate's private note and each option's private
   note in HCP, together with the itemized materials, hours and margin. None of it is on the customer lines.

**Customer, or an estimate number.** The top row is Find for me / Repeat / New / **Estimate #**. With Estimate #, the
tech types the number and says the work: no customer lookup, the estimate's own customer is used and the write-up is
added to that estimate as a new option. Saying "add this to estimate 2224" does the same in Find for me, and the
search box under the matches takes a number too ("2224", "#2224", "est 2224"). HCP can't filter estimates by number,
so the script reads the newest page and jumps to the page the number should be on.

**Photos.** "Take photos" / "From gallery" sit above Write it up (up to 12). Two things happen with them:
- *Read for the write-up*: small copies of the first 4 go to the model with what was said, so a label or data plate
  fills in brand, model, size and age. What was read is also put in the private notes ("From the photos: …"). If the
  photos can't be read the write-up still comes back from what was said, and the page says so.
- *Attached to the estimate*: after the save, every photo is put on the estimate in HCP (on the first option that was
  just saved; HCP attaches per option). They are office-side: a photo only reaches the customer if someone attaches
  it for them in HCP (TJ, Dec 7).

**Write-up now, price later.** "Write-up only, price later" saves the draft to HCP with $0 lines, so the work is typed
up on site even when the price isn't settled. It goes on the **Needs pricing** list at the top of the Estimate page
and the office is emailed (`PRICING_ALERT_TO`). Anyone opens it from that list later, prices it, and the job price goes
onto the same line in HCP — the wording isn't touched. "Priced in HCP: take it off the list" clears one that was
priced in HCP instead. Entries drop off by themselves after 60 days.

**In HCP** each option is ONE line: the title, with the write-up as its description, quantity 1, at one price for the
job. The customer never sees labor, hours, a rate or materials on their own (TJ, Dec 7). The breakdown — tech-hours,
each material and its book price, cost, margin — is in the option's private note.

**HCP API notes**
- HCP has no API for Tasks (checked Dec 7), so "needs pricing" is the page's own list plus the email, not an HCP task.
- Materials can only be listed by category, so the whole material price book is read (categories, then each
  category's materials) and kept for 6 hours; a price changed in HCP can take that long to show. `refreshMaterials()`
  in the editor reads it again at once. A copy is kept in the script properties for when HCP can't be read.
- Pricing later uses `PUT /estimates/{id}/options/{id}/line_items/bulk_update`. The option's lines are read first and
  **all** of them are sent back with their ids, in case HCP drops lines that are left out (the jobs version does
  unless told to append).
- The API can't delete an estimate: test ones are archived by hand.

**To put it live** (HCP Estimate project, no new project and no new URL)
1. Paste the new `hcp_estimate.gs`. The "needs pricing" email goes to Info@GoldenRulePH.com (all office staff) unless
   the script property `PRICING_ALERT_TO` names someone else; `none` turns it off.
2. Run `verifyAccess()` — now also reads the material price book and prints a few sample matches.
3. Run `testPricingAlert()` once — Google asks for permission to send email (new for this project), then a test email
   arrives.
4. Run `testWriteupThenPrice()` — makes ONE real draft on "Test Customer", unpriced, prices it, attaches a 1-pixel photo, and checks the line
   (PASS/FAIL in the log). Look at it in HCP: the private notes must not be on the customer view. Archive it.
5. Deploy → Manage deployments → edit → **New version**.

**Left out on purpose (for now)** — from the "Estimator" project: working out hours and crew from scratch, material
takeoffs with estimated costs, plan/photo takeoffs, good/as priced/bad brackets, code callouts and the long terms block
(the API has no terms field). Those stay a chat job in the HCP Integration project, with the Estimator handoff file.
Past Estimate Descriptions entries aren't matched word for word either: the handoff has their index, not their text.

**Checks**: `node estimate-server.js ..` (72: wording rules, material matching, saving with and without prices,
pricing later, the list, the email; HCP and the AI faked) and the Estimate part of `node flows.js ..`.


## Estimate — what the API can't reach is done by hand (2026-12-07, evening)

Checked on Test Customer (#1224, #2383) and in HCP's own "Edit option" box (pencil on the option):

| In HCP's Edit option box | Through the API |
|---|---|
| Option name | Only when the tool creates the option. There is no rename (PUT / PATCH on an option or estimate → 404). |
| Option description | Not reachable. A `message` sent when an estimate is created comes back on every option as `message_from_pro`, but it does not show in Option description. |
| Image | Not reachable. |
| Line items in an option that is still empty | Yes: `PUT …/options/{id}/line_items/bulk_update` with lines that have no id. |

- **Estimates started in HCP already have an empty "Option #1".** Adding a write-up by estimate number used to put it in a
  second option, so HCP opened on the empty one and asked to create an option (seen on #2382). Now an empty option
  (no line items, not approved or declined) is filled first; anything past the empty ones is added as a new option.
  The saved message ends with **"✍️ By hand in HCP (pencil on the option): rename "Option #1" to: …"** because the tab
  keeps HCP's name. Option description and the image are typed / added there by hand too; the write-up stays in the
  line item description (Copy write-up on the page puts it on the clipboard).
- **Materials show our cost against the marked up price.** Each price book match reads "Our cost $7.60 · Marked up $18.50";
  a confirmed material shows its line ("Qty 2: our cost $15.20 · marked up $37.00"); the margin box and the option's
  private note in HCP carry the materials total both ways. Our cost is the price book **cost** (Weinstein price × 1.06,
  so sales tax is in it); marked up is the price book **price**. A part with a typed price has no cost.
- Editor checks: `testFillEmptyOption()` (writes into an empty option on Test Customer) and `probeOptionFields()`
  (what HCP keeps of a description / rename sent through the API). Both only touch Test Customer and send no email.
- Test estimates to archive on Test Customer: #2378, #2379, #2383; #1224 has a $150 test line in its Option #1.

## Estimate — one option per job, and notes HCP can show (2026-12-07, 5 PM)

- **One option unless the tech asks for more.** A list of items ("14 lavatory supply lines, 2 toilet supply lines, braided
  washer hoses, max 3 hours") is one job and one option; the tool used to split it into three (seen on #2380). More than
  one option now needs the tech to say so: "option one / option two", "or we could", "price these separately", or both
  GR and HO supplied versions.
- **An option someone already typed into is left alone.** #2380's Option #1 was not empty (a line with the rough scope had
  been typed in HCP), so the write-up was added beside it. Only an option with no line items is filled.
- **Private notes are laid out in blocks.** First line: who and (if anything is missing) NEEDS PRICING. Then
  `PRICE · COST · MARGIN`, then `LABOR:`, then `MATERIALS:` with one `•` line per part (marked up and our cost), then
  `SHORT VERSION:` and `POSSIBLE ADD ONS`. Office notes drafted from the dictation are short points, one per line, under
  `NOTE FROM <tech>`.
- **How HCP shows an estimate note (checked on Test Customer #2383):** the Notes list ("Show more") keeps plain newlines;
  the Activity feed drops them and runs the note together (it does that to notes typed in HCP too — 230 of the last ~470
  human notes have plain newlines, none use `<br>`). `<br>` renders as a break in the feed but prints as text in the
  Notes list, so it is NOT used. Each line ends in a space and each block starts with a CAPS label, so the feed's
  run-together copy still reads as separate parts.
- Editor checks added: `checkEstimateOptions()` (read-only: what HCP has for one estimate's options),
  `probeNoteBreaks()` and `scanNoteBreaks()` (how HCP stores and shows line breaks in notes).
- Test Customer #2383 now carries the probe options and notes from these checks (two of the notes show `<br>` as text,
  from the five minutes that format was live). Archive it with #2378 and #2379.

## Estimate — what the job price can be (2026-12-07, late)

The one price on the customer's line is always ONE of these, picked under **Job price** on the page:

| Source | Price | Rounded? |
|---|---|---|
| **Flat price**, typed | exactly what was typed | no |
| **Flat price**, picked from the flat rate price book | the price book price | no |
| **Hours + materials** (the recommended price) | hours × the labor rate + each material at its marked up price book price (tax and markup in) | yes: up to the next amount ending in **25 or 75**, whichever comes first ($769.00 → $775.00, $695.70 → $725.00, $775.00 stays, $775.01 → $825.00) |

- A flat price is the **whole job price**: materials listed with it are not added on top. They still show (our cost /
  marked up) and count toward cost and margin, and a part with no price no longer puts a flat priced estimate on the
  needs pricing list.
- Margin and the "under the floor" check use the final (rounded) price. The price that clears the floor is rounded the
  same way.
- The private note shows the working: `RECOMMENDED: labor $450.00 + materials $319.00 = $769.00, rounded up to $775.00`,
  or `FLAT PRICE: $610.00 (price book: …). Materials are not added to it.`
- `esRoundUp_()` in the script and `roundUp()` on the page are the same sum; the server's is the one saved.

## Estimate — Needs pricing covers every unpriced estimate from the last 7 days (2026-12-07, late)

- The list at the top of the Estimate page is now read from HCP: **every estimate created in the last 7 days with no
  price on it**, whoever made it and wherever (an estimate started in HCP whose "Option #1" is still empty counts). An
  estimate is left off once any option on it has an amount, or when it is canceled, approved, declined or already
  copied to a job. One whose visit is finished but was never priced stays on the list.
- Write-ups saved from the page that still miss part of their price (a part with no price, labor not set) stay on the
  list as before, for 7 days, and are the ones that can be priced right on the page. What the tech said for them is
  kept 60 days (`PENDING_KEEP_DAYS`) in case the window (`PENDING_DAYS`, 7) is widened.
- Tapping an estimate **made in HCP** switches the page to "Estimate #" with its number filled in, ready for the
  write-up. Tapping one written up on the page opens "Price this estimate" as before.
- **Disregard** on each row takes it off the list for everyone and keeps it off (script property `NP_SKIP`, forgotten
  after 30 days). Nothing is changed in HCP. "Priced in HCP: take it off the list" inside the pricing card does the same.
- HCP is read at most every 3 minutes (one list call); a save or a Disregard from the page refreshes it straight away.
  An estimate priced by hand in HCP can therefore stay listed for up to 3 minutes.
- The office email still goes out only when a tech saves a write-up without a full price from the page.

## Estimate — long write-ups, customer notes on every option (2026-12-08, after midnight)

- **Why a four option write-up "didn't come back" (and blamed the photos).** Claude Haiku 5.5 thinks before it answers
  unless told not to, and the thinking is paid for out of `max_tokens`. On a four option dictation it spent ~3,900
  tokens thinking, so the answer was cut off at the 3,500 limit and never parsed; with photos the thinking used the
  whole limit and no answer came at all, which the page reported as "the photos couldn't be read". Now every model call
  from this script sends `thinking: {type: "disabled"}`, the write-up limit is 6,000 (four full options are ~1,800), and
  an answer that is still cut off is asked for once more with double the room. Same dictation: 7 s instead of 24 s.
  `debugWriteup()` in the editor shows HTTP code, stop reason, tokens and whether the answer parsed.
- The other scripts (New Job, Job Notes, Dispatch, Order, Job Inputs, Job Clock) call the same model with small limits
  and thinking left on. They have not been changed; a long dictation there can be cut off the same way.
- **A note for the customer on every option.** When the tech asks for one ("add a note to each that…"), the model
  returns it once and the script puts it at the end of every option's conditions. A dollar amount the tech states for
  such a note is allowed ("reduced by $25 for each additional job"). With several separate jobs and no terms given, the
  standard several-jobs wording goes on every option instead. Two ways of doing the same job get neither.
- Conditions never carry a label in front ("Homeowner supplied:"). A material allowance in dollars ("$75 in material,
  our cost") is not turned into a part: it goes to the office note as "Material allowance: …" for someone to price.
- "3 man hours" with no tech count = 1 tech, 3 hours. What the tech says about pricing or what a photo seems to show
  stays in the office note, not the customer wording.

## Estimate — the estimator: verbiage and a worked out price, nothing saved to HCP yet (2026-12-14)

TJ: the page should do what the two Claude Projects do (Estimate Descriptions for the wording, Estimator for the
number), costed from this year's Weinstein orders, and stay out of Housecall Pro until that is right.

**What changed**

- **The script estimates.** Before, it only priced what the tech said: hours if they gave them, and the parts they
  named if a tech tapped the match in the HCP material price book. Now every write-up comes back with a takeoff: tech
  hours **by task**, crew and visits, **every** material the job takes (fittings and pipe included), equipment, the
  questions that move the price (open items), swing items and exclusions, and code flags. Hours a tech states still
  stand. The model never does the arithmetic; `esCalc_` does.
- **Costs come from Weinstein, not the HCP material price book.** `weinstein_costs.gs` holds one row per Weinstein
  product # from the year to date Order History Detail export: what was last paid, how many separate order lines
  bought it, how much. A material is matched by its words and size; **between similar parts the one ordered most
  often wins**. The 150 most ordered parts are given to the model by name (no costs) so it names what we actually
  install. A near miss goes to one AI pass that picks from a short list or picks nothing. Anything not in the history
  carries the model's own number, always labeled **"rough market, not Weinstein or price book"**.
- **The pricing basis is the Estimator's**: labor $150 sell / $100 cost per tech hour ($1,200 a man day); material at
  cost + 6% sales tax + 25% markup (30% on plan and spec commercial bids); the company excavator $1,000 a day;
  rentals and outside costs at cost ÷ 0.70; **margin floor 30% blended, floor price = cost ÷ 0.70**. The recommended
  lump sum is the larger of the built up total and the floor price, rounded up to the next 25 or 75 (the Dec 7 rule),
  with its margin. Built up under the floor is said outright. Good / as priced / bad bracket at the held price.
  A flat price (typed, or a flat rate price book item) is still the whole job price; the build up gives its cost.
- **Two things come out of the page**: *Copy internal breakdown* (markdown: header, scope as given, what the photos
  show, pricing table, labor build up, bracket, material build up with each cost's source, equipment, open items,
  swing items and exclusions, code issues) and, only after **Approve**, the **proposal** in the Estimator's layout
  (TITLE, address, Scope of Work with crew and visits, Included, TOTAL as one lump sum, Exclusions & Assumptions,
  Payment Terms, the sign off). Any change after approving takes the proposal back.
- **Saving to HCP is off** (`ES.HCP_SAVE = false`). No customer lookup, no save button, no needs pricing list, no
  photos uploaded; `create`, `photo` and `priceit` answer "switched off". The page opens faster for it (no employee,
  job type or estimate reads). **Script property `HCP_SAVE = on` brings all of it back**, with the new takeoff going
  into the option's private note. Customer History is untouched.

**To put it live** (HCP Estimate project, same URL)

1. Paste the new `hcp_estimate.gs`.
2. Add a script file named `weinstein_costs` and paste `weinstein_costs.gs` into it. It is **not in this repo**
   (the repo is public and the file is what we pay our supplier). Build it with
   `py build_weinstein_costs.py "OrderHistoryDetail-….csv"`; the copy from the Dec 14 export is in the Claude Project.
3. Deploy → Manage deployments → edit the existing one → New version. Run `verifyAccess()`: it should say how many
   parts the cost list holds and that saving to HCP is OFF.
4. Push `estimate.html`.

**Refreshing costs.** Export Order History Detail from Weinstein again, run `build_weinstein_costs.py`, paste the
new `weinstein_costs.gs` over the old one, deploy a new version. Nothing else changes.

**Settled with TJ on Dec 15**

- **Sales tax is 6%** (`MATERIAL_TAX`), the same as the price book cost refresh. The Estimator instructions said 6.5.
- **The excavator costs us $700 a day** (`EXCAVATOR_COST`) against the $1,000 a day billed.
- **Travel: 30 minutes per tech for each visit** (`TRAVEL_HOURS` 0.5; 0 turns it off). The script adds it as its own
  labor line, "Travel (30 min per tech, per visit)", at the labor rate and the labor cost, and moves the good and bad
  totals with it. The model is told never to count travel, and a travel line it writes anyway is dropped. On the page
  the line follows the techs and visits boxes until someone types their own hours on it.
- **Where the hours come from.** For the ten jobs in the Dec 1 benchmarks (toilet clog, toilet rebuild, shower
  cartridge, shut off valve, hose bib, kitchen sink clog, disposal, kitchen faucet, toilet install, standard tank water
  heater) the model is given our own average Start to Finish clock time and told to stay close to it. Anything else is
  the model's judgment from the description. Hours a tech states always stand. All of it is editable on the page, and
  the flat rate book's price for the job is shown next to the build up when there is one.

**Dec 16, 2026: TJ's pool heater gas line run** (a full parts list, 2 techs; his hand estimate was $3,475)

What his run showed and what changed. `testParse4` (the prompt as he typed it) and `testParse5` (the same plus "2 guys, 1
full day") rerun it against the real model from the editor.

- Hours looked inflated ("install gas valves and heater connection piping, 3 hours"). The model was stretching tasks
  to fill a crew day. Now every task carries its real time, built from the typical times in `ES_UNIT_TIMES_` (starting
  numbers, TJ to correct) or the company averages. `esLaborPlan_` then turns that into what is billed, and the page and
  the breakdown say which rule was used:
  - hours or days said on site stand. Tasks that come to less keep their time and the difference is its own line
    ("Rest of the day, as said on site"); tasks that come to more are scaled down. "2 guys, 1 day" is 16 tech hours with
    the drive inside the day.
  - a dig with two or more techs is billed by the full crew day (see Digging below).
  - a job the model marks `day_rate` (multi tech rough in) over a quarter of a crew day is billed by the half crew
    day, with the round up as its own line.
  - anything else is the tasks plus travel.
- Two visits on a one day job. Visits are 1 unless the tech says otherwise (`visits_said`).
- Digging (TJ's rules, Dec 16 afternoon). Any job with digging ("dig" from the model, or the words dig, trench or
  excavate in what was said) takes the company excavator for the days the crew is there, unless the tech says in words
  that it is a hand dig ("hand dig", "dig it by hand", "no excavator"). The model no longer decides that. A dig with two
  or more techs is billed by the FULL crew day, with the round up as its own line; one tech digging is billed by the
  hour. A $0 "hand tools" equipment line is dropped. With these rules the pool heater prompt comes to about $4,625
  against the $3,475 hand estimate: the difference is the $1,000 excavator day.
- Parts with no cost. Every part not in the Weinstein history gets a rough market number: the model must give one, and
  `esRoughAi_` asks for any it left out. It is the model's general knowledge of supply house prices, not a live web
  lookup, and it is always labeled rough market.
- Wrong parts. `esWsSearch_` now holds four lines: a fitting asked for by kind (tee, elbow, coupling, adapter, nipple,
  cap, plug, bushing, union, strap) only matches that kind; a material named (galvanized, black, brass, copper, PVC,
  CPVC, PEX, stainless) never matches a part that names only another; "gas" only matches a part listed for gas, and a
  valve only matches a valve; TracPipe by any name ("trac", "CSST", "CounterStrike") only matches OmegaFlex parts.
- 25 ft of TracPipe priced at the coil price × 25. Pipe sold by the coil and priced each is costed by the whole coil
  (`esWsCoil_` reads the feet from "size X length"): the cheapest coil length that covers the run.
- The flat rate book offered gas water heaters for a gas line. Only items every word of the job matches are offered.
- The page: a material is one row (part, quantity, cost each) with its source and total under it, about a third of the
  height; equipment the same; open items, swing and code fold into one line; Copy buttons on the description, the line
  items and the private notes.

**Live on Dec 15, 2026** (HCP Estimate script version 19, page merged to main)

- The page went live with saving to HCP off. `weinstein_costs.gs` is a second file in the HCP Estimate project and is
  NOT in the tech-notes repo (the repo is public; the file is what we pay the supplier). `verifyAccess()` reports
  "Weinstein cost list loaded — 1948 parts".
- First runs against the real model (`testParse`, `testParse2`, `testParse3` in the editor: a toilet swap, a 50 gallon
  electric water heater, a water service with a dig; each prints the wording, the labor build up, every material with
  where its cost came from, and the price). What they showed, and what was changed the same night:
  - "we supply it" was read as the homeowner supplying. The rules now say the speaker is a Golden Rule tech, so "we",
    "us" and "our" are Golden Rule, and "HO" is only for a customer or owner supplying.
  - A part from the "what we buy" list showed up on a job that didn't use it, and the toilet the tech named was listed
    a second time from that list. The list is now introduced as a lookup only, the rules say one entry per thing, and
    `esOnce_` makes sure of it after matching: the same Weinstein part twice is one line (a fixture keeps the larger
    count, small parts add up), and a second fixture of the same kind that the tech never named is dropped.
  - "Kohler Highline toilet" matched a Highline TANK. A part whose description names a piece (tank, bowl, seat, trim,
    cartridge, flapper, pan, gasket and a few more: `ES_WS_PIECE_`) is only a full match when that piece was asked for.
  - Hours ran well over our averages (8 tech hours on site for a water heater against 4.5). The averages are now given
    in tech hours, the tasks must add up to them within half an hour, and padding for protection, supply runs, testing
    and cleanup is ruled out because the averages already hold them.
  - "Two techs, one day" came back as 21 hours. The model now gives the stated total in `said_hours` and the script
    scales the tasks to it (`esFitHours_`), so what the tech says always stands.
  - Pipe by the foot ("1 inch Type K copper") was left at a rough market number ($6 a foot against the $18.74 we paid).
    The part picker is told how Weinstein lists pipe (size X length, priced by the foot).
- Results after the changes: toilet swap with stop and supply 2.5 tech hours (2 on site plus travel), $725; 50 gallon
  electric water heater with expansion tank 6 tech hours (5 on site plus travel for two), $1,975 against $2,275 in the
  flat rate book; 60 foot Type K water service, two techs one day plus the excavator, $5,275.
- Known and left for now: a part named loosely gets the most ordered part of that name, which can be the wrong
  material (a bare "ball valve" on the copper service came back as the 1 inch PVC one, $6.32, not the press valve,
  $28.68). The rules tell the model to name the connection; it doesn't always. Every part can be changed on the page.

**Not carried over from the Estimator project**: its pricing-notes.md, comparable past jobs, scrap copper weight, and
filing each estimate to the project. Commercial plan bids get the 30% markup but no quantity takeoff or RFI list.

**Checks**: `node estimate-server.js ..` (160: matching, costing, the sums, the page's arithmetic against the
script's on 400 made up jobs, the switch, and every save path with it on) and the Estimate part of `node flows.js ..`
(both modes). The model's side is faked in both; `testParse`, `testParse2` and `testParse3` in the editor run the
real model and change nothing. `debugWriteup()` still shows what the model returned and why it stopped.
