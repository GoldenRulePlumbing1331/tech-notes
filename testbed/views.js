/* Board views: Timeline and Map (with Stores), backend mocked. Usage: node views.js <root> [out-dir for screenshots]
 * The page's clock is pinned to 10:30 AM today so "now", the open stretches and where each tech is don't depend on when this runs.
 * The address lookups (Census, OpenStreetMap) and map tiles are answered here — nothing leaves the machine. */
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const mock = require("./mock");
const ROOT = process.argv[2], OUT = process.argv[3] || "", PORT = 8769;
const U = p => `http://localhost:${PORT}/${p}`;
const results = [];
function ok(name, cond, detail) { results.push((cond ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); }

const T = mock.TODAY;
const TECHS = [["e1", "Dom Russo", "#1e88e5"], ["e2", "Sam Lee", "#43a047"], ["e3", "Ed Park", "#8e24aa"], ["e4", "Jay Cole", "#f4511e"], ["e5", "Mark Hill", "#6d4c41"], ["e6", "Kevin Roy", "#00897b"], ["e7", "Matt Dunn", "#c2185b"], ["e8", "Pat Wynn", "#5e35b1"], ["e9", "Donat Biro", "#3949ab"]]
  .map(([id, name, color]) => ({ id, name, short: name.split(" ")[0] + " " + name.split(" ")[1][0] + ".", initials: name.split(" ").map(x => x[0]).join(""), color, role: "field tech" }));
let n = 49400;
function job(emp, smin, emin, customer, title, address, zip, lat, lng, extra) {
  const num = String(n++);
  return Object.assign({ id: "job_" + num, job_id: "job_" + num, kind: "job", number: num, title, customer, full_name: customer, company: "", address, zip, lat, lng, phone: "6105551212",
    all_day: false, smin, emin, time: "", day_of: "", employee_ids: emp ? [emp] : [], amount: 350, estimate_amount: 0, status: "scheduled", omw: "", started: "", done: "", unit: "", type: "", tags: [],
    url: "https://pro.housecallpro.com/app/jobs/job_" + num }, extra || {});
}
const ITEMS = [
  job("e1", 480, 600, "SmithJane", "Water heater leak", "12 Main St, West Chester", "19380", 39.9607, -75.6055, { status: "complete unrated", started: "8:05 AM", done: "9:50 AM", done_m: 590 }),
  job("e1", 780, 900, "LeeBob", "Sump pump install", "9 Oak Ln, Exton", "19341", 40.0290, -75.6208),
  job("e2", 510, 720, "DoeJohn", "50 gal water heater", "40 Lake Rd, Downingtown", "19335", 40.0065, -75.7033, { status: "in progress", omw: "8:10 AM", started: "8:40 AM" }),
  job("e3", 600, 720, "GreenAmy", "Kitchen sink clog", "7 Hill Rd, Malvern", "19355", 40.0362, -75.5138, { omw: "10:05 AM" }),
  job("e3", 780, 840, "ParkTom", "Toilet rebuild", "88 King St, Malvern", "19355", 40.0340, -75.5270),
  job("e4", 480, 960, "BuilderCo", "Rough-in, new construction", "300 Farm Ln, Kennett Square", "19348", 39.8468, -75.7116, { status: "in progress", started: "8:02 AM" }),
  job("e5", 480, 570, "WhiteSue", "Hose bib replacement", "5 Elm St, West Chester", "19382", 39.9440, -75.6100, { status: "complete unrated", done: "9:20 AM", done_m: 560 }),
  job("e5", 600, 720, "BrownAl", "Faucet install", "21 Mill Rd, Glen Mills", "19342", 39.9010, -75.4990),
  job("e5", 660, 780, "ReedKay", "Shower valve", "30 Dale Ave, West Chester", "19382", 39.9300, -75.5800),          // overlaps: two lanes
  job("e6", 720, 840, "NoPinNed", "Water softener service", "1319 Pottstown Pike, West Chester", "19380", null, null),   // HCP sent no location: looked up
  job("", 600, 720, "AdamsRay", "Leaking faucet", "14 Pine St, Phoenixville", "19460", 40.1304, -75.5149),
  job("", 720, 840, "CruzEva", "Garbage disposal", "2 Bell Ct, West Chester", "19380", 39.9750, -75.5900),
  job("", 780, 900, "FordIke", "Running toilet", "77 Vale Rd, Coatesville", "19320", 39.9832, -75.8238),
  { id: "ev1:" + T, kind: "event", number: "", title: "Emergency Phone", customer: "", note: "", address: "", all_day: true, smin: 0, emin: 1440, time: "All day", employee_ids: ["e2"], amount: 0, status: "event", omw: "", started: "", done: "", unit: "", type: "", url: "" },
  { id: "ev2:" + T, kind: "event", number: "", title: "PTO", customer: "", note: "", address: "", all_day: true, smin: 0, emin: 1440, time: "All day", employee_ids: ["e7"], amount: 0, status: "event", omw: "", started: "", done: "", unit: "", type: "", url: "" },
  { id: "ev3:" + T, kind: "event", number: "", title: "Truck inspection", customer: "", note: "", address: "", all_day: false, smin: 840, emin: 900, time: "2:00 PM–3:00 PM", employee_ids: ["e6"], amount: 0, status: "event", omw: "", started: "", done: "", unit: "", type: "", url: "" },
];
const DAY = { ok: true, who: "Kyle Hunt", me: "e1", can_dispatch: true, date: T, label: "Today", today: T, now_min: 630, techs: TECHS, items: ITEMS, warnings: [], events_stale: false, loaded_at: "10:30 AM" };

process.on("unhandledRejection", e => { console.log(results.join("\n")); console.log("CRASH " + (e && e.message || e).split("\n")[0]); process.exit(2); });
(async () => {
  const srv = spawn("node", [path.join(__dirname, "serve.js"), ROOT, String(PORT)], { stdio: "ignore" });
  await new Promise(r => setTimeout(r, 600));
  const browser = await chromium.launch();
  const geoAsked = [], applied = [], notes = [], lines = [], heardByServer = [], techNotes = [], lineChanges = [];
  let voiceOn = true;
  async function open(viewport) {
    const ctx = await browser.newContext({ viewport, serviceWorkers: "block", timezoneId: "America/New_York", deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", e => errs.push(e.message)); page.on("dialog", d => d.accept());
    await page.clock.setFixedTime(new Date(T + "T10:30:00-05:00"));
    // A stand-in microphone: says window.__say once, then listens in silence until it's stopped. And a stand-in screen lock.
    await page.addInitScript(() => {
      window.__say = ""; window.__wake = { req: 0, rel: 0 };
      class FakeSR {
        start() { const me = this; window.__sr = me; setTimeout(() => { if (me.stopped || !window.__say) return; const t = window.__say; window.__say = ""; const r = [{ transcript: t }]; r.isFinal = true; if (me.onresult) me.onresult({ results: [r] }); if (me.onend) me.onend(); }, 30); }
        stop() { this.stopped = true; setTimeout(() => { if (this.onend) this.onend(); }, 10); }
      }
      window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
      try { Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: () => { window.__wake.req++; return Promise.resolve({ release() { window.__wake.rel++; return Promise.resolve(); }, addEventListener() {} }); } } }); } catch (e) {}
    });
    await mock.install(page, path.join(ROOT, "config.js"), { online: true }, []);
    await page.route("https://script.google.com/**", async route => {       // registered later, so asked first
      let p = {}; try { p = JSON.parse(route.request().postData() || "{}"); } catch (e) {}
      if (p.action === "unassigned") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, today: T, warnings: [], loaded_at: "10:30 AM", items: [
        { group: "past", kind: "job", job_id: "job_49001", number: "49001", customer: "OldOpen", title: "Drain cleaning", address: "3 Past Rd, Exton", when: "Mon, Nov 30 · 1:00 PM–3:00 PM", date: "2026-11-30", employee_ids: [], amount: 0, status: "scheduled", url: "" },
        { group: "upcoming", kind: "job", job_id: ITEMS[10].job_id, number: ITEMS[10].number, customer: "AdamsRay", title: "Leaking faucet", address: "14 Pine St, Phoenixville", when: "Today · 10:00 AM–12:00 PM", date: T, employee_ids: [], amount: 350, status: "scheduled", url: "" },
        { group: "unscheduled", kind: "job", job_id: "job_49002", number: "49002", customer: "NoDateYet", title: "Water heater quote", address: "8 Later Ln, Malvern", when: "Not scheduled", date: "", created: "Nov 28", employee_ids: [], amount: 0, status: "needs scheduling", url: "" }] }) });
      if (!p.action && p.summary !== undefined) { techNotes.push(p); return route.fulfill({ status: 200, contentType: "text/plain", body: "✅ Job " + p.job + " updated: Technician's Notes " + (p.mode === "append" ? "added to." : "set.") }); }
      if (p.action === "lines" && p.number === ITEMS[3].number) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, job_id: p.job_id, number: p.number, total: 18500, lines: [{ id: "li1", name: "Technician's Notes", qty: 1, price: 0, kind: "labor", can_edit: false }, { id: "li2", name: "Kitchen sink clog", qty: 1, price: 18500, kind: "labor", can_edit: true }, { id: "li3", name: "Repeat customer", qty: 1, price: 2500, kind: "fixed discount", can_edit: false }] }) });
      if (p.action === "lineedit" || p.action === "linedel") { lineChanges.push(p); return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, message: "✅ done" }) }); }
      if (p.action === "note") { notes.push(p); return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, message: "✅ Note added." }) }); }
      if (p.action === "lineitem") { lines.push(p); return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, message: "✅ Line added." }) }); }
      if (p.action === "voice_lines" && voiceOn) { heardByServer.push(p.text); return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, said: p.text, items: [
        { book: true, uuid: "s1", name: "Hose Bib Replacement", category: "Outdoor", description: "Replace hose bib", cost: 4000, book_price: 32500, price: 32500, qty: 1, kind: "labor", heard: "replaced the hose bib" },
        { book: true, uuid: "s2", name: "Shutoff Valve - 1/2in", category: "Valves", description: "", cost: 1500, book_price: 18500, price: 20000, qty: 2, kind: "labor", heard: "two half inch shutoffs at 200" },
        { book: false, uuid: "", name: "Labor", category: "", description: "", cost: 0, book_price: null, price: 0, qty: 1, kind: "labor", heard: "an hour of labor" }] }) }); }
      if (p.action === "apply") { applied.push(p); return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }); }
      if (p.action === "day") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(Object.assign({}, DAY, { date: p.date || T })) });
      return route.fallback();
    });
    await page.route("https://geocoding.geo.census.gov/**", route => {
      const u = new URL(route.request().url()), a = u.searchParams.get("address") || ""; geoAsked.push("census: " + a);
      const hit = /pottstown pike/i.test(a) ? [{ coordinates: { x: -75.6012, y: 39.9921 } }] : /lancaster/i.test(a) ? [{ coordinates: { x: -75.7000, y: 40.0100 } }] : [];   // "no match" for the rest
      return route.fulfill({ status: 200, contentType: "text/javascript", body: u.searchParams.get("callback") + "(" + JSON.stringify({ result: { addressMatches: hit } }) + ")" });
    });
    await page.route("https://nominatim.openstreetmap.org/**", route => {
      const a = new URL(route.request().url()).searchParams.get("q") || ""; geoAsked.push("osm: " + a);
      const lat = 39.9 + (a.length % 20) / 100, lon = -75.75 + (a.charCodeAt(0) % 20) / 100;
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(/hatton/i.test(a) ? [] : [{ lat: String(lat), lon: String(lon) }]) });
    });
    await page.route("https://tile.openstreetmap.org/**", route => route.abort());
    await page.goto(U("home.html")); await page.fill("#code", mock.GOOD); await page.click("#codeGo"); await page.waitForTimeout(400);
    await page.goto(U("board.html")); await page.waitForTimeout(900);
    return { ctx, page, errs };
  }
  const shot = async (page, name) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, name) }); } };

  // ---------- phone ----------
  let { ctx, page, errs } = await open({ width: 412, height: 915 });
  const count = sel => page.locator(sel).count();
  const shut = async () => { const b = page.locator("#sheet .btn", { hasText: "Close" }); if (await b.isVisible()) await b.click(); };
  const texts = sel => page.locator(sel).allTextContents();
  ok("grid still the default view", await page.locator("#grid").isVisible() && !(await page.locator("#tl").isVisible()) && (await count("#grid .blk.job")) >= 10);
  ok("view buttons fit on one row with My jobs, totals on their own line", await page.evaluate(() => { const s = document.querySelector("#viewSeg").getBoundingClientRect(), m = document.querySelector("#mineSeg").getBoundingClientRect(), t = document.querySelector("#sum"); return Math.abs(s.top - m.top) < 4 && s.right <= window.innerWidth && t.scrollWidth <= t.clientWidth; }));

  // ---------- Job details: talk a private note, say the line items; the screen stays on while listening ----------
  await page.locator("#grid .blk.job", { hasText: "LeeBob" }).click(); await page.waitForTimeout(300);
  ok("voice: the job sheet has a mic for the note and one for line items", (await count("#noteMic")) === 1 && (await count("#lineMic")) === 1);
  ok("tech notes: the job sheet has its own Technician's notes section, starting on New / Replace", (await count("#tnText")) === 1 && (await count("#tnMic")) === 1 && (await page.locator("#tnReplace").getAttribute("aria-pressed")) !== "false" && /on/.test(await page.locator("#tnReplace").getAttribute("class") || ""));
  await page.click("#tnSend"); await page.waitForTimeout(2700);
  ok("tech notes: nothing to send is said plainly", /Add your notes first/.test(await page.locator("#tnMsg").textContent()) && techNotes.length === 0);
  await page.evaluate(() => { window.__say = "um replaced the sump pump and the check valve tested it twice"; });
  await page.click("#tnMic"); await page.waitForTimeout(250);
  ok("tech notes: talked in", /replaced the sump pump/.test(await page.locator("#tnText").inputValue()));
  await page.click("#tnSend"); await page.waitForTimeout(1600);
  ok("tech notes: sent to the Job Notes script for this job, as New / Replace", techNotes.length === 1 && techNotes[0].job === ITEMS[1].number && techNotes[0].mode === "replace" && /check valve/.test(techNotes[0].summary) && techNotes[0].token === mock.GOOD && !!techNotes[0].req_id, JSON.stringify(techNotes).slice(0, 220));
  ok("tech notes: the box clears and says it was saved", (await page.locator("#tnText").inputValue()) === "" && /Saved/.test(await page.locator("#tnMsg").textContent()));
  await shut(); await page.waitForTimeout(150);
  await page.locator("#grid .blk.job", { hasText: "GreenAmy" }).click(); await page.waitForTimeout(600);
  ok("tech notes: a job that already has them starts on Add and says so", /on/.test(await page.locator("#tnAppend").getAttribute("class") || "") && /already has Technician's Notes/.test(await page.locator("#sheet .ftools .sub2").first().textContent()), await page.locator("#sheet .ftools .sub2").first().textContent());
  await page.locator("#tnText").fill("Also cleared the trap."); await page.click("#tnSend"); await page.waitForTimeout(1600);
  ok("tech notes: Add keeps what's there", techNotes.length === 2 && techNotes[1].mode === "append" && techNotes[1].job === ITEMS[3].number && techNotes[1].summary === "Also cleared the trap.", JSON.stringify(techNotes[1] || {}).slice(0, 200));
  await shot(page, "tech-notes-phone.png");
  ok("send buttons: the ones that put something on the job share one stand-out colour, apart from the mic buttons", await page.evaluate(() => { const bg = e => getComputedStyle(e).backgroundColor; const send = [document.querySelector("#tnSend"), document.querySelector("#noteSave")]; const mic = document.querySelector("#tnMic"); return send.every(e => e && bg(e) === bg(send[0])) && bg(send[0]) === "rgb(242, 182, 50)" && bg(mic) !== bg(send[0]); }));
  // ---------- lines already on the job: change the quantity or price, or delete ----------
  ok("line edit: lines on the job can be tapped, except Technician's Notes and discounts", (await count("#sheet .lines button.ln.tap")) === 1 && (await count("#sheet .lines div.ln:not(.tot)")) === 2, (await texts("#sheet .lines .ln")).join(" | "));
  await page.locator("#sheet .lines button.ln.tap").click(); await page.waitForTimeout(200);
  const eIn = page.locator("#lineEdit input[type=number]");
  ok("line edit: opens with what's on the job", (await eIn.nth(0).inputValue()) === "1" && (await eIn.nth(1).inputValue()) === "185.00" && /On the job now: 1 × \$185\.00/.test(await page.locator("#lineEdit .sub2").textContent()));
  await page.click("#lineSave"); await page.waitForTimeout(1200);
  ok("line edit: saving with nothing changed sends nothing", lineChanges.length === 0 && (await count("#lineEdit")) === 0);
  await page.locator("#sheet .lines button.ln.tap").click(); await page.waitForTimeout(200);
  await eIn.nth(0).fill("2"); await eIn.nth(1).fill("200"); await page.click("#lineSave"); await page.waitForTimeout(1600);
  ok("line edit: a new quantity and price go to that line on that job", lineChanges.length === 1 && lineChanges[0].action === "lineedit" && lineChanges[0].line_id === "li2" && lineChanges[0].quantity === 2 && lineChanges[0].unit_price === 20000 && lineChanges[0].number === ITEMS[3].number && !!lineChanges[0].req_id, JSON.stringify(lineChanges).slice(0, 260));
  await page.locator("#sheet .lines button.ln.tap").click(); await page.waitForTimeout(200);
  await shot(page, "line-edit-phone.png");
  await page.click("#lineDelete"); await page.waitForTimeout(1600);   // the confirm box is accepted by the test
  ok("line edit: Delete asks first, then removes that line", lineChanges.length === 2 && lineChanges[1].action === "linedel" && lineChanges[1].line_id === "li2", JSON.stringify(lineChanges[1] || {}).slice(0, 200));
  await shut(); await page.waitForTimeout(150);
  await page.locator("#grid .blk.job", { hasText: "LeeBob" }).click(); await page.waitForTimeout(300);
  await page.evaluate(() => { window.__wake = { req: 0, rel: 0 }; });
  await page.evaluate(() => { window.__say = "uh so the PRV was shot swapped it for a three quarter gate code 4412"; });
  await page.click("#noteMic"); await page.waitForTimeout(250);
  ok("voice note: what's said lands in the note box", /PRV was shot/.test(await page.locator('#sheet textarea[aria-label="Private note"]').inputValue()) && /Listening/.test(await page.locator("#noteMic").textContent()));
  ok("screen: kept awake while listening", (await page.evaluate(() => window.__wake.req)) === 1 && (await page.evaluate(() => window.__wake.rel)) === 0);
  await page.locator("#sheet .btn", { hasText: "Save private note" }).click(); await page.waitForTimeout(1500);
  ok("voice note: saving stops the mic and sends it marked for the AI tidy-up", notes.length === 1 && Number(notes[0].clean) === 1 && /gate code 4412/.test(notes[0].text) && /Talk the note/.test(await page.locator("#noteMic").textContent()), JSON.stringify(notes).slice(0, 200));
  ok("screen: released when listening stops", (await page.evaluate(() => window.__wake.rel)) === 1);
  await page.locator('#sheet textarea[aria-label="Private note"]').fill("typed note, leave as is"); await page.locator("#sheet .btn", { hasText: "Save private note" }).click(); await page.waitForTimeout(1500);
  ok("typed note: goes on as written (no tidy-up)", notes.length === 2 && !Number(notes[1].clean) && notes[1].text === "typed note, leave as is", JSON.stringify(notes[1] || {}).slice(0, 160));
  await page.evaluate(() => { window.__say = "replaced the hose bib and two half inch shutoffs at 200 plus an hour of labor"; });
  await page.click("#lineMic"); await page.waitForTimeout(250);
  ok("voice lines: what's said shows for checking", /two half inch shutoffs/.test(await page.locator("#lineHeard").inputValue()));
  await page.click("#lineMatch"); await page.waitForTimeout(900);
  const props = await texts("#sheet .vprop .nm");
  ok("voice lines: the matches are listed, nothing added yet", props.length === 3 && /Hose Bib Replacement.*price book/.test(props[0]) && /Custom line/.test(props[2]) && lines.length === 0 && /replaced the hose bib/.test(heardByServer[0] || ""), props.join(" | "));
  const flags = await texts("#sheet .vprop .sub2");
  ok("voice lines: a said price that differs from the book, and a missing price, are pointed out", /You said \$200\.00; the price book has \$185\.00/.test(flags[1]) && /No price was said/.test(flags[2]), flags.join(" | "));
  await shot(page, "voice-lines-phone.png");
  await page.locator("#sheet .vprop").nth(2).locator('input[type=number]').nth(1).fill("150");
  await page.locator("#sheet .vprop").nth(0).locator('input[type=checkbox]').uncheck();
  ok("voice lines: unticking drops a line from the count", /Add 2 lines to the job/.test(await page.locator("#lineAddAll").textContent()));
  await page.click("#lineAddAll"); await page.waitForTimeout(2200);
  ok("voice lines: the ticked lines go to the job, never taxable, price book ones linked", lines.length === 2 && lines[0].name === "Shutoff Valve - 1/2in" && lines[0].service_item_id === "s2" && lines[0].unit_price === 20000 && lines[0].quantity === 2 && lines[0].taxable === false
    && lines[1].name === "Labor" && lines[1].unit_price === 15000 && !lines[1].service_item_id && lines[1].taxable === false, JSON.stringify(lines).slice(0, 400));
  ok("voice lines: the box clears after adding", !(await page.locator("#lineHeard").isVisible()));
  voiceOn = false;
  await page.evaluate(() => { window.__say = "a hose bib"; }); await page.click("#lineMic"); await page.waitForTimeout(200); await page.click("#lineMatch"); await page.waitForTimeout(900);
  ok("voice lines: before the script is updated it says so and keeps the search", /aren't switched on yet/.test(await page.locator("#sheet .vbox .fmsg").textContent()) && (await count("#sheet .vprop")) === 0);
  voiceOn = true;
  await shut(); await page.waitForTimeout(200);
  ok("closing the sheet stops the mic", (await page.evaluate(() => window.__wake.rel)) >= 2 && (await page.evaluate(() => window.__wake.req)) === (await page.evaluate(() => window.__wake.rel)));

  // ---------- Unassigned: this day only, and the best next job for a tech who calls in ----------
  const unRows = async () => (await texts("#sheet > .row .bd b")).map(t => t.replace(/Best next|EST/g, "")).join(",");
  ok("unassigned: the badge counts this day's jobs", (await page.locator("#unCount").textContent()) === "3", await page.locator("#unCount").textContent());
  await page.click("#unBtn"); await page.waitForTimeout(250);
  ok("unassigned: only this day's jobs, in arrival order", /Unassigned today/.test(await page.locator("#sheet h3").textContent()) && (await unRows()) === "AdamsRay,CruzEva,FordIke", await unRows());
  ok("unassigned: other days are folded away", /Show \d+ unassigned on other days/.test(await page.locator("#unMore").textContent().catch(() => "")) && (await count("#sheet .ugrp")) === 0);
  await page.selectOption("#unWho", "e2"); await page.waitForTimeout(250);
  ok("next job: ranked for the tech picked (soonest he could be working)", (await unRows()) === "AdamsRay,CruzEva,FordIke" && (await count("#sheet .tag.work")) === 1 && /Sam is at DoeJohn\. Nothing else on his schedule/.test(await page.locator("#sheet .sub2").first().textContent()), (await unRows()) + " | " + (await texts("#sheet .nx")).join(" | "));
  const nxSam = await texts("#sheet .nx"), drv = await texts("#sheet > .row .am");
  ok("next job: says when he could start, or how long he'd wait", /^Can start ≈ 11:\d\da$/.test(nxSam[0]) && /window opens 12p \(.* wait\)$/.test(nxSam[1]) && /window opens 1p/.test(nxSam[2]), nxSam.join(" | "));
  ok("next job: drive time and miles on each", drv.every(t => /^≈ \d+ min\d+(\.\d)? mi$/.test(t)), drv.join(" | "));
  await page.selectOption("#unWho", "e3"); await page.waitForTimeout(250);   // Ed: driving to a 10–12, then his own 1p stop
  const nxEd = await texts("#sheet .nx");
  await shot(page, "next-job-phone.png");
  ok("next job: jobs that run into his own next stop go last and say so", /Next on his own schedule: ParkTom at 1p/.test(await page.locator("#sheet .sub2").first().textContent()) && nxEd.filter(t => /runs into his 1p stop/.test(t)).length >= 1 && !/runs into/.test(nxEd[0]) === (nxEd.some(t => !/runs into/.test(t))), nxEd.join(" | "));
  await page.selectOption("#unWho", "e9"); await page.waitForTimeout(1500);   // Donat: nothing scheduled → measured from the shop
  ok("next job: a tech with no jobs is measured from the shop", /measured from the shop/.test(await page.locator("#sheet .sub2").first().textContent()) && (await texts("#sheet > .row .am")).every(t => /mi$/.test(t)), await page.locator("#sheet .sub2").first().textContent());
  await page.selectOption("#unWho", "e2"); await page.waitForTimeout(250);
  await page.locator("#sheet > .row").first().click(); await page.waitForTimeout(250);
  ok("next job: the job's sheet offers Assign to that tech", (await page.locator("#assignPick").textContent().catch(() => "")) === "Assign to Sam Lee");
  await page.click("#assignPick"); await page.waitForTimeout(500);
  ok("next job: Assign sends the job to that tech", applied.length === 1 && JSON.stringify(applied[0].change.employee_ids) === '["e2"]' && /^job_/.test(applied[0].job_id), JSON.stringify(applied));
  await page.click("#unBtn"); await page.waitForTimeout(250);
  await page.click("#unMore"); await page.waitForTimeout(250);
  ok("unassigned: other days open on request", (await count("#sheet .ugrp")) >= 1 && /Hide/.test(await page.locator("#unMore").textContent()));
  await shut();

  await page.click("#vTime"); await page.waitForTimeout(300);
  const rows = await count("#tl .tln");
  ok("timeline: one row per tech on the schedule + Unassigned", rows === 8, String(rows));
  ok("timeline: the whole day fits the phone's width at 1×", await page.evaluate(() => { const s = document.querySelector("#scroller"); return s.scrollWidth <= s.clientWidth + 1; }));
  ok("timeline: every row on one screen", await page.evaluate(() => { const r = [...document.querySelectorAll("#tl .tln")].pop().getBoundingClientRect(); return r.bottom <= window.innerHeight; }));
  ok("timeline: job bars drawn", (await count("#tl .tlb.job")) === 13, String(await count("#tl .tlb.job")));
  const ops = await texts("#tl .tln .op");
  ok("timeline: open time per tech", ops.slice(1).join("|") === "3.5h open|3h open|Booked|2.5h open|3h open|Off|4h open", ops.join(" | "));
  ok("timeline: unassigned row counts what needs a tech", /3 need a tech/.test(ops[0]), ops[0]);
  ok("timeline: the side labels aren't cut off", await page.evaluate(() => [...document.querySelectorAll("#tl .tln .op, #tl .tln .nm span, #tl .tlgap")].every(e => e.scrollWidth <= e.clientWidth + 1)), await page.evaluate(() => [...document.querySelectorAll("#tl .tln .op, #tl .tln .nm span, #tl .tlgap")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent).join(",")));
  ok("timeline: PTO shows as Off with no open stretch", ops.some(t => t === "Off") && (await count("#tl .tlt.off .tlgap")) === 0 && (await count("#tl .tlt.off")) === 1);
  ok("timeline: open stretches are labelled", (await texts("#tl .tlgap")).some(t => /^\+\d/.test(t)), (await texts("#tl .tlgap")).join(","));
  ok("timeline: overlapping jobs share the row", await page.evaluate(() => { const b = [...document.querySelectorAll("#tl .tlb")].filter(x => /BrownAl|ReedKay/.test(x.textContent)).map(x => x.getBoundingClientRect()); return b.length === 2 && b[0].bottom <= b[1].top + 1; }));
  ok("timeline: now line + time", (await count("#tl .tlnow")) === rows && /10:30/.test((await texts("#tl .tlax .nowlbl"))[0] || ""));
  ok("timeline: all-day items sit above the bars", (await texts("#tl .tlad button")).sort().join("|") === "Emergency Phone|PTO");
  await shot(page, "timeline-phone.png");
  await page.locator("#tl .tlb.job", { hasText: "DoeJohn" }).click(); await page.waitForTimeout(250);
  ok("timeline: tapping a job opens its sheet", await page.locator("#sheet").isVisible() && /DoeJohn/.test(await page.locator("#sheet h3").textContent()));
  await shut(); await page.waitForTimeout(200);
  await page.click("#fit"); await page.waitForTimeout(250);
  ok("timeline: ⇔ zooms the hours", /2×/.test(await page.locator("#fit").textContent()) && await page.evaluate(() => { const s = document.querySelector("#scroller"); return s.scrollWidth > s.clientWidth * 1.5 && s.scrollLeft > 0; }));
  await page.click("#fit"); await page.click("#fit"); await page.waitForTimeout(200);

  await page.click("#vMap"); await page.waitForFunction(() => window.L && document.querySelectorAll("#map .mp.tech").length > 0, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1800);   // the one job with no location is looked up
  ok("map: a pin per located tech", (await count("#map .mp.tech")) === 6, String(await count("#map .mp.tech")));
  ok("map: numbered pins for the unassigned jobs", (await texts("#map .mp.un")).sort().join("") === "123");
  ok("map: a job HCP sent no location for is looked up (Census only)", geoAsked.some(a => /^census: 1319 Pottstown Pike, West Chester, PA 19380/.test(a)) && !geoAsked.some(a => /^osm:.*1319/.test(a)) && (await count("#map .mp.dot")) === 8, geoAsked.join(" ; "));
  const order = async () => (await texts("#mapSide .row .bd b")).slice(0, 3).join(",");
  ok("map: by arrival time", (await order()) === "AdamsRay,CruzEva,FordIke", await order());
  const miles0 = (await texts("#mapSide .row .am")).slice(0, 3);
  ok("map: distance and the closest tech on each job", miles0.every(t => /^\d+(\.\d)? mi[A-Z][a-z]+$/.test(t)), miles0.join(" | "));
  await page.click("#mByDist"); await page.waitForTimeout(250);
  const d1 = (await texts("#mapSide .row .am")).slice(0, 3).map(t => parseFloat(t));
  ok("map: Closest puts the nearest job first, whatever its window", d1[0] <= d1[1] && d1[1] <= d1[2] && (await order()) !== "AdamsRay,CruzEva,FordIke", (await order()) + " " + d1.join(","));
  ok("map: pin numbers follow the list", await page.evaluate(() => document.querySelector("#mapSide .row .mnum").textContent === "1"));
  await page.selectOption("#mFrom", "e4"); await page.waitForTimeout(300);
  const d2 = (await texts("#mapSide .row .am")).slice(0, 3);
  ok("map: measure from one tech", d2.every(t => /^\d+(\.\d)? mi$/.test(t)) && /Miles are from Jay/.test(await page.locator("#mapSide").textContent()) && (await count("#map .mp.tech.org")) === 1, d2.join(" | "));
  await page.selectOption("#mFrom", "near"); await page.click("#mByTime"); await page.waitForTimeout(200);
  await shot(page, "map-phone.png");
  await page.click("#mUn"); await page.waitForTimeout(300);
  ok("map: Unassigned off hides those pins and lists the techs' open stops instead", (await count("#map .mp.un")) === 0 && (await count("#mByTime")) === 0 && /^Open stops · 8$/.test(await page.locator("#mapSide .mhead b").first().textContent()) && (await count("#map .mp.dot")) === 8, await page.locator("#mapSide .mhead b").first().textContent());
  await page.click("#vMine"); await page.waitForTimeout(300);
  ok("map: My jobs with Unassigned off is just that tech, stops numbered in order", (await count("#map .mp.tech")) === 1 && (await count("#map .mp.un")) === 0 && (await texts("#map .mp.stop")).join("") === "1" && /Dom R\.'s open stops · 1/.test(await page.locator("#mapSide .mhead b").first().textContent()) && (await texts("#mapSide .row .bd b")).join(",") === "LeeBob", (await texts("#map .mp.stop")).join("") + " | " + await page.locator("#mapSide .mhead b").first().textContent());
  await shot(page, "map-mine-phone.png");
  await page.click("#vAll"); await page.waitForTimeout(200);
  await page.reload(); await page.waitForFunction(() => window.L && document.querySelectorAll("#map .mp.tech").length > 0, null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(600);
  ok("map: the Unassigned switch is remembered", (await count("#map .mp.un")) === 0 && (await page.locator("#mUn").getAttribute("aria-pressed")) === "false");
  await page.click("#mUn"); await page.waitForTimeout(300);
  ok("map: switching it back on brings the unassigned jobs back", (await texts("#map .mp.un")).sort().join("") === "123" && (await count("#mByTime")) === 1);

  await page.click("#mStores"); await page.waitForTimeout(6500);   // store addresses without a lat/lng are looked up, one a second
  const stores = await count("#mapSide .mnum.st");
  ok("stores: every store in config.js is listed", stores === 12, String(stores));
  ok("stores: pins for the located ones", (await count("#map .mp.store")) >= 10, String(await count("#map .mp.store")));
  ok("stores: business addresses fall back to OpenStreetMap", geoAsked.some(a => /^osm: 690 Lancaster Pike/.test(a)) === false && geoAsked.some(a => /^osm: 561 Hepburn/.test(a)), geoAsked.filter(a => /^osm/.test(a)).length + " osm lookups");
  const sd = (await page.locator("#mapSide .mhead + .row .am, #mapSide .row:has(.mnum.st) .am").allTextContents()).map(t => parseFloat(t)).filter(x => !isNaN(x));
  ok("stores: nearest first", sd.length >= 10 && sd.every((v, i) => !i || sd[i - 1] <= v), sd.join(","));
  ok("stores: one with no pin still listed", (await texts("#mapSide .row:has(.mnum.st) .am")).some(t => /no pin/.test(t)));
  await page.locator("#mapSide .row:has(.mnum.st)", { hasText: "Home Depot — Downingtown" }).click(); await page.waitForTimeout(250);
  const hrefs = await page.locator("#sheet .acts a").evaluateAll(a => a.map(x => x.textContent + " → " + x.getAttribute("href")));
  ok("store sheet: call, directions, that store's page, pro desk", hrefs.length === 4 && /Call store → tel:6105183330/.test(hrefs[0]) && /Directions → https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=965%20E%20Lancaster%20Ave/.test(hrefs[1])
    && /Store website → https:\/\/www\.homedepot\.com\/l\/4137/.test(hrefs[2]) && /Call Pro Desk → tel:6105186180/.test(hrefs[3]), hrefs.join(" ; "));
  await shot(page, "store-sheet-phone.png");
  await shut(); await page.waitForTimeout(200);
  await page.locator("#mapSide .row:has(.mnum.st)", { hasText: "Brandywine Ace" }).click(); await page.waitForTimeout(250);
  ok("store sheet: no page on file → Find website", /Find website/.test(await page.locator("#sheet .acts").textContent()) && (await count("#sheet .acts a")) === 3);
  await shut(); await page.waitForTimeout(200);
  await page.locator("#map .mp.store").first().dispatchEvent("click"); await page.waitForTimeout(250);
  ok("stores: tapping a pin opens the same sheet", await page.locator("#sheet").isVisible() && (await count("#sheet .acts a")) >= 3);
  await shut(); await page.waitForTimeout(200);
  await shot(page, "map-stores-phone.png");
  await page.locator("#map .mp.un").first().dispatchEvent("click"); await page.waitForTimeout(250);
  ok("map: tapping a job pin opens the job", await page.locator("#sheet").isVisible() && /Job #/.test(await page.locator("#sheet .kind").textContent()));
  await shut();
  await page.reload(); await page.waitForTimeout(1500);
  ok("the view and Stores choice are remembered", await page.locator("#mapv").isVisible() && (await count("#mapSide .mnum.st")) === 12 && (await count("#map .mp.store")) >= 10);
  await page.click("#vMine"); await page.waitForTimeout(300);
  ok("My jobs: just that tech on the map, unassigned still listed", (await count("#map .mp.tech")) === 1 && (await count("#mapSide .row:has(.mnum:not(.st))")) === 3);
  await page.click("#vAll"); await page.click("#vList"); await page.waitForTimeout(200);
  ok("List and Grid still work", await page.locator("#list").isVisible() && (await count("#list .tcard")) >= 7);
  await page.click("#vGrid"); await page.waitForTimeout(200);
  ok("no script errors (phone)", errs.length === 0, errs.join(" | "));
  await ctx.close();

  // ---------- desktop ----------
  ({ ctx, page, errs } = await open({ width: 1366, height: 800 }));
  await page.click("#vTime"); await page.waitForTimeout(300);
  ok("desktop timeline: fits, bars show a second line", await page.evaluate(() => { const s = document.querySelector("#scroller"); return s.scrollWidth <= s.clientWidth + 1 && document.querySelectorAll("#tl .tlb span").length > 5; }));
  ok("desktop timeline: jobs can be dragged to a tech", (await page.locator('#tl .tlb.job[draggable="true"]').count()) === 13);
  await shot(page, "timeline-desktop.png");
  await page.click("#vMap"); await page.waitForFunction(() => window.L && document.querySelectorAll("#map .mp.tech").length > 0, null, { timeout: 8000 }).catch(() => {});
  await page.click("#mStores"); await page.waitForTimeout(6500);
  ok("desktop map: list beside the map", await page.evaluate(() => { const a = document.querySelector("#map").getBoundingClientRect(), b = document.querySelector("#mapSide").getBoundingClientRect(); return b.left >= a.right - 1 && a.width > 600; }));
  await shot(page, "map-desktop.png");
  ok("no script errors (desktop)", errs.length === 0, errs.join(" | "));

  await ctx.close();

  // ---------- Customer History: the mic stays on through pauses until it's tapped again ----------
  ({ ctx, page, errs } = await open({ width: 412, height: 915 }));
  const asked = [];
  page.on("request", r => { try { const p = JSON.parse(r.postData() || "{}"); if (p.tool === "history" && p.action) asked.push(p); } catch (e) {} });
  const pause = () => page.evaluate(() => { const r = window.__sr; if (r && r.onend) r.onend(); });   // the phone ends a phrase when it hears a pause
  const recOn = () => page.evaluate(() => document.getElementById("mic").classList.contains("rec"));
  const searches = () => asked.filter(p => p.action === "search");
  await page.goto(U("history.html")); await page.waitForTimeout(700);
  await page.fill("#q", "left over from before");
  await page.evaluate(() => { window.__wake = { req: 0, rel: 0 }; window.__say = "John"; });
  await page.click("#mic"); await page.waitForTimeout(250);
  ok("history mic: what's said replaces what was in the box, and it keeps listening", (await page.inputValue("#q")) === "John" && await recOn() && /tap the microphone again/.test(await page.textContent("#findMsg")) && searches().length === 0, await page.inputValue("#q"));
  await pause(); await page.waitForTimeout(500); await pause(); await page.waitForTimeout(500);
  ok("history mic: pauses don't end it or start the lookup", await recOn() && searches().length === 0 && (await page.inputValue("#q")) === "John");
  await page.evaluate(() => { window.__say = "Doe"; }); await pause(); await page.waitForTimeout(600);
  ok("history mic: what's said after a pause is added on", (await page.inputValue("#q")) === "John Doe" && await recOn() && searches().length === 0, await page.inputValue("#q"));
  ok("history mic: screen kept awake the whole time", (await page.evaluate(() => window.__wake.req)) === 1 && (await page.evaluate(() => window.__wake.rel)) === 0);
  await shot(page, "history-listening.png");
  await page.click("#mic"); await page.waitForTimeout(600);
  ok("history mic: tapping it again stops and looks it up", !(await recOn()) && searches().length === 1 && searches()[0].q === "John Doe" && (await page.locator("#matchList .match").count()) === 2 && (await page.evaluate(() => window.__wake.rel)) === 1, JSON.stringify(searches()));
  await page.evaluate(() => { window.__say = "Jane"; }); await page.click("#mic"); await page.waitForTimeout(250);
  await page.locator("#matchList .match").first().click(); await page.waitForTimeout(600);
  ok("history mic: opening a customer while it listens turns it off without another lookup", !(await recOn()) && searches().length === 1 && await page.locator("#cust").isVisible());
  await page.click("#back"); await page.waitForTimeout(300);
  await page.evaluate(() => { window.__say = "Doe"; }); await page.click("#mic"); await page.waitForTimeout(250);
  await page.clock.setFixedTime(new Date(new Date(T + "T10:30:00-05:00").getTime() + 121000)); await pause(); await page.waitForTimeout(500);
  ok("history mic: a forgotten mic switches off after 2 minutes of nothing heard", !(await recOn()) && (await page.evaluate(() => window.__wake.rel)) === 3 && searches().length === 2 && searches()[1].q === "Doe", JSON.stringify(searches().map(p => p.q)));
  await page.clock.setFixedTime(new Date(T + "T10:30:00-05:00"));
  await page.click("#mic"); await page.waitForTimeout(150);
  for (let i = 0; i < 6; i++) { await pause(); await page.waitForTimeout(400); }
  ok("history mic: a mic the phone keeps cutting off straight away is not retried forever", !(await recOn()) && (await page.textContent("#findMsg")).trim() === "" && searches().length === 2);
  await page.evaluate(() => { window.__say = "6105551212"; }); await page.click("#mic"); await page.waitForTimeout(250);
  await page.click("#go"); await page.waitForTimeout(700);
  ok("history mic: Look up while it listens stops it and searches once", !(await recOn()) && searches().length === 3 && searches()[2].q === "6105551212" && await page.locator("#cust").isVisible(), JSON.stringify(searches().map(p => p.q)));
  ok("no script errors (history mic)", errs.length === 0, errs.join(" | "));

  await browser.close(); srv.kill();
  console.log(results.join("\n"));
  const failed = results.filter(r => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
