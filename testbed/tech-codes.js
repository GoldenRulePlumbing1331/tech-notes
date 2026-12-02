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
  vm.runInContext(fs.readFileSync(path.join(ROOT, "apps-script", file + ".gs"), "utf8") + "\nhcp_ = () => (" + JSON.stringify({ employees: EMPLOYEES, total_pages: 1 }) + ");\nthis.t = { generateTechCodes, whoNeedsCodes, listTechCodes, techCodeFor_ };", ctx);
  return { t: ctx.t, store, logs };
}
const got = {};
FILES.forEach(f => {
  const p = load(f, "key-A", EXISTING);
  p.t.whoNeedsCodes();
  const need = p.logs.join("\n"); p.logs.length = 0;
  p.t.generateTechCodes();
  const codes = JSON.parse(p.store.TECH_CODES), mine = Object.keys(codes).filter(c => codes[c] === "New Hire")[0];
  got[f] = { mine, need, log: p.logs.join("\n"), kept: codes["11112222"] === "Old Hand" && codes["33334444"] === "Second Tech", n: Object.keys(codes).length };
  p.logs.length = 0; p.t.generateTechCodes(); got[f].again = p.logs.join("\n"); got[f].n2 = Object.keys(JSON.parse(p.store.TECH_CODES)).length;
});
const first = got[FILES[0]].mine;
ok("the new hire gets the same code from all seven scripts", !!first && FILES.every(f => got[f].mine === first), FILES.map(f => f + ":" + (got[f].mine ? "set" : "MISSING")).join(" "));
ok("it is 8 digits and doesn't start with 0", /^[1-9]\d{7}$/.test(first));
ok("everyone who had a code keeps it; someone with no HCP id gets none", FILES.every(f => got[f].kept && got[f].n === 3));
ok("the log shows only the new code, not everyone's", FILES.every(f => got[f].log === "New access codes:\nNew Hire: " + first));
ok("whoNeedsCodes names who is missing without showing or changing codes", FILES.every(f => got[f].need === "No access code yet: New Hire"));
ok("running it again changes nothing", FILES.every(f => /Nobody new/.test(got[f].again) && got[f].n2 === 3));
const other = load("hcp_clock", "key-B", EXISTING); other.t.generateTechCodes();
ok("a different API key gives a different code (it can't be guessed from the id alone)", !Object.keys(JSON.parse(other.store.TECH_CODES)).includes(first));
const clash = load("hcp_clock", "key-A", Object.assign({ [first]: "Someone Else" }, EXISTING)); clash.t.generateTechCodes();
const cc = JSON.parse(clash.store.TECH_CODES), alt = Object.keys(cc).filter(c => cc[c] === "New Hire")[0];
ok("if the code is already someone else's, the next one is used and nobody is overwritten", cc[first] === "Someone Else" && alt && alt !== first && /^[1-9]\d{7}$/.test(alt));
