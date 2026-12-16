/* End-to-end flows with the backend mocked. Usage: node flows.js <root> */
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const mock = require("./mock");
const ROOT = process.argv[2], PORT = 8767;
const U = p => `http://localhost:${PORT}/${p}`;
const results = [];
function ok(name, cond, detail) { results.push((cond ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); }

(async () => {
  const srv = spawn("node", [path.join(__dirname, "serve.js"), ROOT, String(PORT)], { stdio: "ignore" });
  await new Promise(r => setTimeout(r, 600));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: "block", timezoneId: "America/New_York" });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", e => errs.push(e.message));
  page.on("dialog", d => d.accept());
  const state = { online: true }, log = [];
  await mock.install(page, path.join(ROOT, "config.js"), state, log);
  const txt = async sel => (await page.locator(sel).first().textContent() || "").trim();
  const vis = async sel => page.locator(sel).first().isVisible();

  // ---- access code: wrong code rejected, right code accepted, one code works everywhere ----
  await page.goto(U("home.html"));
  await page.fill("#code", "00000000"); await page.click("#codeGo"); await page.waitForTimeout(400);
  ok("home: wrong code rejected", /valid/.test(await txt("#codeMsg")), await txt("#codeMsg"));
  await page.fill("#code", mock.GOOD); await page.click("#codeGo"); await page.waitForTimeout(500);
  ok("home: right code opens the tiles", await vis("#app") && /Hi, Kyle/.test(await txt("#who")));
  ok("home: Customer History and Estimate each have a tile", (await page.locator('#tiles a[href="history.html"]').count()) === 1 && (await page.locator('#tiles a[href="estimate.html"]').count()) === 1 && !/Not connected/.test(await txt('#tiles a[href="history.html"]')) && !/Not connected/.test(await txt('#tiles a[href="estimate.html"]')));
  for (const pg of ["new-job.html", "dispatch.html", "estimate.html", "history.html", "order.html", "clock.html", "job-inputs.html", "board.html", "index.html"]) {
    await page.goto(U(pg)); await page.waitForTimeout(700);
    ok(pg + ": opens with the shared code", await vis("#app") && !(await vis("#codeCard")));
  }

  // ---- New Job: dictate → look up → pick → create ----
  await page.goto(U("new-job.html")); await page.waitForTimeout(600);
  ok("new-job: tech list from init", (await page.locator("#jEmp option").count()) === 4 && (await page.inputValue("#jEmp")) === "");
  await page.fill("#heard", "John Doe 12 Main Street West Chester leaking hose bib tomorrow at one");
  await page.click("#lookup"); await page.waitForTimeout(600);
  ok("new-job: match card shown", await vis("#matchCard") && /DoeJohn/.test(await txt("#matchList")));
  await page.click("#matchList .match"); await page.waitForTimeout(300);
  ok("new-job: confirm card filled", await vis("#confirmCard") && (await page.inputValue("#desc")) === "Leaking hose bib" && (await page.inputValue("#jType")) === "t1");
  ok("new-job: price-book line item ticked", (await page.locator("#liList .li input[type=checkbox]").first().isChecked()) && /\$325\.00/.test(await txt("#liSum")));
  ok("new-job: tag chip shown", /Water Heater/.test(await txt("#tagChips")));
  ok("new-job: photo section shown", await vis("#phSection"));
  await page.setInputFiles("#phFile", [{ name: "a.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64") },
                                       { name: "b.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64") }]);
  await page.waitForTimeout(500);
  ok("new-job: two photo thumbnails", (await page.locator("#phList .ph").count()) === 2);
  await page.click("#submit"); await page.waitForTimeout(1200);
  ok("new-job: job created", /Job 49999 created/.test(await txt("#doneMsg")), await txt("#doneMsg"));
  ok("new-job: photos sent to the job", /2 photos added to job 49999/.test(await txt("#phMsg")) && log.filter(l => l.key === "newJob" && /"action":"photo"/.test(l.body)).length === 2, await txt("#phMsg"));
  ok("new-job: form cleared after create", !(await vis("#confirmCard")) && (await page.inputValue("#heard")) === "" && (await page.inputValue("#desc")) === "" && (await page.locator("#liList .li").count()) === 0 && (await page.locator("#phList .ph").count()) === 0);
  await page.goto(U("new-job.html")); await page.waitForTimeout(600);
  ok("new-job: nothing from the last job after reopening", (await page.inputValue("#heard")) === "" && !/Picked up/.test(await txt("#talkMsg")));
  const create = log.filter(l => l.key === "newJob" && /"action":"create"/.test(l.body)).pop();
  const body = JSON.parse(create.body);
  ok("new-job: create payload has version + line items + customer", body.v === 7 && body.customer_id === "c1" && body.job.line_items.length === 1 && body.job.line_items[0].uuid === "s1" && body.req_id, JSON.stringify(body).slice(0, 160));
  ok("new-job: draft cleared after create", (await page.evaluate(() => localStorage.getItem("grDraft:newJob"))) === null);

  // ---- Dispatch: parse → change card → apply; board list ----
  await page.goto(U("dispatch.html")); await page.waitForTimeout(700);
  ok("dispatch: board loaded on open", /49370/.test(await txt("#boardList")));
  await page.fill("#heard", "Move 49370 to today at 1 give it to Mike"); await page.click("#go"); await page.waitForTimeout(600);
  ok("dispatch: change card with proposed time + crew", await vis("#changeCard") && (await page.inputValue("#cTime")) === "13:00" && (await page.locator("#crew input:checked").count()) === 1);
  await page.click("#submit"); await page.waitForTimeout(500);
  ok("dispatch: applied", /updated/.test(await txt("#submitMsg")), await txt("#submitMsg"));
  const apply = JSON.parse(log.filter(l => l.key === "dispatch" && /"action":"apply"/.test(l.body)).pop().body);
  ok("dispatch: apply payload", apply.job_id === "job_49370" && apply.change.employee_ids.join() === "e2" && apply.change.time === "13:00");

  // ---- Estimate, as it runs for now (saving to HCP switched off): write it up → the takeoff and the price → correct it → breakdown and proposal ----
  const lastEst = action => JSON.parse(log.filter(l => l.key === "estimate" && new RegExp('"action":"' + action + '"').test(l.body) && !/"tool":"history"/.test(l.body)).pop().body);
  const sentEst = action => log.filter(l => l.key === "estimate" && new RegExp('"action":"' + action + '"').test(l.body) && !/"tool":"history"/.test(l.body)).length;
  const dictate = async () => { await page.fill("#heard", "John Doe 12 Main St swap the toilet for a Kohler Highline we supply it wax ring a stop and a disposal"); await page.click("#lookup"); await page.waitForTimeout(700); };
  await page.addInitScript(() => { try { Object.defineProperty(navigator, "clipboard", { value: { writeText: t => { window.__clip = t; return Promise.resolve(); } }, configurable: true }); } catch (e) {} });
  const clip = () => page.evaluate(() => window.__clip || "");
  const sum = () => txt("#options .margin");
  await page.goto(U("estimate.html")); await page.waitForTimeout(700);
  ok("estimate: opens with no customer lookup, no needs pricing list and no save button", !(await vis("#custMode")) && !(await vis("#needCard")) && !(await vis("#submit")) && /Nothing is sent to Housecall Pro/.test(await txt("#modeHint")) && /1948 parts from Weinstein orders 2026-01-02 to 2026-12-14/.test(await txt("#modeHint")), await txt("#modeHint"));
  await dictate();
  ok("estimate: the write-up comes back with the customer and address as plain fields", await vis("#confirmCard") && await vis("#custPlain") && !(await vis("#custNew")) && !(await vis("#matchCard")) && (await page.inputValue("#pName")) === "John Doe" && (await page.inputValue("#pAddr")) === "12 Main St, West Chester, PA" && !(await vis("#submit")) && !(await vis("#saveWrap")) && !(await vis("#estDetails")));
  ok("estimate: write-up block with the supply source in the title", (await page.locator("#options .opt").count()) === 1 && (await txt("#options .shows")) === "Shows as: Kohler Highline Toilet Installation (GR Supplied)" && /tested for leaks/.test(await page.inputValue("#options .odesc")) && (await page.inputValue("#options .olines")).split("\n").length === 4 && /Kohler/.test(await page.inputValue("#options .ocond")), await txt("#options .shows"));
  await page.click('#options .supply button[data-v="HO"]');
  ok("estimate: HO Supplied changes how the title shows", (await txt("#options .shows")) === "Shows as: Kohler Highline Toilet Installation (HO Supplied)");
  await page.click('#options .supply button[data-v="GR"]');
  ok("estimate: private notes are in their own box, not in the wording", (await page.inputValue("#pNote")) === "Flange looked rough." && !/Flange/.test(await page.inputValue("#options .odesc") + await page.inputValue("#options .olines")));
  ok("estimate: labor is built up by task, in tech hours", (await page.locator("#options .task").count()) === 3 && (await page.inputValue("#options .task >> nth=1 >> .tname")) === "Set the new toilet, stop and supply" && (await page.inputValue("#options .task >> nth=1 >> .thours")) === "1" && /2 tech hours × \$150\.00 = \$300\.00 · costs us \$200\.00/.test(await txt("#options .calc")) && (await page.inputValue("#options .lgood")) === "1.5" && (await page.inputValue("#options .lbad")) === "3", await txt("#options .calc"));
  ok("estimate: every material comes costed, and says where the cost is from", (await page.locator("#options .mat").count()) === 5 && /^✓ Weinstein · 36×\/yr$/.test(await txt("#options .mat >> nth=0 >> .state")) && /#100017, last 12\/01/.test(await txt("#options .mat >> nth=0 >> .said")) && (await page.inputValue("#options .mat >> nth=2 >> .mcost")) === "6.20" && /EVERFLOW 81512C-NL/.test(await txt("#options .mat >> nth=2")) && /^Rough market$/.test(await txt("#options .mat >> nth=3 >> .state")) && /Allowance/.test(await txt("#options .mat >> nth=4 >> .state")) && /^sells \$8\.25$/.test(await txt("#options .mat >> nth=2 >> .mtot")), await txt("#options .mat >> nth=2"));
  ok("estimate: the price is worked out: labor, materials with tax and markup, cost and margin", /Labor: 2 tech hr · cost \$200\.00 · sell \$300\.00/.test(await sum()) && /Materials: cost \$449\.20 \+ tax = \$478\.40 · sell \$598\.00 \(25% markup\)/.test(await sum()) && /Built up \$898\.00 · cost \$678\.40 · margin 24\.5%/.test(await sum()), await sum());
  ok("estimate: built up under the 30% floor is said, and the recommended lump sum clears it", /Built up is under the 30% floor\. \$969\.15 clears it \(cost ÷ 0\.70\)/.test(await sum()) && /RECOMMENDED \$975\.00 · margin 30\.4% \(rounded up to the next 25 or 75\)/.test(await sum()) && /margin good/.test(await page.getAttribute("#options .margin", "class")), await sum());
  ok("estimate: bracket and what is still rough are shown; the flat rate book's price sits next to it", /Bracket at \$975\.00: good 1\.5 hr → 35\.5% · as priced 2 hr → 30\.4% · bad 3 hr → 20\.2% \(flange repair\)/.test(await sum()) && /1 material is on a rough market number, not Weinstein or price book/.test(await sum()) && /Flat rate book: Toilet Installation \(GR Supplied\) \$625\.00/.test(await txt("#options .bookline")), await sum());
  // Dec 16 2026: a shorter page. The quantity and the cost sit beside the part, and the boxes that get pasted into HCP have a Copy button.
  {
    const box = async sel => page.locator("#options .mat >> nth=2 >> " + sel).boundingBox();
    const n = await box(".mname"), q = await box(".mqty"), c = await box(".mcost");
    ok("estimate: a material is one row: the part, then the quantity and the cost to its right", Math.abs(n.y - q.y) < 3 && Math.abs(n.y - c.y) < 3 && q.x > n.x + n.width - 1 && c.x > q.x + q.width - 1 && (await page.locator("#options .mathead").count()) === 1, { n, q, c });
    const h = (await page.locator("#options .mat >> nth=2").boundingBox()).height;
    ok("estimate: a matched material takes under 100 px of the page (it took about 300)", h < 100, h);
    await page.click("#options .labrow >> nth=0 >> .cpy"); await page.waitForTimeout(120);
    const d = await clip();
    await page.click("#options .labrow >> nth=1 >> .cpy"); await page.waitForTimeout(120);
    const l = await clip();
    await page.click("#pNoteCopy"); await page.waitForTimeout(120);
    ok("estimate: Copy buttons put the description, the line items and the private notes on the clipboard, each by itself", d === "Golden Rule will remove the existing toilet and install a new Kohler Highline toilet. All connections are tested for leaks." && l === "Remove and dispose of existing toilet\nInstall new wax ring and closet bolts\nSet new Kohler Highline toilet\nTest and cleanup" && (await clip()) === "Flange looked rough." && (await txt("#pNoteCopy")) === "Copied ✓", [d, l, await clip()]);
    ok("estimate: the labor says where its hours came from", /Built up task by task: 2 tech hours on site/.test(await txt("#options .pr .costkey")));
    ok("estimate: open items, swing items and code issues are folded into one line until wanted", !(await page.locator("#options details.more").getAttribute("open")) && /^Open items \(1\) · swing items \(\d\) · code issues \(0\)$/.test(await txt("#options details.more > summary")), await txt("#options details.more > summary"));
  }
  ok("estimate: open items and swing items are there for the office", /Is the flange cast iron or PVC\?/.test(await page.inputValue("#options .oopen")) && (await page.inputValue("#options .oswing")).split("\n").length === 2 && (await page.inputValue("#options .ocode")) === "");
  await page.click("#options .acts button >> nth=0"); await page.waitForTimeout(300);
  ok("estimate: Rewrite wording changes the wording only", /^Polished\. Golden Rule/.test(await page.inputValue("#options .odesc")) && (await page.locator("#options .mat").count()) === 5 && (await page.locator("#options .task").count()) === 3);
  // corrections: swap a part, type a real cost, change the hours
  await page.click('#options .mat >> nth=2 >> button.lnk');
  ok("estimate: Change part lists the similar parts with what we pay and how often we order them", (await page.locator("#options .mat >> nth=2 >> .pick").count()) === 2 && /\$10\.00 each · ordered 10× this year · last 11\/20/.test(await txt("#options .mat >> nth=2 >> .pick >> nth=1")));
  await page.click("#options .mat >> nth=2 >> .pick >> nth=1");
  ok("estimate: picking another part takes its cost and source", (await page.inputValue("#options .mat >> nth=2 >> .mcost")) === "10.00" && /✓ Weinstein · 10×\/yr/.test(await txt("#options .mat >> nth=2 >> .state")) && /#100009/.test(await txt("#options .mat >> nth=2 >> .said")) && !(await page.locator("#options .mat >> nth=2 >> .cands").isVisible()));
  await page.fill("#options .mat >> nth=3 >> .mcost", "150");
  ok("estimate: a cost typed in replaces the rough market number and says so", /✓ Cost typed in/.test(await txt("#options .mat >> nth=3 >> .state")) && !/rough market/.test(await sum()), await sum());
  await page.fill("#options .mat >> nth=3 >> .mcost", "");
  ok("estimate: a material with no cost is flagged, not guessed", /No cost yet/.test(await txt("#options .mat >> nth=3 >> .state")) && /1 material has no cost yet/.test(await sum()));
  await page.click('#options .mat >> nth=3 >> button.x');
  await page.fill("#options .task >> nth=1 >> .thours", "3");
  // labor 4 hr: 600 / 400. materials 200 + 3 + 10 + 10 = 223.00 → 237.50 with tax → 296.87 sell (237.495 and 296.86875 before rounding)
  ok("estimate: changing the hours re-works the price", /4 tech hours × \$150\.00 = \$600\.00/.test(await txt("#options .calc")) && /Built up \$896\.8\d · cost \$637\.\d\d/.test(await sum()) && /RECOMMENDED \$925\.00/.test(await sum()), await sum());
  await page.click('#options .pr .seg button:has-text("Flat price")'); await page.fill("#options .lflat", "610");
  ok("estimate: a flat price is the job price as typed; the build up gives its cost and margin and what clears the floor", /JOB PRICE \$610\.00 \(flat\) · margin -?\d+\.\d%/.test(await sum()) && /\(not added to the flat price\)/.test(await sum()) && /Built up it would be \$925\.00/.test(await sum()) && /is under the 30% floor\. \$925\.00 clears it/.test(await sum()) && /margin low/.test(await page.getAttribute("#options .margin", "class")) && /whole job price/.test(await txt("#options .flatkey")), await sum());
  await page.selectOption("#options .lsvc", "s1");
  ok("estimate: a flat rate book item fills the price", (await page.inputValue("#options .lflat")) === "625.00" && /JOB PRICE \$625\.00 \(flat, price book: Toilet Installation \(GR Supplied\)\)/.test(await sum()));
  await page.click('#options .pr .seg button:has-text("Built up")');
  await page.click('#options button:has-text("+ Add equipment or outside cost")'); await page.fill("#options .ename", "Jackhammer rental"); await page.selectOption("#options .ekind", "rental"); await page.fill("#options .ecost", "70");
  ok("estimate: a rental is billed at cost ÷ 0.70; our excavator at its day rate", /1 day: billed \$100\.00 \(cost ÷ 0\.70\)/.test(await txt("#options .eqs .mtot")) && /Equipment: cost \$70\.00 · sell \$100\.00/.test(await sum()), await txt("#options .eqs .mtot"));
  await page.selectOption("#options .ekind", "excavator");
  ok("estimate: the excavator is $1,000 a day", /1 day: billed \$1,000\.00 \(\$1,000\.00 a day; costs us \$700\.00 a day\)/.test(await txt("#options .eqs .mtot")) && !(await page.locator("#options .ecost").isVisible()), await txt("#options .eqs .mtot"));
  await page.click("#options .eqs button.x");
  await page.fill("#options .task >> nth=1 >> .thours", "1");
  // the two things it gives back
  await page.click("#copyBreak"); await page.waitForTimeout(200);
  let bd = await clip();
  ok("estimate: internal breakdown: header, scope as given, pricing table", /^# Internal estimate: Kohler Highline Toilet Installation \(GR Supplied\)\n/.test(bd) && /Customer: John Doe · Address: 12 Main St, West Chester, PA/.test(bd) && /Status: draft, waiting on approval/.test(bd) && /Pricing basis: labor \$150\.00\/hr per tech \(\$1,200\.00 per man day\), labor cost \$100\.00\/hr · materials at cost \+ 6\.5% tax \+ 25% markup · margin floor 30% \(cost ÷ 0\.70\) · permit fees not included/.test(bd) && /## Scope as given\n> John Doe 12 Main St swap the toilet/.test(bd) && /\| Labor \(2 tech hr\) \| \$200\.00 \| \$300\.00 \| 33\.3% \|/.test(bd) && /\| \*\*Recommended lump sum\*\* \| \$[\d.,]+ \| \*\*\$[\d.,]+\*\* \| \d+\.\d% \|/.test(bd), bd.slice(0, 900));
  ok("estimate: internal breakdown: labor by task, bracket, materials with their source, open items, swing items, permit", /### Labor build up \(1 tech, 1 visit\)\n- 0\.5 hr: Remove and haul away the existing toilet/.test(bd) && /### Bracket \(price held at \$[\d.,]+\)\n\| Scenario \| Tech hours \| Cost \| Margin \|/.test(bd) && /\| Bad \(flange repair\) \| 3 \|/.test(bd) && /\| 1 \| KOHLER 26077-0 [^|]+\| \$200\.00 \| \$200\.00 \| Weinstein #100017, ordered 36x this year \|/.test(bd) && /\| 1 \| Consumables and small fittings \| \$10\.00 \| \$10\.00 \| allowance \|/.test(bd) && /### Open items\n1\. Is the flange cast iron or PVC\?/.test(bd) && /### Swing items and exclusions\n- Priced on a sound flange\n- A seized stop is extra\n- Permit fees are never included in the price\./.test(bd) && /## Office notes\n- Flange looked rough\./.test(bd), bd.slice(900));
  ok("estimate: no proposal until the price is approved", !(await vis("#propWrap")) && /^Approve \$[\d,.]+ and write the proposal$/.test(await txt("#approve")), await txt("#approve"));
  await page.click("#approve"); await page.waitForTimeout(300);
  const prop = await page.inputValue("#proposal"), price = (await txt("#approve")).match(/\$[\d,.]+/)[0];
  ok("estimate: proposal: title in caps, address, scope with crew and visits, what's included, one total", await vis("#propWrap") && prop.indexOf("KOHLER HIGHLINE TOILET INSTALLATION (GR SUPPLIED)\n12 Main St, West Chester, PA\n\nScope of Work\nPolished. Golden Rule will remove the existing toilet") === 0 && /The work will be done by one technician in one visit\.\n\nIncluded\n• Remove and dispose of existing toilet\n• Install new wax ring and closet bolts\n• Set new Kohler Highline toilet\n• Test and cleanup\n\nTOTAL: \$\d/.test(prop) && prop.indexOf("TOTAL: " + price + "\n") !== -1, prop.slice(0, 500));
  ok("estimate: proposal: exclusions, payment terms and the sign off, word for word", /Exclusions & Assumptions\n• Work by others is not included\. Golden Rule does not do drywall, finish, electrical or trenchless work\.\n• Anything supplied by the owner remains the owner's responsibility[^\n]+\n• Concealed conditions found once the work is opened up will be quoted before any extra work is done\.\n/.test(prop) && /• Permit fees are not included\.\n\nPayment Terms\n50% deposit due at acceptance, balance due upon completion\.\n\nThank you for the opportunity\. Please reach out with any questions\.\n\nTJ\nGolden Rule Plumbing & Contracting, LLC\n610-701-3371 \| goldenruleph\.com\nPA License #PA028840$/.test(prop), prop.slice(-520));
  ok("estimate: proposal is a lump sum only: no hours, rates, costs, margin, supplier or internal notes", !/tech hour|\bhr\b|\$150|margin|Weinstein|cost \$|markup|Flange looked rough|open item|sound flange/i.test(prop) && (prop.match(/\$/g) || []).length === 1, prop);
  ok("estimate: approving is recorded on the breakdown", /Approved at \$/.test(await txt("#approveMsg")) && await (async () => { await page.click("#copyBreak"); await page.waitForTimeout(150); return /Status: price approved \(\$[\d,.]+\)/.test(await clip()); })());
  await page.click("#copyProp"); await page.waitForTimeout(150);
  ok("estimate: Copy proposal copies exactly what is shown", (await clip()) === prop);
  await page.fill("#options .task >> nth=0 >> .thours", "2"); await page.waitForTimeout(100);
  ok("estimate: a change after approval takes the proposal back until it is approved again", !(await vis("#propWrap")) && /Approve it again/.test(await txt("#approveMsg")));
  ok("estimate: nothing was saved to Housecall Pro", sentEst("create") === 0 && sentEst("photo") === 0 && sentEst("priceit") === 0 && sentEst("search") === 0);
  // a second option, then start over
  await page.click("#addOpt"); await page.fill("#options .opt >> nth=1 >> .oname", "Toilet Rebuild"); await page.fill("#options .opt >> nth=1 >> .odesc", "Rebuild the existing toilet. Tested for leaks."); await page.fill("#options .opt >> nth=1 >> .olines", "Replace fill valve and flapper\nTest and cleanup");
  await page.click("#approve"); await page.waitForTimeout(200);
  ok("estimate: an option with no price holds the approval and says which", /No price yet on: Toilet Rebuild \(GR Supplied\)/.test(await txt("#approveMsg")) && !(await vis("#propWrap")));
  await page.click('#options .opt >> nth=1 >> .pr .seg button:has-text("Flat price")'); await page.fill("#options .opt >> nth=1 >> .lflat", "325");
  await page.click("#approve"); await page.waitForTimeout(300);
  ok("estimate: two options: each gets its own section and total, exclusions once", /^PLUMBING PROPOSAL\n12 Main St/.test(await page.inputValue("#proposal")) && /OPTION 1: KOHLER HIGHLINE TOILET INSTALLATION \(GR SUPPLIED\)\nScope of Work:/.test(await page.inputValue("#proposal")) && /OPTION 2: TOILET REBUILD \(GR SUPPLIED\)\nScope of Work:\nRebuild the existing toilet\. Tested for leaks\.\n\nIncluded:\n• Replace fill valve and flapper\n• Test and cleanup\n\nTOTAL: \$325\.00/.test(await page.inputValue("#proposal")) && ((await page.inputValue("#proposal")).match(/Exclusions & Assumptions/g) || []).length === 1, await page.inputValue("#proposal"));
  // day rate work: a two tech crew for a full crew day with the excavator
  await page.fill("#options .opt >> nth=0 >> .task >> nth=0 >> .thours", "14.5"); await page.fill("#options .opt >> nth=0 >> .ltechs", "2");
  await page.click('#options .opt >> nth=0 >> button:has-text("+ Add equipment or outside cost")'); await page.selectOption("#options .opt >> nth=0 >> .ekind", "excavator");
  ok("estimate: man days show at $1,200 each", /16 tech hours × \$150\.00 = \$2,400\.00 · costs us \$1,600\.00 · 2 man days at \$1,200\.00/.test(await txt("#options .opt >> nth=0 >> .calc")), await txt("#options .opt >> nth=0 >> .calc"));
  await page.click("#approve"); await page.waitForTimeout(300);
  ok("estimate: day rate work adds wait time and the price of another crew day to the proposal", /The work will be done by a crew of two technicians in one visit\./.test(await page.inputValue("#proposal")) && /• Wait time or a return trip caused by others is billed at \$150 per hour per technician\.\n• Each additional crew day, if one is needed for work outside this scope, is \$3,400\.\n• Permit fees are not included\./.test(await page.inputValue("#proposal")), await page.inputValue("#proposal"));
  await page.click("#again"); await page.waitForTimeout(200);
  ok("estimate: Start another estimate clears the page", (await page.inputValue("#heard")) === "" && !(await vis("#confirmCard")) && (await page.inputValue("#proposal")) === "");
  // travel: its own labor line, 30 minutes per tech for each visit, and it follows the crew size and the visits
  await page.fill("#heard", "toilet swap with travel"); await page.click("#lookup"); await page.waitForTimeout(700);
  const hrsAt = n => page.inputValue("#options .task >> nth=" + n + " >> .thours");
  ok("estimate: travel comes as its own labor line on top of the time on site", (await page.locator("#options .task").count()) === 4 && /^Travel \(30 min per tech, per visit\)$/.test(await page.inputValue("#options .task >> nth=3 >> .tname")) && (await hrsAt(3)) === "0.5" && /2\.5 tech hours × \$150\.00 = \$375\.00/.test(await txt("#options .calc")), await txt("#options .calc"));
  await page.fill("#options .ltechs", "2");
  ok("estimate: a second tech doubles the travel, and the good and bad totals move with it", (await hrsAt(3)) === "1" && (await page.inputValue("#options .lgood")) === "2.5" && (await page.inputValue("#options .lbad")) === "4" && /3 tech hours/.test(await txt("#options .calc")), [await hrsAt(3), await page.inputValue("#options .lgood")]);
  await page.fill("#options .lvisits", "2");
  ok("estimate: a second visit doubles it again", (await hrsAt(3)) === "2" && (await page.inputValue("#options .lbad")) === "5");
  await page.click("#copyBreak"); await page.waitForTimeout(150);
  ok("estimate: the travel line is on the internal breakdown with the other tasks", /- 2 hr: Travel \(30 min per tech, per visit\)\n- Total 4 tech hours/.test(await clip()), (await clip()).slice(0, 1600));
  await page.fill("#options .task >> nth=3 >> .thours", "0.75"); await page.fill("#options .ltechs", "3");
  ok("estimate: travel hours someone typed are left alone", (await hrsAt(3)) === "0.75");
  await page.click("#again");
  // photos with saving off: read for the write-up, shown on the breakdown, attached nowhere
  const PIC = { mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64") };
  await page.goto(U("estimate.html")); await page.waitForTimeout(600);
  ok("estimate photos: section shown before the write-up, and it doesn't promise HCP", await vis("#phSection") && /label, a data plate/.test(await txt("#phHint")) && !/HCP/.test(await txt("#phHint")));
  await page.setInputFiles("#phFile", [Object.assign({ name: "label.png" }, PIC), Object.assign({ name: "setup.png" }, PIC)]); await page.waitForTimeout(500);
  ok("estimate photos: two thumbnails, and it says what happens to them", (await page.locator("#phList .ph").count()) === 2 && /2 photos\. They are read for brand, model and size/.test(await txt("#phHint")) && !/HCP/.test(await txt("#phHint")));
  await dictate();
  let pp = lastEst("parse");
  ok("estimate photos: small copies go with the write-up request", (pp.photos || []).length === 2 && pp.photos.every(x => x.mime === "image/jpeg" && x.data.length > 100));
  await page.click("#copyBreak"); await page.waitForTimeout(150);
  ok("estimate photos: what they show, including what wasn't mentioned, is on the breakdown and in the private notes", /From the photos: Kohler K-3658/.test(await page.inputValue("#pNote")) && !(await vis("#pbMsg")) && /What the photos show:\n- Kohler K-3658 tank label\n- Galvanized stub at the stop, not mentioned/.test(await clip()), await clip());

  // ---- Estimate with saving to HCP switched back on: customer lookup, save with and without prices, price one from the list ----
  state.hcpSave = true;
  await page.goto(U("estimate.html")); await page.waitForTimeout(900);
  ok("estimate (saving on): estimator defaults to me, and the lookup choices are back", (await page.inputValue("#jEmp")) === "e1" && await vis("#custMode"));
  ok("estimate: Needs pricing list shows the write-up that's waiting", await vis("#needCard") && /Needs pricing \(2\)/.test(await txt("#needTitle")) && /DoeJohn · Estimate #2301/.test(await txt("#needList")) && /labor, 1 material/.test(await txt("#needList")), await txt("#needList"));
  ok("estimate: an estimate made in HCP with no price is on the list too, each with a Disregard button", /Roberta Reilly · Estimate #2380/.test(await txt("#needList")) && /Option #1 \(no price\)/.test(await txt("#needList")) && /made in HCP/.test(await txt("#needList")) && (await page.locator("#needList .skip").count()) === 2);
  await page.click('#needList .needrow:has-text("Roberta Reilly") .need'); await page.waitForTimeout(200);
  ok("estimate: tapping one made in HCP sets up a write-up on that estimate number", (await page.getAttribute('#custMode button[data-mode="estimate"]', "aria-pressed")) === "true" && (await page.inputValue("#estNum")) === "2380" && /Estimate #2380 for Roberta Reilly has no price yet/.test(await txt("#talkMsg")));
  await page.click('#needList .needrow:has-text("Roberta Reilly") .skip'); await page.waitForTimeout(400);
  ok("estimate: Disregard takes it off the list and tells the server which one", /Needs pricing \(1\)/.test(await txt("#needTitle")) && !/Roberta Reilly/.test(await txt("#needList")) && log.some(l => l.key === "estimate" && /"action":"dismiss"/.test(l.body) && /"estimate_id":"csr_h1"/.test(l.body)), await txt("#needList"));
  await page.fill("#estNum", ""); await page.click('#custMode button[data-mode="auto"]');
  await dictate();
  ok("estimate: new-customer card (no match)", await vis("#confirmCard") && (await page.inputValue("#nFirst")) === "John" && !(await vis("#custPlain")) && await vis("#submit"));
  ok("estimate: starts as a write-up with no prices", (await page.getAttribute('#saveMode button[data-priced="0"]', "aria-pressed")) === "true" && (await txt("#submit")) === "Save write-up to HCP");
  await page.fill("#naZip", "19380");
  await page.click("#submit"); await page.waitForTimeout(500);
  let cr = lastEst("create");
  ok("estimate: write-up saved with no prices; the takeoff goes with it", cr.estimate.priced === false && cr.estimate.options[0].title === "Kohler Highline Toilet Installation" && cr.estimate.options[0].supply === "GR" && cr.estimate.options[0].lines.length === 4 && cr.estimate.private_notes === "Flange looked rough." && cr.estimate.options[0].labor.tasks.length === 3 && cr.estimate.options[0].materials.map(m => m.pn).join() === "100017,100006,100008,," && cr.estimate.options[0].open_items.length === 1 && /write-up saved, no prices/.test(await txt("#submitMsg")) && /office was emailed/.test(await txt("#submitMsg")), await txt("#submitMsg"));
  await page.click("#again"); await dictate();
  await page.fill("#options .task >> nth=1 >> .thours", "1.5");
  ok("estimate: touching the estimate switches to saving with prices", (await txt("#submit")) === "Save estimate with prices");
  await page.fill("#options .mat >> nth=3 >> .mcost", "");
  await page.fill("#naZip", "19380");
  await page.click("#submit"); await page.waitForTimeout(500);
  cr = lastEst("create");
  ok("estimate: saved with prices; a part with no cost is said before it goes and sent as it is", cr.estimate.priced === true && cr.estimate.options[0].labor.mode === "hours" && cr.estimate.options[0].labor.tasks[1].hours === 1.5 && cr.estimate.options[0].materials[3].src === "" && cr.estimate.options[0].materials[0].src === "ws" && /Estimate 2302 drafted/.test(await txt("#submitMsg")), await txt("#submitMsg"));
  // photos: read for the write-up, then attached to the estimate
  await page.goto(U("estimate.html")); await page.waitForTimeout(600);
  await page.setInputFiles("#phFile", [Object.assign({ name: "label.png" }, PIC), Object.assign({ name: "setup.png" }, PIC)]); await page.waitForTimeout(500);
  ok("estimate photos (saving on): it says they go on the estimate", /All of them go on the estimate in HCP when you save/.test(await txt("#phHint")));
  await dictate();
  await page.fill("#naZip", "19380"); await page.click("#submit"); await page.waitForTimeout(1300);
  const sentPh = log.filter(l => l.key === "estimate" && /"action":"photo"/.test(l.body)).map(l => JSON.parse(l.body));
  ok("estimate photos: attached to the estimate after it's saved", /2 photos added to Estimate #2302 in HCP/.test(await txt("#phMsg")) && sentPh.length === 2 && sentPh.every(x => x.estimate_id === "est_9" && x.option_id === "o9" && x.number === "2302" && x.data.length > 100) && (await page.locator("#phList .ph").count()) === 0, await txt("#phMsg"));
  await page.click("#again");
  await page.setInputFiles("#phFile", [Object.assign({ name: "label.png" }, PIC)]); await page.waitForTimeout(400);
  await page.fill("#heard", "John Doe 12 Main St toilet swap unreadable label"); await page.click("#lookup"); await page.waitForTimeout(700);
  ok("estimate photos: says so when a photo couldn't be read, and still writes it up", /couldn’t be read this time/.test(await txt("#pbMsg")) && (await page.locator("#options .opt").count()) === 1);

  // an estimate number instead of a customer lookup
  await page.goto(U("estimate.html")); await page.waitForTimeout(600);
  await page.click('#custMode button[data-mode="estimate"]');
  ok("estimate #: its own mode, with a number box", await vis("#estNum") && /No customer lookup/.test(await txt("#modeHint")));
  await page.fill("#heard", "replace the hose bib out back we supply it"); await page.click("#lookup"); await page.waitForTimeout(400);
  ok("estimate #: the number is asked for before anything is sent", /Type the estimate number first/.test(await txt("#talkMsg")) && !(await vis("#confirmCard")));
  await page.fill("#estNum", "#2301"); await page.click("#lookup"); await page.waitForTimeout(700);
  ok("estimate #: its customer is filled in with no lookup, and the write-up goes onto that estimate", lastEst("parse").mode === "estimate" && lastEst("parse").estimate_number === "2301" && await vis("#confirmCard") && (await txt("#cName")) === "RoeJane" && (await txt("#submit")) === "Add write-up to Estimate #2301" && /added to Estimate #2301 as a new option/.test(await txt("#targetMsg")) && await page.isChecked('#targetChoices input[value="est_7"]') && (await page.locator("#targetChoices input").count()) === 3, [await txt("#submit"), await txt("#targetMsg")].join(" | "));
  ok("estimate #: says when that estimate is also waiting on a price", /Estimate #2301 is also waiting on a price/.test(await txt("#dupeMsg")));
  await page.click("#submit"); await page.waitForTimeout(500);
  cr = lastEst("create");
  ok("estimate #: saved onto the estimate that was found", cr.estimate_id === "est_7" && cr.customer_id === "c9" && !cr.address && !cr.customer);
  await page.click("#again"); await page.click('#custMode button[data-mode="estimate"]');
  await page.fill("#heard", "replace the hose bib"); await page.fill("#estNum", "9999"); await page.click("#lookup"); await page.waitForTimeout(700);
  ok("estimate #: a number that isn't in HCP says so and offers the search", /No estimate #9999 found/.test(await txt("#talkMsg")) && await vis("#matchCard") && !(await vis("#confirmCard")));
  await page.fill("#searchBox", "est 2301"); await page.click("#searchGo"); await page.waitForTimeout(500);
  ok("estimate #: the search box takes an estimate number too", /Estimate #2301/.test(await txt("#matchTitle")) && /RoeJane · 40 Lake Rd/.test(await txt("#matchList .match")));
  await page.click("#matchList .match"); await page.waitForTimeout(500);
  ok("estimate #: picking it from the search sets the customer and the estimate", (await txt("#cName")) === "RoeJane" && (await txt("#submit")) === "Add write-up to Estimate #2301");
  await page.fill("#searchBox", "12 Main"); await page.click("#changeCust"); await page.click("#searchGo"); await page.waitForTimeout(500);
  ok("estimate #: a name or address still searches customers", lastEst("search").q === "12 Main");

  await page.goto(U("estimate.html")); await page.waitForTimeout(600);
  await page.click("#needList .need"); await page.waitForTimeout(500);
  ok("estimate: a waiting write-up opens for pricing with what was said on site", await vis("#priceCard") && /Price Estimate #2301/.test(await txt("#priceTitle")) && /written up by Mike Smith/.test(await txt("#priceWho")) && /Check the shutoff inside/.test(await txt("#priceMsg")) && (await page.inputValue("#priceOpts .thours")) === "1.5" && /In HCP now: Hose Bib Replacement \(GR Supplied\) \$0\.00/.test(await txt("#priceOpts .shows")), await txt("#priceWho"));
  await page.click("#priceOpts details summary");
  ok("estimate: the wording is shown, not editable, when pricing later", /Replace the frost free hose bib/.test(await txt("#priceOpts .wording")) && (await page.locator("#priceOpts .odesc, #priceOpts .olines, #priceOpts .oname").count()) === 0);
  await page.click('#priceOpts .mat button.lnk'); await page.click("#priceOpts .mat .pick >> nth=0");
  await page.click("#priceSave"); await page.waitForTimeout(500);
  const pr = lastEst("priceit");
  ok("estimate: prices saved to the same estimate", pr.estimate_id === "est_7" && pr.options[0].id === "o7" && pr.options[0].labor.tasks[0].hours === 1.5 && pr.options[0].materials[0].pn === "100008" && pr.options[0].materials[0].src === "ws" && /Prices saved on Estimate #2301/.test(await txt("#priceSaveMsg")), await txt("#priceSaveMsg"));
  await page.click("#priceClose");
  ok("estimate: priced write-up leaves the Needs pricing list", !(await vis("#needCard")) && !(await vis("#priceCard")));

  // ---- Customer History: search → pick → jobs, what was done, details on tap, estimates, saved for no signal ----
  await page.goto(U("history.html")); await page.waitForTimeout(600);
  const hInit = JSON.parse(log.filter(l => l.key === "estimate" && /"action":"init"/.test(l.body)).pop().body);
  ok("history: signs in through the Estimate script as its own tool", hInit.tool === "history" && (await page.evaluate(() => !!localStorage.getItem("grInit:history"))));
  await page.fill("#q", "nobody here"); await page.click("#go"); await page.waitForTimeout(400);
  ok("history: no match says so", /Nobody found/.test(await txt("#findMsg")) && !(await vis("#cust")));
  await page.fill("#q", "Doe"); await page.click("#go"); await page.waitForTimeout(400);
  ok("history: several matches → pick list", (await page.locator("#matchList .match").count()) === 2 && !(await vis("#cust")));
  await page.click("#matchList .match >> nth=0"); await page.waitForTimeout(500);
  ok("history: customer card with phone, address, notes", await vis("#cust") && !(await vis("#find")) && /DoeJohn/.test(await txt("#custCard .cname")) && (await page.locator('#custCard a[href="tel:6105551212"]').count()) === 1 && /Dog in the yard/.test(await txt("#custCard .cnote")) && (await page.locator("#custCard a.crow[href*='maps']").count()) === 2);
  ok("history: at-a-glance numbers", /33/.test(await txt("#stats .stat >> nth=0")) && /7,900\.00/.test(await txt("#stats")) && /350\.00/.test(await txt("#stats .stat.owe")) && /Next visit/.test(await txt("#warnMsg")));
  ok("history: jobs newest first, 25 at a time", /Jobs \(35\)/.test(await txt("#jobsTitle")) && (await page.locator("#jobList .jb").count()) === 25 && /Annual water heater flush/.test(await txt("#jobList .jb >> nth=0")) && /10 older/.test(await txt("#moreJobs")));
  ok("history: what was done shows on recent jobs without a tap", /frost-free hose bib/.test(await txt("#job-job_49370 .jw")) && /350\.00 owed/.test(await txt("#job-job_49370")));
  await page.click("#job-job_49370 .jh"); await page.waitForTimeout(400);
  ok("history: tap a job → line items, notes, photos, HCP link", /Hose Bib Replacement/.test(await txt("#job-job_49370 .jd")) && (await page.locator("#job-job_49370 .jph a").count()) === 2 && (await page.locator('#job-job_49370 .jd a.hcp[href$="job_49370"]').count()) === 1);
  await page.click("#addrChips .chip >> nth=2"); await page.waitForTimeout(200);
  ok("history: address chips narrow the list", /Jobs \(1 of 35\)/.test(await txt("#jobsTitle")) && /Sump pump install/.test(await txt("#jobList")));
  await page.click("#job-job_46500 .jh"); await page.waitForTimeout(400);
  ok("history: an older job loads its details on tap", /Zoeller/.test(await txt("#job-job_46500 .jd")) && /Installed a new 1\/2 HP sump pump/.test(await txt("#job-job_46500 .jd")));
  await page.click("#addrChips .chip >> nth=0"); await page.fill("#filter", "water heater"); await page.waitForTimeout(400);
  ok("history: filter box finds jobs by what they were", /Jobs \(2 of 35\)/.test(await txt("#jobsTitle")));
  await page.fill("#filter", ""); await page.waitForTimeout(300);
  await page.click("#moreJobs"); await page.waitForTimeout(200);
  ok("history: show more", (await page.locator("#jobList .jb").count()) === 35 && !(await vis("#moreJobs")));
  await page.click("#estList .opt button >> nth=0"); await page.waitForTimeout(400);
  ok("history: estimate with options; tap an option for its lines", /Estimates \(1\)/.test(await txt("#estTitle")) && /2,100\.00/.test(await txt("#estList .opt >> nth=0")) && /50 gal water heater/.test(await txt("#estList .opt .lines")));
  const hWrites = log.filter(l => l.key === "estimate" && /"tool":"history"/.test(l.body)).map(l => JSON.parse(l.body).action);
  ok("history: only read calls were made", hWrites.every(a => ["init", "search", "customer", "job", "option"].indexOf(a) !== -1), hWrites.join(","));
  await page.goBack(); await page.waitForTimeout(300);
  ok("history: phone back button returns to the search, lookup listed", await vis("#find") && !(await vis("#cust")) && /history\.html/.test(page.url()) && /DoeJohn/.test(await txt("#recentList")));
  state.online = false;
  await page.click("#recentList .match >> nth=0"); await page.waitForTimeout(500);
  ok("history: no signal → the saved copy still opens", await vis("#cust") && /No signal/.test(await txt("#custMsg")) && /Replace hose bib/.test(await txt("#jobList")));
  state.online = true;
  await page.goto(U("history.html?q=6105551212")); await page.waitForTimeout(900);
  ok("history: a single match opens straight away (also from ?q=)", await vis("#cust") && /DoeJohn/.test(await txt("#custCard .cname")));

  await page.goto(U("history.html?q=Doe&pick=DoeJane")); await page.waitForTimeout(900);
  ok("history: from a Board job with a shared phone, the job's own customer is asked for", JSON.parse(log.filter(l => /"action":"customer"/.test(l.body)).pop().body).customer_id === "c2");
  await page.goto(U("history.html?q=Doe&pick=SomeoneElse")); await page.waitForTimeout(900);
  ok("history: no clear pick → the list, nothing opened", (await page.locator("#matchList .match").count()) === 2 && !(await vis("#cust")));

  // ---- Order (WIP): parse shows review, Place stays disabled ----
  await page.goto(U("order.html")); await page.waitForTimeout(600);
  await page.fill("#heard", "Job 49370 pickup two 3/4 PEX elbows"); await page.click("#build"); await page.waitForTimeout(600);
  ok("order: review card with job + item", await vis("#reviewCard") && /49370/.test(await txt("#jobBox")) && (await page.locator("#items .item").count()) === 1);
  ok("order: place button still disabled (work in progress)", await page.locator("#submit").isDisabled());

  // ---- Job Inputs: CSV → preview → apply ----
  await page.goto(U("job-inputs.html")); await page.waitForTimeout(600);
  ok("job-inputs: pending note from init", /2 lines from earlier uploads/.test(await txt("#pendingNote")));
  const csv = '"Order Number","Ship Date","Customer PO#","Product #","Description","Comment","Quantity","Price","Ext Price","Qty UOM"\n"S100","10/28/2026","PO # 49370","PEX34ELL","3/4 PEX ELBOW","","2","0.99","1.98","EA"\n';
  await page.setInputFiles("#file", { name: "orders.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.waitForTimeout(800);
  ok("job-inputs: plan rendered", await vis("#planCard") && /1 line to add/.test(await txt("#chips")), await txt("#chips"));
  await page.click("#applyBtn"); await page.waitForTimeout(500);
  ok("job-inputs: applied", /Posted 1 line/.test(await txt("#applyMsg")), await txt("#applyMsg"));

  // ---- Job Clock: today's jobs, press Start online → sent ----
  await page.goto(U("clock.html")); await page.waitForTimeout(600);
  ok("clock: today's job listed", /49370/.test(await txt("#today")));
  await page.click("#today .job"); await page.waitForTimeout(200);
  await page.click('.big [data-ev="start"]'); await page.waitForTimeout(1500);
  ok("clock: press sent", /sent to the office/.test(await txt("#msg")) && (await page.evaluate(() => JSON.parse(localStorage.getItem("grClockOutbox") || "[]").length)) === 0, await txt("#msg"));

  // ---- Board: grid renders, sheet opens with field tools ----
  await page.goto(U("board.html")); await page.waitForTimeout(900);
  ok("board: columns + job block", (await page.locator("#grid .head").count()) >= 2 && (await page.locator("#grid .blk.job").count()) === 1);
  await page.click("#grid .blk.job"); await page.waitForTimeout(300);
  ok("board: job sheet with field tools", await vis("#sheet") && (await page.locator("#sheet .fb").count()) === 3);
  ok("board: job sheet links to the customer's history", (await page.locator('#sheet .acts a[href="history.html?q=6105551212&pick=CustomerTest"]').count()) === 1 && /Customer history/.test(await txt("#sheet .acts")));
  await page.fill('#sheet textarea[aria-label="Private note"]', "Gate code 1234"); await page.locator("#sheet .frow .btn", { hasText: "Save private note" }).click(); await page.waitForTimeout(1200);
  const noteCall = log.filter(l => l.key === "clock" && /"action":"note"/.test(l.body)).pop();
  ok("board: private note sent through the clock script", !!noteCall && /Gate code 1234/.test(noteCall.body));
  ok("board: photos already on the job show in the sheet", (await page.locator("#sheet .jph a").count()) === 2 && (await page.locator("#sheet .jph a img").count()) === 1 && (await page.locator("#sheet .jph a.file").count()) === 1);

  // ---- OFFLINE: drafts survive, outboxes queue, home shows the badge, then flush when signal returns ----
  state.online = false;
  await page.goto(U("new-job.html")); await page.waitForTimeout(800);
  await page.fill("#heard", "Jane Roe 5 Oak Lane water heater not heating");
  await page.waitForTimeout(500);
  await page.goto(U("new-job.html")); await page.waitForTimeout(800);
  ok("offline new-job: dictation restored after reload", (await page.inputValue("#heard")) === "Jane Roe 5 Oak Lane water heater not heating" && /Picked up/.test(await txt("#talkMsg")));
  ok("offline new-job: lists still filled from the saved init", (await page.locator("#jEmp option").count()) === 4 && (await page.locator("#jType option").count()) === 2);
  await page.click("#lookup"); await page.waitForTimeout(600);
  ok("offline new-job: look up says no signal, text kept", /Couldn't reach|No signal/.test(await txt("#talkMsg")) && (await page.inputValue("#heard")).length > 10);

  await page.goto(U("index.html")); await page.waitForTimeout(600);
  await page.fill("#job", "49370"); await page.fill("#notes", "Replaced the hose bib and tested."); await page.click("#send"); await page.waitForTimeout(1200);
  ok("offline notes: saved to outbox", /No signal — saved/.test(await txt("#msg")) && await vis("#outboxCard") && (await page.locator("#outboxList .ob").count()) === 1);

  await page.goto(U("clock.html")); await page.waitForTimeout(800);
  ok("offline clock: today's jobs from the saved init", /49370/.test(await txt("#today")) && /No signal/.test(await txt("#jobMsg")));
  await page.click("#today .job"); await page.click('.big [data-ev="finish"]'); await page.waitForTimeout(1500);
  ok("offline clock: press queued", (await page.evaluate(() => JSON.parse(localStorage.getItem("grClockOutbox") || "[]").length)) === 1 && /saved with the right time/.test(await txt("#msg")), await txt("#msg"));

  await page.goto(U("home.html")); await page.waitForTimeout(800);
  ok("offline home: opens with badges", await vis("#app") && /1 waiting to send/.test(await txt("#tiles")));

  state.online = true;
  await page.goto(U("index.html")); await page.waitForTimeout(2500);
  ok("online again: queued note sent", /Saved notes sent/.test(await txt("#msg")) && !(await vis("#outboxCard")), await txt("#msg"));
  await page.goto(U("clock.html")); await page.waitForTimeout(2500);
  ok("online again: queued press sent", (await page.evaluate(() => JSON.parse(localStorage.getItem("grClockOutbox") || "[]").length)) === 0 && /sent to the office/.test(await txt("#msg")), await txt("#msg"));
  ok("online again: no-signal strip gone", !(await vis("#grNet")));

  // ---- Fast open: a repeat visit shows the app from the saved lists while the server check runs behind it ----
  state.delay = 2000;
  await page.goto(U("new-job.html")); await page.waitForTimeout(500);
  ok("fast open new-job: app + saved lists before the server answers", await vis("#app") && !(await vis("#codeCard")) && (await page.locator("#jEmp option").count()) === 4 && (await page.locator("#jType option").count()) === 2);
  await page.evaluate(() => { const k = "grInit:newJob", s = JSON.parse(localStorage.getItem(k)); s.r.employees = s.r.employees.slice(0, 2); localStorage.setItem(k, JSON.stringify(s)); });
  await page.goto(U("new-job.html")); await page.waitForTimeout(500);
  const early = await page.locator("#jEmp option").count();
  const picked = await page.evaluate(day => { const e = document.getElementById("jEmp"); e.selectedIndex = 2; document.getElementById("jDate").value = day; return e.value; }, mock.TODAY);   // (the confirm card is still hidden)
  await page.waitForTimeout(2300);
  ok("fast open new-job: server's lists replace the saved ones, picks kept", early === 3 && (await page.locator("#jEmp option").count()) === 4 && (await page.inputValue("#jEmp")) === picked && picked !== "" && (await page.inputValue("#jDate")) === mock.TODAY, early + " → " + (await page.locator("#jEmp option").count()));
  let mark = log.length;
  await page.goto(U("dispatch.html")); await page.waitForTimeout(600);
  ok("fast open dispatch: board asked for without waiting on init", log.slice(mark).some(l => /"action":"board"/.test(l.body)) && await vis("#app"));
  await page.waitForTimeout(2200);
  ok("fast open dispatch: board loaded once", log.slice(mark).filter(l => /"action":"board"/.test(l.body)).length === 1 && (await page.locator("#boardList .job, #boardList button, #boardList div").count()) > 0);
  for (const pg of ["home.html", "estimate.html", "order.html", "clock.html", "job-inputs.html"]) {
    await page.goto(U(pg)); await page.waitForTimeout(400);
    ok("fast open " + pg + ": app before the server answers", await vis("#app") && !(await vis("#codeCard")));
  }
  await page.goto(U("clock.html")); await page.waitForTimeout(400);
  ok("fast open clock: today's saved jobs shown at once", /49370/.test(await txt("#today")));
  // a code the office has revoked: the app shows from the saved lists, then the server's answer puts the code card back
  await page.evaluate(() => { localStorage.setItem("grTechCode", "11111111"); const k = "grInit:estimate", s = JSON.parse(localStorage.getItem(k)); s.c = "11111111"; localStorage.setItem(k, JSON.stringify(s)); });
  await page.goto(U("estimate.html")); await page.waitForTimeout(400);
  const shownEarly = await vis("#app");
  await page.waitForTimeout(2300);
  ok("fast open: a revoked code still ends on the code card", shownEarly && await vis("#codeCard") && !(await vis("#app")) && (await page.evaluate(() => localStorage.getItem("grTechCode"))) === null && (await page.evaluate(() => localStorage.getItem("grInit:estimate"))) === null, [shownEarly, await vis("#codeCard"), await vis("#app"), await page.evaluate(() => localStorage.getItem("grTechCode"))].join(" "));
  // a different code than the one the lists were saved under: no fast open, normal check
  await page.evaluate(code => localStorage.setItem("grTechCode", code), mock.GOOD);
  await page.evaluate(() => { const k = "grInit:order", s = JSON.parse(localStorage.getItem(k)); s.c = "22222222"; localStorage.setItem(k, JSON.stringify(s)); });
  await page.goto(U("order.html")); await page.waitForTimeout(400);
  const waited = !(await vis("#app"));
  await page.waitForTimeout(2300);
  ok("fast open: lists saved under another code aren't used", waited && await vis("#app"));
  state.delay = 0;

  // ---- Change code ----
  await page.goto(U("dispatch.html")); await page.waitForTimeout(600);
  await page.click("#forget"); await page.waitForTimeout(200);
  ok("forget: back to the code card everywhere", await vis("#codeCard") && (await page.evaluate(() => localStorage.getItem("grTechCode"))) === null);

  if (errs.length) results.push("PAGE ERRORS: " + errs.join(" | "));
  console.log(results.join("\n"));
  console.log(results.filter(r => r.startsWith("FAIL")).length + " failures / " + results.length);
  await browser.close(); srv.kill();
})();
