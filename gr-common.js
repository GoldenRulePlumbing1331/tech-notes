/* gr-common.js — Golden Rule voice tools: the code every page shares.
 *   • storage + DOM helpers, "recent on this phone"
 *   • one access code for every tool (grTechCode), with the old per-tool keys migrated
 *   • GR.api(): the Apps Script call with a timeout, "no signal" detection and the access-code check in one place
 *   • GR.boot(): the access-code card → init → app flow. With no signal the app still opens, using the lists the
 *     phone saved from its last successful init, and a "No signal" strip shows at the top.
 *   • GR.listen(): tap-to-talk (one phrase at a time, restarted while the button is on — Chrome on Android repeats
 *     words in continuous mode). Chrome's voice typing needs a connection; offline it says to use the keyboard mic.
 *     The screen is kept awake while it listens (where the phone allows it). untilTap: a pause doesn't end it.
 *   • GR.draft(): keeps what was dictated/typed on the phone until it's used, so nothing is lost without signal.
 *   • registers the service worker (sw.js) so every page opens offline after its first visit, and at once from the saved copy.
 * Load order on a page: config.js → gr-common.js → the page's own script. */
window.GR = (function () {
  var EP = window.GR_ENDPOINTS || {};
  var KEY = "grTechCode";
  var OLD_KEYS = ["grNewJobCode", "grDispatchCode", "grEstimateCode", "grOrderCode"];
  var AUTH_RE = /access code|Too many wrong/;
  var NET_TEXT = "📶 No signal — anything that needs the server waits until you're back in range.";

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function drop(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function getJ(k, fallback) { try { var v = JSON.parse(get(k) || "null"); return v == null ? fallback : v; } catch (e) { return fallback; } }
  function show(node, on) { if (node) node.classList.toggle("hidden", !on); }
  function say(id, text, kind) { var m = $(id); if (!m) return; m.textContent = text || ""; m.className = "status" + (text ? " " + (kind || "ok") : ""); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function localDay() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }   // the phone's own date
  function rid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function recent(tool, text) {
    var r = getJ("grRecent", []); if (!Array.isArray(r)) r = [];
    r.unshift({ tool: tool, text: text, at: Date.now() }); put("grRecent", JSON.stringify(r.slice(0, 20)));
  }
  function endpoint(key) { var u = EP[key]; return u && u.indexOf("https://") === 0 ? u : ""; }
  /** Everything saved on this phone that still has to reach the office (Job Notes, Job Clock presses, Board notes and line items). */
  function queued(key) {
    var keys = key ? [key] : ["grNotesOutbox", "grClockOutbox", "grBoardNotes", "grBoardLines"];
    return keys.reduce(function (n, k) { var b = getJ(k, []); return n + (Array.isArray(b) ? b.length : 0); }, 0);
  }

  /* ---------- access code ---------- */
  function code() {
    var c = get(KEY); if (c) return c;
    for (var i = 0; i < OLD_KEYS.length; i++) if (get(OLD_KEYS[i])) { c = get(OLD_KEYS[i]); put(KEY, c); return c; }
    return "";
  }
  function setCode(c) { put(KEY, c); }
  function forgetCode() { [KEY].concat(OLD_KEYS).forEach(drop); }

  /* ---------- "No signal" strip ---------- */
  var isOffline = false;
  function offline(on, text) {
    isOffline = !!on;
    var b = $("grNet");
    if (on) {
      if (!b) { b = el("div"); b.id = "grNet"; b.setAttribute("role", "status"); document.body.insertBefore(b, document.body.firstChild); }
      b.textContent = text || NET_TEXT;
    } else if (b) b.parentNode.removeChild(b);
  }
  window.addEventListener("offline", function () { offline(true); });
  window.addEventListener("online", function () { offline(false); });

  /* ---------- server ---------- */
  /** One POST with a timeout. Resolves with the Response; rejects on no signal / timeout. */
  function post(url, data, timeoutMs) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 45000) : null;
    return fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(data), signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (timer) clearTimeout(timer); return r; }, function (e) { if (timer) clearTimeout(timer); throw e; });
  }
  /**
   * JSON call to one of the Apps Script web apps. Always resolves: {ok:false, error, net:true} when the server can't be
   * reached (no signal, timeout, or Google answered with an error page), so the page can keep what it was doing.
   * opts: { name, token, version, timeout, onAuthFail(msg), onOutdated(msg) }
   */
  function api(key, action, data, opts) {
    opts = opts || {}; data = data || {};
    data.action = action; data.token = opts.token || code();
    if (opts.version) data.v = opts.version;
    var url = endpoint(key);
    if (!url) return Promise.resolve({ ok: false, error: (opts.name || "This tool") + " isn't connected yet. Add its URL to config.js." });
    return post(url, data, opts.timeout)
      .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .then(function (r) { offline(false); return r; },
            function (e) {
              var http = /^http (\d+)/.exec(e && e.message || "");
              if (!http) offline(true);
              return { ok: false, net: true, error: http ? "The server had a problem (" + http[1] + "). Try again in a moment." : "Couldn't reach the server. Check your signal and try again." };
            })
      .then(function (r) {
        if (!r.ok && !r.net && r.outdated) { if (opts.onOutdated) opts.onOutdated(r.error); return r; }
        if (!r.ok && !r.net && action !== "init" && AUTH_RE.test(r.error || "")) { forgetCode(); if (opts.onAuthFail) opts.onAuthFail(r.error); }
        return r;
      });
  }
  /** A ready-made api() for one tool: var api = GR.client("newJob", {name: "New Job"}); api("parse", {...}). */
  function client(key, defaults) {
    return function (action, data, extra) {
      var o = {}; Object.keys(defaults || {}).forEach(function (k) { o[k] = defaults[k]; });
      Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
      return api(key, action, data, o);
    };
  }

  /* ---------- access-code card → init → app ---------- */
  /**
   * o: { key, name, init (false = no server check), version, ready(r, meta), onOutdated(msg), onForget(),
   *      data (extra fields sent with init), cache (name for this page's saved init, when two pages share one script) }
   *    ready() gets the init reply; with no signal it gets the reply this phone saved last time (meta.cached) or {}.
   *    On a repeat visit ready() runs at once with the saved reply (meta.cached) and may run a second time
   *    (meta.refresh) when the server's answer arrives — so it must be safe to call twice and keep what the tech picked.
   * Returns { showCode(msg), showApp(), restart() }.
   */
  function boot(o) {
    var CACHE_K = "grInit:" + (o.cache || o.key);
    function showCode(msg) { show($("codeCard"), true); show($("app"), false); say("codeMsg", msg, "err"); }
    function showApp() { show($("codeCard"), false); show($("app"), true); say("codeMsg", ""); }
    var run = 0;   // a reply to an earlier check (the code was changed or forgotten meanwhile) is ignored
    function keep(c, quiet) { if (!quiet) setCode(c); }   // a typed code is saved once it's accepted; a saved one is already there
    function start(c, quiet) {
      var mine = ++run;
      if (o.init === false) { setCode(c); showApp(); o.ready({ ok: true }, { offline: false, cached: false }); return; }
      // Fast open: a phone that has opened this tool before with this code shows the app straight away from the lists
      // it saved last time, and the server check runs behind it. ready() is called again (meta.refresh) only when the
      // server's answer differs from the saved one, or when there turns out to be no signal.
      var saved = quiet ? getJ(CACHE_K, null) : null;
      var early = !!(saved && saved.r && saved.c === c), was = early ? JSON.stringify(saved.r) : "";
      if (early) { showApp(); o.ready(saved.r, { offline: false, cached: true }); }
      else say("codeMsg", "Checking…", "busy");
      var extra = {}; Object.keys(o.data || {}).forEach(function (k) { extra[k] = o.data[k]; });
      api(o.key, "init", extra, { token: c, version: o.version, name: o.name }).then(function (r) {
        if (mine !== run) return;
        if (r.ok) {
          keep(c, quiet); put(CACHE_K, JSON.stringify({ at: Date.now(), c: c, r: r }));
          if (!early) { showApp(); o.ready(r, { offline: false, cached: false }); }
          else if (JSON.stringify(r) !== was) o.ready(r, { offline: false, cached: false, refresh: true });
          return;
        }
        if (r.net) {   // no signal: keep the code, open the app with what the phone saved last time
          var cached = early ? saved : getJ(CACHE_K, null);
          keep(c, quiet); showApp();
          offline(true, cached ? "📶 No signal — showing what this phone saved last time. Anything that needs the server waits until you're back in range." : NET_TEXT);
          o.ready(cached ? cached.r : {}, { offline: true, cached: !!cached, refresh: early });
          return;
        }
        if (r.outdated) { keep(c, quiet); show($("codeCard"), false); show($("app"), false); if (o.onOutdated) o.onOutdated(r.error); return; }
        if (early && !AUTH_RE.test(r.error || "")) return;   // the server hiccupped, the code is fine: stay on the saved lists
        forgetCode(); drop(CACHE_K); showCode(quiet ? "" : r.error);
      });
    }
    $("codeGo").onclick = function () { var c = $("code").value.trim(); if (c) start(c, false); };
    $("code").onkeydown = function (e) { if (e.key === "Enter") $("codeGo").click(); };
    var f = $("forget");
    if (f) f.onclick = function (e) { e.preventDefault(); run++; forgetCode(); drop(CACHE_K); $("code").value = ""; if (o.onForget) o.onForget(); showCode(""); };
    var c = code();
    if (c) start(c, true); else showCode("");
    return { showCode: showCode, showApp: showApp, restart: function () { var c2 = code(); if (c2) start(c2, true); } };
  }

  /* ---------- drafts: what was dictated stays on the phone until it's used ---------- */
  var drafts = [];
  function draft(ta, key) {
    var k = "grDraft:" + key, t = null, restored = false;
    if (!ta.value && get(k)) { ta.value = get(k); restored = true; }
    function save() { if (ta.value.trim()) put(k, ta.value); else drop(k); }
    ta.addEventListener("input", function () { clearTimeout(t); t = setTimeout(save, 300); });
    var d = { save: save, clear: function () { ta.value = ""; drop(k); }, restored: restored };
    drafts.push(d);
    return d;
  }
  function saveDrafts() { drafts.forEach(function (d) { d.save(); }); }
  document.addEventListener("visibilitychange", function () { if (document.hidden) saveDrafts(); });
  window.addEventListener("pagehide", saveDrafts);

  /* ---------- speech ---------- */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var active = null;
  /* Keep the screen on while the mic is listening, so the phone doesn't dim and lock mid-sentence. The phone drops the
   * lock by itself whenever the page is hidden, so it's asked for again when the page comes back and is still listening.
   * Not every phone allows it (older iPhones, battery saver): there the mic simply works as before. */
  var wake = null, wakeAsking = false;
  function wakeOn() {
    if (wake || wakeAsking || !navigator.wakeLock || document.visibilityState !== "visible") return;
    wakeAsking = true;
    try {
      navigator.wakeLock.request("screen").then(function (w) {
        wakeAsking = false;
        if (!active) { try { w.release(); } catch (e) {} return; }          // stopped listening while it was being granted
        wake = w;
        try { w.addEventListener("release", function () { if (wake === w) wake = null; }); } catch (e) {}
      }).catch(function () { wakeAsking = false; });
    } catch (e) { wakeAsking = false; }
  }
  function wakeOff() { var w = wake; wake = null; if (w) { try { var r = w.release(); if (r && r.catch) r.catch(function () {}); } catch (e) {} } }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && active) wakeOn();
    if (document.hidden && active && active.hold) stopAll();   // an until-tapped mic doesn't keep going behind a locked phone or another app
  });
  /** Stop listening; if cb is given, call it once the last phrase has been written in. */
  function stopAll(cb) {
    if (!active) { if (cb) cb(); return; }
    if (cb) active.after.push(cb);
    active.keep = false;
    try { active.rec.stop(); } catch (e) {}
  }
  /**
   * opts: base() → text already in the box; onText(base, finalText, interimText); label(on); done(); onError(text, kind);
   *       continuous (default true: keep listening phrase after phrase until tapped again or 20 s of silence)
   *       untilTap (true: a pause doesn't end it — it listens until the button is tapped again. Only a forgotten mic is
   *                 switched off: 2 minutes with nothing heard, or the page going out of sight)
   */
  function listen(btn, opts) {
    if (!SR) return;
    if (active && active.btn === btn) { stopAll(); return; }
    stopAll();
    var hold = opts.untilTap === true;
    var state = { btn: btn, keep: hold || opts.continuous !== false, hold: hold, idleMs: hold ? 120000 : 20000, rec: null, lastHeard: Date.now(), after: [], quick: 0 };
    var base = opts.base ? opts.base() : "";
    function begin() {
      var rec = new SR();
      rec.lang = "en-US"; rec.continuous = false; rec.interimResults = true; rec.maxAlternatives = 1;
      state.rec = rec;
      var started = Date.now(), got = false;
      rec.onresult = function (ev) {
        var r = ev.results[ev.results.length - 1], text = r[0].transcript.trim();   // newest result only; Android resends earlier partials
        state.lastHeard = Date.now(); got = true;
        opts.onText(base, r.isFinal ? text + " " : "", r.isFinal ? "" : text);
      };
      rec.onerror = function (ev) {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { state.keep = false; if (opts.onError) opts.onError("❌ Microphone is blocked. Allow microphone access for this site in your browser settings.", "err"); }
        else if (ev.error === "audio-capture") { state.keep = false; if (opts.onError) opts.onError("❌ No microphone found on this device.", "err"); }
        else if (ev.error === "network") { state.keep = false; if (opts.onError) opts.onError("📶 No signal for voice. Tap the box and use the microphone key on your keyboard instead — it works offline. What you say is saved on this phone.", "wait"); }
      };
      rec.onend = function () {
        base = opts.base ? opts.base() : base;
        var idle = Date.now() - state.lastHeard > state.idleMs;
        if (!state.keep || idle || active !== state) { finish(); return; }
        if (!state.hold) { try { begin(); } catch (e) { finish(); } return; }
        // Until-tapped: the phone ends each phrase on a pause, so start the next one. A mic that keeps ending the moment
        // it starts (the phone won't give it) is not retried forever.
        state.quick = (!got && Date.now() - started < 500) ? state.quick + 1 : 0;
        if (state.quick >= 6) { finish(); return; }
        if (!state.quick) { try { begin(); } catch (e) { finish(); } return; }
        setTimeout(function () {
          if (state.keep && active === state) { try { begin(); } catch (e) { finish(); } } else finish();
        }, 300);
      };
      rec.start();
    }
    function finish() {
      if (state.ended) return;
      state.ended = true;
      btn.classList.remove("rec");
      if (opts.label) opts.label(false);
      if (active === state) active = null;
      if (!active) wakeOff();
      saveDrafts();
      var cbs = state.after; state.after = [];
      cbs.forEach(function (f) { f(); });
      if (opts.done) opts.done();
    }
    active = state;
    wakeOn();
    btn.classList.add("rec");
    if (opts.label) opts.label(true);
    try { begin(); } catch (e) { finish(); }
  }
  /** Wires a mic button to a textarea. extra: { label(on), done(), onError(text, kind), continuous } */
  function micFor(btn, ta, extra) {
    extra = extra || {};
    btn.onclick = function () {
      listen(btn, {
        continuous: extra.continuous,
        base: function () { var v = ta.value.trim(); return v ? v + " " : ""; },
        onText: function (base, fin, interim) { ta.value = (base + fin + interim).replace(/\s+/g, " ").trimStart(); },
        label: extra.label, done: extra.done, onError: extra.onError
      });
    };
  }

  /* ---------- service worker: every page opens with no signal after its first visit ---------- */
  if ("serviceWorker" in navigator && (location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) {
    try { navigator.serviceWorker.register("sw.js").catch(function () {}); } catch (e) {}
    // Pages open from the saved copy and sw.js fetches the latest behind them. When it finds a newer version it says
    // so: a page that has only just opened and hasn't been touched reloads itself once to pick it up; any other page
    // is left alone and gets the update the next time it's opened.
    var openedAt = Date.now(), touched = false;
    ["pointerdown", "keydown", "input"].forEach(function (ev) { window.addEventListener(ev, function () { touched = true; }, true); });
    try {
      navigator.serviceWorker.addEventListener("message", function (ev) {
        if (!ev.data || ev.data.type !== "gr-updated" || touched || active || Date.now() - openedAt > 8000) return;
        var last = 0; try { last = Number(sessionStorage.getItem("grReloaded") || 0); } catch (e) {}
        if (Date.now() - last < 60000) return;
        try { sessionStorage.setItem("grReloaded", String(Date.now())); } catch (e) { return; }
        location.reload();
      });
    } catch (e) {}
  }

  return { $: $, get: get, put: put, drop: drop, getJ: getJ, show: show, say: say, el: el, rid: rid, localDay: localDay, recent: recent, queued: queued,
           endpoint: endpoint, code: code, setCode: setCode, forgetCode: forgetCode, offline: offline, isOffline: function () { return isOffline; },
           post: post, api: api, client: client, boot: boot, draft: draft, saveDrafts: saveDrafts,
           speech: !!SR, listen: listen, stopAll: stopAll, micFor: micFor };
})();
