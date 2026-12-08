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

  // ---- Estimate: write it up → confirm materials → save with no prices, save with prices, price one from the list ----
  const lastEst = action => JSON.parse(log.filter(l => l.key === "estimate" && new RegExp('"action":"' + action + '"').test(l.body) && !/"tool":"history"/.test(l.body)).pop().body);
  const dictate = async () => { await page.fill("#heard", "John Doe 12 Main St swap the toilet for a Kohler Highline we supply it wax ring a stop and a disposal two hours"); await page.click("#lookup"); await page.waitForTimeout(700); };
  await page.goto(U("estimate.html")); await page.waitForTimeout(700);
  ok("estimate: estimator defaults to me", (await page.inputValue("#jEmp")) === "e1");
  ok("estimate: Needs pricing list shows the write-up that's waiting", await vis("#needCard") && /Needs pricing \(2\)/.test(await txt("#needTitle")) && /DoeJohn · Estimate #2301/.test(await txt("#needList")) && /labor, 1 material/.test(await txt("#needList")), await txt("#needList"));
  ok("estimate: an estimate made in HCP with no price is on the list too, each with a Disregard button", /Roberta Reilly · Estimate #2380/.test(await txt("#needList")) && /Option #1 \(no price\)/.test(await txt("#needList")) && /made in HCP/.test(await txt("#needList")) && (await page.locator("#needList .skip").count()) === 2);
  await page.click('#needList .needrow:has-text("Roberta Reilly") .need'); await page.waitForTimeout(200);
  ok("estimate: tapping one made in HCP sets up a write-up on that estimate number", (await page.getAttribute('#custMode button[data-mode="estimate"]', "aria-pressed")) === "true" && (await page.inputValue("#estNum")) === "2380" && /Estimate #2380 for Roberta Reilly has no price yet/.test(await txt("#talkMsg")));
  await page.click('#needList .needrow:has-text("Roberta Reilly") .skip'); await page.waitForTimeout(400);
  ok("estimate: Disregard takes it off the list and tells the server which one", /Needs pricing \(1\)/.test(await txt("#needTitle")) && !/Roberta Reilly/.test(await txt("#needList")) && log.some(l => l.key === "estimate" && /"action":"dismiss"/.test(l.body) && /"estimate_id":"csr_h1"/.test(l.body)), await txt("#needList"));
  await page.fill("#estNum", ""); await page.click('#custMode button[data-mode="auto"]');
  ok("estimate: the material price book is read behind the page", log.some(l => l.key === "estimate" && /"action":"warm"/.test(l.body)));
  await dictate();
  ok("estimate: new-customer card (no match)", await vis("#confirmCard") && (await page.inputValue("#nFirst")) === "John");
  ok("estimate: write-up block with the supply source in the title", (await page.locator("#options .opt").count()) === 1 && (await txt("#options .shows")) === "Shows as: Kohler Highline Toilet Installation (GR Supplied)" && /tested for leaks/.test(await page.inputValue("#options .odesc")) && (await page.inputValue("#options .olines")).split("\n").length === 4 && /Kohler/.test(await page.inputValue("#options .ocond")), await txt("#options .shows"));
  await page.click('#options .supply button[data-v="HO"]');
  ok("estimate: HO Supplied changes how the title shows", (await txt("#options .shows")) === "Shows as: Kohler Highline Toilet Installation (HO Supplied)");
  await page.click('#options .supply button[data-v="GR"]');
  ok("estimate: private notes are in their own box, not in the wording", (await page.inputValue("#pNote")) === "Flange looked rough." && !/Flange/.test(await page.inputValue("#options .odesc") + await page.inputValue("#options .olines")));
  ok("estimate: named materials come with price book matches, none picked for the tech", (await page.locator("#options .mat").count()) === 3 && (await page.locator("#options .mat input:checked").count()) === 0 && (await page.locator("#options .mat .state.todo").count()) === 3 && /Wax Ring w\/ Horn\s*Our cost \$3\.10 · Marked up \$9\.00/.test(await txt("#options .mat >> nth=0")) && /Nothing like it found/.test(await txt("#options .mat >> nth=2")), await txt("#options .mat >> nth=0"));
  ok("estimate: starts as a write-up with no prices", (await page.getAttribute('#saveMode button[data-priced="0"]', "aria-pressed")) === "true" && (await txt("#submit")) === "Save write-up to HCP" && /2 tech hours × \$150\.00 = \$300\.00/.test(await txt("#options .calc")));
  await page.click("#options .acts button >> nth=0"); await page.waitForTimeout(300);
  ok("estimate: Rewrite wording changes the wording only", /^Polished\. Golden Rule/.test(await page.inputValue("#options .odesc")) && (await page.locator("#options .mat").count()) === 3 && (await page.inputValue("#options .lhours")) === "2");
  await page.fill("#naZip", "19380");
  await page.click("#submit"); await page.waitForTimeout(500);
  let cr = lastEst("create");
  ok("estimate: write-up saved with no prices", cr.estimate.priced === false && cr.estimate.options[0].title === "Kohler Highline Toilet Installation" && cr.estimate.options[0].supply === "GR" && cr.estimate.options[0].lines.length === 4 && cr.estimate.private_notes === "Flange looked rough." && cr.estimate.options[0].materials.every(m => m.uuid === "") && /write-up saved, no prices/.test(await txt("#submitMsg")) && /office was emailed/.test(await txt("#submitMsg")), await txt("#submitMsg"));
  await page.click("#again"); await dictate();
  await page.check('#options .mat >> nth=0 >> input[value="m6"]');
  ok("estimate: confirming a material switches to saving with prices", (await txt("#submit")) === "Save estimate with prices" && /Confirmed from the price book/.test(await txt("#options .mat >> nth=0 >> .state")));
  await page.check('#options .mat >> nth=1 >> input[value="m3"]');
  await page.check('#options .mat >> nth=2 >> input[value="none"]');
  ok("estimate: a part that isn't in the book is flagged, with an optional typed price", /Not in the price book: the office prices it/.test(await txt("#options .mat >> nth=2 >> .state")) && await page.locator("#options .mat >> nth=2 >> .mtyped").isVisible());
  ok("estimate: materials show our cost against the marked up price, per line and in total", /Qty 1: our cost \$[\d.]+ · marked up \$[\d.]+/.test(await txt("#options .mats")) && /Materials: our cost \$[\d.]+ · marked up \$27\.50/.test(await txt("#options .margin")), [await txt("#options .mats .mtot >> nth=0"), await txt("#options .margin")]);
  ok("estimate: margin check from the book costs and the labor cost", /Labor \$300\.00 · Materials \$27\.50 \(1 with no price\)/.test(await txt("#options .margin")) && /Worked out \$327\.50 → JOB PRICE \$375\.00 \(rounded up to the next 25 or 75\), so far/.test(await txt("#options .margin")) && /Margin 43\.8% ✓ \(floor 30%\)/.test(await txt("#options .margin")), await txt("#options .margin"));
  await page.check('#options .mat >> nth=1 >> input[value="m4"]'); await page.fill('#options .mat >> nth=1 >> .mqty', "40");
  ok("estimate: under the floor shows the price that clears it", /JOB PRICE \$1,075\.00/.test(await txt("#options .margin")) && /Margin 14\.1% is under the 30% floor\. \$1,325\.00 clears it/.test(await txt("#options .margin")), await txt("#options .margin"));
  // a flat price is the whole job price: materials are shown for cost but not added, and nothing is rounded
  await page.click('#options .pr .seg button:has-text("Flat price")'); await page.fill("#options .lflat", "610");
  ok("estimate: a flat price is the job price as typed; materials are not added to it", /Flat price \$610\.00/.test(await txt("#options .margin")) && /Materials \(not added to the flat price\)/.test(await txt("#options .margin")) && /JOB PRICE \$610\.00/.test(await txt("#options .margin")) && !/rounded up/.test(await txt("#options .margin")) && /whole job price/.test(await txt("#options .flatkey")), await txt("#options .margin"));
  await page.click('#options .pr .seg button:has-text("Hours + materials")');
  await page.check('#options .mat >> nth=1 >> input[value="m3"]'); await page.fill('#options .mat >> nth=1 >> .mqty', "1");
  await page.fill("#naZip", "19380");
  await page.click("#submit"); await page.waitForTimeout(500);
  cr = lastEst("create");
  ok("estimate: saved with prices; the unpriced part goes as not in the book", cr.estimate.priced === true && cr.estimate.options[0].labor.mode === "hours" && cr.estimate.options[0].labor.hours === 2 && cr.estimate.options[0].materials.map(m => m.uuid).join() === "m6,m3,none" && /still needs 1 material/.test(await txt("#submitMsg")), await txt("#submitMsg"));
  // photos: read for the write-up, then attached to the estimate
  const PIC = { mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64") };
  await page.goto(U("estimate.html")); await page.waitForTimeout(600);
  ok("estimate photos: section shown before the write-up", await vis("#phSection") && /label, a data plate/.test(await txt("#phHint")));
  await page.setInputFiles("#phFile", [Object.assign({ name: "label.png" }, PIC), Object.assign({ name: "setup.png" }, PIC)]); await page.waitForTimeout(500);
  ok("estimate photos: two thumbnails, and it says what happens to them", (await page.locator("#phList .ph").count()) === 2 && /2 photos\. They are read for brand, model and size/.test(await txt("#phHint")));
  await dictate();
  let pp = lastEst("parse");
  ok("estimate photos: small copies go with the write-up request", (pp.photos || []).length === 2 && pp.photos.every(x => x.mime === "image/jpeg" && x.data.length > 100));
  ok("estimate photos: what was read goes to the private notes box", /From the photos: Kohler K-3658/.test(await page.inputValue("#pNote")) && !(await vis("#pbMsg")));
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
  ok("estimate: a waiting write-up opens for pricing with what was said on site", await vis("#priceCard") && /Price Estimate #2301/.test(await txt("#priceTitle")) && /written up by Mike Smith/.test(await txt("#priceWho")) && /Check the shutoff inside/.test(await txt("#priceMsg")) && (await page.inputValue("#priceOpts .lhours")) === "1.5" && /In HCP now: Hose Bib Replacement \(GR Supplied\) \$0\.00/.test(await txt("#priceOpts .shows")), await txt("#priceWho"));
  await page.click("#priceOpts details summary");
  ok("estimate: the wording is shown, not editable, when pricing later", /Replace the frost free hose bib/.test(await txt("#priceOpts .wording")) && (await page.locator("#priceOpts textarea").count()) === 0);
  await page.check('#priceOpts .mat input[value="m3"]');
  await page.click("#priceSave"); await page.waitForTimeout(500);
  const pr = lastEst("priceit");
  ok("estimate: prices saved to the same estimate", pr.estimate_id === "est_7" && pr.options[0].id === "o7" && pr.options[0].labor.hours === 1.5 && pr.options[0].materials[0].uuid === "m3" && /Prices saved on Estimate #2301/.test(await txt("#priceSaveMsg")), await txt("#priceSaveMsg"));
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
