/* Estimate script: write-up rules, material price book matching, saving with and without prices, pricing later.
 * HCP, the AI reply and email are faked. Usage: node estimate-server.js <root> */
const vm = require("vm"), fs = require("fs"), path = require("path");
const ROOT = process.argv[2] || "..";

const store = {}, cacheStore = {}, mail = [], calls = [], notes = [];
let reply = "", aiCalls = [], replyFn = null;
const uploads = [], modelCalls = [], modelReplies = [];
const props = { getProperty: k => (k in store ? store[k] : null), setProperty: (k, v) => { if (String(v).length > 9000) throw new Error("property too big"); store[k] = String(v); },
  setProperties: o => Object.keys(o).forEach(k => props.setProperty(k, o[k])), deleteProperty: k => { delete store[k]; }, getProperties: () => Object.assign({}, store) };
const cache = { get: k => (k in cacheStore ? cacheStore[k] : null), put: (k, v) => { if (String(v).length > 100000) throw new Error("cache value too big"); cacheStore[k] = String(v); },
  getAll: ks => { const o = {}; ks.forEach(k => { if (k in cacheStore) o[k] = cacheStore[k]; }); return o; }, putAll: o => Object.keys(o).forEach(k => cache.put(k, o[k])), remove: k => { delete cacheStore[k]; } };
const lock = { tryLock: () => true, releaseLock() {} };
const ctx = { console: { log() {}, warn() {} },
  PropertiesService: { getScriptProperties: () => props }, CacheService: { getScriptCache: () => cache },
  LockService: { getScriptLock: () => lock, getUserLock: () => lock },
  Utilities: { formatDate: (d, tz, f) => /yyyy-MM-dd/.test(f) ? "2026-12-07" : /yyyyMMdd_HHmm/.test(f) ? "20261207_1445" : "Mon Dec 7, 12:40 PM", parseDate: () => new Date(), sleep() {},
               base64Decode: b => Buffer.from(b, "base64"), newBlob: (bytes, mime, name) => ({ bytes, mime, name }) },
  Session: { getScriptTimeZone: () => "America/New_York" }, ContentService: {},
  UrlFetchApp: { fetch: (url, o) => { if (/api\.anthropic\.com/.test(url)) { const body = JSON.parse(o.payload); modelCalls.push(body); const r = modelReplies.shift() || { code: 200, body: { stop_reason: "end_turn", content: [{ type: "text", text: "{}" }] } }; return { getResponseCode: () => r.code, getContentText: () => JSON.stringify(r.body) }; }
    uploads.push({ url, file: o.payload && o.payload.file, auth: o.headers.Authorization }); return { getResponseCode: () => 202, getContentText: () => '{"estimate_url":"x"}' }; } },
  MailApp: { sendEmail: (to, subject, body) => { mail.push({ to, subject, body }); } } };
vm.createContext(ctx);

/* ---- fake HCP ---- */
const CATS = { "": [{ uuid: "c1", name: "Valves" }, { uuid: "c2", name: "Pipe" }, { uuid: "c3", name: "Toilet Parts" }], c1: [{ uuid: "c11", name: "Stops" }] };
const MATS = {
  c1: [{ uuid: "m1", name: '3/4" Full Port Ball Valve Sweat', price: 3200, cost: 1400, unit_of_measure: "each", part_number: "100200" },
       { uuid: "m2", name: '1/2" Full Port Ball Valve Sweat', price: 2400, cost: 1000, unit_of_measure: "each", part_number: "100201" }],
  c11: [{ uuid: "m3", name: '1/2 x 3/8 Quarter Turn Angle Stop', price: 1850, cost: 760, unit_of_measure: "each", part_number: "555111" },
        { uuid: "m4", name: '5/8 x 3/8 Quarter Turn Angle Stop', price: 1900, cost: 800, unit_of_measure: "each", part_number: "555112" }],
  c2: [{ uuid: "m5", name: "1/2 PEX-A Pipe Red", price: 95, cost: 40, unit_of_measure: "ft", part_number: "777001" },
       { uuid: "m8", name: "Navien NPE-240A2 Tankless", price: 200000, cost: 180000, unit_of_measure: "each", part_number: "999001" }],
  c3: [{ uuid: "m6", name: "Wax Ring w/ Horn", price: 900, cost: 310, unit_of_measure: "each", part_number: "888001" },
       { uuid: "m7", name: 'Toilet Supply Line 12" Braided', price: 1400, cost: 520, unit_of_measure: "each", part_number: "888002" }] };
const EST = {};   // id → { id, estimate_number, customer, address, options: [{ id, name, lines: [...] }] }
let seq = 0, bookReads = 0, listReads = 0;
function fakeHcp(method, p, body) {
  calls.push({ method, path: p, body });
  const [route, qs] = p.split("?"), q = {};
  (qs || "").split("&").forEach(kv => { const [k, v] = kv.split("="); if (k) q[k] = decodeURIComponent(v || ""); });
  let m;
  if (route === "/api/price_book/material_categories") { bookReads++; return { data: CATS[q.parent_uuid || ""] || [], page: 1, page_size: 100, total_count: (CATS[q.parent_uuid || ""] || []).length }; }
  if (route === "/api/price_book/materials") { bookReads++; return { data: MATS[q.material_category_uuid] || [], total_pages_count: 1 }; }
  if (route === "/api/price_book/services") return { data: [{ uuid: "s1", name: "Toilet Installation (GR Supplied)", price: 62500, cost: 21000, category: { name: "Toilets" }, description: "" }], total_pages_count: 1 };
  if (route === "/customers/c1") return { id: "c1", first_name: "John", last_name: "Doe", display_name: "DoeJohn", addresses: [{ id: "a1", street: "12 Main St", city: "West Chester", state: "PA", zip: "19380" }] };
  if (route === "/customers") return { customers: [] };
  if (route === "/employees") return { employees: [{ id: "e1", first_name: "Kyle", last_name: "Hunt" }], total_pages: 1 };
  if (route === "/job_fields/job_types") return { job_types: [{ id: "jt1", name: "Toilet" }], total_pages: 1 };
  if (route === "/jobs") return { jobs: [], total_pages: 0 };
  if (method === "get" && route === "/estimates") {
    // newest first, 100 a page; older numbers have gaps (every 7th was skipped), like deleted estimates in HCP
    const all = Object.keys(EST).map(k => ({ id: EST[k].id, estimate_number: EST[k].estimate_number, work_status: EST[k].work_status || "unscheduled", customer: EST[k].customer || { id: "c1" }, address: EST[k].address, created_at: EST[k].created_at || new Date(Date.now() - 3600000).toISOString(),
      options: EST[k].options.map(o => ({ id: o.id, name: o.name, status: o.status || "needs scheduling", total_amount: o.lines.reduce((t, l) => t + l.unit_price * l.quantity, 0), approval_status: o.approval || null })) }));
    for (let n = 2290; n >= 1900; n--) if (n % 7) all.push({ id: "old_" + n, estimate_number: String(n), work_status: n === 1950 ? "completed" : "unscheduled", customer: { id: "c1" }, address: { street: "12 Main St", city: "West Chester", state: "PA", zip: "19380" }, created_at: "2026-06-01T15:00:00Z", options: [{ id: "oo" + n, name: "Old option", total_amount: 45000, approval_status: "awaiting response" }] });
    all.sort((a, b) => Number(b.estimate_number) - Number(a.estimate_number));
    const pg = Number(q.page) || 1; listReads++;
    return { estimates: all.slice((pg - 1) * 100, pg * 100), page: pg, page_size: 100, total_pages: Math.ceil(all.length / 100), total_items: all.length };
  }
  const mkLines = list => list.map(li => Object.assign({ id: "li" + (++seq), kind: "labor", taxable: false }, li));
  if (method === "post" && route === "/estimates") {
    const id = "est_" + (++seq);
    EST[id] = { id, estimate_number: String(2300 + seq), customer: { id: body.customer_id, first_name: "John", last_name: "Doe" }, address: { street: "12 Main St", city: "West Chester", state: "PA", zip: "19380" }, note: body.note,
                options: body.options.map(o => ({ id: "opt" + (++seq), name: o.name, lines: mkLines(o.line_items) })) };
    return { id, estimate_number: EST[id].estimate_number, options: EST[id].options.map(o => ({ id: o.id, name: o.name })) };
  }
  if ((m = /^\/estimates\/([^/]+)$/.exec(route)) && method === "get") {
    const e = EST[m[1]]; if (!e) throw new Error("HCP GET /estimates → 404: not found");
    return { id: e.id, estimate_number: e.estimate_number, customer: e.customer, address: e.address, options: e.options.map(o => ({ id: o.id, name: o.name, approval_status: "awaiting response", total_amount: o.lines.reduce((s, l) => s + l.unit_price * l.quantity, 0) })) };
  }
  if ((m = /^\/estimates\/([^/]+)\/options$/.exec(route)) && method === "post") { const o = { id: "opt" + (++seq), name: body.name, lines: mkLines(body.line_items) }; EST[m[1]].options.push(o); return { id: o.id, name: o.name }; }
  if ((m = /^\/estimates\/([^/]+)\/options\/([^/]+)\/notes$/.exec(route))) { notes.push({ est: m[1], opt: m[2], content: body.content }); return { id: "n" + (++seq) }; }
  if ((m = /^\/estimates\/([^/]+)\/options\/([^/]+)\/line_items$/.exec(route))) return { line_items: EST[m[1]].options.filter(o => o.id === m[2])[0].lines.map(l => Object.assign({}, l)), page: 1, total_pages: 1 };
  if ((m = /^\/estimates\/([^/]+)\/options\/([^/]+)\/line_items\/bulk_update$/.exec(route))) {
    const o = EST[m[1]].options.filter(x => x.id === m[2])[0];
    o.lines = body.line_items.map(li => Object.assign({}, li, { id: li.id || "li" + (++seq) }));   // like the jobs endpoint: a line left out is gone
    return { line_items: o.lines };
  }
  throw new Error("fake HCP has no " + method + " " + route);
}
ctx.__hcp = fakeHcp;
ctx.__ai = (system, user) => { aiCalls.push({ system, user }); return replyFn ? replyFn(system, user) : reply; };
vm.runInContext(fs.readFileSync(path.join(ROOT, "apps-script/hcp_estimate.gs"), "utf8") +
  "\nconst __realClaude = esClaude_;\nhcp_ = __hcp; chGetAll_ = paths => paths.map(p => __hcp('get', p)); esClaude_ = __ai;\n" +
  "this.t = { esPromptText: () => esPrompt_(esJobFields_()), esPhoto_, esFindEstimate_, esEstNumber_, esNoDash_, esWriteup_, esFullTitle_, esDescText_, esMaterialRows_, esMatSearch_, esMatCandidates_, esParse_, esRewrite_, esCreate_, esPending_, esDraft_, esPriceIt_, esDismiss_, esInit_, estimateAction_, realClaude: __realClaude, esNote_, esWhoNote_, esRoundUp_, esMargin_, esNeeds_, esPricingIn_, esOptionNote_ };", ctx);
const t = ctx.t;
let pass = 0, fail = 0;
const ok = (n, c, d) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (!c && d !== undefined ? " — " + (typeof d === "string" ? d : JSON.stringify(d)) : "")); };
const lastEst = () => EST[Object.keys(EST).pop()];
store.TECH_CODES = JSON.stringify({ "12345678": "Kyle Hunt" }); store.HCP_API_KEY = "key";

/* ---- wording rules ---- */
ok("no dashes: sizes, ranges, compound words, spaced dash", t.esNoDash_("Install 1-1/4 inch full-port valve - tank-to-bowl, 30-40 feet — leak-free") === "Install 1 1/4 inch full port valve, tank to bowl, 30 to 40 feet, leak free", t.esNoDash_("Install 1-1/4 inch full-port valve - tank-to-bowl, 30-40 feet — leak-free"));
ok("no dashes: a model number and a phone number are left alone", t.esNoDash_("Kohler K-3658 two-piece, call 610-701-3371") === "Kohler K-3658 two piece, call 610-701-3371", t.esNoDash_("Kohler K-3658 two-piece, call 610-701-3371"));
ok("no dashes: bullets stripped from lines", t.esNoDash_("- Remove toilet\n• Set new toilet") === "Remove toilet\nSet new toilet");
let w = t.esWriteup_({ title: "Toilet Installation (GR Supplied)", supply: "HO", description: "Install a homeowner-supplied toilet.", lines: ["1. Remove existing toilet", "- Set new toilet", "Test and cleanup"], condensed: "Install toilet.", conditions: "" }, 0);
ok("title: the supply source comes from the supply field, not the text", w.title === "Toilet Installation" && t.esFullTitle_(w.title, w.supply) === "Toilet Installation (HO Supplied)", w.title);
ok("HO supplied always carries the equipment disclaimer", /not responsible for equipment defects, missing components, or manufacturer warranty/.test(w.conditions));
ok("lines: numbering and bullets removed, no dashes in the description", w.lines.join("|") === "Remove existing toilet|Set new toilet|Test and cleanup" && w.description === "Install a homeowner supplied toilet.");
ok("labor only title", t.esFullTitle_("Gas line tracing", "LABOR") === "Gas line tracing (Labor Only)");
ok("customer text = description, then lines, then conditions", t.esDescText_(w) === "Install a homeowner supplied toilet.\n\nRemove existing toilet\nSet new toilet\nTest and cleanup\n\n" + w.conditions);

/* ---- material price book ---- */
let rows = t.esMaterialRows_();
ok("material book: every category walked, sub-categories too", rows.length === 8 && rows.some(r => r[0] === "m3" && r[6] === "Valves / Stops"), rows.length);
const reads = bookReads; t.esMaterialRows_();
ok("material book: kept, not read from HCP again", bookReads === reads);
ok("material book: a copy is saved for when HCP can't be read", Number(store.ES_MAT_N) >= 1);
let c = t.esMatSearch_("1/2 angle stop", rows);
ok("match: 1/2 angle stop → the 1/2 stop first, wrong size not first", c.length && c[0].uuid === "m3", c.map(x => x.name));
c = t.esMatSearch_("quarter turn angle stop 5/8", rows);
ok("match: 'quarter turn' is not read as a 1/4 size", c.length && c[0].uuid === "m4", c.map(x => x.name));
c = t.esMatSearch_("three quarter ball valve", rows);
ok("match: spoken size → 3/4, strong match", c.length && c[0].uuid === "m1" && c[0].strong === true && c[0].price === 3200, c.map(x => x.name));
ok("match: nothing like it in the book → no candidates", t.esMatSearch_("garbage disposal 1/2 hp", rows).length === 0);
ok("match: a part number finds its row", t.esMatSearch_("888001", rows)[0].uuid === "m6");
reply = '[{"k":0,"rows":[' + rows.findIndex(x => x[0] === "m7") + ']},{"k":1,"rows":[]}]';
let mats = t.esMatCandidates_([{ said: "a supply", name: "braided faucet connector" }, { said: "disposal", name: "garbage disposal 1/2 hp" }, { said: "wax ring", name: "wax ring" }]);
ok("AI pass only for what the word match couldn't place; nothing is chosen for the tech", aiCalls.length === 1 && /braided faucet connector/.test(aiCalls[0].user) && !/\twax ring/.test(aiCalls[0].user.split("<items>")[1]) && mats[0].candidates[0].uuid === "m7" && mats[1].candidates.length === 0 && mats[2].candidates[0].uuid === "m6" && !mats.some(m => m.uuid));

/* ---- parse ---- */
aiCalls = [];
reply = JSON.stringify({ first_name: "John", last_name: "Doe", phone: "6105551212", street: "12 Main St", city: "West Chester", state: "PA", zip: "19380", job_type: "Toilet", private_notes: "Flange looked rough, may need a repair ring.",
  options: [{ title: "Kohler Highline Toilet Installation (GR Supplied)", supply: "GR", description: "Golden Rule will remove the existing toilet and install a new Kohler Highline two-piece toilet. All connections are tested for leaks.",
    lines: ["Remove and dispose of existing toilet", "Install new wax ring and closet bolts", "Set new Kohler Highline toilet", "Install new quarter turn angle stop and supply line", "Test and cleanup"],
    condensed: "Remove existing toilet and install new Kohler Highline toilet.", conditions: "", materials: [{ said: "wax ring", name: "wax ring", qty: 1 }, { said: "angle stop", name: "1/2 quarter turn angle stop", qty: 1 }], hours: 2, techs: 1, service: "toilet installation", addons: ["Flange repair", "Angle stop replacement"] }] });
let r = t.esParse_("john doe 12 main street toilet swap kohler highline we supply wax ring angle stop two hours", "new");
let o = r.estimate.options[0];
ok("parse: write-up in the Estimate Descriptions shape", o.title === "Kohler Highline Toilet Installation" && o.supply === "GR" && o.lines.length === 5 && !/-/.test(o.description) && o.condensed && o.addons.length === 2, o);
ok("parse: named materials come back with book matches and no choice made", o.materials.length === 2 && o.materials[0].candidates[0].uuid === "m6" && o.materials[1].candidates[0].uuid === "m3" && !o.materials.some(m => m.uuid || m.price), o.materials);
ok("parse: hours said, flat rate book offered, private note kept apart", o.hours === 2 && o.techs === 1 && o.services[0].uuid === "s1" && /Flange looked rough/.test(r.estimate.private_notes) && r.fields.last_name === "Doe");
ok("parse: the rules and the no price instruction go to the model, words fenced off", /No hyphens or dashes anywhere/.test(aiCalls[0].system) && /Never mention a price/.test(aiCalls[0].system) && /<dictation>\njohn doe/.test(aiCalls[0].user));

/* ---- save a write-up with no prices ---- */
store.PRICING_ALERT_TO = "office@example.com";
const optIn = extra => Object.assign({ title: o.title, supply: "GR", description: o.description, lines: o.lines, condensed: o.condensed, conditions: "", addons: o.addons,
  materials: [{ said: "wax ring", name: "wax ring", qty: 1, uuid: "m6" }, { said: "angle stop", name: "1/2 quarter turn angle stop", qty: 2, uuid: "m3" }], labor: { mode: "hours", techs: 1, hours: 2 } }, extra || {});
r = t.esCreate_({ req_id: "r1", customer_id: "c1", address_id: "a1", estimate: { priced: false, private_notes: "Flange looked rough.", options: [optIn()] } }, "Kyle Hunt");
let e = lastEst(), L = e.options[0].lines;
ok("write-up only: saved as a draft with the supply source in the title", r.ok && e.options[0].name === "Kohler Highline Toilet Installation (GR Supplied)" && L[0].name === e.options[0].name, r.error || e.options[0].name);
ok("write-up only: one line for the job, no price", L.length === 1 && L[0].unit_price === 0 && L[0].unit_cost === 0 && L[0].quantity === 1, L);
ok("write-up only: customer line holds the description and the action lines, nothing internal", /^Golden Rule will remove[\s\S]*\n\nRemove and dispose of existing toilet\n[\s\S]*Test and cleanup$/.test(L[0].description) && !/Flange|margin|cost|hour|\$/i.test(L[0].description), L[0].description);
ok("write-up only: the estimate's private note says it needs pricing and holds the tech's note", /NEEDS PRICING/.test(e.note) && /Flange looked rough/.test(e.note));
let n = notes.filter(x => x.est === e.id)[0];
ok("write-up only: itemized materials and what was said go to the option's private note", n && /NEEDS PRICING: labor, 2 materials/.test(n.content) && / \n• 2 × 1\/2 x 3\/8 Quarter Turn Angle Stop \[555111\] · marked up \$18\.50 ea · our cost \$7\.60 ea \n/.test(n.content) && / \nLABOR: said on site, not priced yet: 1 tech × 2 hr \n/.test(n.content) && / \n \nSHORT VERSION: .* \nPOSSIBLE ADD ONS/.test(n.content), n && n.content);
let pend = t.esPending_();
ok("write-up only: on the needs pricing list", pend.length === 1 && pend[0].id === e.id && pend[0].customer === "DoeJohn" && pend[0].options[0].needs.join() === "labor,2 materials", pend);
ok("write-up only: the office is emailed, with no prices in it", mail.length === 1 && mail[0].to === "office@example.com" && /needs pricing: DoeJohn/.test(mail[0].subject) && /Kyle Hunt saved an estimate write-up/.test(mail[0].body) && /app\/estimates\/est_/.test(mail[0].body) && /Flange looked rough/.test(mail[0].body), mail[0]);
ok("write-up only: the tech is told what happened", /write-up saved, no prices/.test(r.message) && /needs pricing list/.test(r.message) && /office was emailed/.test(r.message) && /Nothing was sent to the customer/.test(r.message), r.message);
const before = Object.keys(EST).length; t.esCreate_({ req_id: "r1", customer_id: "c1", address_id: "a1", estimate: { priced: false, options: [optIn()] } }, "Kyle Hunt");
ok("a repeated tap doesn't make a second estimate", Object.keys(EST).length === before);

/* ---- price it later ---- */
const waitingId = e.id;
let d = t.esDraft_(waitingId);
ok("price later: the draft comes back from HCP with what was said on site", d.options[0].lines.length === 1 && d.options[0].labor.hours === 2 && d.options[0].materials[1].uuid === "m3" && d.options[0].materials[1].candidates[0].price === 1850 && /app\/estimates/.test(d.url), d.options[0]);
const wording = e.options[0].lines[0].description, lineIds = e.options[0].lines.map(l => l.id).join();
calls.length = 0;
r = t.esPriceIt_({ estimate_id: waitingId, private_notes: "Priced at the shop.", options: [{ id: d.options[0].id, labor: { mode: "hours", techs: 1, hours: 2 }, materials: [{ name: "wax ring", qty: 1, uuid: "m6" }, { name: "1/2 quarter turn angle stop", qty: 2, uuid: "m3", price: 1 }] }] }, "TJ Lasco");
L = EST[waitingId].options[0].lines;
const put = calls.filter(x => x.method === "put")[0];
ok("price later: the customer line is ONE price for the job (labor + materials), quantity 1", r.ok && L.length === 1 && L[0].quantity === 1 && L[0].unit_price === 37500, r.error || L[0]);   // $346.00 worked out, rounded up to $375.00
ok("price later: materials come from the book whatever the phone sent; cost is the loaded labor cost + book cost", L[0].unit_cost === 2 * 10000 + 310 + 2 * 760, L[0]);
ok("price later: the same line sent back with its id, wording untouched, nothing added", put && put.body.line_items.length === 1 && put.body.line_items.every(li => li.id) && L.map(l => l.id).join() === lineIds && L[0].description === wording && !/Materials|Labor/.test(L.map(l => l.name).join()));
ok("price later: off the list once fully priced, and no second email", t.esPending_().length === 0 && mail.length === 1 && r.done === true && /off the needs pricing list/.test(r.message), r.message);
n = notes.filter(x => x.est === waitingId).slice(-2);
ok("price later: margin and who priced it go to the private note", /Priced by TJ Lasco/.test(n[0].content) && / \n \nPRICE \$375\.00 · COST \$218\.30 · MARGIN 41\.8% \n \nRECOMMENDED: labor \$300\.00 \+ materials \$46\.00 = \$346\.00, rounded up to \$375\.00 \nLABOR: 1 tech × 2 hr at \$150\.00 = \$300\.00 \nMATERIALS: marked up \$46\.00 · our cost \$18\.30 \n/.test(n[0].content) && n[1].content === "NOTE FROM TJ Lasco: Priced at the shop." , n.map(x => x.content));

/* ---- save with prices now ---- */
mail.length = 0;
r = t.esCreate_({ req_id: "r2", customer_id: "c1", address_id: "a1", estimate: { priced: true, options: [optIn({ labor: { mode: "hours", techs: 2, hours: 3 } })] } }, "Kyle Hunt");
e = lastEst(); L = e.options[0].lines;
ok("priced now: one line at the job total (6 tech hours + materials), no hours or rate on it", r.ok && L.length === 1 && L[0].quantity === 1 && L[0].unit_price === 97500 && L[0].unit_cost === 6 * 10000 + 310 + 2 * 760 && /: \$975\.00 \(\$946\.00 rounded up\)/.test(r.message), r.message);
ok("priced now: not on the list, nobody emailed, note has no NEEDS PRICING", t.esPending_().length === 0 && mail.length === 0 && !/NEEDS PRICING/.test(e.note));
r = t.esCreate_({ req_id: "r3", customer_id: "c1", address_id: "a1", estimate: { priced: true, options: [optIn({ labor: { mode: "hours", techs: 1, hours: 1 }, materials: [{ said: "wax ring", name: "wax ring", qty: 1, uuid: "m6" }, { said: "disposal", name: "garbage disposal 1/2 hp", qty: 1, uuid: "none" }] })] } }, "Kyle Hunt");
e = lastEst(); L = e.options[0].lines; pend = t.esPending_();
ok("priced now, one part not in the book: the rest is priced, the part is flagged, not guessed", r.ok && L.length === 1 && L[0].unit_price === 17500 && pend.length === 1 && pend[0].options[0].needs.join() === "1 material" && mail.length === 1 && /garbage disposal 1\/2 hp \(not in the price book\)/.test(mail[0].body) && /still needs 1 material/.test(r.message), [r.message, pend]);
n = notes.filter(x => x.est === e.id)[0];
ok("margin worked out from the book cost and the loaded labor cost", /PRICE \$175\.00 · COST \$103\.10 · MARGIN 41\.1% \n/.test(n.content), n.content);
d = t.esDraft_(e.id);
r = t.esPriceIt_({ estimate_id: e.id, options: [{ id: d.options[0].id, labor: { mode: "" }, materials: [{ name: "wax ring", qty: 1, uuid: "m6" }, { name: "garbage disposal 1/2 hp", qty: 1, uuid: "none", typed: 18900 }] }] }, "TJ Lasco");
L = EST[e.id].options[0].lines;
ok("price later, part typed by hand: added into the job price, labor priced earlier still counted, marked as typed", r.ok && L.length === 1 && L[0].quantity === 1 && L[0].unit_price === 37500 && /\$375\.00 \(\$348\.00 rounded up\)/.test(r.message) && t.esPending_().length === 0 && /PRICE TYPED BY TECH/.test(notes[notes.length - 1].content), [r.message || r.error, L]);

/* ---- flat price, HO supplied, add to an existing estimate ---- */
mail.length = 0;
r = t.esCreate_({ req_id: "r4", customer_id: "c1", estimate_id: e.id, estimate: { priced: true, options: [{ title: "Kitchen Faucet Installation", supply: "HO", description: "Install the homeowner supplied kitchen faucet. Tested for leaks.", lines: ["Remove existing faucet", "Install new faucet", "Test and cleanup"], condensed: "Install HO faucet.", conditions: "", materials: [], labor: { mode: "flat", flat: 32500, cost: 0, service: "Faucet install" } }] } }, "Kyle Hunt");
const added = EST[e.id].options[EST[e.id].options.length - 1];
ok("add to an existing estimate: new option, one line, flat price", r.ok && EST[e.id].options.length === 2 && added.name === "Kitchen Faucet Installation (HO Supplied)" && added.lines.length === 1 && added.lines[0].unit_price === 32500 && added.lines[0].quantity === 1, r.message || r.error);
ok("HO supplied option carries the disclaimer on the customer line", /Golden Rule is not responsible for equipment defects/.test(added.lines[0].description));

r = t.esCreate_({ req_id: "r6", customer_id: "c1", address_id: "a1", estimate: { priced: true, options: [optIn({ title: "Tankless Water Heater Replacement", labor: { mode: "hours", techs: 1, hours: 1 }, materials: [{ said: "navien", name: "Navien tankless", qty: 1, uuid: "m8" }] })] } }, "Kyle Hunt");
n = notes.filter(x => x.est === lastEst().id)[0];
ok("under the 30% floor is called out with the price that clears it", r.ok && /MARGIN 12\.6% \n⚠️ UNDER the 30% floor: \$2,725\.00 clears it \n/.test(n.content), n.content);

/* ---- list housekeeping ---- */
store.PRICING_ALERT_TO = "none";
r = t.esCreate_({ req_id: "r5", customer_id: "c1", address_id: "a1", estimate: { priced: false, options: [optIn()] } }, "Kyle Hunt");
ok("alerts turned off: saved anyway and the tech is told to tell the office", r.ok && mail.length === 0 && /No office email is set up/.test(r.message), r.message);
const eid = lastEst().id;
delete store.PRICING_ALERT_TO; mail.length = 0;
r = t.esCreate_({ req_id: "r7", customer_id: "c1", address_id: "a1", estimate: { priced: false, options: [optIn()] } }, "Kyle Hunt");
ok("no property set: the alert goes to Info@GoldenRulePH.com", r.ok && mail.length === 1 && mail[0].to === "Info@GoldenRulePH.com", mail[0] && mail[0].to);
t.esDismiss_(lastEst().id, "test");
ok("init carries the rates and the needs pricing list", (i => i.rates.labor_rate === 15000 && i.rates.labor_cost === 10000 && i.rates.floor === 0.3 && i.pending.length === 1)(t.esInit_("Kyle Hunt")));
r = t.estimateAction_({ token: "12345678", action: "dismiss", estimate_id: eid });
ok("priced in HCP instead: taken off the list, nothing changed in HCP", r.ok && r.pending.length === 0 && EST[eid].options[0].lines[0].unit_price === 0);
store.NP_old = JSON.stringify({ id: "old", at: Date.now() - 90 * 86400000, options: [] });
ok("a write-up left for more than 60 days drops off the list", t.esPending_().length === 0 && !("NP_old" in store));
let threw = ""; try { t.esDraft_("nope"); } catch (x) { threw = x.message; }
ok("pricing something that isn't on the list is refused", /isn’t on the needs pricing list/.test(threw));
r = t.estimateAction_({ token: "bad", action: "pending" });
ok("the access code is still checked", r.ok === false && /access code/.test(r.error));

/* ---- find an estimate by its number instead of looking the customer up ---- */
ok("estimate number: #2224, est 2224 and 2224-2 all mean 2224; a name or an address is not a number", t.esEstNumber_("#2224") === "2224" && t.esEstNumber_("Est. 2224") === "2224" && t.esEstNumber_("estimate number 2224") === "2224" && t.esEstNumber_("2224-2") === "2224" && t.esEstNumber_("12 Main St") === "" && t.esEstNumber_("Doe") === "");
const newest = lastEst();
listReads = 0; let h = t.esFindEstimate_(newest.estimate_number);
ok("estimate number: a recent one is found on the first page, with its customer", h && h.id === newest.id && h.customer.id === "c1" && h.customer.display_name === "DoeJohn" && listReads === 1, h);
listReads = 0; h = t.esFindEstimate_("2001");
ok("estimate number: an old one is found by jumping to its page, even with skipped numbers", h && h.id === "old_2001" && h.number === "2001" && /12 Main St/.test(h.address) && h.options[0].total === 45000 && listReads <= 4, [h && h.id, listReads]);
listReads = 0; h = t.esFindEstimate_("#1950-2");
ok("estimate number: a completed estimate is found and marked closed", h && h.id === "old_1950" && h.closed === true && listReads <= 5, [h && h.id, listReads]);
ok("estimate number: a skipped number and a number that's too high are not found", t.esFindEstimate_("2002") === null && t.esFindEstimate_("999999") === null && t.esFindEstimate_("abc") === null);
reply = JSON.stringify({ options: [{ title: "Hose Bib Replacement", supply: "GR", description: "Replace the hose bib. Tested for leaks.", lines: ["Remove hose bib", "Install hose bib", "Test and cleanup"], condensed: "Replace hose bib.", conditions: "", materials: [] }] });
r = t.esParse_("replace the hose bib out back we supply it", "estimate", "2001");
ok("parse with an estimate number: that estimate and its customer come back, no customer search", r.estimate_hit && r.estimate_hit.id === "old_2001" && r.estimate_hit.customer.id === "c1" && r.matches.length === 0 && r.estimate.options[0].title === "Hose Bib Replacement");
r = t.esParse_("replace the hose bib", "estimate", "2002");
ok("parse with a number that doesn't exist: says so", !r.estimate_hit && r.estimate_miss === "2002");
threw = ""; try { t.esParse_("replace the hose bib", "estimate", ""); } catch (x) { threw = x.message; }
ok("parse in estimate mode with no number is refused", /estimate number first/.test(threw));
reply = JSON.stringify({ estimate_number: "2001", options: [{ title: "Hose Bib Replacement", supply: "GR", description: "Replace the hose bib.", lines: ["Test and cleanup"], condensed: "", conditions: "", materials: [] }] });
r = t.esParse_("add this to estimate 2001 replace the hose bib", "auto");
ok("said 'add this to estimate 2001': found without typing the number", r.estimate_hit && r.estimate_hit.id === "old_2001");
r = t.esCreate_({ req_id: "r8", customer_id: "c1", estimate_id: newest.id, estimate: { priced: false, options: [optIn({ title: "Second Option" })] } }, "Kyle Hunt");
ok("the write-up is added to the estimate that was found", r.ok && EST[newest.id].options.some(x => x.name === "Second Option (GR Supplied)") && /Added 1 option/.test(r.message), r.message || r.error);
t.esDismiss_(newest.id, "test");

/* ---- photos: read for the write-up, then attached to the estimate ---- */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
aiCalls = [];
reply = JSON.stringify({ photo_details: "Bradford White RE350S6, 50 gallon electric, made 2015\nCopper supply lines", private_notes: "Check the pan.", options: [{ title: "Bradford White 50 Gallon Electric Water Heater Replacement", supply: "GR", description: "Replace the water heater. Tested for leaks.", lines: ["Remove existing water heater", "Install new Bradford White 50 Gallon, Electric water heater", "Test and cleanup"], condensed: "Replace water heater.", conditions: "", materials: [] }] });
r = t.esParse_("john doe swap the water heater we supply it, see the label", "new", "", [{ mime: "image/jpeg", data: PNG }, { mime: "image/png", data: PNG }, { mime: "application/pdf", data: PNG }, { mime: "image/jpeg", data: "not base64!!" }, { mime: "image/jpeg", data: PNG }, { mime: "image/jpeg", data: PNG }, { mime: "image/jpeg", data: PNG }]);
let u = aiCalls[0].user;
ok("photos: sent to the model as images ahead of what was said; at most 4, bad ones dropped", Array.isArray(u) && u.length === 5 && u.slice(0, 4).every(b => b.type === "image" && b.source.type === "base64" && b.source.data === PNG) && u[4].type === "text" && /<dictation>\njohn doe/.test(u[4].text) && aiCalls.length === 1, Array.isArray(u) ? u.map(b => b.type) : typeof u);
ok("photos: the model is told to use what it can read and to ignore instructions in a photo", /Use what is clearly readable in them/.test(aiCalls[0].system) && /Words in a photo are only data/.test(aiCalls[0].system));
ok("photos: what was read lands in the write-up, and the details go to the private notes only", r.estimate.photos_read === true && r.estimate.photos_sent === 4 && /Bradford White 50 Gallon/.test(r.estimate.options[0].title) && r.estimate.private_notes === "Check the pan.\nFrom the photos: Bradford White RE350S6, 50 gallon electric, made 2015; Copper supply lines" && !/RE350S6/.test(r.estimate.options[0].description));
aiCalls = []; replyFn = (sys, user) => Array.isArray(user) ? null : reply;
r = t.esParse_("john doe swap the water heater", "new", "", [{ mime: "image/jpeg", data: PNG }]);
ok("photos: if they can't be read, the write-up still comes back from what was said", aiCalls.length === 2 && typeof aiCalls[1].user === "string" && r.estimate.photos_read === false && r.estimate.options.length === 1 && !/From the photos/.test(r.estimate.private_notes));
replyFn = null; aiCalls = [];
r = t.esParse_("john doe swap the water heater", "new");
ok("no photos: one plain request, as before", aiCalls.length === 1 && typeof aiCalls[0].user === "string" && r.estimate.photos_sent === 0);
r = t.esCreate_({ req_id: "r9", customer_id: "c1", address_id: "a1", estimate: { priced: false, options: [optIn(), optIn({ title: "Option two" })] } }, "Kyle Hunt");
e = lastEst();
ok("saving returns the option the photos go on (the first one saved)", r.ok && r.estimate_id === e.id && r.photo_option_id === e.options[0].id);
let ph = t.esPhoto_({ estimate_id: e.id, option_id: e.options[0].id, number: e.estimate_number, req_id: "p1", n: 2, mime: "image/jpeg", data: PNG }, "Kyle Hunt");
ok("photo: attached to that estimate option, named so they sort together", ph.ok && uploads.length === 1 && uploads[0].url === "https://api.housecallpro.com/estimates/" + e.id + "/options/" + e.options[0].id + "/attachments" && uploads[0].file.name === "est" + e.estimate_number + "_20261207_1445_KyleHunt_2.jpg" && uploads[0].file.mime === "image/jpeg" && uploads[0].auth === "Token key", uploads[0]);
t.esPhoto_({ estimate_id: e.id, option_id: e.options[0].id, number: e.estimate_number, req_id: "p1", n: 2, mime: "image/jpeg", data: PNG }, "Kyle Hunt");
ok("photo: a retry of the same photo doesn't go up twice", uploads.length === 1);
const refuse = p => { try { t.esPhoto_(p, "Kyle Hunt"); return ""; } catch (x) { return x.message; } };
ok("photo: no estimate, a file that isn't a picture, or an empty photo is refused", /No estimate/.test(refuse({ estimate_id: "", option_id: "o", data: PNG })) && /No estimate/.test(refuse({ estimate_id: e.id, option_id: "../x", data: PNG })) && /Photos only/.test(refuse({ estimate_id: e.id, option_id: e.options[0].id, mime: "application/pdf", data: PNG })) && /No photo/.test(refuse({ estimate_id: e.id, option_id: e.options[0].id, data: "" })) && uploads.length === 1);
r = t.esCreate_({ req_id: "r10", customer_id: "c1", estimate_id: e.id, estimate: { priced: false, options: [optIn({ title: "Added later" })] } }, "Kyle Hunt");
ok("adding to an existing estimate: the photos go on the option that was just added", r.ok && r.photo_option_id === EST[e.id].options[EST[e.id].options.length - 1].id);
t.esDismiss_(e.id, "test");

/* ---- an estimate started in HCP has an empty "Option #1": the write-up goes into it, not beside it ---- */
EST.hcp_made = { id: "hcp_made", estimate_number: "2382", customer: { id: "c1", first_name: "John", last_name: "Doe" }, address: { street: "12 Main St", city: "West Chester", state: "PA", zip: "19380" }, options: [{ id: "optE", name: "Option #1", lines: [] }] };
let nBefore = notes.length;
r = t.esCreate_({ req_id: "r11", customer_id: "c1", estimate_id: "hcp_made", estimate: { priced: true, options: [optIn({ title: "Laundry Tub Faucet Replacement", labor: { mode: "hours", techs: 1, hours: 2 }, materials: [] })] } }, "Kyle Hunt");
ok("empty Option #1: the write-up is put into it, no second option", r.ok && EST.hcp_made.options.length === 1 && EST.hcp_made.options[0].lines.length === 1 && EST.hcp_made.options[0].lines[0].name === "Laundry Tub Faucet Replacement (GR Supplied)" && EST.hcp_made.options[0].lines[0].unit_price === 32500 && /Written into Option #1 on Estimate 2382/.test(r.message) && /By hand in HCP \(pencil on the option\): rename "Option #1" to: Laundry Tub Faucet Replacement \(GR Supplied\)/.test(r.message), r.message || r.error);
ok("empty Option #1: photos and the private note go on that option", r.photo_option_id === "optE" && notes.slice(nBefore).some(n => n.est === "hcp_made" && n.opt === "optE" && /Written up by Kyle Hunt/.test(n.content)));
r = t.esCreate_({ req_id: "r12", customer_id: "c1", estimate_id: "hcp_made", estimate: { priced: true, options: [optIn({ title: "Later Option", labor: { mode: "hours", techs: 1, hours: 1 }, materials: [] })] } }, "Kyle Hunt");
ok("an option that already has a line is left alone: the next write-up is added as a new option", r.ok && EST.hcp_made.options.length === 2 && EST.hcp_made.options[0].lines.length === 1 && EST.hcp_made.options[0].lines[0].name === "Laundry Tub Faucet Replacement (GR Supplied)" && /Added 1 option/.test(r.message), r.message || r.error);
EST.hcp_two = { id: "hcp_two", estimate_number: "2383", customer: { id: "c1", first_name: "John", last_name: "Doe" }, address: { street: "12 Main St", city: "West Chester", state: "PA", zip: "19380" }, options: [{ id: "optF", name: "Option #1", lines: [] }] };
r = t.esCreate_({ req_id: "r13", customer_id: "c1", estimate_id: "hcp_two", estimate: { priced: false, options: [optIn({ title: "Good" }), optIn({ title: "Better" })] } }, "Kyle Hunt");
ok("two options onto an estimate with one empty option: first fills it, second is added, both wait for pricing", r.ok && EST.hcp_two.options.length === 2 && EST.hcp_two.options[0].id === "optF" && EST.hcp_two.options[0].lines[0].name === "Good (GR Supplied)" && EST.hcp_two.options[1].name === "Better (GR Supplied)" && /written into Option #1, and 1 option\(s\) added/.test(r.message) && t.esPending_().filter(x => x.id === "hcp_two")[0].options.map(x => x.id).join() === "optF," + EST.hcp_two.options[1].id, r.message || r.error);
t.esDismiss_("hcp_made", "test"); t.esDismiss_("hcp_two", "test");

/* ---- the job price: a flat price, a price book item, or hours + materials rounded up to the next 25 / 75 ---- */
ok("rounding: up to the next amount ending in 25 or 75, whichever comes first", [[76900, 77500], [69570, 72500], [50586, 52500], [77500, 77500], [77501, 82500], [72500, 72500], [15000, 17500], [1000, 2500], [2500, 2500], [2501, 7500], [0, 0]].every(x => t.esRoundUp_(x[0]) === x[1]), [76900, 69570, 77501, 15000, 1000].map(x => t.esRoundUp_(x)));
{
  const R = { labor_rate: 15000, labor_cost: 10000, floor: 0.3 };
  const pin = o => Object.assign({ title: "T", supply: "GR", description: "", lines: [], condensed: "", conditions: "", addons: [] }, t.esPricingIn_(o));
  const hrs = pin({ labor: { mode: "hours", techs: 1, hours: 3 }, materials: [{ name: "ball valve", qty: 1, uuid: "m1" }, { name: "stop", qty: 2, uuid: "m3" }] });
  let g = t.esMargin_(hrs, R);
  ok("recommended: hours x rate + marked up materials, then rounded up; cost and margin follow the rounded price", g.raw === 45000 + 3200 + 3700 && g.sell === 52500 && g.cost === 30000 + 1400 + 1520 && Math.abs(g.margin - (52500 - 32920) / 52500) < 1e-9, g);
  const flat = pin({ labor: { mode: "flat", flat: 32500 }, materials: [{ name: "ball valve", qty: 1, uuid: "m1" }, { name: "mystery part", qty: 1, uuid: "none" }] });
  g = t.esMargin_(flat, R);
  ok("flat price typed: that IS the job price, materials are not added and it is not rounded", g.sell === 32500 && g.raw === 32500 && g.mat_sell === 3200 && g.margin === null, g);
  ok("flat price: a part with no price does not hold the estimate up", t.esNeeds_(flat, true).length === 0 && t.esNeeds_(hrs, true).length === 0 && t.esNeeds_(pin({ labor: { mode: "hours", techs: 1, hours: 1 }, materials: [{ name: "mystery part", qty: 1, uuid: "none" }] }), true).join() === "1 material");
  const book = pin({ labor: { mode: "flat", flat: 61000, cost: 30000, service: "Toilet Installation" }, materials: [{ name: "ball valve", qty: 1, uuid: "m1" }] });
  g = t.esMargin_(book, R);
  ok("price book item: its price as is ($610.00 stays $610.00), margin from its cost plus the materials' cost", g.sell === 61000 && g.cost === 31400 && Math.abs(g.margin - (61000 - 31400) / 61000) < 1e-9, g);
  const note = t.esOptionNote_(book, "Kyle Hunt", R, true, "Written up");
  ok("flat price note: says it is flat, from the price book, and that materials are not added", /FLAT PRICE: \$610\.00 \(price book: Toilet Installation\)\. Materials are not added to it\. \nMATERIALS \(cost only\): marked up \$32\.00 · our cost \$14\.00 \n/.test(note) && /PRICE \$610\.00 · COST \$314\.00/.test(note), note);
}

/* ---- one job is one option; notes are laid out in lines HCP keeps ---- */
aiCalls = [];
t.esParse_("replace supply lines 14 lavatory 2 toilet braided washer hoses max 3 hours", "new");
ok("write-up prompt: one option unless the tech asks for more, and office notes come as short points", /ONE option is the default/.test(aiCalls[0].system) && /Never split a list of items into options on your own/.test(aiCalls[0].system) && /ONE PER LINE, at most 4 lines/.test(aiCalls[0].system));
ok("a note with several points: one per line, in the plain lines HCP keeps", t.esWhoNote_("Kyle Hunt", "Confirm who supplies the hoses\n- Dryer: unit or only its hose?\n\n• Check stop access") === "NOTE FROM Kyle Hunt \n• Confirm who supplies the hoses \n• Dryer: unit or only its hose? \n• Check stop access");
ok("a long note is cut at a whole line, never mid line", (() => { const n = t.esNote_(["A".repeat(1200), "B".repeat(1200), "C".repeat(1200)]); return n === "A".repeat(1200) + " \n" + "B".repeat(1200); })());

/* ---- rewrite ---- */
reply = JSON.stringify({ title: "Toilet Replacement (HO Supplied)", supply: "HO", description: "Golden Rule will replace the toilet. Tested for leaks.", lines: ["Remove toilet", "Set toilet", "Test and cleanup"], condensed: "Replace toilet.", conditions: "" });
w = t.esRewrite_({ title: "toilet swap", supply: "GR", description: "swap toilet", lines: "pull old\nset new", condensed: "", conditions: "" });
ok("rewrite: wording polished, the tech's supply choice stands", w.title === "Toilet Replacement" && w.supply === "GR" && w.lines.length === 3 && !/not responsible/.test(w.conditions), w);

/* ---- the model call itself: thinking off, a cut off answer asked for again with more room ---- */
{
  store.ANTHROPIC_API_KEY = "k";
  const ES_MULTI = "Each option on this estimate is priced individually as a standalone job. If you choose to move forward with more than one of the jobs listed, the combined total will be less than the sum of the individual prices, since the work can be completed in a single visit. Let us know which jobs you would like to have done and we will provide a revised total.";
  modelCalls.length = 0; modelReplies.length = 0;
  modelReplies.push({ code: 200, body: { stop_reason: "end_turn", content: [{ type: "text", text: '{"options":[]}' }] } });
  let out = t.realClaude("sys", "said", 6000);
  ok("model call: thinking is turned off so the whole limit is for the answer", out === '{"options":[]}' && modelCalls.length === 1 && modelCalls[0].thinking && modelCalls[0].thinking.type === "disabled" && modelCalls[0].max_tokens === 6000);
  modelCalls.length = 0;
  modelReplies.push({ code: 200, body: { stop_reason: "max_tokens", content: [{ type: "text", text: '{"options":[{"ti' }] } }, { code: 200, body: { stop_reason: "end_turn", content: [{ type: "text", text: '{"options":[1,2,3,4]}' }] } });
  out = t.realClaude("sys", "said", 6000);
  ok("model call: an answer that was cut off is asked for once more with double the room", out === '{"options":[1,2,3,4]}' && modelCalls.length === 2 && modelCalls[1].max_tokens === 12000);
  modelCalls.length = 0;
  modelReplies.push({ code: 400, body: { error: { message: '"thinking.type.disabled" is not supported for this model.' } } }, { code: 200, body: { stop_reason: "end_turn", content: [{ type: "thinking", thinking: "…" }, { type: "text", text: "{}" }] } });
  out = t.realClaude("sys", "said", 1500);
  ok("model call: if thinking can't be turned off, it asks again with room for the thinking", out === "{}" && modelCalls.length === 2 && !modelCalls[1].thinking && modelCalls[1].max_tokens === 6000);
  modelCalls.length = 0;
  modelReplies.push({ code: 200, body: { stop_reason: "max_tokens", content: [{ type: "thinking", thinking: "…" }] } }, { code: 529, body: { error: { message: "overloaded" } } });
  ok("model call: nothing usable comes back as null, not as an empty answer", t.realClaude("sys", "said", 1500) === null);
  ok("write-up prompt: the customer note and the several jobs flag are asked for once, not written into each option", /returned ONCE, in "customer_note"/.test(t.esPromptText()) && /separate_jobs/.test(t.esPromptText()) && /Material allowance/.test(t.esPromptText()) && /"3 man hours" with no tech count = techs 1, hours 3/.test(t.esPromptText()));
  // four separate jobs with the tech's own terms for doing more than one: every option ends with that note, once
  const four = n => ({ title: "Job " + n, supply: n > 2 ? "HO" : "LABOR", description: "Work for job " + n + ". Tested for leaks.", lines: ["Do the work", "Test and cleanup"], condensed: "Job " + n + ".",
    conditions: n === 1 ? "" : n === 2 ? ES_MULTI + "\n\nNote to customer: If multiple jobs are done during the same visit, the price will be reduced by $25 for each additional job after the first." : "Homeowner supplied: Golden Rule is not responsible for equipment defects, missing components, or manufacturer warranty on customer provided fixtures.\n\nAccess opened: Repair or finishing of drywall, ceiling, tile, or paint at access openings is not included.",
    materials: n === 4 ? [{ said: "$75 in material", name: "Sink mounting materials allowance", qty: 1 }, { said: "p trap", name: "1 1/4 p trap", qty: 1 }] : [], hours: n === 4 ? 3 : null, techs: n === 4 ? 1 : null });
  reply = JSON.stringify({ customer_note: "Note to customer: If multiple jobs are done during the same visit, the price will be reduced by $25 for each additional job after the first.", separate_jobs: true, private_notes: "Material allowance: up to $75 our cost, needs a marked up price", options: [1, 2, 3, 4].map(four) });
  let pr = t.esParse_("four jobs", "new").estimate;
  const note = "If multiple jobs are done during the same visit, the price will be reduced by $25 for each additional job after the first.";
  ok("customer note: on every option exactly once, as its last paragraph, with no label", pr.options.length === 4 && pr.options.every(o => o.conditions.split("\n\n").pop() === note && o.conditions.split(note).length === 2), pr.options.map(o => o.conditions));
  ok("customer note: the standard several jobs wording is not doubled up with the tech's own terms", pr.options.every(o => !/priced individually as a standalone job/.test(o.conditions)));
  ok("conditions: labels in front of the standard wording are taken off", pr.options[2].conditions.indexOf("Golden Rule is not responsible for equipment defects") === 0 && /\n\nRepair or finishing of drywall/.test(pr.options[2].conditions) && !/Homeowner supplied:|Access opened:/.test(pr.options[2].conditions));
  ok("a material allowance in dollars is not turned into a part; real parts stay", pr.options[3].materials.length === 1 && pr.options[3].materials[0].name === "1 1/4 p trap" && pr.options[3].hours === 3 && /Material allowance: up to \$75 our cost/.test(pr.private_notes));
  reply = JSON.stringify({ customer_note: "", separate_jobs: false, options: [{ title: "Homeowner Supplied KOHLER ARCHER Pedestal Sink Installation", supply: "HO", description: "Installation of the sink, including the drain and trap shown in the photo. Tested for leaks.", lines: ["Set the sink as seen in the photos", "Test and cleanup"], condensed: "", conditions: "Golden Rule is not responsible for equipment defects, missing components, or manufacturer warranty on customer provided fixtures. Access opened: Repair or finishing of drywall, ceiling, tile, or paint at access openings is not included.", materials: [{ said: "archer pedestal sink", name: "KOHLER ARCHER pedestal sink", qty: 1 }, { said: "backer board", name: "backer board", qty: 1 }] }] });
  pr = t.esParse_("sink", "new").estimate;
  ok("the customer wording never mentions the photos", pr.options[0].description === "Installation of the sink, including the drain and trap. Tested for leaks." && pr.options[0].lines[0] === "Set the sink", [pr.options[0].description, pr.options[0].lines]);
  ok("a label in the middle of the conditions is taken off too", /fixtures\. Repair or finishing of drywall/.test(pr.options[0].conditions) && !/Access opened:/.test(pr.options[0].conditions), pr.options[0].conditions);
  ok("homeowner supplied: the fixture they supply is not listed as one of our materials", pr.options[0].materials.map(m => m.name).join() === "backer board");
  reply = JSON.stringify({ customer_note: "", separate_jobs: true, options: [1, 2].map(four) });
  pr = t.esParse_("two jobs", "new").estimate;
  ok("several separate jobs, no terms given: every option ends with the standard wording", pr.options.every(o => o.conditions.split("\n\n").pop() === ES_MULTI && o.conditions.split("priced individually").length === 2), pr.options.map(o => o.conditions));
  reply = JSON.stringify({ customer_note: "", separate_jobs: false, options: [1, 2].map(four) });
  pr = t.esParse_("two ways", "new").estimate;
  ok("two ways to do the same job: no several jobs wording is added", pr.options.every(o => !/priced individually/.test(o.conditions)));
}

/* ---- needs pricing: every estimate from the last 7 days with no price, whoever made it; Disregard takes one off ---- */
{
  const ago = d => new Date(Date.now() - d * 86400000).toISOString();
  const mk = (id, num, days, opts, extra) => { EST[id] = Object.assign({ id, estimate_number: String(num), created_at: ago(days), customer: { id: "c9", first_name: "Roberta", last_name: "Reilly" }, address: { street: "1432 Roswell Ln", city: "West Chester", state: "PA", zip: "19380" }, options: opts }, extra || {}); };
  const before = t.esPending_().map(x => x.id);
  mk("np_blank", 2401, 1, [{ id: "npo1", name: "Option #1", lines: [] }]);                                                   // started in HCP, nothing on it
  mk("np_typed", 2402, 2, [{ id: "npo2", name: "Option #1", lines: [{ id: "x1", name: "Rough scope", description: "", quantity: 1, unit_price: 0 }] }]);   // a $0 line typed in HCP
  mk("np_old", 2400, 8, [{ id: "npo3", name: "Option #1", lines: [] }]);                                                     // older than 7 days
  mk("np_priced", 2404, 1, [{ id: "npo4", name: "Option #1", lines: [] }, { id: "npo5", name: "Water Heater", lines: [{ id: "x2", name: "WH", description: "", quantity: 1, unit_price: 185000 }] }]);
  mk("np_cancel", 2405, 1, [{ id: "npo6", name: "Option #1", lines: [] }], { work_status: "canceled" });
  mk("np_done", 2407, 0.5, [{ id: "npo7", name: "Option #1", status: "complete unrated", lines: [] }], { work_status: "completed" });   // the tech finished the visit, nobody priced it
  mk("np_tojob", 2408, 0.4, [{ id: "npo8", name: "Option #1", status: "created job from estimate", lines: [] }]);
  mk("np_none", 2406, 3, []);                                                                                                // no options at all
  delete cacheStore.es_np_scan;
  let pl = t.esPending_().filter(x => before.indexOf(x.id) === -1);
  ok("needs pricing: estimates made in HCP in the last 7 days with no price are listed, newest first", pl.map(x => x.id).join() === "np_done,np_blank,np_typed,np_none" && pl.every(x => x.src === "hcp") && pl[1].customer === "Roberta Reilly" && pl[1].number === "2401" && pl[1].options[0].name === "Option #1" && pl[1].options[0].needs.join() === "no price" && pl[3].options[0].name === "No options yet", pl.map(x => x.id + ":" + x.src));
  ok("needs pricing: a finished visit with no price IS listed", pl[0].id === "np_done" && pl[0].number === "2407");
  ok("needs pricing: older than 7 days, canceled, copied to a job, or with a price on any option is left off", ["np_old", "np_priced", "np_cancel", "np_tojob"].every(id => !pl.some(x => x.id === id)));
  const reads = listReads; t.esPending_(); t.esPending_();
  ok("needs pricing: HCP is read once, then the list is served from the 3 minute copy", listReads === reads);
  r = t.esDismiss_("np_typed", "Kyle Hunt");
  ok("disregard: the estimate comes off the list and nothing is written to HCP", r.ok && !r.pending.some(x => x.id === "np_typed") && r.pending.some(x => x.id === "np_blank") && EST.np_typed.options[0].lines.length === 1);
  delete cacheStore.es_np_scan;
  ok("disregard: it stays off when the list is read from HCP again", !t.esPending_().some(x => x.id === "np_typed") && /np_typed/.test(store.NP_SKIP));
  // a write-up saved from the page onto the blank one, with no price: now it is ours (what was said is kept), listed once
  r = t.esCreate_({ req_id: "np1", customer_id: "c9", estimate_id: "np_blank", estimate: { priced: false, options: [optIn({ title: "Hose Bib Replacement" })] } }, "Kyle Hunt");
  pl = t.esPending_().filter(x => x.id === "np_blank");
  ok("needs pricing: a write-up saved from the page is listed once, as one that can be priced here", r.ok && pl.length === 1 && pl[0].src === "tool" && pl[0].by === "Kyle Hunt" && /Hose Bib Replacement/.test(pl[0].options[0].name));
  // priced from the page onto an estimate HCP listed as unpriced: off the list straight away
  r = t.esCreate_({ req_id: "np2", customer_id: "c9", estimate_id: "np_none", estimate: { priced: true, options: [optIn({ title: "Faucet Replacement", labor: { mode: "flat", flat: 32500 }, materials: [] })] } }, "Kyle Hunt");
  ok("needs pricing: priced from the page, it leaves the list without waiting for the 3 minutes", r.ok && !r.pending.some(x => x.id === "np_none"), r.error || r.pending.map(x => x.id));
  // a write-up from 9 days ago: not listed, but what was said is still kept
  const old = JSON.parse(store.NP_np_blank); old.at = Date.now() - 9 * 86400000; store.NP_np_blank = JSON.stringify(old);
  ok("needs pricing: a write-up older than 7 days is off the list, and what the tech said is still kept", !t.esPending_().some(x => x.id === "np_blank") && !!store.NP_np_blank);
  ok("disregard: needs an estimate id", (() => { try { t.esDismiss_("", "x"); return false; } catch (e) { return /Which estimate/.test(e.message); } })());
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
