/* Access codes: a new tech gets the same code from every script's generateTechCodes(). Usage: node tech-codes.js <root> */
const vm = require("vm"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = process.argv[2] || "..";
const FILES = ["hcp_job_summary", "hcp_new_job", "hcp_dispatch", "hcp_estimate", "hcp_order", "hcp_clock", "hcp_job_inputs"];
const ok = (n, c, d) => console.log((c ? "PASS " : "FAIL ") + n + (d ? " — " + d : ""));
const EXISTING = { "11112222": "Old Hand", "33334444": "Second Tech" };
const EMPLOYEES = [{ id: "pro_1", first_name: "Old", last_name: "Hand" }, { id: "pro_2", first_name: "Second", last_name: "Tech" }, { id: "pro_9", first_name: "New", last_name: "Hire" }, { id: "", first_name: "No", last_name: "Id" }];
function load(file, key, codes) {
  const store = { HCP_API_KEY: key, TECH_CODES: JSON.stringify(codes) }, logs = [];
  const ctx = { console: { log: (...a) => logs.push(a.join(" ")), warn() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in store ? store[k] : null), setProperty: (k, v) => { store[k] = v; }, getProperties: () => store, deleteProperty() {} }) },
    Utilities: { computeHmacSha256Signature: (v, k) => [...crypto.createHmac("sha256", k).update(v).digest()].map(b => (b > 127 ? b - 256 : b)) },   // Apps Script gives signed bytes
    UrlFetchApp: {}, CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) }, ContentService: {}, Session: {}, LockService: {}, SpreadsheetApp: {}, ScriptApp: {}, GmailApp: {}, HtmlService: {}, DriveApp: {}, MailApp: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "apps-script", file + ".gs"), "utf8") + "\nvar STAFF_ = " + JSON.stringify(EMPLOYEES) + ";\nhcp_ = () => ({ employees: STAFF_, total_pages: 1 });\nthis.setStaff = s => { STAFF_ = s; };\nthis.t = { generateTechCodes, whoNeedsCodes, listTechCodes, techCodeFromKey_ };", ctx);
  return { t: ctx.t, store, logs, setStaff: s => ctx.setStaff(JSON.parse(JSON.stringify(s))) };
}
const got = {};
const mineOf = store => { const c = JSON.parse(store.TECH_CODES); return Object.keys(c).filter(k => c[k] === "New Hire"); };
const check = logs => (/Seed check: ([0-9a-f]{6})$/.exec(logs.join("\n")) || [])[1];
FILES.forEach((f, i) => {
  const p = load(f, "key-" + i, EXISTING);            // every project holds a different HCP API key
  p.t.whoNeedsCodes();
  const need = p.logs.join("\n"), dry = check(p.logs), seedBefore = p.store.TECH_CODE_SEED; p.logs.length = 0;
  p.t.generateTechCodes();
  const codes = JSON.parse(p.store.TECH_CODES);
  got[f] = { mine: mineOf(p.store)[0], need, dry, seedBefore, chk: check(p.logs), log: p.logs.join("\n"), kept: codes["11112222"] === "Old Hand" && codes["33334444"] === "Second Tech", n: Object.keys(codes).length, seed: p.store.TECH_CODE_SEED };
  p.logs.length = 0; p.t.generateTechCodes(); got[f].again = p.logs.join("\n"); got[f].n2 = Object.keys(JSON.parse(p.store.TECH_CODES)).length;
});
const first = got[FILES[0]].mine, chk = got[FILES[0]].chk;
ok("the new hire gets the same code from all seven scripts, though each holds a different API key", !!first && FILES.every(f => got[f].mine === first), FILES.map(f => f + ":" + (got[f].mine ? "set" : "MISSING")).join(" "));
ok("it is 8 digits and doesn't start with 0", /^[1-9]\d{7}$/.test(first));
ok("everyone who had a code keeps it; someone with no HCP id gets none", FILES.every(f => got[f].kept && got[f].n === 3));
ok("the log shows only the new code and the seed check, not everyone's", FILES.every(f => got[f].log === "New access codes:\nNew Hire: " + first + "\nSeed check: " + chk));
ok("the seed check reads the same in all seven, and whoNeedsCodes shows it before anything is saved", /^[0-9a-f]{6}$/.test(chk || "") && FILES.every(f => got[f].chk === chk && got[f].dry === chk && got[f].seedBefore === undefined && /^[0-9a-f]{64}$/.test(got[f].seed)));
ok("whoNeedsCodes names who is missing without showing or changing codes", FILES.every(f => got[f].need === "No access code yet: New Hire\nSeed check: " + chk));
ok("running it again changes nothing", FILES.every(f => /Nobody new/.test(got[f].again) && got[f].n2 === 3));
// A code the first method issued from the API key is taken back and reissued, so the project lines up with the rest.
const stale = load("hcp_clock", "key-5", EXISTING), oldCode = stale.t.techCodeFromKey_("pro_9", 0);
stale.store.TECH_CODES = JSON.stringify(Object.assign({ [oldCode]: "New Hire" }, EXISTING));
stale.t.whoNeedsCodes(); const staleDry = stale.logs.join("\n"); stale.logs.length = 0;
ok("a key-based code is reported as needing a reissue, and nothing changes until generateTechCodes runs", /No access code yet: New Hire/.test(staleDry) && check([staleDry]) === chk && mineOf(stale.store)[0] === oldCode);
stale.t.generateTechCodes();
ok("the key-based code is replaced by the shared one", oldCode !== first && mineOf(stale.store).join() === first && check(stale.logs) === chk);
// Later hires use the stored seed, so they still match even though TECH_CODES has grown.
const later = load("hcp_order", "key-9", EXISTING); later.t.generateTechCodes();
const laterB = load("hcp_dispatch", "key-8", EXISTING); laterB.t.generateTechCodes();
[later, laterB].forEach(p => { p.logs.length = 0; });
const rerun = (p, f) => { const q = load(f, "x", {}); q.store.TECH_CODES = p.store.TECH_CODES; q.store.TECH_CODE_SEED = p.store.TECH_CODE_SEED; return q; };
const l1 = rerun(later, "hcp_order"), l2 = rerun(laterB, "hcp_dispatch");
[l1, l2].forEach(q => { q.setStaff(EMPLOYEES.concat([{ id: "pro_10", first_name: "Next", last_name: "Year" }])); q.t.generateTechCodes(); });
const ny = q => { const c = JSON.parse(q.store.TECH_CODES); return Object.keys(c).filter(k => c[k] === "Next Year")[0]; };
ok("a later hire also gets one code everywhere (the stored seed is used)", !!ny(l1) && ny(l1) === ny(l2) && ny(l1) !== first);
const diff = load("hcp_clock", "key-A", Object.assign({}, EXISTING, { "55556666": "Extra Person" })); diff.t.whoNeedsCodes();
ok("a project whose codes differ shows a different seed check", /^[0-9a-f]{6}$/.test(check(diff.logs) || "") && check(diff.logs) !== chk);
const empty = load("hcp_clock", "key-A", {}); let err = ""; try { empty.t.generateTechCodes(); } catch (e) { err = e.message; }
ok("a project with no codes at all refuses instead of issuing guessable ones", /no access codes yet/.test(err) && empty.store.TECH_CODES === "{}" && !empty.store.TECH_CODE_SEED);
const seed = got[FILES[0]].seed, clashP = load("hcp_clock", "key-A", EXISTING); clashP.store.TECH_CODE_SEED = seed;
clashP.store.TECH_CODES = JSON.stringify(Object.assign({ [first]: "Someone Else" }, EXISTING)); clashP.t.generateTechCodes();
const cc = JSON.parse(clashP.store.TECH_CODES), alt = Object.keys(cc).filter(c => cc[c] === "New Hire")[0];
ok("if the code is already someone else's, the next one is used and nobody is overwritten", cc[first] === "Someone Else" && alt && alt !== first && /^[1-9]\d{7}$/.test(alt));
