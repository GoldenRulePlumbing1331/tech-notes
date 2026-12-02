/* Job Clock script: talked-in notes and spoken line items, with the AI reply canned. Usage: node voice-server.js <root> */
const vm = require("vm"), fs = require("fs"), path = require("path");
const ROOT = process.argv[2] || "..";
let reply = "";
const sent = [];
const ctx = { console: { log() {}, warn() {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => k === "ANTHROPIC_API_KEY" ? "k" : null, setProperty() {}, getProperties: () => ({}), deleteProperty() {} }) },
  UrlFetchApp: { fetch: (u, o) => { sent.push(JSON.parse(o.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ content: [{ type: "text", text: reply }] }) }; } },
  CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) }, Utilities: {}, ContentService: {}, Session: {}, LockService: {}, SpreadsheetApp: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "apps-script/hcp_clock.gs"), "utf8") + "\nckCatalog_ = () => [{uuid:'s1',name:'Hose Bib Replacement',category:'Outdoor',description:'d',price:32500,cost:4000},{uuid:'s2',name:'Shutoff Valve - 1/2in',category:'Valves',description:'',price:18500,cost:1500}];\nthis.t = { ckVoiceLines_, ckCleanNote_ };", ctx);
const ok = (n, c, d) => console.log((c ? "PASS " : "FAIL ") + n + (d ? " — " + d : ""));
reply = 'Sure:\n[{"i":0,"name":"","qty":1,"price":null,"kind":"labor","heard":"hose bib"},{"i":1,"name":"","qty":2,"price":200,"kind":"labor","heard":"two half inch shutoffs"},{"i":null,"name":"labor","qty":1,"price":150,"kind":"labor","heard":"one hour of labor at 150"},{"i":99,"name":"mystery part","qty":"x","price":-5,"kind":"materials","heard":""},{"i":null,"name":"","heard":""}]';
let r = ctx.t.ckVoiceLines_({ text: "replaced the hose bib and two half inch shutoffs plus one hour of labor at 150" });
ok("book match keeps the book price", r.items[0].book && r.items[0].uuid === "s1" && r.items[0].price === 32500 && r.items[0].qty === 1 && r.items[0].cost === 4000);
ok("a said price overrides the book price, in cents", r.items[1].price === 20000 && r.items[1].book_price === 18500 && r.items[1].qty === 2);
ok("custom line: name, cents, labor", !r.items[2].book && r.items[2].name === "Labor" && r.items[2].price === 15000 && r.items[2].kind === "labor" && r.items[2].uuid === "");
ok("a row number that isn't in the book becomes a custom line; bad qty/price are made safe", !r.items[3].book && r.items[3].name === "Mystery part" && r.items[3].qty === 1 && r.items[3].price === 0 && r.items[3].kind === "materials");
ok("an empty entry is dropped", r.items.length === 4, String(r.items.length));
ok("the price book and the words go to the model, words fenced off", /<said>\nreplaced the hose bib/.test(sent[0].messages[0].content) && /0\tHose Bib Replacement \[Outdoor\]\t\$325\.00/.test(sent[0].messages[0].content));
reply = "not json at all"; r = ctx.t.ckVoiceLines_({ text: "hello there" }); ok("an unreadable reply gives no items, not an error", r.ok && r.items.length === 0);
let threw = ""; try { ctx.t.ckVoiceLines_({ text: "  " }); } catch (e) { threw = e.message; } ok("nothing said is refused", /Nothing was said/.test(threw));
const said = "uh so the the PRV was shot um swapped it for a three quarter inch one gate code is 4 4 1 2";
reply = "PRV had failed.\nReplaced it with a 3/4 in. PRV.\nGate code is 4412."; ok("note: tidy reply is used", ctx.t.ckCleanNote_(said) === reply);
reply = "Here is the rewritten note: PRV replaced."; ok("note: a reply that talks about its task is rejected", ctx.t.ckCleanNote_(said) === said);
reply = "OK."; ok("note: a reply far shorter than what was said is rejected", ctx.t.ckCleanNote_(said) === said);
reply = ""; ok("note: an empty reply keeps what was said", ctx.t.ckCleanNote_(said) === said);
