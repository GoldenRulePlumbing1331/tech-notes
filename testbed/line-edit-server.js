/* Job Clock script: changing and deleting a line already on a job, with HCP faked. Usage: node line-edit-server.js <root> */
const vm = require("vm"), fs = require("fs"), path = require("path");
const ROOT = process.argv[2] || "..";
const calls = [], notes = [];
let items = [];
const ctx = { console: { log() {}, warn() {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {}, getProperties: () => ({}), deleteProperty() {} }) },
  UrlFetchApp: {}, CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
  Utilities: { formatDate: () => "Wed Dec 2, 9:14 AM" }, ContentService: {}, Session: { getScriptTimeZone: () => "America/New_York" }, LockService: {}, SpreadsheetApp: {} };
vm.createContext(ctx);
ctx.__hcp = (method, p, body) => {
  calls.push({ method, path: p, body });
  if (method === "get" && /\/line_items$/.test(p)) return { data: items };
  if (method === "get") return { id: "job_1", invoice_number: "49403", customer: {} };
  if (method === "delete") { items = items.filter(li => !p.endsWith("/" + li.id)); return {}; }
  if (method === "put") { const li = items.filter(x => p.endsWith("/" + x.id))[0]; Object.assign(li, body); return li; }
  return {};
};
ctx.__note = (jobId, kind, title, line) => { notes.push({ kind, title, line }); return "n1"; };
vm.runInContext(fs.readFileSync(path.join(ROOT, "apps-script/hcp_clock.gs"), "utf8") +
  "\nhcp_ = __hcp; ckGroupNote_ = __note; withLock_ = fn => fn(); ckRecall_ = () => null; ckRemember_ = () => {}; ckJobOut_ = j => ({ number: String(j.invoice_number) });\nthis.t = { ckLineChange_, ckLines_ };", ctx);
const ok = (n, c, d) => console.log((c ? "PASS " : "FAIL ") + n + (d ? " — " + d : ""));
const reset = () => { calls.length = 0; notes.length = 0; items = [
  { id: "li1", name: "Technician's Notes", description: "Cleared the trap.", quantity: 1, unit_price: 0, unit_cost: 0, kind: "labor", taxable: false },
  { id: "li2", name: "Kitchen sink clog", description: "Snaked the line", quantity: 1, unit_price: 18500, unit_cost: 2000, kind: "labor", taxable: false },
  { id: "li3", name: "Repeat customer", description: "", quantity: 1, unit_price: 2500, unit_cost: 0, kind: "fixed discount", taxable: false }]; };
const err = fn => { try { fn(); return ""; } catch (e) { return e.message; } };

reset();
let r = ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li2", quantity: 2, unit_price: 20000 }, "Dom Russo", false);
const put = calls.filter(c => c.method === "put")[0];
ok("edit: only the quantity and price move; the rest of the line is sent back as it was", put && put.path === "/jobs/job_1/line_items/li2" && put.body.quantity === 2 && put.body.unit_price === 20000 && put.body.name === "Kitchen sink clog" && put.body.description === "Snaked the line" && put.body.unit_cost === 2000 && put.body.kind === "labor" && put.body.taxable === false, JSON.stringify(put));
ok("edit: logged with who, old and new values", r.ok && notes.length === 1 && notes[0].line === "Wed Dec 2, 9:14 AM — Dom Russo CHANGED Kitchen sink clog: qty 1 → 2, price $185.00 → $200.00", notes[0] && notes[0].line);
reset(); r = ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li2", unit_price: 15000 }, "Dom Russo", false);
ok("edit: a price-only change leaves the quantity alone", calls.filter(c => c.method === "put")[0].body.quantity === 1 && /price \$185\.00 → \$150\.00$/.test(notes[0].line) && !/qty/.test(notes[0].line));
reset(); r = ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li2", quantity: 1, unit_price: 18500 }, "Dom Russo", false);
ok("edit: nothing changed writes nothing", r.ok && r.unchanged && !calls.some(c => c.method === "put") && notes.length === 0);
reset(); ok("edit: quantity 0 is refused", /more than 0/.test(err(() => ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li2", quantity: 0 }, "Dom", false))) && !calls.some(c => c.method === "put"));
reset(); ok("edit: a line that is no longer there is refused", /no longer on the job/.test(err(() => ctx.t.ckLineChange_({ job_id: "job_1", line_id: "gone", unit_price: 1 }, "Dom", false))));
reset(); ok("Technician's Notes can't be changed or deleted here", /notes section/.test(err(() => ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li1", unit_price: 500 }, "Dom", false))) && /notes section/.test(err(() => ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li1" }, "Dom", true))) && !calls.some(c => c.method !== "get"));
reset(); ok("discount lines can't be changed here", /only be changed in HCP/.test(err(() => ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li3" }, "Dom", true))) && !calls.some(c => c.method === "delete"));
reset(); r = ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li2" }, "Sam Lee", true);
ok("delete: removes that line and logs what was removed", r.ok && calls.some(c => c.method === "delete" && c.path === "/jobs/job_1/line_items/li2") && notes[0].line === "Wed Dec 2, 9:14 AM — Sam Lee DELETED 1 × Kitchen sink clog @ $185.00", notes[0] && notes[0].line);
r = ctx.t.ckLineChange_({ job_id: "job_1", line_id: "li2" }, "Sam Lee", true);
ok("delete: deleting it again is a quiet success, not an error", r.ok && r.gone && calls.filter(c => c.method === "delete").length === 1);
reset(); const l = ctx.t.ckLines_({ job_id: "job_1" }).lines;
ok("lines: each says whether the Board may change it", l.map(x => x.can_edit).join(",") === "false,true,false");
ok("missing line id is refused", /No line was picked/.test(err(() => ctx.t.ckLineChange_({ job_id: "job_1" }, "Dom", false))));
