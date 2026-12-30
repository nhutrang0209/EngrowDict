/* EngrowDict — an English–Vietnamese vocabulary notebook.

   Two build modes:
   - "artifact": data is embedded in the page; adding or removing a word makes
     the page republish itself, so new words are stored on the server.
   - "static":  a light shell that fetches data.json from the same folder; new
     words live in each visitor's own localStorage.

   The result list is virtualised — 11k entries cannot all live in the DOM. */
(function () {
  "use strict";

  var FONT_URL = "https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;450;500;600&display=swap";
  var BACKUP_KEY = "engrowdict:added:v1";
  var SETTINGS_KEY = "engrowdict:settings:v1";
  var DEFAULT_PASSCODE = "229922";
  var ROW_H = 64;          // must match .hit in app.css
  var MARK_H = 28;         // must match .letter-mark
  var OVERSCAN = 6;

  var KINDS = {
    word:       { label: "Word",            filter: "Words" },
    phrasal:    { label: "Phrasal verb",    filter: "Phrasal" },
    idiom:      { label: "Idiom",           filter: "Idioms" },
    expression: { label: "Common",          filter: "Common" },
    compare:    { label: "Easily mixed up", filter: "" }
  };
  var KIND_ORDER = ["word", "phrasal", "idiom", "expression", "compare"];
  // the filter row mirrors the sheet's own tabs, and nothing else
  var CHIP_KINDS = ["word", "phrasal", "idiom", "expression"];
  var ALPHABET = "abcdefghijklmnopqrstuvwxyz".split("");

  /* ---- state ------------------------------------------------------------ */
  var MODE = JSON.parse(document.getElementById("mode").textContent);
  var BASE = null;
  var ADDED = JSON.parse(document.getElementById("added").textContent);
  var READINGS = [];
  var BOOKS = [];            // the shelf: titles and contents, never the text
  var SHELF_NET = [];        // what the site publishes
  var SHELF_MINE = [];       // what was added on this device
  var SHELF_SHEET = [];      // what is kept in the reader's own sheet
  var bookText = {};         // slug -> the whole book, once it has been opened
  var entries = [];
  var byId = {};
  var canWrite = true;
  var view = "vocab";        // vocab | read | book
  var kindFilter = "all";
  var query = "";
  var rows = [];             // rows feeding the virtual list
  var hits = [];             // matching entries, for prev/next
  var counts = {};
  var selectedId = null;
  var selectedRead = null;
  var selectedBook = null;
  var openChapter = 0;       // 0 is the table of contents

  /* ---- helpers ---------------------------------------------------------- */
  function norm(s) {
    return (s || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/\u0111/g, "d");
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  /* A link to one of this project's own files, worked out from the address the
     page is served from, so nothing has to be hard-coded. Falls back to plain
     text off GitHub Pages, where there is no repo to point at. */
  function repoFileLink(name) {
    var host = location.hostname || "";
    if (host.slice(-10) === ".github.io") {
      var owner = host.slice(0, -10);
      var seg = location.pathname.split("/").filter(Boolean)[0];
      var a = el("a", "filelink", name);
      a.href = "https://github.com/" + owner + "/" + (seg || host) + "/blob/main/" + name;
      a.target = "_blank";
      a.rel = "noopener";
      return a;
    }
    return el("code", "filelink", name);
  }

  function fmt(n) { return n.toLocaleString("en-US"); }
  function plural(n, one, many) { return fmt(n) + " " + (n === 1 ? one : many); }
  function glossOf(e) {
    var s = e.senses && e.senses[0];
    return s ? (s.vi || s.def || "") : "";
  }
  function senseCount(list) {
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i].senses) n += list[i].senses.length;
    }
    return n;
  }
  /* ---- saying the word out loud -------------------------------------------

     The browser has a voice of its own: no network, no key, nothing to embed,
     and it works with the page installed and no signal. Where a browser ships
     no voice at all — some Linux builds do not — the button is not drawn
     rather than drawn dead. */
  function canSpeak() {
    return !!window.speechSynthesis
      && typeof window.SpeechSynthesisUtterance === "function";
  }

  /* A headword is said in English, since that is what a headword is. Anything
     else says which language it is in, and the best voice for it is whichever
     the browser has: the preferred one first, then any voice of that language
     at all, and silence rather than a Vietnamese sentence read as English. */
  var VOICE = { en: ["en-GB", "en"], vi: ["vi-VN", "vi"] };

  function speak(word, lang) {
    if (!canSpeak() || !word) return;
    var want = VOICE[lang] ? lang : "en";
    try {
      window.speechSynthesis.cancel();       // a second press interrupts the first
      var say = new window.SpeechSynthesisUtterance(word);
      say.lang = VOICE[want][0];
      say.rate = 0.95;                       // a word on its own, not a sentence
      var voices = window.speechSynthesis.getVoices
        ? (window.speechSynthesis.getVoices() || []) : [];
      var pick = null, i;
      for (i = 0; i < voices.length; i++) {
        if (!pick && new RegExp("^" + want, "i").test(voices[i].lang)) pick = voices[i];
        if (new RegExp("^" + VOICE[want][0].replace("-", "[-_]"), "i")
          .test(voices[i].lang)) { pick = voices[i]; break; }
      }
      if (pick) say.voice = pick;
      window.speechSynthesis.speak(say);
    } catch (err) { /* a browser that will not speak is not worth a message */ }
  }

  function sayButton(word) {
    var b = el("button", "say");
    b.type = "button";
    b.title = "Say " + word;
    b.setAttribute("aria-label", "Say " + word);
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
      + ' aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>'
      + '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'
      + '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    b.addEventListener("click", function () { speak(word); });
    return b;
  }

  function kindOf(e) { return (KINDS[e.type] || KINDS.word).label; }

  /* ---- the other names a word goes by --------------------------------------

     "harbour" has no entry for "harbor", and searching "harbor" found nothing
     worth reading. An entry carries more names than its headword: a spelling
     in its note ("harbor"), the other side of the Atlantic ("US:
     slaughterhouse"), the forms of an irregular verb ("beheld | beheld"), and
     the words its senses open with in ochre ("seafarer (n): a person who
     travels by sea"). Each of those is looked for as a name is looked for,
     and ranks just below a headword that says the same thing.

     The ochre is found by the same rule that draws it, so what the reader can
     see set apart is what they can search for — no more. That rule also
     catches a colon inside a long definition and a label like "Old use or
     formal", which are not names; four words is as long as a name gets here,
     and a name made only of labels is not one. */
  var LABEL_WORDS = {};
  ("abbreviation formal informal old use fashioned old-fashioned literary slang "
    + "offensive humorous specialized specialised approving disapproving figurative "
    + "noun verb adjective adverb adj adv n v us uk br am plural singular countable "
    + "uncountable also see compare opposite or and")
    .split(" ").forEach(function (w) { LABEL_WORDS[w] = true; });
  var PLACEHOLDERS = /\b(sb|sth|somebody|someone|something|sb's|sth's|one's|oneself)\b/gi;

  /* Where a definition's lead-in ends, or -1: "be better off: to have more
     money" leads in with "be better off". The one rule for both the ochre and
     the names searched by. */
  function leadInEnd(text) {
    var t = String(text || "");
    var i = t.indexOf(":");
    return (i > 0 && i <= 70 && (t.charAt(i + 1) === " " || i === t.length - 1)) ? i : -1;
  }

  /* The names a note or a lead-in offers: "US: broach US: pin" is two,
     "by-law = bye-law" is two, "keep/stay/remain abreast of sth" is three. */
  function namesIn(text) {
    var out = [];
    String(text || "").replace(/\b(US|UK|Am|Br|AmE|BrE)\s*:/g, ";")
      .split(/\s+=\s+|\s*\|\s*|\s*~\s*|\s+\/\s+|;|,\s*/)
      .forEach(function (bit) {
        var t = bit.replace(/\([^)]*\)/g, " ").replace(PLACEHOLDERS, " ")
          .replace(/\betc\.?/gi, " ").replace(/\s+/g, " ").trim();
        // nothing left, no letter in it, or a stretch of phonetics
        if (!t || !/[a-z]/i.test(t) || /[ˈː]/.test(t) || /^\/|\/$/.test(t)) return;
        var slash = t.match(/(\S+\/\S+)/);
        var vars = slash ? slash[1].split("/").slice(0, 4).map(function (o) {
          return t.replace(slash[1], o);
        }) : [t];
        vars.forEach(function (v) {
          v = v.replace(/\s+/g, " ").trim();
          var ws = v.split(" ");
          if (!v || ws.length > 4) return;
          if (ws.every(function (x) { return LABEL_WORDS[x.toLowerCase()]; })) return;
          out.push(v);
        });
      });
    return out;
  }

  function altNames(e) {
    var raw = namesIn(e.note);
    for (var i = 0; i < e.senses.length; i++) {
      var d = e.senses[i].def || "";
      var c = leadInEnd(d);
      if (c > -1) raw = raw.concat(namesIn(d.slice(0, c)));
    }
    var seen = {}, names = [], shown = [];
    seen[e._w] = true;                   // its own headword is not another name
    raw.forEach(function (r) {
      var k = norm(r);
      if (seen[k]) return;
      seen[k] = true;
      names.push(k);
      shown.push(r);
    });
    e._alt = names;
    e._altShown = shown;
  }

  /* How well another name answers a query: exactly, at its start, or at the
     start of one of its words. Not in the middle of a word — a name is not a
     definition, and "place" is not looked for inside "commonplace" here. */
  function altTier(e, q) {
    var best = -1, alts = e._alt || [];
    for (var k = 0; k < alts.length; k++) {
      var t = alts[k] === q ? 1 : alts[k].lastIndexOf(q, 0) === 0 ? 3
        : alts[k].indexOf(" " + q) > -1 ? 5 : -1;
      if (t > -1 && (best < 0 || t < best)) best = t;
    }
    return best;
  }

  /* The name that brought an entry up, when its headword did not: shown beside
     it, since "seafaring" answering "seafarer" is not obvious until it is. */
  function viaFor(e, q) {
    q = norm(q || "");
    if (!q || !e._alt || e._w.indexOf(q) > -1) return "";
    for (var k = 0; k < e._alt.length; k++) {
      var a = e._alt[k];
      if (a === q || a.lastIndexOf(q, 0) === 0 || a.indexOf(" " + q) > -1) return e._altShown[k];
    }
    return "";
  }

  function viaNode(cls, via, q) {
    var n = el("span", cls, "via ");
    var t = el("span");
    markUp(t, via, q);
    n.appendChild(t);
    return n;
  }

  function indexEntry(e) {
    var parts = [e.word, e.pos, e.ipa, e.note];
    for (var i = 0; i < e.senses.length; i++) {
      var s = e.senses[i];
      parts.push(s.def, s.vi);
      if (s.eg) parts.push(s.eg.join(" "));
    }
    e._w = norm(e.word);
    e._all = norm(parts.join("  "));
    altNames(e);
    return e;
  }

  function rebuild() {
    entries = BASE.entries.concat(ADDED);
    byId = {};
    counts = { all: entries.length, mine: 0 };
    KIND_ORDER.forEach(function (k) { counts[k] = 0; });
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!e._w) indexEntry(e);
      byId[e.id] = e;
      counts[e.type] = (counts[e.type] || 0) + 1;
      if (e.mine) counts.mine++;
    }
    entries.sort(function (a, b) { return a._w < b._w ? -1 : a._w > b._w ? 1 : 0; });
    for (var j = 0; j < READINGS.length; j++) byId[READINGS[j].id] = READINGS[j];
    for (var b = 0; b < BOOKS.length; b++) byId[BOOKS[b].id] = BOOKS[b];

    byWord = {};
    for (var k = 0; k < entries.length; k++) {
      if (!byWord[entries[k]._w]) byWord[entries[k]._w] = entries[k];
    }
    /* And by its other names, where no headword already claims the name:
       selecting "harbor" in a passage opens "harbour". */
    for (var k2 = 0; k2 < entries.length; k2++) {
      var al = entries[k2]._alt || [];
      for (var m = 0; m < al.length; m++) {
        if (!byWord[al[m]]) byWord[al[m]] = entries[k2];
      }
    }
  }

  /* The entry a new word would be a second copy of, if there is one.

     By the kind as well as the word: the notebook holds "cast" as a word and
     again as an idiom, and twenty-two more are two things at once, so those
     are two entries and not a mistake. Two of the same kind is a mistake —
     "fad" and "mankind" are each in the sheet twice, added again by somebody
     who had forgotten, and each copy has its own Vietnamese, so there is no
     mending them now without reading both. */
  function twinOf(word, type, exceptId) {
    var want = norm(word);
    if (!want || type === "compare") return null;   // a group, not a headword
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].type === type && entries[i]._w === want
        && entries[i].id !== exceptId) return entries[i];
    }
    return null;
  }

  /* ---- looking a selection up -------------------------------------------- */
  var byWord = {};

  /* Crude but serviceable stemming: enough to get from "explained" or
     "carrying" back to a headword the notebook actually holds. */
  function lemmas(w) {
    var out = [w];
    function add(x) { if (x && x.length > 1 && out.indexOf(x) < 0) out.push(x); }
    if (/ies$/.test(w)) add(w.replace(/ies$/, "y"));
    if (/(ches|shes|sses|xes|zes)$/.test(w)) add(w.slice(0, -2));
    if (/s$/.test(w) && !/ss$/.test(w)) add(w.slice(0, -1));
    if (/ied$/.test(w)) add(w.replace(/ied$/, "y"));
    if (/ed$/.test(w)) { add(w.slice(0, -2)); add(w.slice(0, -1)); }
    if (/ing$/.test(w)) { add(w.slice(0, -3)); add(w.slice(0, -3) + "e"); }
    if (/([bdfglmnprt])\1(ed|ing)$/.test(w)) add(w.replace(/([bdfglmnprt])\1(ed|ing)$/, "$1"));
    if (/est$/.test(w)) add(w.slice(0, -3));
    if (/er$/.test(w)) add(w.slice(0, -2));
    if (/ly$/.test(w)) add(w.slice(0, -2));
    return out;
  }

  /** Best entry for a selected run of text, or null. */
  /* The longest run of words this will look for inside a longer selection.
     Entries run to ten words, but a reader who wants one of those selects it,
     and it is caught whole by the exact match above. */
  var RUN_MAX = 5;

  function countWords(text) {
    var got = String(text || "").trim();
    return got ? got.split(/\s+/).length : 0;
  }

  function lookupText(text) {
    var clean = text.replace(/[“”"'’(),.;:!?—–]/g, " ").replace(/\s+/g, " ").trim();
    if (!clean) return null;
    var whole = norm(clean);
    if (byWord[whole]) return byWord[whole];

    var words = whole.split(" ");
    if (words.length > 1) {
      // try the longest run that is an entry, e.g. "make up for" inside a line
      for (var len = Math.min(words.length, RUN_MAX); len >= 2; len--) {
        for (var i = 0; i + len <= words.length; i++) {
          var run = words.slice(i, i + len).join(" ");
          if (byWord[run]) return byWord[run];
        }
      }
      return null;
    }
    var forms = lemmas(whole);
    for (var j = 0; j < forms.length; j++) {
      if (byWord[forms[j]]) return byWord[forms[j]];
    }
    return null;
  }

  function translateUrl(text, from, to) {
    return "https://translate.google.com/?sl=" + (from || "en")
      + "&tl=" + (to || "vi") + "&op=translate&text="
      + encodeURIComponent(text);
  }

  /* The notebook holds advanced vocabulary, so most running words in a passage
     are not in it. Machine translation covers the rest — English to Vietnamese
     under a passage, either way round on the Translate tab. It needs the open
     web, so it works on the published site and not inside the claude.ai
     artifact.

     Two sources, tried in order. Google's is what people mean by "translate
     this word"; it is an undocumented endpoint, so it may change without
     notice, which is why MyMemory stands behind it and the card always offers
     a link out. MyMemory alone was the first version of this and was wrong in
     a way worth remembering: it is a translation memory, not a translator, so
     asking it for one word returns the closest segment some human once
     translated — "imprisonment" came back as "sợ bỏ tù", the fear of it. */
  var mtCache = {};

  function gTranslate(text, from, to) {
    return fetch("https://translate.googleapis.com/translate_a/single"
      + "?client=gtx&sl=" + (from || "en") + "&tl=" + (to || "vi")
      + "&dt=t&q=" + encodeURIComponent(text))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d[0] || !d[0].length) throw new Error("unexpected shape");
        var out = "";
        for (var i = 0; i < d[0].length; i++) {
          if (d[0][i] && d[0][i][0]) out += d[0][i][0];
        }
        if (!out.trim()) throw new Error("empty");
        return { text: out.trim(), via: "Google Translate" };
      });
  }

  function memoryTranslate(text, from, to) {
    return fetch("https://api.mymemory.translated.net/get?langpair="
      + (from || "en") + "%7C" + (to || "vi") + "&q="
      + encodeURIComponent(text))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var t = d && d.responseData && d.responseData.translatedText;
        if (!t || /MYMEMORY WARNING|INVALID/i.test(t)) throw new Error("no translation");
        return { text: t, via: "MyMemory" };
      });
  }

  function machineTranslate(text, from, to) {
    from = from || "en";
    to = to || "vi";
    // the same words the other way round are not the same answer
    var key = from + ">" + to + ">" + text.toLowerCase();
    if (mtCache[key]) return Promise.resolve(mtCache[key]);
    if (MODE !== "static" || typeof fetch !== "function") {
      return Promise.reject(new Error("offline"));
    }
    return gTranslate(text, from, to).catch(function () {
      return memoryTranslate(text, from, to);
    }).then(function (got) {
      mtCache[key] = got;
      return got;
    });
  }

  /* ---- local backup ------------------------------------------------------ */
  function readBackup() {
    try {
      var raw = localStorage.getItem(BACKUP_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (err) { return []; }
  }
  function writeBackup(list) {
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify(list)); } catch (err) { /* quota */ }
  }

  /* ---- settings ---------------------------------------------------------- */
  /* Everything here stays in this browser. The sync link and key never ship
     inside the page, which is what keeps other visitors from writing to the
     sheet. The passcode only gates this interface — anyone who reads the page
     source can find it, so treat it as a guard against stray clicks, not as
     real security. */
  var settings = { sheetUrl: "", webApp: "", key: "", repo: "", ghToken: "",
    code: DEFAULT_PASSCODE, unlocked: false };

  function readSettings() {
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        settings.sheetUrl = s.sheetUrl || "";
        settings.webApp = s.webApp || "";
        settings.key = s.key || "";
        settings.repo = s.repo || "";
        settings.ghToken = s.ghToken || "";
        settings.code = s.code || DEFAULT_PASSCODE;
        settings.unlocked = !!s.unlocked;
      }
    } catch (err) { /* ignore */ }
  }
  function writeSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (err) { /* ignore */ }
  }
  function unlocked() { return settings.unlocked; }
  function mayAdd() { return canWrite && unlocked(); }
  function canWriteSheet() {
    return MODE === "static" && unlocked() && !!settings.webApp && !!settings.key;
  }

  /* Apps Script accepts a plain POST with no custom headers, so no preflight.
     The sheet link rides along: the script writes to the workbook named here,
     not to whichever one it happens to be attached to. */
  function callSheet(payload, signal) {
    payload.key = settings.key;
    payload.sheet = settings.sheetUrl;
    return fetch(settings.webApp, {
      method: "POST",
      body: JSON.stringify(payload),
      redirect: "follow",
      signal: signal || undefined
    }).then(function (r) {
      return r.json();
    }).then(function (res) {
      if (!res || !res.ok) {
        var err = new Error((res && res.error) || "The sheet rejected the request");
        /* A word the sheet already holds is not a write that failed: it is a
           write that was not needed. The callers tell the two apart. */
        if (res && res.duplicate) err.duplicate = true;
        throw err;
      }
      return res;
    });
  }

  /* ---- self-republish (artifact mode only) -------------------------------- */
  function renderPage(added) {
    var css = document.getElementById("css").textContent;
    var mode = document.getElementById("mode").textContent;
    var base = document.getElementById("base").textContent;
    var js = document.getElementById("appjs").textContent;
    var S = "<" + "script";
    var E = "<" + "/" + "script>";
    return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
      + '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
      + "<title>EngrowDict</title>\n"
      + '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
      + '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
      + '<link rel="stylesheet" href="' + FONT_URL.replace(/&/g, "&amp;") + '">\n'
      + '<style id="css">' + css + "<" + "/style>\n</head>\n<body>\n"
      + '<div id="app"></div>\n'
      + S + ' type="application/json" id="mode">' + mode + E + "\n"
      + S + ' type="application/json" id="base">' + base + E + "\n"
      + S + ' type="application/json" id="added">'
      + JSON.stringify(added).replace(/</g, "\\u003c") + E + "\n"
      + S + ' type="text/plain" id="appjs">' + js + E + "\n"
      + S + ">new Function(document.getElementById('appjs').textContent)()" + E + "\n"
      + "</body>\n</html>";
  }

  function goReadOnly() {
    if (!canWrite) return;
    canWrite = false;
    banner("This copy is read-only — words you add stay on this device.", null, null);
    refreshChrome();
  }

  function persist(nextAdded) {
    writeBackup(nextAdded);
    if (MODE === "static") return Promise.resolve({ ok: true, reload: false });
    if (!window.claude || !window.claude.use) {
      goReadOnly();
      return Promise.resolve({ ok: false, msg: "Saved on this device. Open the page from claude.ai to store it for good." });
    }
    return window.claude.use("artifact").then(function (art) {
      if (!art) {
        goReadOnly();
        return { ok: false, msg: "Saved on this device. This copy cannot write to the server." };
      }
      return art.publish(renderPage(nextAdded)).then(function () {
        return { ok: true, reload: true };
      }, function (err) {
        var code = err && err.code;
        if (code === "conflict") {
          return { ok: false, msg: "Someone saved first. The page is reloading — your word is in the local backup, press Sync once it is back." };
        }
        if (code === "not_writer" || code === "not_granted" || code === "not_declared"
          || code === "capability_disabled" || code === "capability_removed" || code === "consent_required") {
          goReadOnly();
          return { ok: false, msg: "You do not have write access to this page. The word is saved on your device." };
        }
        if (code === "rate_limited") return { ok: false, msg: "Saving too fast. Wait a moment, then press Sync." };
        if (code === "too_large") return { ok: false, msg: "The page is too large to save anything more to the server." };
        return { ok: false, msg: "Could not save to the server. The word is in the local backup." };
      });
    });
  }

  /* ---- search ------------------------------------------------------------ */
  function pool() {
    /* The Questions tab is the passages that have any. A set of questions
       belongs to one passage and has no life apart from it, so there is no
       second list of things to keep in step with the first — there is the
       one list, read through a narrower window. */
    if (view === "quiz") return READINGS.filter(hasQuiz);
    if (view === "read") return READINGS;
    if (view === "book") return BOOKS;
    if (soloView()) return [];                // nothing here is a list of things
    if (kindFilter === "all") return entries;
    return entries.filter(function (e) {
      return kindFilter === "mine" ? !!e.mine : e.type === kindFilter;
    });
  }

  /* Exact word, then the headword starting with it, then a word inside a
     phrase starting with it, then anywhere in the headword, and last — unless
     asked for headwords only — anywhere in the definitions and meanings.
     Every entry is scored before anything is ranked: stopping early once
     enough matches were found made the order depend on where a word sits in
     the alphabet, which buried "yield" under matches from the letter a. */
  function rankEntries(q, src, limit, headwordOnly) {
    /* Headword before another name at every step, and every step before the
       next: exact, then at the start, then at the start of a word inside, then
       anywhere in the headword, then — unless only names are wanted — anywhere
       in the definitions and meanings. */
    var buckets = [[], [], [], [], [], [], [], []];
    for (var i = 0; i < src.length; i++) {
      var e = src[i], w = e._w, s = -1;
      if (w === q) s = 0;
      else if (w.lastIndexOf(q, 0) === 0) s = 2;
      else if (w.indexOf(" " + q) > -1) s = 4;
      else if (w.indexOf(q) > -1) s = 6;
      var a = altTier(e, q);
      if (a > -1 && (s < 0 || a < s)) s = a;
      if (s < 0 && !headwordOnly && e._all.indexOf(q) > -1) s = 7;
      if (s > -1) buckets[s].push(e);
    }
    var out = [].concat.apply([], buckets);
    return limit ? out.slice(0, limit) : out;
  }

  function search() {
    var q = norm(query.trim());
    var src = pool();
    if (!q) { hits = src; return; }
    hits = rankEntries(q, src, 0);
  }

  /* With no query, letter marks are woven in so browsing feels like flipping
     through a printed dictionary. */
  function layout() {
    rows = [];
    var showMarks = !query.trim() && view !== "read";
    var letter = null, head = null;
    for (var i = 0; i < hits.length; i++) {
      var e = hits[i];
      if (showMarks) {
        var L = (e._w.charAt(0) || "#").toUpperCase();
        if (L !== letter) { letter = L; head = { mark: L, n: 0 }; rows.push(head); }
        head.n++;
      }
      rows.push({ e: e, i: i });
    }
    var y = 0;
    for (var j = 0; j < rows.length; j++) {
      rows[j].y = y;
      y += rows[j].mark ? MARK_H : ROW_H;
    }
    return y;
  }

  function markUp(node, text, q) {
    if (!q) { node.textContent = text; return; }
    var i = norm(text).indexOf(q);
    if (i < 0) { node.textContent = text; return; }
    node.appendChild(document.createTextNode(text.slice(0, i)));
    node.appendChild(el("mark", null, text.slice(i, i + q.length)));
    node.appendChild(document.createTextNode(text.slice(i + q.length)));
  }

  /* ---- virtual list ------------------------------------------------------- */
  var scrollBox, spacer, windowBox, drawnFrom = -1, drawnTo = -1;

  function findRow(y) {
    var lo = 0, hi = rows.length - 1, best = 0;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (rows[mid].y <= y) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return best;
  }

  function paint(force) {
    if (!rows.length) { windowBox.textContent = ""; drawnFrom = drawnTo = -1; return; }
    var top = scrollBox.scrollTop;
    var h = scrollBox.clientHeight;
    var from = Math.max(0, findRow(top) - OVERSCAN);
    var to = Math.min(rows.length - 1, findRow(top + h) + OVERSCAN);
    if (!force && from === drawnFrom && to === drawnTo) return;
    drawnFrom = from; drawnTo = to;
    var q = norm(query.trim());
    var frag = document.createDocumentFragment();
    for (var i = from; i <= to; i++) {
      frag.appendChild(rows[i].mark ? letterMark(rows[i]) : hitRow(rows[i], q));
    }
    windowBox.style.transform = "translateY(" + rows[from].y + "px)";
    windowBox.textContent = "";
    windowBox.appendChild(frag);
  }

  /* The letter, and how many of what is listed start with it. */
  function letterMark(r) {
    var d = el("div", "letter-mark", r.mark);
    d.appendChild(el("span", "letter-count", r.n.toLocaleString("en-US")));
    return d;
  }

  function hitRow(r, q) {
    var e = r.e;
    var b = el("button", "hit");
    b.type = "button";
    b.dataset.i = r.i;
    b.setAttribute("aria-current", e.id === selectedId ? "true" : "false");
    b.addEventListener("click", function () {
      // a row let go of after a drag is not a row that was pressed
      if (draggedRead) { draggedRead = false; return; }
      select(e.id);
      showDetail();
    });

    var line = el("div", "top-line");
    if (e.chapters) {                               // a book on the shelf
      b.className = "hit passage";
      b.appendChild(el("span", "idx", e.index));
      var bcol = el("div", "col");
      var bhw = el("span", "hw");
      markUp(bhw, e.title, q);
      bcol.appendChild(bhw);
      var bg = el("span", "gloss");
      markUp(bg, (e.author ? e.author + " · " : "")
        + plural(e.chapters.length, "chapter", "chapters"), q);
      bcol.appendChild(bg);
      b.appendChild(bcol);
      return b;
    }
    if (e.paras) {                                  // a reading passage
      b.className = "hit passage" + (orderMode ? " ordering" : "");
      b.dataset.orderId = e.id;
      b.appendChild(el("span", "idx", e.index));
      var col = el("div", "col");
      var thw = el("span", "hw");
      markUp(thw, e.title, q);
      col.appendChild(thw);
      var tg = el("span", "gloss");
      markUp(tg, e.paras[0].text, q);
      col.appendChild(tg);
      b.appendChild(col);
      if (orderMode && mayAdd()) {
        orderArrows(b, e);
        b.addEventListener("mousedown", function (ev) {
          if (ev.button !== 0) return;
          if (ev.target && ev.target.closest && ev.target.closest(".ord")) return;
          dragRead(e.id, ev);
        });
      }
      return b;
    }
    var hw = el("span", "hw");
    markUp(hw, e.word, q);
    line.appendChild(hw);
    var via = viaFor(e, q);
    if (via) line.appendChild(viaNode("via", via, q));
    if (e.pos) line.appendChild(el("span", "pos", e.pos));
    if (e.mine) line.appendChild(el("span", "mine-dot"));
    if (e.senses.length > 1) line.appendChild(el("span", "senses-n", e.senses.length + " senses"));
    b.appendChild(line);
    var g = el("span", "gloss");
    markUp(g, glossOf(e), q);
    b.appendChild(g);
    return b;
  }

  function scrollToIndex(i) {
    for (var j = 0; j < rows.length; j++) {
      if (rows[j].i === i) {
        var y = rows[j].y;
        var top = scrollBox.scrollTop, h = scrollBox.clientHeight;
        if (y < top + MARK_H) scrollBox.scrollTop = Math.max(0, y - MARK_H);
        else if (y + ROW_H > top + h) scrollBox.scrollTop = y + ROW_H - h;
        return;
      }
    }
  }

  /* ---- selection ---------------------------------------------------------- */
  function cursorIndex() {
    for (var i = 0; i < hits.length; i++) if (hits[i].id === selectedId) return i;
    return -1;
  }

  function select(id, keepScroll) {
    if (aiPane && aiPane.id !== id) aiPane = null;   // another passage, another one
    /* The questions are put away for another passage, not for a word: a word
       looked up and opened in the dictionary is a step aside, and ← Back
       should find them beside the passage still, as it finds the Vietnamese. */
    if (quizOpen && quizOpen !== id && passageOrNothing(byId[id])) quizOpen = null;
    selectedId = id;
    if (onPassage() && !aiPane) restoreAiPane(byId[id]);
    /* One id space for three kinds of thing, so what comes back is checked
       against what the view can draw. A word selected while the passages were
       on screen was handed to the passage renderer, which read a passage's
       text off a word and threw — leaving the pane cleared and empty. */
    if (onPassage()) selectedRead = passageOrNothing(byId[id]);
    /* Picked out of the Questions tab, the questions are the errand: the pane
       is open before it is asked for, because asking again for the thing just
       chosen is a step with nothing at the end of it. */
    if (view === "quiz" && hasQuiz(selectedRead)) quizOpen = selectedRead.id;
    if (view === "book") { selectedBook = bookOrNothing(byId[id]); openChapter = 0; }
    var ns = windowBox.querySelectorAll(".hit");
    for (var i = 0; i < ns.length; i++) {
      var e = hits[Number(ns[i].dataset.i)];
      ns[i].setAttribute("aria-current", String(!!e && e.id === selectedId));
    }
    if (!keepScroll) {
      var at = cursorIndex();
      if (at > -1) scrollToIndex(at);
    }
    drawDetail();
    syncAlpha();
  }

  function step(d) {
    if (!hits.length) return;
    var at = cursorIndex();
    var next = at < 0 ? (d > 0 ? 0 : hits.length - 1) : at + d;
    if (next < 0 || next >= hits.length) return;
    select(hits[next].id);
    paint(true);
  }

  function showDetail() {
    document.body.dataset.view = "detail";
    var box = detailBox();
    if (box) box.scrollTop = 0;
    restorePlace();
    keepOpen();      // this is the moment something becomes what is open
  }

  /* ---- A–Z rail ----------------------------------------------------------- */
  function jumpTo(letter) {
    if (query) { qInput.value = ""; query = ""; refresh(); }
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].mark === letter.toUpperCase()) {
        scrollBox.scrollTop = rows[i].y;
        paint(true);
        return;
      }
    }
  }
  function syncAlpha() {
    var cur = selectedId && byId[selectedId] ? byId[selectedId]._w.charAt(0) : "";
    var ns = document.querySelectorAll(".alpha button");
    for (var i = 0; i < ns.length; i++) {
      ns[i].setAttribute("aria-current", String(ns[i].dataset.l === cur));
    }
  }

  /* ---- detail pane -------------------------------------------------------- */
  /* The Passages tab and the Questions tab are two windows onto the same
     thing: a passage, open to be read. Everything about having one open — the
     place kept in it, the mark, the highlights, where the search box lives,
     the menu over it — is the same in both, and asks this rather than naming
     one of them. What differs is the list on the left and what is offered to
     be added, and those name the tab outright. */
  function onPassage() { return view === "read" || view === "quiz"; }

  function passageOrNothing(x) { return x && x.paras ? x : null; }
  function hasQuiz(x) { return !!(x && x.paras && String(x.quiz || "").trim()); }
  function bookOrNothing(x) { return x && x.chapters ? x : null; }

  function drawDetail() {
    hideLookup();
    var host = document.getElementById("detail-inner");
    host.textContent = "";
    // a passage runs the full width; an entry keeps a narrower measure
    var wide = (onPassage() && selectedRead)
      || (view === "book" && selectedBook && openChapter)
      || soloView();
    host.className = "detail-inner" + (wide ? " wide" : "");
    if (view === "match") {
      host.appendChild(matchView());
      return;
    }
    document.body.dataset.sit = view === "test" && testBig() ? "on" : "off";
    if (view === "test") {
      host.appendChild(testView());
      if (host.querySelector(".sit")) host.className = "detail-inner sitting";
      return;
    }
    if (view === "translate") {
      host.appendChild(translateView());
      paintTranslation();      // it fills nodes by id, so only once they are in
      return;
    }
    if (onPassage()) {
      var panes = rightPanes(selectedRead);
      if (selectedRead && panes.length) {
        // the columns want the whole pane: the margin a single column reads
        // better for is a strip of nothing between the last of them and the edge
        host.className = "detail-inner wide split";
        var split = el("div", "readsplit");
        split.appendChild(readingView(selectedRead));
        if (panes.length > 1 && tightWindow()) {
          /* No room for three columns of prose, so the two that would share
             the right-hand one take turns in it instead. Three columns none
             of which can hold a line is worse than two that can. */
          split.dataset.panes = "1";
          split.appendChild(paneSplitter("ai"));
          split.appendChild(sharedPane(selectedRead, panes));
          /* Which pane is actually standing there, for the stylesheet. The
             questions and the translation want different widths and stop
             standing beside the passage at different widths, and the grid
             cannot tell them apart from the number of them. */
          split.dataset.pane = rightTab;
        } else {
          split.dataset.panes = String(panes.length);
          split.dataset.pane = panes.join(" ");
          panes.forEach(function (which) {
            split.appendChild(paneSplitter(which));
            split.appendChild(paneView(which, selectedRead, null));
          });
        }
        host.appendChild(split);
      } else {
        host.appendChild(selectedRead ? readingView(selectedRead) : blankView());
      }
      restorePlace();
      return;
    }
    if (view === "book") {
      host.appendChild(selectedBook ? bookView(selectedBook) : blankView());
      if (host.querySelector(".readsplit")) host.className = "detail-inner wide split";
      restorePlace();
      return;
    }
    if (cameFrom) host.appendChild(backRow());
    var e = byId[selectedId];
    if (e && !e.senses) e = null;            // a passage id left over from the other view
    host.appendChild(e ? entryView(e) : blankView());
  }

  function entryView(e) {
    var art = el("article", "entry");

    /* The arrows and the count that stood here said what the ← and → keys
       already do, on every entry, forever. What belongs on an entry is what
       can be done to that entry, and it lives behind the one button so that
       the next thing that can be done to it has somewhere to go. */
    if (mayAdd()) {
      var nav = el("div", "entry-nav");
      nav.appendChild(el("span", "grow"));
      nav.appendChild(entryMenu(e));
      art.appendChild(nav);
    }

    var head = el("div", "entry-head");
    head.appendChild(el("h1", "headword", e.word));
    if (canSpeak()) head.appendChild(sayButton(e.word));
    if (e.pos) head.appendChild(el("span", "pos-big", e.pos + "."));
    if (e.ipa) head.appendChild(el("span", "ipa", e.ipa));
    head.appendChild(el("span", "kind", kindOf(e)));
    if (e.mine) head.appendChild(el("span", "kind kind-mine", "Added by me"));
    if (e.mine && canWriteSheet()) {
      head.appendChild(el("span", "kind" + (e.inSheet ? " kind-sheet" : ""),
        e.inSheet ? "In the sheet" : "Not in the sheet"));
    }
    art.appendChild(head);
    if (e.note) art.appendChild(el("p", "note", e.note));

    var ol = el("ol", "senses");
    e.senses.forEach(function (s, i) {
      var li = el("li", "sense" + (e.senses.length > 1 ? "" : " solo"));
      if (e.senses.length > 1) li.appendChild(el("span", "num", String(i + 1)));
      var body = el("div", "body");
      if (s.def) body.appendChild(defNode(s.def));
      if (s.eg && s.eg.length) {
        var egs = el("div", "egs");
        s.eg.forEach(function (x) { egs.appendChild(el("p", "eg", x)); });
        body.appendChild(egs);
      }
      if (s.vi) body.appendChild(el("p", "vi", s.vi));
      li.appendChild(body);
      ol.appendChild(li);
    });
    art.appendChild(ol);

    var rel = relatedOf(e);
    if (rel.length) {
      var box = el("div", "related");
      box.appendChild(el("h2", null, e.type === "compare" ? "Easily mixed up with"
        : e.type === "phrasal" ? "Same verb" : "Same root"));
      var ul = el("ul");
      rel.forEach(function (x) {
        var li = el("li");
        var b = el("button");
        b.type = "button";
        b.appendChild(document.createTextNode(x.word));
        if (x.pos) b.appendChild(el("span", "pos", x.pos));
        b.addEventListener("click", function () { select(x.id); showDetail(); });
        li.appendChild(b);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      art.appendChild(box);
    }

    return art;
  }

  /* A button that drops a small menu, closing on Escape or a click elsewhere. */
  function makeMenu(glyph, label) {
    var wrap = el("div", "menu-wrap");
    var trigger = el("button", "iconbtn", glyph);
    trigger.type = "button";
    trigger.title = label;
    trigger.setAttribute("aria-label", label);
    trigger.setAttribute("aria-haspopup", "true");
    trigger.setAttribute("aria-expanded", "false");

    var menu = el("div", "menu");
    menu.hidden = true;

    function close() {
      menu.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      document.removeEventListener("click", onAway, true);
      document.removeEventListener("keydown", onKey, true);
    }
    function onAway(ev) { if (!wrap.contains(ev.target)) close(); }
    function onKey(ev) { if (ev.key === "Escape") { close(); trigger.focus(); } }

    trigger.addEventListener("click", function () {
      if (menu.hidden) {
        menu.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
        document.addEventListener("click", onAway, true);
        document.addEventListener("keydown", onKey, true);
      } else {
        close();
      }
    });

    wrap.appendChild(trigger);
    wrap.appendChild(menu);
    return { wrap: wrap, menu: menu, trigger: trigger, close: close };
  }

  /* Destructive actions live behind a menu rather than sitting in the entry,
     where they are one stray click away. */
  function entryMenu(e) {
    var m = makeMenu("☰", "Options for this entry");
    var edit = el("button", "menu-item", "Edit word");
    edit.type = "button";
    edit.id = "entry-edit";
    edit.addEventListener("click", function () {
      m.close();
      openEdit(e);
    });
    m.menu.appendChild(edit);
    // only a word of my own is mine to delete; the sheet's are the sheet's
    if (e.mine) {
      var del = el("button", "menu-item danger", "Delete this word");
      del.type = "button";
      del.addEventListener("click", function () {
        m.close();
        removeEntry(e);
      });
      m.menu.appendChild(del);
    }
    return m.wrap;
  }

  /* ---- a dictionary you can keep open while reading ---------------------- */
  /* On the Passages tab the search box searches the passages, so looking a
     word up used to mean leaving what you were reading. This floats over it
     instead: type, pick, read, drag it out of the way. */
  var POP_KEY = "engrowdict:pop:v1";
  var popEl = null, popPicked = null, popHits = [], popAt = -1;
  /* Where the reader dragged the window to, read once and kept here: the
     place is consulted on every draw, and a store read per keystroke to
     learn something that only changes when a drag ends is a store read
     nobody needed. Undefined until it has been looked for. */
  var popPut;

  function popOpen() { return !!popEl && !popEl.hidden; }

  /* Whether the bar is carrying the lookup box. It does so on the Passages tab
     on a window wide enough to hold the list beside the passage — which is
     where the tab's own search box has moved into the list, leaving the middle
     of the bar free for the thing the Dictionary tab keeps there: a box to
     look a word up in. Narrower than that, the passage search is still in the
     bar and there is no room for a second one, so the button stands instead. */
  function lookupBarOn() {
    return !!(lookupBox && lookupBox.parentNode);
  }

  /* The box the reader is typing a lookup into. The window keeps one of its
     own for when the bar has none, and only ever one of the two is on screen,
     so there is nothing to keep in step. */
  function popQ() {
    return lookupBarOn() ? document.getElementById("lk-q")
      : document.getElementById("pd-q");
  }

  function buildPopDict() {
    var w = el("div", "popdict");
    w.id = "popdict";
    w.hidden = true;

    var head = el("div", "pd-head");
    head.appendChild(el("span", "pd-title", "Look up"));
    var x = el("button", "pd-x", "×");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.addEventListener("click", closePopDict);
    head.appendChild(x);
    w.appendChild(head);

    var sbox = el("div", "pd-search");
    sbox.id = "pd-search";
    var inp = el("input");
    inp.id = "pd-q";
    inp.type = "search";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.placeholder = "Look a word up…";
    inp.setAttribute("aria-label", "Search the dictionary");
    inp.addEventListener("input", function () {
      popPicked = null; popAt = -1; drawPopDict();
    });
    inp.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") { ev.stopPropagation(); closePopDict(); }
    });
    /* The window is a list of words and the keys that walk a list of words are
       the arrow keys — the same two that walk the list on the Dictionary tab,
       so nothing new has to be learnt to stay off the mouse. Taken on the
       window rather than on the box you type in, because after picking a word
       the focus is on a button in here somewhere, and the keys should still
       work. Stopped here rather than left to the page's own handler to notice
       it was already dealt with: that one asks whether the default was
       prevented, and a window over a passage saying "these are mine" is the
       plainer thing to say than a note left for somebody else to read. */
    w.addEventListener("keydown", function (ev) {
      var d = ev.key === "ArrowDown" ? 1 : ev.key === "ArrowUp" ? -1 : 0;
      if (d) { ev.preventDefault(); ev.stopPropagation(); popStep(d); return; }
      if (ev.key === "Enter" && !popPicked && popHits.length) {
        ev.preventDefault();
        ev.stopPropagation();
        popPicked = popHits[popAt < 0 ? 0 : popAt];
        drawPopDict();
      }
    });
    sbox.appendChild(inp);
    w.appendChild(sbox);

    var body = el("div", "pd-body");
    body.id = "pd-body";
    w.appendChild(body);

    // dragged by its header, and it stays where you put it
    var drag = null;
    head.addEventListener("mousedown", function (ev) {
      if (ev.target === x) return;
      drag = { x: ev.clientX - w.offsetLeft, y: ev.clientY - w.offsetTop };
      ev.preventDefault();
    });
    document.addEventListener("mousemove", function (ev) {
      if (!drag) return;
      var at = inWindow(ev.clientX - drag.x, ev.clientY - drag.y, w);
      w.style.left = at.left + "px";
      w.style.top = at.top + "px";
      w.style.right = "auto";
      w.style.bottom = "auto";
    });
    document.addEventListener("mouseup", function () {
      if (!drag) return;
      drag = null;
      popPut = { left: w.style.left, top: w.style.top };
      try {
        localStorage.setItem(POP_KEY, JSON.stringify(popPut));
      } catch (err) { /* ignore */ }
    });
    return w;
  }

  /* A corner pulled back inside the window. The whole of it, not a strip of
     the header: a window you can see the edge of is a window you can drag
     again, and one hanging off the bottom by its title bar is not. */
  function inWindow(left, top, w) {
    var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
    var maxL = vw - (w.offsetWidth || 360) - 6;
    var maxT = vh - (w.offsetHeight || 200) - 6;
    return {
      left: Math.round(Math.min(Math.max(6, left), Math.max(6, maxL))),
      top: Math.round(Math.min(Math.max(6, top), Math.max(6, maxT)))
    };
  }

  /* Where the window is drawn, worked out afresh every time it is opened and
     every time the window it floats in changes size.

     Dragging it keeps the place it was put, because that was a decision and
     the reader should not have to make it twice. But a place is a pair of
     numbers from the screen it was chosen on, and a window dragged to the
     right-hand edge of a wide screen is a window nobody can find on a narrow
     one — off the side, drawn where it always was, invisible and still taking
     the keystrokes. So what is kept is the intention, and where it lands is
     that intention pulled back inside whatever window there is now. Widen the
     page again and it goes back where it was put.

     Narrower than the phone rule, nothing is kept at all: there the stylesheet
     lays the window along the bottom edge, the only place it fits, and an
     inline left from a drag on a desktop would quietly override it — which is
     narrowScreen(), the same width the stylesheet changes its mind at. */
  function popHome() {
    if (!popEl || popEl.hidden) return;
    if (popPut === undefined) {
      try { popPut = JSON.parse(localStorage.getItem(POP_KEY) || "{}"); }
      catch (err) { popPut = null; }
    }
    var put = narrowScreen() ? null : popPut;
    if (!put || !put.left) {
      popEl.style.left = "";
      popEl.style.top = "";
      popEl.style.right = "";
      popEl.style.bottom = "";
      return;
    }
    var at = inWindow(parseFloat(put.left) || 0, parseFloat(put.top) || 0, popEl);
    popEl.style.left = at.left + "px";
    popEl.style.top = at.top + "px";
    popEl.style.right = "auto";
    popEl.style.bottom = "auto";
  }

  /* One walk, whichever half of the window is showing. On the results it moves
     the mark down the list; on an entry it turns the page to the word before
     or after it, which is what the arrows do on the Dictionary tab and what a
     reader flipping through the results of one search expects. */
  function popStep(d) {
    if (!popHits.length) return;
    var next = popAt < 0 ? (d > 0 ? 0 : popHits.length - 1) : popAt + d;
    if (next < 0 || next >= popHits.length) return;
    popAt = next;
    if (popPicked) popPicked = popHits[popAt];
    drawPopDict();
    var on = document.querySelector("#pd-body .pd-hit[aria-current='true']");
    // jsdom has no scrollIntoView, and the tests are what say this works
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest" });
  }

  /* Drawn, then settled. What is in the window decides how tall it is, and
     how tall it is decides whether the corner it was put at still leaves the
     whole of it on the screen — so the one follows the other, on every draw
     and not only when it opens. */
  function drawPopDict() {
    fillPopDict();
    popHome();
  }

  function fillPopDict() {
    var body = document.getElementById("pd-body");
    var inp = popQ();
    var sbox = document.getElementById("pd-search");
    if (sbox) sbox.hidden = lookupBarOn();
    body.textContent = "";

    /* Ranked before the branch, not inside it. A word selected in the passage
       opens this straight on its entry, and the results it came out of are
       what the arrows walk from there — worked out here, once, so both halves
       of the window are looking at the same list. */
    var q = norm(inp.value.trim());
    popHits = q ? rankEntries(q, entries, 40, true) : [];
    if (popAt >= popHits.length) popAt = popHits.length - 1;
    if (popPicked && popAt < 0) {
      for (var k = 0; k < popHits.length; k++) {
        if (popHits[k].id === popPicked.id) { popAt = k; break; }
      }
    }

    if (popPicked) {
      var back = el("button", "pd-back", "‹ results");
      back.type = "button";
      back.addEventListener("click", function () { popPicked = null; drawPopDict(); });
      body.appendChild(back);
      body.appendChild(popEntry(popPicked));
      return;
    }

    if (!q) {
      body.appendChild(el("p", "pd-note",
        "Type a word, or select one in the passage behind. This searches "
        + "headwords; the Dictionary tab searches the meanings too."));
      return;
    }
    var found = popHits;
    if (!found.length) {
      body.appendChild(el("p", "pd-note", "Nothing in the notebook matches that."));
      return;
    }
    var list = el("ul", "pd-hits");
    found.forEach(function (e, i) {
      var li = el("li");
      var b = el("button", "pd-hit");
      b.type = "button";
      // the same mark the list on the Dictionary tab puts on the row it is on
      if (i === popAt) b.setAttribute("aria-current", "true");
      // same marking as the list on the dictionary tab
      var line = el("span", "pd-w");
      markUp(line, e.word, q);
      if (e.pos) line.appendChild(el("i", null, e.pos));
      b.appendChild(line);
      var pvia = viaFor(e, q);
      if (pvia) b.appendChild(viaNode("pd-via", pvia, q));
      var vi = el("span", "pd-vi");
      markUp(vi, glossOf(e), q);
      b.appendChild(vi);
      b.addEventListener("click", function () {
        popPicked = e; popAt = i; drawPopDict();
      });
      li.appendChild(b);
      list.appendChild(li);
    });
    body.appendChild(list);
  }

  function popEntry(e) {
    var box = el("div", "pd-entry");
    var h = el("div", "pd-head-word");
    h.appendChild(el("span", "pd-hw", e.word));
    if (canSpeak()) h.appendChild(sayButton(e.word));
    if (e.pos) h.appendChild(el("span", "pd-pos", e.pos + "."));
    if (e.ipa) h.appendChild(el("span", "pd-ipa", e.ipa));
    box.appendChild(h);
    e.senses.forEach(function (sn, i) {
      // with no number there is only one child, so the grid must be one track
      var s = el("div", "pd-sense" + (e.senses.length > 1 ? "" : " solo"));
      if (e.senses.length > 1) s.appendChild(el("span", "pd-num", String(i + 1)));
      var col = el("div");
      if (sn.def) col.appendChild(defNode(sn.def));
      if (sn.vi) col.appendChild(el("p", "vi", sn.vi));
      s.appendChild(col);
      box.appendChild(s);
    });
    var full = el("button", "btn", "Open in the dictionary");
    full.type = "button";
    full.addEventListener("click", function () {
      markPlace();
      closePopDict();
      view = "vocab";
      selectedId = e.id;
      selectedRead = null;
      query = "";
      if (qInput) qInput.value = "";
      syncViewButtons();
      refresh();
      select(e.id);
      showDetail();
    });
    box.appendChild(full);
    return box;
  }

  function openPopDict(prefill, typing) {
    if (!popEl) {
      popEl = buildPopDict();
      document.getElementById("app").appendChild(popEl);
      /* The window it floats in can change size under it — a laptop docked to
         a monitor, a phone turned on its side, a browser window dragged
         narrower while the window is open. Each of those moves where the
         corner it was put at is. */
      window.addEventListener("resize", popHome);
    }
    popEl.hidden = false;
    var inp = popQ();
    if (prefill != null) { inp.value = prefill; popPicked = null; popAt = -1; }
    drawPopDict();
    /* Pressing the button, or d, is asking to be taken to the box, and taking
       the old contents with the caret is how you type over them without having
       to clear them first.

       Typing in the box is also what opens the window now, and there the
       reader is already in it, mid-word. Reaching back to select what they
       have just typed makes the next letter replace it: type "i", watch it
       highlight, type "n", and all you have is "n". */
    if (!typing) {
      inp.focus();
      inp.select();
    }
    syncPopButton();
  }

  function closePopDict() {
    if (popEl) popEl.hidden = true;
    syncPopButton();
  }

  function syncPopButton() {
    var b = document.getElementById("popdict-btn");
    if (!b) return;
    b.hidden = view !== "read" || lookupBarOn();
    b.setAttribute("aria-pressed", String(popOpen()));
    b.className = popOpen() ? "btn btn-primary" : "btn";
  }

  /* ---- where you got to, and the way back ---------------------------------

     A passage runs longer than a screen, so leaving one and coming back used
     to mean hunting for the line you had reached. How far down you were is
     kept per passage — and per chapter of a book — and put back when it opens
     again. A fraction of the way down rather than a count of pixels: the same
     passage is a different height on a phone.

     The other half of the same problem: looking a word up from a passage took
     you to the Dictionary tab and left the passage behind. Where you were is
     marked before the jump, and the entry carries a button back to it. */
  var PLACE_KEY = "engrowdict:place:v1";
  var places = null, placeTimer = 0, cameFrom = null;

  function detailBox() { return document.querySelector(".detail"); }

  function readPlaces() {
    if (places) return places;
    try { places = JSON.parse(localStorage.getItem(PLACE_KEY) || "{}"); }
    catch (err) { places = {}; }
    if (!places || typeof places !== "object") places = {};
    return places;
  }

  /* What the pane is showing, if it is showing something you read at all. */
  function placeKey() {
    if (onPassage() && selectedRead) return "r:" + selectedRead.id;
    if (view === "book" && selectedBook && openChapter) {
      return "b:" + selectedBook.slug + ":" + openChapter;
    }
    return "";
  }

  /* The paragraphs of whatever is being read, passage or chapter — both are
     drawn by the same readingView, so one selector finds either. */
  function proseNodes() {
    return document.querySelectorAll(".detail .prose > *");
  }

  /* Where the top of the reading area is standing, as a paragraph and how far
     through it — the same measure the Vietnamese column is kept in step by.

     A fraction of the scroll height was what this used to keep, and a fraction
     only means anything while the height does not change. It changes: the
     translation column opens beside the passage and the text narrows, the
     divider is dragged, the fonts arrive, the window is resized. Every one of
     those moved the line the reader was put back to. A paragraph is the same
     paragraph at any width. */
  function topMark(box) {
    var ns = proseNodes();
    if (!ns.length) return null;
    var head = document.querySelector(".detail .read-head");
    var from = head ? head.getBoundingClientRect().bottom
      : box.getBoundingClientRect().top;
    var got = anchorIndex(ns, from);
    if (!got) return null;
    return { p: got.i, into: Math.round(got.into * 1000) / 1000 };
  }

  function savePlace() {
    var key = placeKey(), box = detailBox();
    if (!key || !box) return;
    var room = box.scrollHeight - box.clientHeight;
    if (room <= 0) return;                  // nothing to scroll, nothing to keep
    var all = readPlaces();
    /* Kept wherever the reader is, the top and the bottom included. Those two
       used to be dropped — the top is where it opens anyway, and the end has
       been read — but "put me back where I was" is the whole of what this is
       for, and a reader who went to the end to check something and came back
       to find the passage rewound was not helped by the cleverness. */
    var mark = topMark(box);
    all[key] = mark || { at: Math.round((box.scrollTop / room) * 1000) / 1000 };
    try { localStorage.setItem(PLACE_KEY, JSON.stringify(all)); } catch (err) { /* quota */ }
  }

  /* Called every time the pane is redrawn, so a passage with nothing kept for
     it starts at the top rather than wherever the last one was left. */
  function restorePlace() {
    var key = placeKey(), box = detailBox();
    if (!key || !box) return;
    var at = readPlaces()[key];
    var to = down(box, at);
    box.scrollTop = to;
    // The page's fonts are swapped in when they arrive, and the passage is a
    // different height once they are: on a cold load the line the reader
    // stopped at has moved by then. Put it back a second time, unless they
    // have taken over the scrolling themselves in the meantime.
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(function () {
        if (placeKey() !== key || Math.abs(box.scrollTop - to) > 4) return;
        box.scrollTop = down(box, at);
      });
    }
  }

  /* A place put back. Anything written by an older copy of the page is a bare
     fraction, and is still read. */
  function down(box, mark) {
    var room = box.scrollHeight - box.clientHeight;
    if (room <= 0) return 0;
    var at = mark;
    if (mark && typeof mark === "object") {
      var node = proseNodes()[mark.p];
      if (node) {
        var r = node.getBoundingClientRect();
        var head = document.querySelector(".detail .read-head");
        var from = head ? head.getBoundingClientRect().bottom
          : box.getBoundingClientRect().top;
        var want = box.scrollTop + (r.top - from) + (mark.into || 0) * r.height;
        return Math.max(0, Math.min(room, Math.round(want)));
      }
      at = mark.at;                  // that paragraph is gone; the fraction will do
    }
    return at ? Math.max(0, Math.min(room, Math.round(at * room))) : 0;
  }

  /* ---- the top bar, out of the way while reading -------------------------

     Wide enough and the tabs, the search and the buttons sit on one line and
     cost nothing. On a phone they are three lines deep over the column of text
     the page was opened for, so it gets out of the way while the text is read.

     How it gets out of the way matters more than that it does. Folding it out
     of the layout moved the passage as well, which is two things moving at
     once for one gesture — so on a narrow screen the bar is lifted out of the
     flow altogether and the passage scrolls under it, the way a phone browser
     does with its own toolbar. The bar then follows the scroll one pixel for
     one pixel, and when the scrolling stops it settles the short way, either
     fully there or fully gone. Nothing else moves at any point. */
  var lastScroll = 0;
  var barOff = 0;
  var barSettle = 0;
  var NARROW = 760;

  function narrowScreen() {
    return window.innerWidth <= NARROW;
  }

  function topBar() {
    return document.querySelector(".top");
  }

  /* ---- whether the page on the server is still this page -------------------

     A browser keeps what it was given for as long as it was told to, and a
     service worker keeps it longer than that. So a reader can be looking at
     a page that was put right days ago, pressing the thing that was fixed
     and watching it do what it used to do — and nothing on the screen says
     which of the two they have. They reload, and reloading asks the cache,
     and the cache is the thing that is wrong.

     The build writes what it built into the page and, separately, into a
     file beside it. The page fetches that file and compares. Two strings:
     different means somebody has deployed since this tab opened, and the
     tab says so rather than leaving it to be worked out.

     Asked when the page opens and whenever it is come back to, which is when
     a reader has been away long enough for a deploy to have happened. Not on
     a timer: a page left open overnight does not need to have asked four
     hundred times by morning. */
  var BUILD_EVERY = 60000;
  var buildAsked = 0;

  function thisBuild() {
    var m = document.querySelector('meta[name="build"]');
    return (m && m.content) || "";
  }

  function watchBuild() {
    if (MODE !== "static" || !thisBuild()) return;
    function look() {
      var now = Date.now();
      if (document.hidden || now - buildAsked < BUILD_EVERY) return;
      buildAsked = now;
      /* With a question on the end, so the service worker lets it past and
         the browser has nothing of its own to answer it with. */
      fetch("build.txt?ts=" + now, { cache: "no-store" }).then(function (r) {
        return r.ok ? r.text() : "";
      }).then(function (said) {
        var there = String(said || "").trim();
        if (!there || there === thisBuild()) return;
        banner("A newer version of this page has been published. What you "
          + "are looking at is the copy your browser kept.", "Reload", freshStart);
      }, function () { /* offline: the page it has is the page there is */ });
    }
    look();
    window.addEventListener("focus", look);
  }

  /* Let go of what is being held, and then go back for it. Reloading on its
     own asks the cache, and the cache is what is wrong. */
  function freshStart() {
    function go() { location.reload(); }
    if (!navigator.serviceWorker || !navigator.serviceWorker.getRegistrations) {
      go();
      return;
    }
    navigator.serviceWorker.getRegistrations().then(function (all) {
      return Promise.all(all.map(function (r) { return r.unregister(); }));
    }).then(go, go);
  }

  /* ---- the screen a phone has left once the keyboard is up ----------------

     A phone is 640 points tall and the keyboard takes 300 of them, with
     another 45 for the strip of suggestions above it. What was left for the
     list was the bar, the tabs, the A-to-Z strip, the filters and the line
     that counts the matches — about 290 points of furniture — and then one
     row of the answer. A reader typing a word was being shown everything
     except the words.

     So while the keyboard is up, the things that are not the answer go. The
     name of the page and the buttons beside it are not what was asked for.
     The A-to-Z strip is the other way of finding a word, not this one. The
     filters narrow a list nobody can see yet, and they are two rows deep. The
     box being typed in stays, the tabs stay — a search wants to say which
     thing it is searching — and so does the count, which is the first part of
     the answer to arrive.

     Hung on the keyboard rather than on the box having focus, which is the
     same thing to a reader and not the same thing at all to a finger: a tap
     on a row blurs the box first, and furniture coming back at that moment
     would slide the row out from under the thumb and land the tap on its
     neighbour. The keyboard is still up at that point, and still up until
     after the tap has been dealt with. */
  var KEYS_UP = 0.75;   /* of the window: below this much left, it is up */

  function watchKeys() {
    var vv = window.visualViewport;
    if (!vv || !vv.addEventListener) return;
    function settle() {
      /* The visual viewport is what is left after the keyboard; the window is
         what there would be without one. Their ratio says the keyboard is up
         without asking the browser a question it has no answer for. */
      var up = narrowScreen()
        && vv.height > 0
        && vv.height < (window.innerHeight || vv.height) * KEYS_UP;
      if (up === (document.body.dataset.keys === "up")) return;
      if (up) document.body.dataset.keys = "up";
      else delete document.body.dataset.keys;
      measureBar();          // the bar is a row shorter without the buttons
    }
    vv.addEventListener("resize", settle);
    settle();
  }

  /* The bar's own height, given to the stylesheet: the passage is padded by it
     so that the first line starts below the bar and the rest reads under it. */
  function measureBar() {
    var bar = topBar();
    var app = document.getElementById("app");
    if (!bar || !app) return 0;
    var h = bar.offsetHeight;
    if (h) app.style.setProperty("--bar-h", h + "px");
    return h;
  }

  function setBarOff(px, settling) {
    var bar = topBar();
    if (!bar) return;
    barOff = px;
    bar.classList.toggle("settling", !!settling);
    bar.style.transform = px ? "translateY(-" + px + "px)" : "";
    /* How far the bar has gone, for the things pinned below it. The passage's
       own button sits a bar's height down so as not to hide under it; when the
       bar leaves, that height is a gap with nothing above it, and the button
       reads as having drifted into the middle of the prose. */
    var app = document.getElementById("app");
    if (app) app.style.setProperty("--bar-off", px + "px");
  }

  function showTop() {
    if (barSettle) { clearTimeout(barSettle); barSettle = 0; }
    if (barOff) setBarOff(0, true);
  }

  /* Left half shown, it goes back; more than half gone, it goes. */
  function settleBar(h) {
    if (barSettle) clearTimeout(barSettle);
    barSettle = setTimeout(function () {
      barSettle = 0;
      if (barOff <= 0 || barOff >= h) return;
      setBarOff(barOff > h / 2 ? h : 0, true);
    }, 140);
  }

  function watchTop(box) {
    box.addEventListener("scroll", function () {
      var y = box.scrollTop;
      var moved = y - lastScroll;
      lastScroll = y;
      if (!narrowScreen()) { showTop(); return; }
      var h = measureBar();
      if (!h) return;
      // the first screenful is the bar's own: nothing to gain by hiding it there
      if (y <= h) { setBarOff(0, false); return; }
      var next = Math.max(0, Math.min(h, barOff + moved));
      if (next !== barOff) setBarOff(next, false);
      settleBar(h);
    }, { passive: true });
  }

  /* The two columns are the same passage twice, so they are read together: the
     English is what is scrolled and the Vietnamese keeps pace with it, by the
     same fraction of its own length. Not the other way about — looking ahead in
     the translation is exactly the sort of thing you want to do without the
     English being dragged along with it. */
  function syncAiScroll() {
    if (!aiPane) return;
    var box = detailBox(), body = document.getElementById("ai-body");
    if (!box || !body) return;
    var mine = body.scrollHeight - body.clientHeight;
    if (mine <= 0) return;

    /* By the paragraph, not by the fraction. The same paragraph is a different
       height in the two languages and in two columns of different widths, so
       the same fraction down is a different paragraph — which is how the
       translation of C came to be at the top while C itself was halfway down.
       What is level with the top of the English is put level with the top of
       the Vietnamese, and how far into that paragraph the reader is carries
       across with it. */
    var ens = document.querySelectorAll(".readsplit .read .prose > *");
    var vis = body.querySelectorAll(".ai-para");
    var head = document.querySelector(".readsplit .read-head");
    var from = head ? head.getBoundingClientRect().bottom : 0;
    var line = from || box.getBoundingClientRect().top;
    var at = anchorIndex(ens, line);
    if (at && vis[at.i]) {
      var bodyTop = body.getBoundingClientRect().top;

      /* Above the first paragraph neither column is in the prose yet: the
         passage's name stands over there, the same name in Vietnamese over
         here, and the paragraph pairing has nothing to say about either. It
         used to say something anyway — it put paragraph A at the top of the
         Vietnamese while A was still below the fold in the English, which
         pushed the Vietnamese title off the top of its own column and made it
         look as though the title had never been translated at all.

         The two headings are not the same height, so the reader is carried
         through the shorter at the same proportion as the taller: the two
         titles stand at the top together, and A reaches the top of one column
         as it reaches the top of the other. */
      var lead = ens[0].getBoundingClientRect().top - line;
      if (at.i === 0 && lead > 0) {
        var enLead = box.scrollTop + lead;                  // where A begins
        var viLead = body.scrollTop + (vis[0].getBoundingClientRect().top - bodyTop);
        var through = enLead > 0 ? box.scrollTop / enLead : 0;
        body.scrollTop = Math.max(0, Math.min(mine, Math.round(through * viLead)));
        return;
      }

      var here = vis[at.i].getBoundingClientRect();
      var want = body.scrollTop + (here.top - bodyTop) + at.into * here.height;
      body.scrollTop = Math.max(0, Math.min(mine, Math.round(want)));
      return;
    }

    // nothing has been laid out to measure: the same fraction is all there is
    var room = box.scrollHeight - box.clientHeight;
    if (room <= 0) return;
    body.scrollTop = Math.round((box.scrollTop / room) * mine);
  }

  /* Which paragraph the top of the reading area is standing in, and how far
     through it. */
  function anchorIndex(nodes, top) {
    for (var i = 0; i < nodes.length; i++) {
      var r = nodes[i].getBoundingClientRect();
      if (!r.height) continue;
      if (r.bottom > top) {
        return { i: i, into: Math.min(1, Math.max(0, (top - r.top) / r.height)) };
      }
    }
    return null;
  }

  /* ---- the Vietnamese of what has just been selected -----------------------

     The two columns are the same passage twice, so picking a sentence out of
     the English is asking what that sentence says. Whichever sentences the
     selection touches are washed on the other side, and brought into view if
     they were below the fold.

     Sentence for sentence is a guess, and it is worth being plain about which
     one. The model was given a paragraph at a time and never said which of its
     clauses answers which of the English ones. What it does do, translating
     prose rather than summarising it, is keep the sentences: a paragraph of
     four goes over as a paragraph of four. So where both sides count the same
     they are paired off in order, which is nearly always. Where they do not —
     one sentence split in two, or two run together — the count is spread
     across the difference, which lands beside the right words often enough to
     be worth having and never lights fewer than the sentences involved. */
  function proseIndex(node, paras) {
    while (node && node.parentNode) {
      for (var i = 0; i < paras.length; i++) if (paras[i] === node) return i;
      node = node.parentNode;
    }
    return -1;
  }

  /* A full stop is the end of a sentence when something follows it; these are
     the words where it is not. Getting "Mr. Drucker" wrong would move the wash
     a whole sentence off, which is worth four lines of list. */
  var NOT_END = /(^|[\s("'])(mr|mrs|ms|dr|prof|st|jr|sr|vs|etc|no|fig|approx|e\.g|i\.e|u\.s|u\.k)$/i;

  /* A letter with a capital of its own that it is not. Written this way it
     asks nothing of the alphabet, which matters: one column is Vietnamese. */
  function lower(ch) {
    return !!ch && ch.toLowerCase() === ch && ch.toUpperCase() !== ch;
  }

  /* Where each sentence starts and ends. `to` stops before the space that
     follows it, so a wash ends with the words rather than trailing off. */
  function sentences(text) {
    var out = [], at = 0, i = 0;
    while (i < text.length) {
      if (".!?…".indexOf(text.charAt(i)) > -1) {
        while (i + 1 < text.length && ".!?…\"')]”’".indexOf(text.charAt(i + 1)) > -1) i++;
        var stop = i + 1, next = stop;
        while (next < text.length && /\s/.test(text.charAt(next))) next++;
        var runs = next > stop || next >= text.length;
        /* What follows settles it. A sentence starts with a capital, or a
           quotation mark, or nothing at all; a small letter after the stop
           means the stop was an ellipsis — "institutions ... the organ" — or
           the tail of an abbreviation, and the sentence carries on. */
        if (runs && lower(text.charAt(next))) runs = false;
        if (runs && !NOT_END.test(text.slice(at, stop - 1))) {
          if (stop > at) out.push({ from: at, to: stop });
          at = next;
          i = next;
          continue;
        }
      }
      i++;
    }
    if (at < text.length) out.push({ from: at, to: text.length });
    return out;
  }

  /* The Vietnamese goes in a sentence at a time, each in a span of its own, so
     one of them can be washed without the rest of the paragraph coming too. */
  function viInto(host, text) {
    var cuts = sentences(text), at = 0;
    cuts.forEach(function (c) {
      if (c.from > at) host.appendChild(document.createTextNode(text.slice(at, c.from)));
      host.appendChild(el("span", "vs", text.slice(c.from, c.to)));
      at = c.to;
    });
    if (at < text.length) host.appendChild(document.createTextNode(text.slice(at)));
  }

  /* A paragraph's own text. The A/B/C label is not part of it — it was never
     sent to be translated — so it is not counted. */
  function paraText(node) {
    var mark = node.querySelector && node.querySelector(".pmark");
    var text = node.textContent || "";
    return mark ? text.slice((mark.textContent || "").length) : text;
  }

  function offsetIn(para, node, at) {
    var range;
    try {
      range = document.createRange();
      range.selectNodeContents(para);
      range.setEnd(node, at);
    } catch (err) { return -1; }
    var mark = para.querySelector(".pmark");
    /* Never past the front of the paragraph's own words. A point at the very
       start of a lettered paragraph sits before the A, so the count of what
       is in front of it is shorter than the label, and the subtraction went
       negative — which every caller reads as "not in the text at all". It is:
       it is the first character of it. */
    return Math.max(0, range.toString().length
      - (mark ? (mark.textContent || "").length : 0));
  }

  /* Which sentence a point in the text falls in — the one it opens, or, for
     the far end of a selection, the last one it actually reaches into. */
  function sentenceAt(list, at, end) {
    var i;
    if (at < 0) return end ? list.length - 1 : 0;
    if (end) {
      for (i = list.length - 1; i > 0; i--) if (list[i].from < at) return i;
      return 0;
    }
    for (i = 0; i < list.length; i++) if (at < list[i].to) return i;
    return Math.max(0, list.length - 1);
  }


  /* Where the selection sits on the English side, for the Vietnamese to be
     looked for near: the paragraph, and how far through it the middle of the
     selection falls. Null for a selection across paragraphs — a phrase is not
     what one of those is asking about. */
  var aiAnchor = null;

  /* Which sentence a character of a paragraph falls in. */
  function sentenceAtChar(cuts, at) {
    for (var k = 0; k < cuts.length; k++) if (at < cuts[k].to) return k;
    return Math.max(0, cuts.length - 1);
  }

  /* Counted the same is not paired the same. A model that breaks one long
     English sentence in two and runs two short ones together comes out even,
     and every sentence between the two is then paired with its neighbour's
     translation: "determined", at the end of a run-on English sentence about
     Binet, lit the Vietnamese of that sentence's opening clause, because the
     paragraph had five sentences on each side and the fifth pairs with the
     fifth. What each sentence takes of its paragraph says whether the count
     can be trusted: a sentence and its translation are near enough the same
     share of their paragraphs, and a sentence paired with half of another's
     translation is not. */
  function sharesAgree(ens, vcuts, enLen, viLen) {
    if (!enLen || !viLen || ens.length !== vcuts.length) return false;
    for (var k = 0; k < ens.length; k++) {
      var a = (ens[k].to - ens[k].from) / enLen;
      var b = (vcuts[k].to - vcuts[k].from) / viLen;
      if (Math.abs(a - b) > 0.12) return false;
    }
    return true;
  }

  /* A long sentence is a poor answer to one word. Where the exact words cannot
     be found, the clause they fall in is a better answer than the whole
     sentence around it: a list like "cày ruộng, cắt băng từ sông hoặc chèo
     thuyền xuôi dòng suối" answers "tilling" with its first item rather than
     with all three. Only for a sentence long enough to be worth cutting, and
     only where the cut leaves more than one piece to choose between. */
  var CLAUSE_MIN = 14;        // shorter than this is a fragment, not a clause
  var CLAUSE_LONG = 90;       // a sentence shorter than this is answer enough

  function clauseAt(text, cut, want) {
    if (!cut || cut.to - cut.from < CLAUSE_LONG) return null;
    var parts = [], at = cut.from, i;
    for (i = cut.from; i < cut.to; i++) {
      if (",;:—–".indexOf(text.charAt(i)) > -1 && i + 1 - at >= CLAUSE_MIN) {
        parts.push({ from: at, to: i });
        at = i + 1;
      }
    }
    if (!parts.length || cut.to - at >= CLAUSE_MIN) parts.push({ from: at, to: cut.to });
    else parts[parts.length - 1].to = cut.to;
    if (parts.length < 2) return null;
    for (i = 0; i < parts.length; i++) {
      if (want < parts[i].to || i === parts.length - 1) {
        var a = parts[i].from, b = parts[i].to;
        while (a < b && /\s/.test(text.charAt(a))) a++;
        while (b > a && /\s/.test(text.charAt(b - 1))) b--;
        return b > a ? { from: a, to: b } : null;
      }
    }
    return null;
  }

  function litAiParas(range) {
    var body = document.getElementById("ai-body");
    if (!body || !aiPane) return;
    clearPhrases(body);
    aiAnchor = null;
    var vis = body.querySelectorAll(".ai-para");
    var prose = document.querySelector(".readsplit .read .prose");
    var paras = prose ? prose.children : [];
    var from = range ? proseIndex(range.startContainer, paras) : -1;
    var to = range ? proseIndex(range.endContainer, paras) : -1;
    if (to < from) to = from;

    var first = null;
    for (var i = 0; i < vis.length; i++) {
      var on = from > -1 && i >= from && i <= to;
      var spans = vis[i].querySelectorAll(".vs");
      vis[i].classList.toggle("lit", on);
      if (!on) { litSpans(spans, -1, -1); continue; }

      /* The whole paragraph, narrowed at each end by where the selection
         actually starts and stops. A paragraph in the middle of a long
         selection is not narrowed at either. */
      var en = paraText(paras[i]);
      var ens = sentences(en);
      var s0 = i === from ? offsetIn(paras[i], range.startContainer, range.startOffset) : 0;
      var s1 = i === to ? offsetIn(paras[i], range.endContainer, range.endOffset) : en.length;
      if (s0 < 0) s0 = 0;
      if (s1 < s0) s1 = s0;
      if (from === to && en.length) aiAnchor = { p: i, mid: (s0 + s1) / 2 / en.length };

      var vtext = (vis[i].querySelector(".vi") || {}).textContent || "";
      var vcuts = sentences(vtext);
      var pair;
      if (ens.length === spans.length && sharesAgree(ens, vcuts, en.length, vtext.length)) {
        /* Counted the same and shaped the same: paired in order, exactly. */
        pair = { from: sentenceAt(ens, s0, false), to: sentenceAt(ens, s1, true) };
      } else {
        /* Otherwise the index is no measure of anything. The model does not
           spread a difference evenly over a paragraph: it breaks one long
           English sentence in two, at that sentence, and it runs two short
           ones together, at those. Where the words fall in the paragraph is
           the better measure — a long English sentence is a long stretch of
           the Vietnamese too — and it is right on both sides of a break. */
        var span = en.length || 1;
        var v0 = Math.floor(s0 / span * vtext.length);
        var v1 = Math.ceil(s1 / span * vtext.length);
        pair = { from: sentenceAtChar(vcuts, v0),
                 to: sentenceAtChar(vcuts, Math.max(v0, v1 - 1)) };
      }
      if (pair.to < pair.from) pair.to = pair.from;

      /* One word selected, one sentence lit, and that sentence three hundred
         characters long: true, and no use. The clause it falls in is cut out
         instead, unless the exact words turn up later, which is finer still. */
      var narrow = null;
      if (from === to && pair.from === pair.to && aiAnchor && spans.length &&
          countWords(range ? String(range) : "") <= PHRASE_MAX) {
        narrow = clauseAt(vtext, vcuts[pair.from], aiAnchor.mid * vtext.length);
      }
      var got;
      if (narrow) {
        litSpans(spans, -1, -1);
        wrapChars(vis[i].querySelector(".vi"), narrow.from, narrow.to, "vp");
        got = vis[i].querySelector(".vp");
      } else {
        got = spans.length ? litSpans(spans, pair.from, pair.to) : null;
      }
      if (!first) first = got || vis[i];
    }
    if (first) showAiPara(body, first);
  }

  /* ---- the Vietnamese for the very words selected --------------------------

     A sentence is as fine as the pairing above can go: the model translated a
     paragraph at a time and never said which of its words answers which. But
     for a word or two, the card that opens over the selection has already
     found out — it has the notebook's Vietnamese for them, or the
     translator's. If those words are in the Vietnamese paragraph, near where
     the selection sits in the English, they are the answer, and they are lit
     instead of the sentence around them. If they are not — the translator
     chose a different word in context, which happens — the sentence stays
     lit, which is still true, only coarser. */
  var PHRASE_MAX = 4;             // words; past that the selection is the phrase
  var alignRun = 0;

  function alignPhrase(text) {
    var run = ++alignRun;
    if (!aiAnchor || countWords(text) > PHRASE_MAX) return;
    var found = lookupText(text);
    var cands = found ? viCands(found.senses.map(function (s) { return s.vi; })) : [];
    if (cands.length && litAiPhrase(cands)) return;
    machineTranslate(text).then(function (got) {
      if (run !== alignRun) return;          // something else selected since
      litAiPhrase(viCands([got && got.text]));
    }, function () { /* no translator here: the sentence stays lit */ });
  }

  /* The renderings a gloss offers, one by one: "lộ tuổi / thể hiện tuổi" is
     two, "(cuộc/buổi) hẹn" is "hẹn". Longest first, so the fullest rendering
     wins a near tie. */
  function viCands(list) {
    var out = [];
    (list || []).forEach(function (v) {
      String(v || "").replace(/\([^)]*\)/g, " ").split(/[\/,;]/)
        .forEach(function (bit) {
          var t = bit.replace(/\s+/g, " ").trim();
          if (t.length >= 2 && out.indexOf(t) < 0) out.push(t);
        });
    });
    return out.sort(function (a, b) { return b.length - a.length; });
  }

  function isLetter(ch) { return !!ch && ch.toLowerCase() !== ch.toUpperCase(); }

  function litAiPhrase(cands) {
    var body = document.getElementById("ai-body");
    if (!body || !aiAnchor || !cands || !cands.length) return false;
    var vp = body.querySelectorAll(".ai-para")[aiAnchor.p];
    var vi = vp && vp.querySelector(".vi");
    if (!vi) return false;
    var text = vi.textContent, low = text.toLowerCase();
    var want = aiAnchor.mid * text.length;
    /* Near where it should be, not anywhere: a word as common as "của" is in
       every paragraph, and the one wanted is the one beside the reader's. */
    var reach = Math.max(80, text.length * 0.4);
    var best = null;
    for (var c = 0; c < cands.length; c++) {
      var needle = String(cands[c]).toLowerCase();
      if (needle.length < 2) continue;
      for (var i = low.indexOf(needle); i > -1; i = low.indexOf(needle, i + 1)) {
        // whole words only, never the middle of a longer one
        if (isLetter(low.charAt(i - 1)) || isLetter(low.charAt(i + needle.length))) continue;
        var d = Math.abs(i + needle.length / 2 - want);
        if (d > reach) continue;
        if (!best || d < best.d - 12 || (d <= best.d + 12 && needle.length > best.n)) {
          best = { at: i, n: needle.length, d: d };
        }
      }
    }
    if (!best) return false;
    clearPhrases(body);                            // the clause steps back too
    litSpans(vi.querySelectorAll(".vs"), -1, -1);   // and so does the sentence
    wrapChars(vi, best.at, best.at + best.n, "vp");
    var lit = vi.querySelector(".vp");
    if (lit) showAiPara(body, lit);
    return true;
  }

  /* Characters [from, to) of an element's text, each text node's share of them
     in a span of its own. */
  function wrapChars(host, from, to, cls) {
    var walk = document.createTreeWalker(host, 4);   // NodeFilter.SHOW_TEXT
    var seen = 0, t, parts = [];
    while ((t = walk.nextNode())) {
      var len = t.textContent.length;
      var a = Math.max(from, seen), b = Math.min(to, seen + len);
      if (a < b) parts.push({ node: t, a: a - seen, b: b - seen });
      seen += len;
      if (seen >= to) break;
    }
    parts.forEach(function (x) {
      var mid = x.node;
      if (x.a > 0) mid = mid.splitText(x.a);
      if (x.b - x.a < mid.textContent.length) mid.splitText(x.b - x.a);
      var wrap = el("span", cls);
      mid.parentNode.insertBefore(wrap, mid);
      wrap.appendChild(mid);
    });
  }

  function clearPhrases(body) {
    var old = body.querySelectorAll(".vp");
    for (var k = 0; k < old.length; k++) {
      var n = old[k], host = n.parentNode;
      while (n.firstChild) host.insertBefore(n.firstChild, n);
      host.removeChild(n);
      host.normalize();          // the sentence is one text node again
    }
  }

  function litSpans(spans, from, to) {
    var first = null;
    for (var k = 0; k < spans.length; k++) {
      var on = from > -1 && k >= from && k <= to;
      spans[k].classList.toggle("lit", on);
      if (on && !first) first = spans[k];
    }
    return first;
  }

  function dimAiParas() { litAiParas(null); }

  /* Nudged into view, not scrolled to: what the reader is looking at should
     stay where it is if it is already on the screen. */
  function showAiPara(body, para) {
    var box = body.getBoundingClientRect(), at = para.getBoundingClientRect();
    if (at.top >= box.top && at.bottom <= box.bottom) return;
    var want = body.scrollTop + (at.top - box.top)
      - Math.max(12, (box.height - at.height) / 3);
    var room = body.scrollHeight - body.clientHeight;
    body.scrollTop = Math.max(0, Math.min(room, Math.round(want)));
  }

  function watchPlace(box) {
    box.addEventListener("scroll", function () {
      if (placeTimer) return;               // a scroll is hundreds of events
      placeTimer = setTimeout(function () { placeTimer = 0; savePlace(); }, 250);
    }, { passive: true });
  }

  /* What each view was left showing, so that leaving one and coming back to it
     comes back to the passage rather than to the list of them. The companion of
     the place store above: that one knows how far down a passage you were, this
     one knows which passage it was. Neither is any use without the other —
     keeping your place in something you have to go and find again is not
     keeping your place. */
  var OPEN_KEY = "engrowdict:open:v1";
  var opened = null;

  function readOpened() {
    if (opened) return opened;
    try { opened = JSON.parse(localStorage.getItem(OPEN_KEY) || "{}"); }
    catch (err) { opened = {}; }
    if (!opened || typeof opened !== "object") opened = {};
    return opened;
  }

  function keepOpen() {
    var all = readOpened();
    if (onPassage()) {
      /* A slot per tab. They hold the same kind of thing and would fit in
         one, but a passage opened to answer questions on it is not the one
         left open to be read, and coming back to either should find what was
         left there rather than what the other tab did last. */
      var slot = view === "quiz" ? "quiz" : "read";
      if (selectedRead) all[slot] = selectedRead.id; else delete all[slot];
    } else if (view === "book") {
      if (selectedBook) all.book = { id: selectedBook.id, chapter: openChapter || 0 };
      else delete all.book;
    } else return;
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(all)); } catch (err) { /* quota */ }
  }

  function reopen() {
    var all = readOpened();
    if (onPassage()) {
      var was = view === "quiz" ? all.quiz : all.read;
      var got = was && passageOrNothing(byId[was]);
      if (got && (view !== "quiz" || hasQuiz(got))) {
        select(was);
        showDetail();
        return true;
      }
    }
    if (view === "book" && all.book && bookOrNothing(byId[all.book.id])) {
      select(all.book.id);
      if (all.book.chapter) { openChapter = all.book.chapter; drawDetail(); }
      showDetail();
      return true;
    }
    return false;
  }

  /* Where the dictionary was opened from, remembered so it can be got back to. */
  function markPlace() {
    if (onPassage() && selectedRead) {
      cameFrom = { view: view, id: selectedRead.id, chapter: 0,
                   label: selectedRead.title };
    } else if (view === "book" && selectedBook && openChapter) {
      cameFrom = { view: "book", id: selectedBook.id, chapter: openChapter,
                   label: "Chapter " + openChapter + " of " + selectedBook.title };
    } else {
      cameFrom = null;
      return;
    }
    savePlace();
  }

  function goBack() {
    var to = cameFrom;
    if (!to) return;
    cameFrom = null;
    view = to.view;
    selectedRead = null;
    selectedBook = null;
    openChapter = 0;
    query = "";
    if (qInput) qInput.value = "";
    syncViewButtons();
    refresh();
    select(to.id);
    if (to.chapter) { openChapter = to.chapter; drawDetail(); }
    showDetail();
  }

  function backRow() {
    var row = el("div", "back-row");
    var b = el("button", "btn", "← Back to " + cameFrom.label);
    b.type = "button";
    b.id = "back-to-reading";
    b.title = "Back to what you were reading";
    b.addEventListener("click", goBack);
    row.appendChild(b);
    return row;
  }

  /* ---- the divider: drag to resize, click the chevron to fold away -------- */
  var LIST_KEY = "engrowdict:list:v1";
  var LIST_MIN = 240, LIST_MAX = 620, LIST_DEFAULT = 348;

  function listWidth(px) {
    document.documentElement.style.setProperty("--list-w", Math.round(px) + "px");
  }

  function currentListWidth() {
    return parseInt(getComputedStyle(document.documentElement)
      .getPropertyValue("--list-w"), 10) || LIST_DEFAULT;
  }

  function saveListWidth() {
    try {
      var s = JSON.parse(localStorage.getItem(LIST_KEY) || "{}");
      s.w = currentListWidth();
      localStorage.setItem(LIST_KEY, JSON.stringify(s));
    } catch (err) { /* ignore */ }
  }

  function setListOpen(open) {
    document.body.dataset.list = open ? "on" : "off";
    var chev = document.getElementById("fold");
    if (chev) {
      chev.textContent = open ? "‹" : "›";
      chev.title = open ? "Hide the list" : "Show the list";
      chev.setAttribute("aria-label", chev.title);
      chev.setAttribute("aria-expanded", String(open));
    }
    try {
      var s = JSON.parse(localStorage.getItem(LIST_KEY) || "{}");
      s.open = open;
      localStorage.setItem(LIST_KEY, JSON.stringify(s));
    } catch (err) { /* ignore */ }
    paint(true);
  }

  function restoreList() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(LIST_KEY) || "{}"); } catch (err) { s = {}; }
    listWidth(Math.min(LIST_MAX, Math.max(LIST_MIN, s.w || LIST_DEFAULT)));
    setListOpen(s.open !== false);
    // room for the names on a wide screen, icons alone where it is tighter
    setNavOpen(typeof s.nav === "boolean" ? s.nav : (window.innerWidth || 1200) >= 1100);
    paneWidth("ai", s.ai || PANE.ai.def);
    paneWidth("quiz", s.quizw || PANE.quiz.def);
  }

  function buildResizer() {
    var bar = el("div", "resizer");
    bar.id = "resizer";
    bar.setAttribute("role", "separator");
    bar.setAttribute("aria-orientation", "vertical");

    var chev = el("button", "fold", "‹");
    chev.type = "button";
    chev.id = "fold";
    chev.addEventListener("click", function (ev) {
      ev.stopPropagation();
      setListOpen(document.body.dataset.list === "off");
    });
    bar.appendChild(chev);

    var dragging = false;
    function move(ev) {
      if (!dragging) return;
      var work = document.querySelector(".work");
      var railW = document.querySelector(".alpha").offsetWidth || 30;
      var x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - work.getBoundingClientRect().left;
      listWidth(Math.min(LIST_MAX, Math.max(LIST_MIN, x - railW)));
    }
    function stop() {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("resizing");
      saveListWidth();
      paint(true);
    }
    bar.addEventListener("mousedown", function (ev) {
      if (ev.target === chev || document.body.dataset.list === "off") return;
      dragging = true;
      document.body.classList.add("resizing");
      ev.preventDefault();
    });
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", stop);
    bar.addEventListener("touchstart", function (ev) {
      if (ev.target === chev || document.body.dataset.list === "off") return;
      dragging = true;
    }, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", stop);

    // keyboard: the divider is focusable and moves in steps
    bar.tabIndex = 0;
    bar.addEventListener("keydown", function (ev) {
      var now = currentListWidth();
      if (ev.key === "ArrowLeft") listWidth(Math.max(LIST_MIN, now - 24));
      else if (ev.key === "ArrowRight") listWidth(Math.min(LIST_MAX, now + 24));
      else return;
      ev.preventDefault();
      saveListWidth();
      paint(true);
    });
    return bar;
  }

  /* Two views, two tabs — the dictionary and the passages are separate places
     rather than a switch on one place. */
  var TABS = [["vocab", "Dictionary", "tab-dictionary"],
              ["read", "Passages", "tab-passages"],
              ["quiz", "Questions", "tab-questions"],
              ["book", "Books", "tab-books"],
              ["translate", "Translate", "tab-translate"],
              ["match", "Flashcards", "tab-flashcards"],
              ["test", "Test", "tab-test"]];

  /* One stroke weight, one size, drawn the way the search glass in the bar
     above them is. Anything busier reads as pasted on beside type this plain. */
  var ICONS = {
    vocab: '<path d="M2.6 3.4h3.6a2 2 0 0 1 1.8 1.1 2 2 0 0 1 1.8-1.1h3.6v9.2H9.8a2 2 0 0 0-1.8 1 2 2 0 0 0-1.8-1H2.6z"/><path d="M8 4.5v8.1"/>',
    read: '<rect x="3.2" y="2.6" width="9.6" height="10.8" rx="1.6"/><path d="M5.6 5.8h4.8M5.6 8h4.8M5.6 10.2h3"/>',
    book: '<rect x="2.6" y="3" width="3.2" height="10" rx="1"/><rect x="6.4" y="3" width="3.2" height="10" rx="1"/><path d="M10.6 4.3l2.4.6-1.9 8.2-2.4-.6z"/>',
    translate: '<circle cx="8" cy="8" r="5.4"/><path d="M2.7 8h10.6"/><path d="M8 2.6c1.5 1.6 2.3 3.5 2.3 5.4S9.5 12 8 13.4C6.5 12 5.7 9.9 5.7 8s.8-3.8 2.3-5.4z"/>',
    /* A sheet with a question on it: the same page the passages wear, with
       the lines turned into a query rather than a paragraph. */
    quiz: '<rect x="3.2" y="2.6" width="9.6" height="10.8" rx="1.6"/><path d="M6.4 6.2a1.6 1.6 0 1 1 1.9 1.6v1.1"/><path d="M8.3 11.1h.01"/>',
    // two cards, one over the other: a word and what it means
    // a clock: the place where things are done against one
    test: '<circle cx="8" cy="9" r="4.9"/><path d="M8 6.4V9l1.7 1.2M6.4 2.2h3.2M8 2.2v1.9"/>',
    match: '<rect x="2.4" y="4.4" width="7.6" height="9" rx="1.4"/><path d="M6 4.4V3.6a1 1 0 0 1 1-1h5.6a1 1 0 0 1 1 1v7.6a1 1 0 0 1-1 1H10"/>'
  };

  /* The places to be, down the side rather than across the top: the bar was
     already two things wide — where you are and what you are looking for —
     and a fourth place would have been the one that broke it. Collapsed, the
     rail is the icons alone; the choice is remembered. */
  function buildNav() {
    var nav = el("nav", "nav");
    nav.id = "tabs";
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-orientation", "vertical");
    nav.setAttribute("aria-label", "Places");
    TABS.forEach(function (t) {
      var b = el("button", "tab");
      b.type = "button";
      b.id = t[2];
      b.setAttribute("role", "tab");
      b.title = t[1];                       // the label, for when it is hidden
      b.setAttribute("aria-label", t[1]);
      b.dataset.view = t[0];
      var ico = el("span", "ico");
      ico.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" '
        + 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" '
        + 'aria-hidden="true">' + (ICONS[t[0]] || "") + '</svg>';
      b.appendChild(ico);
      b.appendChild(el("span", "lab", t[1]));
      b.addEventListener("click", function () {
        if (view === t[0]) return;
        /* On the way out: which passage, and how far down it. Both, before
           anything is cleared — a moment later there is nothing left to ask. */
        savePlace();
        keepOpen();
        if (t[0] === "vocab") markPlace(); else cameFrom = null;
        /* Going somewhere means wanting to see what is there: a list folded
           away for room while reading is in the way of the place just asked
           for, so it comes back with it. */
        if (t[0] !== "translate" && t[0] !== "match" && t[0] !== "test") setListOpen(true);
        if (t[0] === "test") testFetch();
        view = t[0];
        selectedRead = null;
        selectedBook = null;
        openChapter = 0;
        selectedId = null;
        query = "";
        if (qInput) qInput.value = "";
        showTop();
        syncViewButtons();
        refresh();
        reopen();                 // and on the way in: back to where it was
      });
      nav.appendChild(b);
    });

    var fold = el("button", "nav-fold", "«");
    fold.type = "button";
    fold.id = "nav-fold";
    fold.addEventListener("click", function () {
      setNavOpen(document.body.dataset.nav !== "on");
    });
    nav.appendChild(fold);
    return nav;
  }

  /* Open is icon and word, shut is icon alone. Kept beside the list's own
     width, since both are the same kind of answer: how much room the sides
     are worth to whoever is reading. */
  function setNavOpen(open) {
    document.body.dataset.nav = open ? "on" : "off";
    var fold = document.getElementById("nav-fold");
    if (fold) {
      fold.textContent = open ? "«" : "»";
      fold.title = open ? "Show the icons only" : "Show the names too";
      fold.setAttribute("aria-label", fold.title);
      fold.setAttribute("aria-expanded", String(open));
    }
    try {
      var s = JSON.parse(localStorage.getItem(LIST_KEY) || "{}");
      s.nav = open;
      localStorage.setItem(LIST_KEY, JSON.stringify(s));
    } catch (err) { /* private mode */ }
  }

  /* Which tab is lit, and what the search box says it will search. */
  function syncViewButtons() {
    var strip = document.getElementById("tabs");
    if (strip) {
      var bs = strip.querySelectorAll(".tab");
      for (var i = 0; i < bs.length; i++) {
        bs[i].setAttribute("aria-selected", String(bs[i].dataset.view === view));
        var v = bs[i].dataset.view;
        bs[i].hidden = (v === "read" && !READINGS.length)
          /* A place with nothing in it and no way to put anything there is
             not a place. The questions are there once a passage carries a
             set, or once this copy is one that may write them. */
          || (v === "quiz" && !READINGS.some(hasQuiz) && !mayAdd())
          || (v === "book" && !BOOKS.length && !canAddBooks())
          // the artifact copy has no way out to a translator, so it says so by
          // not offering the place at all
          || (v === "translate" && !canTranslate())
          // a game of matching wants a handful of words with meanings to match
          || (v === "match" && matchSource("all").length < 4)
          // its tests come through the sheet, which the artifact copy cannot reach
          || (v === "test" && MODE !== "static");
      }
    }
    var addRow = document.getElementById("shelf-add");
    if (addRow) addRow.hidden = view !== "book" || !canAddBooks();
    var pubRow = document.getElementById("book-pub-row");
    if (pubRow) pubRow.hidden = !!(addRow && addRow.hidden) || !canPublishBooks();
    document.body.dataset.solo = soloView() ? "on" : "off";
    if (searchBox) searchBox.hidden = soloView();
    if (qInput) {
      qInput.placeholder = onPassage() ? "Search by name or by a word inside…"
        : view === "book" ? "Search by title or author…"
        : "Search a word, a meaning, or Vietnamese…";
    }
    placeSearch();
    placeLookup();
    if (view !== "read" && view !== "book") closePopDict();
    syncPopButton();
  }

  /* The lookup box the bar carries on the Passages tab, in the place the
     Dictionary tab keeps its own search: same place, same look, same job. The
     difference is only where the answers come out. On the Dictionary tab a
     word takes over the page, which is what you want when the word is what you
     came for. Here you came for the passage, so the answers arrive in the
     window that floats over it and the passage stays where it was — which is
     what the button used to open, one click before you could start typing. */
  function buildLookupBox() {
    var box = el("div", "search lookup-bar");
    box.id = "lookup-bar";
    box.innerHTML = '<svg class="glass" viewBox="0 0 16 16" fill="none" '
      + 'stroke="currentColor" stroke-width="1.7" aria-hidden="true">'
      + '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';
    var inp = el("input");
    inp.id = "lk-q";
    inp.type = "search";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.placeholder = "Look a word up…";
    inp.setAttribute("aria-label", "Look a word up in the notebook");
    inp.addEventListener("input", function () {
      popPicked = null;
      popAt = -1;
      /* Typing is the whole of the gesture: nothing to press first, and
         nothing left floating over the passage once the box is empty again. */
      if (!inp.value.trim()) { closePopDict(); return; }
      if (!popOpen()) openPopDict(null, true);
      drawPopDict();
    });
    inp.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") { inp.value = ""; closePopDict(); return; }
      /* The same two keys that walk the list on the Dictionary tab, and the
         same Enter. The window takes these for itself when the focus is
         inside it; out here the focus is not, so they are taken again. */
      var d = ev.key === "ArrowDown" ? 1 : ev.key === "ArrowUp" ? -1 : 0;
      if (d && popOpen()) { ev.preventDefault(); popStep(d); return; }
      if (ev.key === "Enter" && popOpen() && !popPicked && popHits.length) {
        ev.preventDefault();
        popPicked = popHits[popAt < 0 ? 0 : popAt];
        drawPopDict();
      }
    });
    box.appendChild(inp);
    var hk = el("div", "hintkeys");
    hk.appendChild(el("kbd", null, "d"));
    box.appendChild(hk);
    return box;
  }

  /* Searching the passages searches their names and what is written in them,
     and either way the answer is a list of passages — which is the pane on the
     left, not the page. So the box goes where its answers come out, at the top
     of the list it is filtering, and the bar keeps nothing that belongs to a
     reader halfway down a passage.

     Only where that pane is actually beside the passage. Under 760px the open
     passage covers the list, and a box inside something hidden cannot be typed
     into at all; there the bar keeps it, which is what lets a search typed
     over an open passage hand the screen back to the list.

     The same box either way, moved rather than built twice: it carries the
     handlers, the "/" shortcut and whatever is half-typed in it. */
  /* The Books tab reads the way the Passages tab does: the box that finds a
     book sits over the shelf it filters, and the bar keeps its middle for
     looking a word up, which is what you reach for halfway down a chapter. */
  function searchInList() {
    return (onPassage() || view === "book") && !narrowScreen();
  }

  function placeSearch() {
    if (!searchBox || !topRow || !listPane) return;
    var inList = searchInList();
    var want = inList ? listPane : topRow;
    var before = inList ? listPane.firstChild : actsBox;
    if (searchBox.parentNode === want && searchBox.nextSibling === before) return;

    /* Moving a node takes the caret out of it, and this runs on every
       keystroke that changes the view's mind about where the box belongs. */
    var typing = document.activeElement === qInput;
    var at = 0, to = 0;
    if (typing) { at = qInput.selectionStart; to = qInput.selectionEnd; }
    want.insertBefore(searchBox, before);
    searchBox.classList.toggle("in-list", inList);
    if (typing) {
      qInput.focus();
      try { qInput.setSelectionRange(at, to); } catch (err) { /* not a text box */ }
    }
  }

  /* The lookup box takes the room the passage search leaves when it moves into
     the list, and gives it back when it comes out. One rule places both, so
     the bar never carries two search boxes at once, nor none. */
  function placeLookup() {
    if (!lookupBox || !topRow || !actsBox) return;
    var want = searchInList();
    if (want === lookupBarOn()) return;
    if (want) topRow.insertBefore(lookupBox, actsBox);
    else {
      lookupBox.parentNode.removeChild(lookupBox);
      var inp = document.getElementById("lk-q");
      if (inp) inp.value = "";
      closePopDict();
    }
    syncPopButton();
  }

  /* Many definitions lead with the exact form being defined — "be better off:
     to have more money…". The sheet sets that lead-in apart, so the page does
     too. A colon this early is always a lead-in in this data, never a sentence
     break. */
  /* The lead-in, set apart, into whatever is holding the definition. A
     paragraph in an entry, an <em> under a Vietnamese gloss on the card that
     opens over a selection — the same words either way, so the same mark. */
  function defInto(host, text) {
    var i = leadInEnd(text);
    if (i > -1) {
      host.appendChild(el("b", "term", text.slice(0, i)));
      host.appendChild(document.createTextNode(text.slice(i)));
    } else {
      host.textContent = text;
    }
    return host;
  }

  function defNode(text) { return defInto(el("p", "def"), text); }

  /* Related entries: the mixed-up group, the same phrasal verb, or same root. */
  function relatedOf(e) {
    var out = [];
    var i;
    if (e.type === "compare" && e.group) {
      for (i = 0; i < entries.length; i++) {
        var c = entries[i];
        if (c.type === "compare" && c.group === e.group && c.id !== e.id) out.push(c);
      }
      return out;
    }
    if (e.type === "phrasal" && e.verb) {
      for (i = 0; i < entries.length; i++) {
        if (entries[i].type === "phrasal" && entries[i].verb === e.verb && entries[i].id !== e.id) {
          out.push(entries[i]);
        }
      }
      return out.slice(0, 14);
    }
    var stem = e._w.replace(/(ing|ed|ly|ness|ment|tion|sion|ity|ous|ful|less|able|ible|ise|ize)$/, "");
    if (stem.length < 5) return out;
    for (i = 0; i < entries.length; i++) {
      var x = entries[i];
      if (x.id !== e.id && x._w !== e._w && x._w.lastIndexOf(stem, 0) === 0
        && Math.abs(x._w.length - e._w.length) < 7) {
        out.push(x);
        if (out.length >= 10) break;
      }
    }
    return out;
  }

  /* ---- the mark you leave where you stopped -------------------------------

     The place a passage is kept at is where the pane was scrolled to, which is
     the machine remembering for you. This is the other thing: a reader putting
     a finger on a line and saying, that one. It is not where the screen was —
     it is where you were.

     One to a passage, because that is what it is for. Leaving a second would
     make it a highlighter, and the question it answers is where you stopped.

     Placed from the card that opens over a selection. It was a double-click
     first, and a double-click cannot be told from the selection it makes: the
     browser dispatches dblclick after the mouseup that opened the card, so by
     the time the click could say "not that, this" the card was already up.

     The card is the better place anyway. It is already open on the word, it
     already knows where the word is, and a button in it is something a reader
     can see — which a double-click was never going to be. */
  var MARK_KEY = "engrowdict:mark:v1";
  var marks = null;
  /* Where the last selection began, as a paragraph and a count of characters
     into it, for the button in the card to place the dot at. Null whenever the
     selection was not in a passage — the Translate tab shares this card. */
  var markSpot = null;

  function readMarks() {
    if (marks) return marks;
    try { marks = JSON.parse(localStorage.getItem(MARK_KEY) || "{}"); }
    catch (err) { marks = {}; }
    if (!marks || typeof marks !== "object") marks = {};
    return marks;
  }

  function markOf(id) {
    var got = id ? readMarks()[id] : null;
    return (got && typeof got.p === "number") ? got : null;
  }

  function keepMark(id, at) {
    var all = readMarks();
    if (at) all[id] = at; else delete all[id];
    try { localStorage.setItem(MARK_KEY, JSON.stringify(all)); }
    catch (err) { /* private mode: the mark lasts as long as the page does */ }
  }

  function markDot() {
    var d = el("span", "readmark");
    d.setAttribute("role", "button");
    d.tabIndex = 0;
    d.title = "You read to here. Click to take it off.";
    d.setAttribute("aria-label", "The mark you left. Click to take it off.");
    d.addEventListener("click", function (ev) {
      ev.stopPropagation();
      dropMark();
    });
    d.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); dropMark(); }
    });
    return d;
  }

  /* Into a paragraph at a character of its own text, past the A/B/C label,
     splitting whatever text node the count lands inside. */
  function markInto(para, at, node) {
    var label = para.querySelector && para.querySelector(".pmark");
    var walk = document.createTreeWalker(para, 4);   // NodeFilter.SHOW_TEXT
    var seen = 0, t;
    while ((t = walk.nextNode())) {
      if (label && label.contains(t)) continue;
      var len = t.textContent.length;
      if (seen + len >= at) {
        var into = at - seen;
        if (into <= 0) t.parentNode.insertBefore(node, t);
        else if (into >= len) t.parentNode.insertBefore(node, t.nextSibling);
        else t.parentNode.insertBefore(node, t.splitText(into));
        return;
      }
      seen += len;
    }
    para.appendChild(node);                          // past the end of the text
  }

  /* Taken off and put on again wherever it belongs. Redrawing the passage
     would do it as well and would put the reader back at the top of it. */
  function paintMark(prose) {
    if (!prose) return;
    var old = prose.querySelector(".readmark");
    if (old) {
      var host = old.parentNode;
      host.removeChild(old);
      host.normalize();            // the two halves of the split text, rejoined
    }
    var at = markOf(selectedRead && selectedRead.id);
    if (!at) return;
    var para = prose.children[at.p];
    if (para) markInto(para, Math.max(0, at.at), markDot());
  }

  function dropMark() {
    if (!selectedRead) return;
    keepMark(selectedRead.id, null);
    paintMark(document.querySelector(".detail .prose"));
  }

  /* A point in the passage, as a paragraph and a count of characters into it
     — the same anchor the reading place uses, and steady for the same reason:
     it is the text, not the height of it. */
  function spotOf(range) {
    if (!range || view !== "read" || !selectedRead) return null;
    var prose = document.querySelector(".detail .prose");
    if (!prose) return null;
    var p = proseIndex(range.startContainer, prose.children);
    if (p < 0) return null;
    var at = offsetIn(prose.children[p], range.startContainer, range.startOffset);
    return at < 0 ? null : { p: p, at: at };
  }

  /* It carries the dot it will leave, so there is nothing to explain. */
  function markButton(spot) {
    var b = el("button", "markbtn");
    b.type = "button";
    b.id = "mark-here";
    b.title = "Mark how far you have read";
    b.setAttribute("aria-label", "Mark how far you have read");
    b.addEventListener("click", function () {
      if (!selectedRead) return;
      keepMark(selectedRead.id, spot);
      hideLookup();
      var sel = window.getSelection && window.getSelection();
      if (sel) sel.removeAllRanges();
      dimAiParas();
      paintMark(document.querySelector(".detail .prose"));
    });
    return b;
  }


  /* ---- the highlighter ----------------------------------------------------

     The dot above says where you stopped. This says what was worth stopping
     at, and unlike the dot there may be as many as the passage deserves.

     It is kept the way the dot is kept — a paragraph, and characters into it,
     rather than anything about the screen — because that is the only anchor
     that survives the things that move text around: the translation column
     opening beside the passage, the divider being dragged, a phone turning on
     its side, the serif arriving late. An offset into the words is the same
     offset at any width.

     Two ends rather than one, and merged with whatever is already washed
     under them, so highlighting a sentence twice leaves one highlight, and
     highlighting the word after an existing one grows it rather than laying a
     second beside it with a seam down the middle.

     Held per passage and per chapter, under the same key the reading place
     uses, so a book's third chapter is not its fourth. */
  var HL_KEY = "engrowdict:hl:v1";
  var hilites = null;
  /* What the open card would wash, or unwash: the selection as a list of
     paragraph ranges. Null whenever the selection was not in something being
     read — the Translate tab shares this card. */
  var hlSpan = null;

  function readHilites() {
    if (hilites) return hilites;
    try { hilites = JSON.parse(localStorage.getItem(HL_KEY) || "{}"); }
    catch (err) { hilites = {}; }
    if (!hilites || typeof hilites !== "object") hilites = {};
    return hilites;
  }

  function hilitesOf(key) {
    var got = key ? readHilites()[key] : null;
    return (got && got.length) ? got : [];
  }

  function keepHilites(key, list) {
    if (!key) return;
    var all = readHilites();
    if (list && list.length) all[key] = list; else delete all[key];
    try { localStorage.setItem(HL_KEY, JSON.stringify(all)); }
    catch (err) { /* private mode: they last as long as the page does */ }
  }

  /* ---- ranges, as arithmetic ---------------------------------------------

     A highlight is {p, from, to}: a paragraph, and the half-open run of
     characters in it. Everything below works on lists of those, kept sorted,
     kept apart and kept out of each other — which is what makes a second
     highlight over the first one highlight rather than two. */
  function packRanges(list) {
    var out = [];
    list.slice().sort(function (a, b) {
      return a.p - b.p || a.from - b.from;
    }).forEach(function (r) {
      if (r.to <= r.from) return;
      var last = out[out.length - 1];
      /* Touching counts as overlapping: a run that starts where the last one
         ended is the same stretch of words, not two. */
      if (last && last.p === r.p && r.from <= last.to) {
        if (r.to > last.to) last.to = r.to;
      } else out.push({ p: r.p, from: r.from, to: r.to });
    });
    return out;
  }

  /* What is left of `list` once everything in `span` is taken out of it. Used
     both ways round: to unwash a stretch, and to ask how much of a selection
     is not washed yet. */
  function lessRanges(list, span) {
    var keep = list.slice();
    (span || []).forEach(function (s) {
      var next = [];
      keep.forEach(function (r) {
        if (r.p !== s.p || s.to <= r.from || s.from >= r.to) { next.push(r); return; }
        if (s.from > r.from) next.push({ p: r.p, from: r.from, to: s.from });
        if (s.to < r.to) next.push({ p: r.p, from: s.to, to: r.to });
      });
      keep = next;
    });
    return keep;
  }

  function rangeLen(list) {
    var n = 0;
    (list || []).forEach(function (r) { n += r.to - r.from; });
    return n;
  }

  /* A selection, as paragraph ranges. Across two paragraphs it is two of
     them: the tail of the first and the head of the second, and never the gap
     between, which is not text and would wash the space above the line.

     The ends are pulled in off any whitespace they landed on. A drag that
     overshoots the full stop is a drag that meant the sentence, and a wash
     running past the last word shows as a stripe with nothing under it. */
  function spanOf(range) {
    if (!range || range.collapsed || !placeKey()) return null;
    var prose = document.querySelector(".detail .prose");
    if (!prose) return null;
    var paras = prose.children;
    var a = proseIndex(range.startContainer, paras);
    var b = proseIndex(range.endContainer, paras);
    if (a < 0 || b < 0) return null;
    if (b < a) { var swap = a; a = b; b = swap; }
    var out = [];
    for (var p = a; p <= b; p++) {
      var para = paras[p];
      var text = paraText(para);
      var from = p === a ? offsetIn(para, range.startContainer, range.startOffset) : 0;
      var to = p === b ? offsetIn(para, range.endContainer, range.endOffset) : text.length;
      if (from < 0 || to < 0) continue;
      while (from < to && /\s/.test(text.charAt(from))) from++;
      while (to > from && /\s/.test(text.charAt(to - 1))) to--;
      if (to > from) out.push({ p: p, from: from, to: to });
    }
    return out.length ? out : null;
  }

  /* The whole of the highlight a piece of wash belongs to. One highlight can
     be several marks — it splits wherever it runs through an italic, a link
     or the dot — so the piece that was clicked is looked up in what is kept,
     rather than taken at its own width. */
  function hiliteAt(node) {
    var span = null;
    try {
      var r = document.createRange();
      r.selectNodeContents(node);
      span = spanOf(r);
    } catch (err) { span = null; }
    if (!span) return null;
    var out = [];
    hilitesOf(placeKey()).forEach(function (h) {
      span.forEach(function (s) {
        if (h.p === s.p && h.from < s.to && h.to > s.from && out.indexOf(h) < 0) out.push(h);
      });
    });
    return out.length ? out : null;
  }

  /* The wash that was clicked, from whatever was under the pointer. */
  function washUnder(node) {
    while (node && node !== document.body) {
      if (node.nodeType === 1 && node.className
          && String(node.className).split(/\s+/).indexOf("hl") > -1) return node;
      node = node.parentNode;
    }
    return null;
  }

  /* ---- putting it on the page --------------------------------------------

     A paragraph at a time, over its own text nodes rather than by rebuilding
     it, so a highlight that runs through an italic or a link keeps the italic
     and the link: each piece is wrapped where it lies. */
  function washPara(para, runs) {
    var label = para.querySelector && para.querySelector(".pmark");
    var walk = document.createTreeWalker(para, 4);   // NodeFilter.SHOW_TEXT
    var nodes = [], t;
    while ((t = walk.nextNode())) {
      if (label && label.contains(t)) continue;
      nodes.push(t);
    }
    var seen = 0;
    nodes.forEach(function (node) {
      var from = seen, to = seen + node.textContent.length;
      seen = to;
      var parts = [];
      runs.forEach(function (r) {
        var s = Math.max(r.from, from), e = Math.min(r.to, to);
        if (e > s) parts.push({ s: s - from, e: e - from });
      });
      /* From the end backwards, so that splitting one piece off leaves the
         offsets of the pieces before it exactly where they were. */
      parts.sort(function (x, y) { return y.s - x.s; });
      parts.forEach(function (q) {
        if (q.e < node.textContent.length) node.splitText(q.e);
        var piece = q.s > 0 ? node.splitText(q.s) : node;
        var m = el("mark", "hl");
        m.title = "Highlighted. Click to take it off.";
        piece.parentNode.insertBefore(m, piece);
        m.appendChild(piece);
      });
    });
  }

  /* Off again, leaving the words joined back up the way they were found. */
  function unwash(prose) {
    var marks = prose.querySelectorAll("mark.hl");
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i], host = m.parentNode;
      while (m.firstChild) host.insertBefore(m.firstChild, m);
      host.removeChild(m);
      host.normalize();          // the two halves of the split text, rejoined
    }
  }

  /* Taken off and put on again wherever they belong — the same move the dot
     makes, and for the same reason: redrawing the passage would do it too,
     and would put the reader back at the top of it. The dot goes on last, so
     it is never buried under a wash laid after it. */
  function paintHilites(prose) {
    prose = prose || document.querySelector(".detail .prose");
    if (!prose) return;
    unwash(prose);
    var by = {};
    hilitesOf(placeKey()).forEach(function (r) {
      (by[r.p] = by[r.p] || []).push(r);
    });
    Object.keys(by).forEach(function (p) {
      var para = prose.children[p];
      if (!para) return;
      washPara(para, by[p].sort(function (a, b) { return a.from - b.from; }));
    });
    paintMark(prose);
  }

  function afterWash() {
    hideLookup();
    var sel = window.getSelection && window.getSelection();
    if (sel) sel.removeAllRanges();
    dimAiParas();
    paintHilites(document.querySelector(".detail .prose"));
  }

  function washOn(span) {
    var key = placeKey();
    if (!key || !span) return;
    keepHilites(key, packRanges(hilitesOf(key).concat(span)));
    afterWash();
  }

  function washOff(span) {
    var key = placeKey();
    if (!key || !span) return;
    keepHilites(key, lessRanges(hilitesOf(key), span));
    afterWash();
  }

  /* The last row of the card, under whatever else it had to offer. A reader
     marks a line because it matters to them, not because the notebook had
     anything to say about it, so the button is there whether or not the rest
     of the card found something.

     Which of the two it offers is read off the page rather than asked: words
     with nothing washed under them can be highlighted, words already washed
     can be cleared, and a selection that is half one and half the other gets
     both — because either is a thing somebody might have meant by it. */
  function hlRow(host) {
    var key = placeKey();
    if (!hlSpan || !key) return;
    var bare = lessRanges(hlSpan, hilitesOf(key));
    var open = rangeLen(bare), whole = rangeLen(hlSpan);
    if (!whole) return;
    var row = el("div", "row hl-row");
    if (open > 0) {
      var on = el("button", "btn hl-btn", "Highlight");
      on.type = "button";
      on.id = "highlight-this";
      on.title = "Keep these words marked";
      (function (span) {
        on.addEventListener("click", function () { washOn(span); });
      }(hlSpan));
      row.appendChild(on);
    }
    if (open < whole) {
      var off = el("button", "btn hl-off", "Remove highlight");
      off.type = "button";
      off.id = "unhighlight-this";
      off.title = "Take the mark off these words";
      (function (span) {
        off.addEventListener("click", function () { washOff(span); });
      }(hlSpan));
      row.appendChild(off);
    }
    host.appendChild(row);
  }

  function readingView(r, lead) {
    var w = el("div", "read");
    /* Beside a translation the button sits in a header of its own, the twin of
       the one over the Vietnamese: two columns that start at the same height
       are two columns whose first lines are level, which is the whole reason
       for reading them side by side. On its own the passage keeps the button
       floating over the prose, where it costs no room. */
    var beside = (onPassage() || view === "book") && rightPanes(r).length > 0;
    if (onPassage() && (mayAdd() || beside)) {
      var nav = el("div", "entry-nav" + (beside ? " read-head" : ""));
      if (beside) nav.appendChild(el("span", "ai-title", "English"));
      nav.appendChild(el("span", "grow"));
      if (mayAdd()) nav.appendChild(passageMenu(r));
      w.appendChild(nav);
    }
    w.appendChild(el("h1", null, r.title));
    var words = r._text.split(/\s+/).length;
    w.appendChild(el("p", "meta",
      (lead || "Passage " + r.index) + " · " + fmt(words) + " words"));
    var hint = el("p", "hint",
      "Select any word or phrase to see what the notebook has on it — English "
      + "to Vietnamese. The red dot in that card marks how far you have read, "
      + "and Highlight under it keeps the words marked, as many as you like.");
    w.appendChild(hint);
    var prose = el("div", "prose");
    r.paras.forEach(function (x) { prose.appendChild(proseNode(x)); });
    paintHilites(prose);
    w.appendChild(prose);
    /* On the whole of it rather than on the paragraphs alone. A title is
       words of the passage too, and a reader who meets an unfamiliar one in
       "The Uffington White Horse" selects it exactly as they would three
       lines further down — and until now got nothing for it, because the
       card was listening to the prose and a title is not in the prose.

       Everything the card offers over and above the word itself still works
       off where the selection is: the dot and the highlighter look for the
       paragraphs and find none here, so they are not offered over a title,
       which is right — there is no place to keep in a title. */
    w.addEventListener("mouseup", onSelectToLookUp);
    w.addEventListener("touchend", onSelectToLookUp);
    return w;
  }

  /* ---- translating something of your own ----------------------------------

     The passages tab is for what the notebook ships with; this is for whatever
     you have in front of you. Two boxes side by side, the way everybody
     already knows how to use: type into the left and the right keeps up. Both
     ways round, since a learner writes as often as they read.

     It translates as you type — after the typing pauses, not on the keystroke.
     A request per character would be a request nobody answers twice, and the
     free endpoints stop answering long before the sentence is finished.

     The same two translators the selection card uses, in the same order:
     Google first, MyMemory behind it. Both take the text in the URL, so a
     paragraph goes over in pieces cut at the ends of sentences and comes back
     joined, and the paragraphs go one at a time. */
  var TR_CHUNK = 900;
  var TR_WAIT = 450;                  // how long a pause counts as stopping
  var trSource = "", trOut = [], trState = "", trMsg = "";
  var trDir = "en-vi", trTimer = 0, trRun = 0;

  var LANGS = { en: "English", vi: "Vietnamese" };

  function trFrom() { return trDir.split("-")[0]; }
  function trTo() { return trDir.split("-")[1]; }

  /* Places with no list beside them: what is there is the whole page. */
  function soloView() { return view === "translate" || view === "match" || view === "test"; }

  /* ---- flashcards: words matched to their meanings -------------------------

     A handful of words down one side, what they mean down the other, shuffled;
     a word and then its meaning, or the other way round, and the pair is put
     away. One meaning a word, chosen at random from its senses, and cut down to
     the first of the things it says — "đạt được", not "đạt được, giành được,
     mua được (doanh nghiệp…)" — because a matching game is read at a glance,
     and two long meanings side by side are matched by their length. */
  var MATCH_KEY = "engrowdict:match:v1";
  var match = null;   // { pairs, right, done, pick, misses, bad }

  function matchPrefs() {
    try { return JSON.parse(localStorage.getItem(MATCH_KEY) || "{}") || {}; }
    catch (err) { return {}; }
  }
  function keepMatchPrefs(p) {
    try { localStorage.setItem(MATCH_KEY, JSON.stringify(p)); } catch (err) { /* private mode */ }
  }

  /* The first thing a Vietnamese meaning says: what is in brackets taken out,
     and cut at the first comma, semicolon or slash. */
  function shortMeaning(vi) {
    var t = String(vi || "").replace(/\([^)]*\)?/g, " ").replace(/\[[^\]]*\]?/g, " ");
    t = t.split(/[;,\/]|\s[-–—]\s/)[0].replace(/\s+/g, " ").trim();
    if (t.length > 42) t = t.slice(0, 42).replace(/\s+\S*$/, "") + "…";
    return t;
  }

  function matchSource(from) {
    return entries.filter(function (e) {
      if (from === "mine" && !e.mine) return false;
      return (e.senses || []).some(function (x) { return shortMeaning(x.vi); });
    });
  }

  function shuffled(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function newRound() {
    var prefs = matchPrefs();
    var from = prefs.from === "mine" && matchSource("mine").length >= 4 ? "mine" : "all";
    var n = [4, 6, 8].indexOf(prefs.n) > -1 ? prefs.n : 6;
    var src = matchSource(from);
    var pairs = [], words = {}, means = {};
    /* Drawn at random until there are enough, no word twice and no meaning
       twice: two cards that both say "lớn" cannot be told apart. */
    for (var tries = 0; pairs.length < n && tries < n * 40; tries++) {
      var e = src[Math.floor(Math.random() * src.length)];
      if (!e || words[norm(e.word)]) continue;
      var opts = (e.senses || []).map(function (x) { return shortMeaning(x.vi); }).filter(Boolean);
      var vi = opts[Math.floor(Math.random() * opts.length)];
      if (!vi || means[norm(vi)]) continue;
      words[norm(e.word)] = means[norm(vi)] = true;
      pairs.push({ id: e.id, word: e.word, pos: e.pos || "", vi: vi });
    }
    match = { from: from, n: n, pairs: pairs, right: shuffled(pairs.map(function (_, i) { return i; })),
              done: {}, pick: null, misses: 0, bad: null };
  }

  function matchDone() {
    return match && match.pairs.length && match.pairs.every(function (_, i) { return match.done[i]; });
  }

  /* A card chosen: the first of a pair is held; the second either completes
     it or is a miss, shown for a moment on both. */
  function matchPick(side, i) {
    if (!match || match.done[i] && side === "w") return;
    if (side === "m" && match.done[match.right[i]]) return;
    var p = match.pick;
    if (!p || p.side === side) { match.pick = (p && p.side === side && p.i === i) ? null : { side: side, i: i }; paintMatch(); return; }
    var w = side === "w" ? i : p.i, m = side === "m" ? i : p.i;
    match.pick = null;
    if (match.right[m] === w) match.done[w] = true;
    else {
      match.misses++;
      match.bad = { w: w, m: m };
      setTimeout(function () { if (match) { match.bad = null; paintMatch(); } }, 650);
    }
    paintMatch();
    if (matchDone()) {
      var next = document.getElementById("match-next");
      if (next) next.focus();
    }
  }

  function matchView() {
    if (!match) newRound();
    var w = el("div", "match");
    w.id = "match";
    var head = el("div", "match-head");
    head.appendChild(el("h1", "match-title", "Match each word to its meaning"));

    var tools = el("div", "match-tools");
    var from = el("select");
    from.id = "match-from";
    from.setAttribute("aria-label", "Which words");
    [["all", "All words"], ["mine", "My words"]].forEach(function (o) {
      if (o[0] === "mine" && matchSource("mine").length < 4) return;
      var op = el("option", null, o[1]);
      op.value = o[0];
      from.appendChild(op);
    });
    from.value = match.from;
    var size = el("select");
    size.id = "match-n";
    size.setAttribute("aria-label", "How many pairs");
    [4, 6, 8].forEach(function (k) {
      var op = el("option", null, k + " pairs");
      op.value = String(k);
      size.appendChild(op);
    });
    size.value = String(match.n);
    function choose() {
      var p = matchPrefs();
      p.from = from.value; p.n = Number(size.value);
      keepMatchPrefs(p);
      newRound();
      drawDetail();
    }
    from.addEventListener("change", choose);
    size.addEventListener("change", choose);
    var again = el("button", "btn", "New round");
    again.type = "button";
    again.id = "match-new";
    again.addEventListener("click", function () { newRound(); drawDetail(); });
    tools.appendChild(from);
    tools.appendChild(size);
    tools.appendChild(again);
    head.appendChild(tools);
    w.appendChild(head);

    var score = el("p", "match-score");
    score.id = "match-score";
    score.setAttribute("aria-live", "polite");
    w.appendChild(score);
    var board = el("div", "match-board");
    board.id = "match-board";
    w.appendChild(board);
    w.appendChild(el("p", "match-hint",
      "Click a word, then its meaning — or the meaning first. Keys: 1–" + match.pairs.length
      + " the words, a–" + String.fromCharCode(96 + match.pairs.length) + " the meanings, Enter a new round when all are matched."));
    setTimeout(paintMatch, 0);
    return w;
  }

  function paintMatch() {
    var board = document.getElementById("match-board");
    var score = document.getElementById("match-score");
    if (!board || !match) return;
    board.textContent = "";
    if (match.pairs.length < 2) {
      board.appendChild(el("p", "match-empty", "Not enough words with a Vietnamese meaning to make a round."));
      return;
    }
    var left = el("div", "match-col"), right = el("div", "match-col");
    function card(side, i, label, sub, done, key) {
      var b = el("button", "mcard");
      b.type = "button";
      b.id = "m" + side + i;
      var picked = match.pick && match.pick.side === side && match.pick.i === i;
      var bad = match.bad && (side === "w" ? match.bad.w === i : match.bad.m === i);
      if (done) b.classList.add("ok");
      if (picked) b.classList.add("on");
      if (bad) b.classList.add("bad");
      b.disabled = !!done;
      b.setAttribute("aria-pressed", String(!!picked));
      b.appendChild(el("span", "mkey", key));
      b.appendChild(el("span", "mtext", label));
      if (sub) b.appendChild(el("span", "mpos", sub));
      b.addEventListener("click", function () { matchPick(side, i); });
      return b;
    }
    match.pairs.forEach(function (p, i) {
      left.appendChild(card("w", i, p.word, p.pos ? p.pos + "." : "", match.done[i], String(i + 1)));
    });
    match.right.forEach(function (pi, i) {
      right.appendChild(card("m", i, match.pairs[pi].vi, "", match.done[pi], String.fromCharCode(97 + i)));
    });
    board.appendChild(left);
    board.appendChild(right);
    var got = Object.keys(match.done).length;
    score.textContent = "";
    if (matchDone()) {
      score.appendChild(document.createTextNode(match.misses
        ? "All matched, with " + plural(match.misses, "miss", "misses") + ". "
        : "All matched, not one miss. "));
      var next = el("button", "btn btn-primary", "Next round");
      next.type = "button";
      next.id = "match-next";
      next.addEventListener("click", function () { newRound(); drawDetail(); });
      score.appendChild(next);
    } else {
      score.textContent = got + " of " + match.pairs.length + " matched"
        + (match.misses ? " · " + plural(match.misses, "miss", "misses") : "");
    }
  }

  /* 1–8 the words, a–h the meanings, Enter the next round once it is done. */
  document.addEventListener("keydown", function (ev) {
    if (view !== "match" || !match || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var t = ev.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    var n = match.pairs.length;
    if (/^[1-9]$/.test(ev.key) && Number(ev.key) <= n) { ev.preventDefault(); matchPick("w", Number(ev.key) - 1); }
    else if (/^[a-z]$/.test(ev.key) && ev.key.charCodeAt(0) - 97 < n) { ev.preventDefault(); matchPick("m", ev.key.charCodeAt(0) - 97); }
    else if (ev.key === "Enter" && matchDone() && !(t && t.tagName === "BUTTON")) { ev.preventDefault(); newRound(); drawDetail(); }
  }, true);

  /* ---- test: the four papers of an IELTS, sat against the clock ------------

     Five places in one: a tab for each paper, and one for the four of them
     sat together. Reading is the one that is here; the others say so.

     A paper comes from one of two places — written by the sheet's AI, or put
     in by the reader out of a book of their own — and is the same thing
     whichever it was: up to three parts, each a passage, its questions in the
     marks the Questions place already reads, and a key. The key is kept apart
     from the questions, a line to an answer with its number in front, because
     that is how a book prints one and so how it will be pasted.

     What is kept, here and in two tabs of the sheet: the papers, and every
     sitting of one. Neither tab is one the sync publishes. A paper out of a
     book is somebody's copyright and the site is public, so it stays in the
     sheet and in this browser. */
  var TEST_KEY = "engrowdict:tests:v1";     // { papers: {id: paper}, runs: [...], prefs: {} }
  var SIT_KEY = "engrowdict:sit:v1";        // the sitting under way
  var TEST_TABS = [["listening", "Listening"], ["reading", "Reading"], ["writing", "Writing"],
                   ["speaking", "Speaking"], ["mock", "Mock exam"]];
  var test = { tab: "reading", open: false, part: 0, make: null, form: null, review: null, msg: "" };
  var sit;                   // undefined until it has been looked for, then null or the sitting
  var tests = null;

  function testStore() {
    if (tests) return tests;
    try { tests = JSON.parse(localStorage.getItem(TEST_KEY) || "null"); } catch (err) { tests = null; }
    if (!tests || typeof tests !== "object") tests = {};
    tests.papers = tests.papers || {};
    tests.runs = tests.runs || [];
    tests.prefs = tests.prefs || {};
    return tests;
  }

  /* False when the browser would not take it. Papers the sheet also holds are
     put down to their titles to make room, oldest first, and fetched again
     when they are opened; one that is only here is never dropped. */
  function testSave() {
    var st = testStore();
    for (;;) {
      try { localStorage.setItem(TEST_KEY, JSON.stringify(st)); return true; } catch (err) { /* full */ }
      var spare = Object.keys(st.papers).map(function (k) { return st.papers[k]; })
        .filter(function (p) { return p.up && p.parts && !(sit && sit.paper === p.id); })
        .sort(function (a, b) { return a.at - b.at; })[0];
      if (!spare) return false;
      st.papers[spare.id] = paperStub(spare);
    }
  }

  function paperStub(p) {
    return { id: p.id, title: p.title, skill: p.skill, from: p.from, minutes: p.minutes, at: p.at,
             count: p.count, passages: p.passages || (p.parts || []).length, up: true };
  }

  function testId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function testWhy(err) {
    var m = String(err && err.message || err);
    if (/unknown request/i.test(m)) {
      return "This sheet's Apps Script is older than the page: paste in the new sheet-sync.gs and deploy it "
        + "(Deploy → Manage deployments → new version), then try again.";
    }
    if (/No AI key/i.test(m)) return "The sheet has no AI key yet. Set one in Settings → AI key (Gemini is free), then try again.";
    if (/failed to fetch|networkerror|load failed/i.test(m)) return "Could not reach the sheet.";
    return m;
  }

  function testRedraw() { if (view === "test") drawDetail(); }

  /* ---- between the browser and the sheet ---------------------------------- */

  function sendPaper(p) {
    if (!canWriteSheet()) return Promise.resolve(false);
    return callSheet({ action: "puttest", test: { id: p.id, title: p.title, skill: p.skill, from: p.from,
      minutes: p.minutes, at: p.at, count: p.count, parts: p.parts } })
      .then(function () { p.up = true; testSave(); return true; });
  }

  function sendRun(r) {
    if (!canWriteSheet()) return Promise.resolve(false);
    return callSheet({ action: "testresult", run: r }).then(function () { r.up = true; testSave(); return true; });
  }

  /* What the sheet has that this browser does not, and the other way round.
     A paper known to have been in the sheet and no longer there was deleted
     on another device, and goes from here as well. */
  function testFetch() {
    if (!canWriteSheet()) return;
    callSheet({ action: "gettests" }).then(function (res) {
      var st = testStore(), there = {}, had = {};
      (res.tests || []).forEach(function (t) {
        there[t.id] = true;
        var mine = st.papers[t.id];
        if (sit && sit.paper === t.id && mine) return;      // not changed under somebody sitting it
        if (!mine || t.at > mine.at) { t.up = true; st.papers[t.id] = t; }
      });
      Object.keys(st.papers).forEach(function (id) {
        var p = st.papers[id];
        if (there[id] || (sit && sit.paper === id)) return;
        if (p.up) delete st.papers[id];
        else sendPaper(p).catch(function () { /* the next visit tries again */ });
      });
      st.runs.forEach(function (r) { had[r.id] = true; });
      (res.runs || []).forEach(function (r) { if (!had[r.id]) { r.up = true; st.runs.push(r); } });
      st.runs.sort(function (a, b) { return b.at - a.at; });
      testSave();
      st.runs.forEach(function (r) { if (!r.up) sendRun(r).catch(function () { /* as above */ }); });
      test.msg = "";
      if (!test.open && !test.review && !test.form) testRedraw();
    }, function (err) {
      test.msg = testWhy(err);
      if (!test.open && !test.review && !test.form) testRedraw();
    });
  }

  /* The whole of a paper: from here, or from the sheet when only its title is. */
  function wholePaper(id) {
    var p = testStore().papers[id];
    if (p && p.parts) return Promise.resolve(p);
    if (!p || !canWriteSheet()) return Promise.reject(new Error("That test is not on this device."));
    return callSheet({ action: "gettest", id: id }).then(function (res) {
      res.test.up = true;
      testStore().papers[id] = res.test;
      testSave();
      return res.test;
    });
  }

  /* ---- a paper, read ------------------------------------------------------ */

  /* A passage out of a book has its paragraphs lettered, on the line or on a
     line of their own. A letter counts only when A, B and C are all there in
     order: "A new study" opens with one too, and is not paragraph A. */
  function testParas(text) {
    var lines = String(text || "").split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    var found = [];
    lines.forEach(function (line, i) {
      var m = /^([A-Z])(?:[.)]?\s+\1)?(?:[.)]?\s+|[.)]?$)/.exec(line);
      if (!m) return;
      var want = String.fromCharCode(65 + found.length);
      /* "A." or an A by itself is a label for certain; "A new study" may not be. */
      var sure = /[.)]/.test(m[0]) || line === m[1];
      var one = { i: i, mark: m[1], cut: m[0].length, sure: sure };
      if (m[1] === want) found.push(one);
      else if (m[1] === "A" && found.length === 1 && (sure || !found[0].sure)) found[0] = one;
    });
    if (found.length < 3) found = [];
    var by = {}, out = [], held = "";
    found.forEach(function (f) { by[f.i] = f; });
    lines.forEach(function (line, i) {
      var f = by[i], mark = held;
      if (f) { mark = f.mark; line = line.slice(f.cut).trim(); }
      if (!line) { held = mark; return; }
      held = "";
      out.push(mark ? { text: line, mark: mark } : { text: line });
    });
    return out;
  }

  /* The parts with their questions read, numbered straight through the paper.
     A part that starts again from 1 is carried on from the one before; one
     that says where it starts is left where it says. */
  function readPaper(p, run) {
    var last = 0;
    return (p.parts || []).map(function (part) {
      var r = { title: part.title, paras: testParas(part.text), sit: run || { answers: {} } };
      var set = parseQuiz(part.quiz, quizMarks(r));
      var first = set.slots.reduce(function (a, x) { return Math.min(a, x.n); }, Infinity);
      if (first <= last) {
        var by = last + 1 - first;
        set.slots.forEach(function (x) { x.n += by; });
      }
      set.slots.forEach(function (x) { last = Math.max(last, x.n); });
      return { part: part, r: r, set: set };
    });
  }

  function paperCount(p) {
    return readPaper(p).reduce(function (n, x) { return n + x.set.slots.length; }, 0);
  }

  /* The lines of a key, by number: "14 TRUE", "14. TRUE", "14) TRUE", and
     "21-22 B, D" for two answers to one question. */
  function readKey(text) {
    var out = {};
    String(text || "").split(/\r?\n/).forEach(function (line) {
      var m = /^\s*(\d{1,2})(?:\s*(?:[-–—&,]|and)\s*(\d{1,2}))?\s*[.):\-–]?\s+(\S.*?)\s*$/.exec(line);
      if (!m) return;
      var from = Number(m[1]), to = Number(m[2] || 0);
      if (to > from && to - from < 6) {
        var each = m[3].replace(/\(?in (either|any) order\)?/i, "").split(/\s*(?:[,&\/]|\band\b)\s*|\s+/).filter(Boolean);
        if (each.length === to - from + 1) {
          each.forEach(function (v, i) { out[from + i] = v; });
          return;
        }
      }
      if (to) return;
      out[from] = m[3];
    });
    return out;
  }

  function paperKey(p) {
    return readKey((p.parts || []).map(function (x) { return x.key || ""; }).join("\n"));
  }

  /* An answer with what is not being tested taken off it: capitals, spacing,
     a hyphen or none, the comma in 10,000, a full stop at the end. */
  function plainAns(s) {
    return String(s == null ? "" : s).toLowerCase().replace(/[’‘`]/g, "'").replace(/["“”]/g, "")
      .replace(/(\d),(?=\d{3})/g, "$1").replace(/[-–—]/g, " ")
      .replace(/[.,;:!?]+(?=\s|$)/g, "").replace(/\s+/g, " ").trim();
  }

  /* Everything a key line allows: "taxi / cab" is either, and "(the) coast" is
     with or without. */
  function keyAllows(want) {
    var out = [];
    [want].concat(String(want).split(/\s*[\/;]\s*|\s+OR\s+/)).forEach(function (one) {
      out.push(plainAns(one.replace(/[()]/g, "")));
      out.push(plainAns(one.replace(/\([^)]*\)/g, " ")));
    });
    return out.filter(Boolean);
  }

  function ansRight(given, want, slot) {
    if (!String(given || "").trim()) return false;
    if (slot.pick && slot.pick.length) {
      var up = function (v) {
        var u = String(v).trim().replace(/[.)]$/, "").replace(/\s+/g, " ").toUpperCase();
        var judged = slot.pick.indexOf("NOT GIVEN") > -1;
        return judged && SHORTHAND[u] || u;
      };
      return up(given) === up(want);
    }
    return keyAllows(want).indexOf(plainAns(given)) > -1;
  }

  /* The paper marked. A question nobody gave a key for is not counted against
     anyone: it is listed with nothing to say about it. */
  function markPaper(p, answers) {
    var key = paperKey(p), rows = [], raw = 0, total = 0;
    readPaper(p).forEach(function (x, pi) {
      x.set.tasks.forEach(function (t) {
        var manys = {};
        t.rows.forEach(function (row) {
          if (row.kind === "many") row.slots.forEach(function (s) { manys[s.n] = row.slots; });
        });
        t.slots.forEach(function (s) {
          var want = key[s.n] || s.ans || "", given = answers[s.n] || "", good;
          var row = { n: s.n, part: pi, kind: t.kind, want: want, given: given };
          if (manys[s.n]) {
            /* "Choose TWO": which box each letter went in is nobody's
               business, so it is right if it is any of the letters wanted. */
            good = manys[s.n].some(function (o) { return ansRight(given, key[o.n] || "", s); });
          } else good = ansRight(given, want, s);
          if (want) {
            total++;
            row.ok = !!good;
            if (good) raw++;
          }
          rows.push(row);
        });
      });
    });
    return { rows: rows, raw: raw, total: total, band: bandOf(raw, total) };
  }

  /* Academic Reading, right answers out of 40 to a band. The published table is an
     average — each real paper has its own — and a shorter one is scaled up to
     forty first, which is rougher again: every place it is shown says "about". */
  var READING_BANDS = [[39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5], [23, 6], [19, 5.5],
                       [15, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [1, 2]];
  function bandOf(raw, total) {
    if (!total) return 0;
    var n = Math.round(raw / total * 40);
    for (var i = 0; i < READING_BANDS.length; i++) if (n >= READING_BANDS[i][0]) return READING_BANDS[i][1];
    return 0;
  }
  function bandSay(b) { return b ? b.toFixed(1) : "–"; }
  function bandClass(b) { return b >= 7 ? "good" : b >= 5.5 ? "fair" : "poor"; }

  /* ---- a paper written by the AI -------------------------------------------

     A passage and its questions at a time, three asks for a whole paper. What
     is asked for is decided here — the subject, how hard, which kinds of
     question and how many — and what comes back is put together here too:
     the letters and numerals are given out by the page and the choices
     shuffled, so a model that always puts the right answer second gives
     nothing away. An answer that cannot be right is not let through. */
  var TOPICS = ["the history of an everyday object", "animal behaviour", "a lost or ancient city", "how memory works",
    "urban planning and transport", "marine biology", "the archaeology of food", "language and how children learn it",
    "renewable energy", "the psychology of decisions", "the history of medicine", "volcanoes and earthquakes",
    "sleep and the body", "the economics of tourism", "architecture and climate", "plants and how they defend themselves",
    "museums and how they are changing", "artificial light and nature", "the history of maps", "work and motivation",
    "water supply in dry places", "music and the brain", "insects and farming", "the design of schools",
    "space exploration", "handwriting and technology", "forests and fire", "the science of ageing", "glass, paper or silk",
    "noise and health"];
  var PLANS = [
    [[["notes", 6], ["tfng", 7]], [["tfng", 7], ["summary", 6]], [["tfng", 6], ["notes", 7]]],
    [[["headings", 7], ["summary", 6]], [["info", 5], ["features", 4], ["summary", 4]], [["headings", 7], ["features", 3], ["summary", 3]]],
    [[["choice", 4], ["ynng", 6], ["summary", 4]], [["choice", 5], ["ynng", 5], ["features", 4]], [["ynng", 6], ["choice", 4], ["notes", 4]]]
  ];
  var LEVELS = [["6", "Around band 6"], ["7", "Around band 7"], ["8", "Band 8 and over"]];
  var KIND_SAY = { tfng: "True / False / Not Given", ynng: "Yes / No / Not Given", choice: "Multiple choice",
    match: "Matching", notes: "Notes", summary: "Summary", table: "Table", sentence: "Sentence completion",
    short: "Short answers" };
  var ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];

  function anyOf(list) { return list[Math.floor(Math.random() * list.length)]; }

  /* One line with nothing in it the marks would read as a mark. */
  function plainLine(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim()
      .replace(/^(?:[-*#!?@>|]\s*)+/, "").replace(/^\d{1,2}[.)]\s+/, "").replace(/\s=\s/g, " is ").trim();
  }

  /* What the model wrote, as a part of a paper numbered from `from`. */
  function partFromAi(raw, from) {
    var text = (raw.paragraphs || []).map(function (p) {
      return plainLine(p && typeof p === "object" ? p.text : p).replace(/^\(?[A-Z][.)]\s+/, "");
    }).filter(Boolean);
    function words(s) { return " " + plainAns(s).replace(/[^\p{L}\p{N}'%$£.]+/gu, " ").trim() + " "; }
    var hay = words(text.join(" "));
    var lettered = (raw.tasks || []).some(function (t) { return t && (t.type === "headings" || t.type === "info"); });
    var letters = text.map(function (_, i) { return letterAt(i); });
    var n = from, quiz = [], key = [], why = [];

    function took(ans, q) {
      key.push(n + " " + ans);
      var quote = plainLine(q && q.quote), say = plainLine(q && q.why);
      /* The words it says it is leaning on, only where they are there. */
      if (quote && hay.indexOf(words(quote)) < 0) quote = "";
      if (quote || say) why.push(n + ". " + (quote ? "“" + quote + "” " : "") + say);
      n++;
    }
    /* Which of the choices an answer is: said in full, as asked, or by letter. */
    function which(list, ans) {
      var a = plainAns(ans);
      for (var i = 0; i < list.length; i++) if (plainAns(list[i]) === a) return i;
      var m = /^([a-z])$/.exec(a);
      return m && m[1].charCodeAt(0) - 97 < list.length ? m[1].charCodeAt(0) - 97 : -1;
    }
    function uniq(list) {
      var seen = {};
      return (list || []).map(plainLine).filter(function (x) {
        var k = plainAns(x);
        if (!k || seen[k]) return false;
        return (seen[k] = true);
      });
    }

    (raw.tasks || []).forEach(function (t) {
      if (!t) return;
      var qs = (t.questions || []).filter(function (q) { return q && typeof q === "object"; });
      var lines = [], start = n;

      if (t.type === "tfng" || t.type === "ynng") {
        var sets = t.type === "tfng" ? TFNG : YNNG;
        qs.forEach(function (q) {
          var a = String(q.answer).trim().toUpperCase();
          a = SHORTHAND[a] || a;
          if (sets.indexOf(a) < 0 || !plainLine(q.q)) return;
          lines.push(plainLine(q.q));
          took(a, q);
        });
        if (lines.length) quiz.push("? " + t.type + " " + start, t.type === "tfng"
          ? "! Do the following statements agree with the information given in the passage? Choose TRUE, FALSE or NOT GIVEN."
          : "! Do the following statements agree with the claims of the writer? Choose YES, NO or NOT GIVEN.");
      } else if (t.type === "choice") {
        qs.forEach(function (q) {
          var opts = uniq(q.options), at = which((q.options || []).map(plainLine), q.answer);
          var good = at < 0 ? "" : plainLine(q.options[at]);
          if (opts.length < 3 || !good || !plainLine(q.q)) return;
          opts = shuffled(opts);
          lines.push(plainLine(q.q));
          opts.forEach(function (o) { lines.push("- " + o); });
          took(letterAt(which(opts, good)), q);
        });
        if (lines.length) quiz.push("? choice " + start, "! Choose the correct letter.");
      } else if (t.type === "headings") {
        var ok = {}, order = [];
        qs.forEach(function (q) {
          var p = String(q.q || "").replace(/^\s*(paragraph|section)\s+/i, "").trim().toUpperCase();
          var h = plainLine(q.answer);
          if (letters.indexOf(p) < 0 || ok[p] || !h) return;
          ok[p] = { h: h, q: q };
          order.push(p);
        });
        var heads = shuffled(uniq(order.map(function (p) { return ok[p].h; }).concat(t.extra || []))).slice(0, ROMAN.length);
        order = order.filter(function (p) { return which(heads, ok[p].h) > -1; }).sort();
        order.forEach(function (p) {
          lines.push("Paragraph " + p);
          took(ROMAN[which(heads, ok[p].h)], ok[p].q);
        });
        if (lines.length) {
          quiz.push("? match " + start, "! Choose the correct heading for each paragraph from the list of headings.");
          heads.forEach(function (h, i) { quiz.push("* " + ROMAN[i] + ". " + h); });
        }
      } else if (t.type === "info") {
        qs.forEach(function (q) {
          var p = String(q.answer || "").replace(/^\s*(paragraph|section)\s+/i, "").trim().toUpperCase();
          if (letters.indexOf(p) < 0 || !plainLine(q.q)) return;
          lines.push(plainLine(q.q));
          took(p, q);
        });
        if (lines.length) quiz.push("? match " + start,
          "! Which paragraph contains the following information? You may use any letter more than once.");
      } else if (t.type === "features") {
        var bank = shuffled(uniq(t.bank));
        if (bank.length < 2) return;
        qs.forEach(function (q) {
          var at = which(bank, plainLine(q.answer));
          if (at < 0 || plainAns(q.answer).length < 2 || !plainLine(q.q)) return;
          lines.push(plainLine(q.q));
          took(letterAt(at), q);
        });
        if (lines.length) {
          quiz.push("? match " + start, "! Match each statement with the correct item from the box. You may use any letter more than once.");
          bank.forEach(function (b, i) { quiz.push("* " + letterAt(i) + ". " + b); });
        }
      } else if (t.type === "summary" || t.type === "notes") {
        var g = 0;
        if (plainLine(t.title)) lines.push("# " + plainLine(t.title));
        String(Array.isArray(t.text) ? t.text.join("\n") : t.text || "").split(/\n+/).forEach(function (line) {
          line = plainLine(line);
          if (!line) return;
          line = line.replace(/(?:\(\d{1,2}\)\s*)?_{2,}(?:\{[^}]*\})?/g, function () {
            var q = qs[g++], a = q ? plainLine(q.answer) : "";
            /* A word that is not in the passage, or a string of them, is not
               an answer anybody could find. The gap is filled in and the
               sentence reads on. */
            if (!a) return "…";
            if (a.split(/\s+/).length > 2 || hay.indexOf(words(a)) < 0) return a;
            took(a, q);
            return "___";
          });
          lines.push((t.type === "notes" ? "- " : "") + line);
        });
        if (n > start) quiz.push("? " + t.type + " " + start,
          "! Complete the " + t.type + ". Write NO MORE THAN TWO WORDS from the passage for each answer.");
        else lines = [];
      }
      if (lines.length) quiz = quiz.concat(lines, [""]);
    });

    return { count: n - from, part: {
      title: plainLine(raw.title) || "Passage",
      text: text.map(function (p, i) { return lettered ? letterAt(i) + ". " + p : p; }).join("\n"),
      quiz: quiz.join("\n").trim(), key: key.join("\n"), why: why.join("\n") } };
  }

  /* One ask, and once more if what came back is short of questions. The part
     is numbered later, when the ones before it are in. */
  function askPart(job) {
    function once() {
      return callSheet({ action: "maketest", skill: "reading", topic: job.topic, level: job.level, tasks: job.tasks })
        .then(function (res) {
          var want = job.tasks.reduce(function (n, t) { return n + t[1]; }, 0);
          var got = partFromAi(res.part || {}, 1).count;
          if (got < want * 0.7) throw new Error("Only " + got + " of the " + want + " questions could be used");
          return res.part;
        });
    }
    return once().catch(function (err) {
      if (/^Only /.test(err.message || "")) return once();
      throw err;
    });
  }

  function makeTest(whole) {
    var prefs = testStore().prefs, own = String(prefs.topic || "").trim();
    var tops = shuffled(TOPICS), at = whole ? [0, 1, 2] : [Math.floor(Math.random() * 3)];
    test.make = { whole: whole, state: "going", parts: [], jobs: at.map(function (p, i) {
      return { level: prefs.level || "7", topic: own || tops[i], tasks: anyOf(PLANS[p]) };
    }) };
    runMake();
  }

  /* The parts that are not in yet, at once. Started again after a failure it
     asks only for the ones that are missing. */
  function runMake() {
    var mk = test.make, why = "";
    mk.state = "going";
    testRedraw();
    Promise.all(mk.jobs.map(function (job, i) {
      if (mk.parts[i]) return null;
      return askPart(job).then(function (raw) {
        mk.parts[i] = raw;
        if (test.make === mk && !test.open && !test.review && !test.form) testRedraw();
      }, function (err) { why = testWhy(err); });
    })).then(function () {
      if (test.make !== mk) return;              // cancelled while it was being written
      if (why) { mk.state = "fail"; mk.msg = why; testRedraw(); return; }
      var from = 1, parts = mk.parts.map(function (raw) {
        var got = partFromAi(raw, from);
        from += got.count;
        return got.part;
      });
      var p = { id: testId(), skill: "reading", from: "ai", at: Date.now(), count: from - 1, parts: parts,
                minutes: mk.whole ? 60 : 20, title: parts.map(function (x) { return x.title; }).join(" · ") };
      test.make = null;
      testStore().papers[p.id] = p;
      if (!testSave()) toast("This browser is out of room: the test may not be here after a reload.");
      sendPaper(p).then(function () {
        if (!test.open && !test.review && !test.form) testRedraw();
      }, function () { /* the next visit sends it */ });
      if (view === "test") toast("The test is ready", true);
      testRedraw();
    });
  }

  /* ---- sitting one --------------------------------------------------------- */

  function sitting() {
    if (sit !== undefined) return sit;
    try { sit = JSON.parse(localStorage.getItem(SIT_KEY) || "null"); } catch (err) { sit = null; }
    if (!sit || !sit.paper || !testStore().papers[sit.paper]) sit = null;
    return sit;
  }
  function keepSit() {
    try {
      if (sit) localStorage.setItem(SIT_KEY, JSON.stringify(sit));
      else localStorage.removeItem(SIT_KEY);
    } catch (err) { /* private mode: it lasts as long as the page does */ }
  }

  function startSit(id) {
    if (sitting() && !window.confirm("Another test is under way. Starting this one throws those answers away. Go on?")) return;
    wholePaper(id).then(function (p) {
      sit = { run: testId(), paper: id, answers: {}, left: (p.minutes || 60) * 60000, used: 0 };
      keepSit();
      openSit();
    }, function (err) { toast(testWhy(err)); });
  }

  function openSit() {
    wholePaper(sit.paper).then(function () {
      test.open = true;
      test.part = 0;
      testRedraw();
    }, function (err) { toast(testWhy(err)); });
  }

  /* The clock runs while the test is on the screen and stands still when it is
     not. Measured rather than counted, because a tab in the background is
     ticked once a minute; a longer gap than that is a laptop that was shut. */
  var sitAt = 0, sitClock = 0;
  function sitTick() {
    var now = Date.now(), went = Math.min(now - sitAt, 90000);
    sitAt = now;
    if (!sit || !test.open || view !== "test") { clearInterval(sitClock); sitClock = 0; return; }
    sit.left -= went;
    sit.used += went;
    keepSit();
    if (sit.left <= 0) { toast("Time is up. This is how it went."); endSit(); return; }
    paintClock();
  }
  /* Started when the test is drawn, wherever it was come back from. */
  function runClock() {
    if (sitClock) return;
    sitAt = Date.now();
    sitClock = setInterval(sitTick, 1000);
  }

  function clockSay(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2);
  }
  function paintClock() {
    var c = document.getElementById("sit-clock");
    if (!c) return;
    c.textContent = clockSay(sit.left);
    c.classList.toggle("low", sit.left < 300000);
  }

  function askEndSit() {
    var n = paperCount(testStore().papers[sit.paper]) - Object.keys(sit.answers).length;
    if (window.confirm((n > 0 ? plural(n, "question is", "questions are") + " still empty. " : "") + "Hand the test in?")) endSit();
  }

  function endSit() {
    var p = testStore().papers[sit.paper], m = markPaper(p, sit.answers);
    var run = { id: sit.run, paper: p.id, title: p.title, skill: p.skill, at: Date.now(), raw: m.raw,
                total: m.total, band: m.band, used: sit.used, answers: sit.answers };
    testStore().runs.unshift(run);
    if (!testSave()) toast("This browser is out of room: this result may not be here after a reload.");
    sit = null;
    keepSit();
    test.open = false;
    test.review = run.id;
    test.part = -1;
    sendRun(run).catch(function () { /* the next visit sends it */ });
    testRedraw();
  }

  /* ---- what the reader sees ------------------------------------------------ */

  function testBtn(text, cls, go, id) {
    var b = el("button", "btn" + (cls ? " " + cls : ""), text);
    b.type = "button";
    if (id) b.id = id;
    b.addEventListener("click", go);
    return b;
  }

  function testBig() { return !!((test.open && sitting()) || test.review); }

  function testView() {
    if (test.open && sitting()) return sitView();
    if (test.review) return reviewView();
    if (test.form) return testForm();
    var w = el("div", "tests"), tabs = el("div", "test-tabs");
    w.id = "tests";
    tabs.setAttribute("role", "tablist");
    TEST_TABS.forEach(function (t) {
      var b = el("button", "test-tab", t[1]);
      b.type = "button";
      b.id = "test-" + t[0];
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(test.tab === t[0]));
      b.addEventListener("click", function () { test.tab = t[0]; drawDetail(); });
      tabs.appendChild(b);
    });
    w.appendChild(tabs);
    if (test.tab === "reading") readingHome(w);
    else {
      var name = TEST_TABS.filter(function (t) { return t[0] === test.tab; })[0][1];
      w.appendChild(el("p", "test-soon", name + (test.tab === "mock"
        ? " is not here yet. It puts the four papers together, so it comes once each of them is ready."
        : " is not here yet. Reading is ready to use.")));
    }
    return w;
  }

  function readingHome(w) {
    var st = testStore(), on = sitting();
    if (test.msg) w.appendChild(el("p", "test-warn", test.msg));

    if (on) {
      var go = el("div", "test-on");
      var said = el("div");
      said.appendChild(el("b", null, st.papers[on.paper].title));
      said.appendChild(el("span", "test-dim", "Under way · " + clockSay(on.left) + " left · "
        + plural(Object.keys(on.answers).length, "answer", "answers") + " in"));
      go.appendChild(said);
      go.appendChild(testBtn("Carry on", "btn-primary", openSit, "sit-resume"));
      w.appendChild(go);
    }

    var make = el("section", "test-make");
    make.appendChild(el("h2", null, "A new test"));
    if (test.make) makeProgress(make);
    else if (!canWriteSheet()) {
      make.appendChild(el("p", "test-dim", "The AI writes tests through your sheet, so it needs the sheet's Web App link, "
        + "the passcode and an AI key. A test of your own can be put in without any of them."));
    } else {
      var row = el("div", "test-row");
      var lev = el("select");
      lev.id = "test-level";
      lev.setAttribute("aria-label", "How hard");
      LEVELS.forEach(function (l) { var o = el("option", null, l[1]); o.value = l[0]; lev.appendChild(o); });
      lev.value = st.prefs.level || "7";
      lev.addEventListener("change", function () { st.prefs.level = lev.value; testSave(); });
      row.appendChild(lev);
      var top = el("input");
      top.id = "test-topic";
      top.type = "text";
      top.placeholder = "Any subject, or type one";
      top.setAttribute("aria-label", "Subject");
      top.value = st.prefs.topic || "";
      top.addEventListener("input", function () { st.prefs.topic = top.value; testSave(); });
      row.appendChild(top);
      make.appendChild(row);
    }
    if (!test.make) {
      var acts = el("div", "test-row");
      if (canWriteSheet()) {
        acts.appendChild(testBtn("Write a full test", "btn-primary", function () { makeTest(true); }, "make-full"));
        acts.appendChild(testBtn("Write one passage", "", function () { makeTest(false); }, "make-one"));
      } else acts.appendChild(testBtn("Open Settings", "", function () { openSettings(); }));
      if (mayAdd()) acts.appendChild(testBtn("Put in my own test", "", function () { openTestForm(null); }, "test-own"));
      make.appendChild(acts);
      make.appendChild(el("p", "test-dim", "Academic Reading. Full: 3 passages, 40 questions, 60 minutes. "
        + "One passage: 13 or 14 questions, 20 minutes."));
    }
    w.appendChild(make);

    var list = Object.keys(st.papers).map(function (k) { return st.papers[k]; })
      .filter(function (p) { return p.skill === "reading"; }).sort(function (a, b) { return b.at - a.at; });
    var sec = el("section");
    sec.appendChild(el("h2", null, "Tests"));
    if (!list.length) sec.appendChild(el("p", "test-dim", "None yet."));
    list.forEach(function (p) { sec.appendChild(paperRow(p, st)); });
    w.appendChild(sec);

    var runs = st.runs.filter(function (r) { return r.skill === "reading"; });
    if (!runs.length) return;
    var past = el("section");
    past.appendChild(el("h2", null, "Results"));
    runs.slice(0, 30).forEach(function (r) {
      var b = el("button", "test-item");
      b.type = "button";
      b.dataset.run = r.id;
      b.appendChild(el("span", "test-band " + bandClass(r.band), bandSay(r.band)));
      var t = el("span", "test-name");
      t.appendChild(el("b", null, r.title));
      t.appendChild(el("span", "test-dim", r.raw + " of " + r.total + " · " + clockSay(r.used) + " · "
        + new Date(r.at).toLocaleDateString("en-GB")));
      b.appendChild(t);
      b.addEventListener("click", function () { openReview(r); });
      past.appendChild(b);
    });
    w.appendChild(past);
  }

  function makeProgress(box) {
    var mk = test.make, got = mk.parts.filter(Boolean).length;
    var row = el("div", "test-row");
    if (mk.state === "fail") {
      box.appendChild(el("p", "test-warn", mk.msg));
      row.appendChild(testBtn("Try again", "btn-primary", runMake, "make-again"));
    } else {
      box.appendChild(el("p", "test-wait", mk.jobs.length > 1
        ? "Writing the test: " + got + " of " + mk.jobs.length + " passages in…" : "Writing the passage and its questions…"));
      box.appendChild(el("p", "test-dim", "You can go and use the rest of the notebook meanwhile. Keep this page open."));
    }
    row.appendChild(testBtn("Cancel", "btn-quiet", function () { test.make = null; drawDetail(); }));
    box.appendChild(row);
  }

  function paperRow(p, st) {
    var row = el("div", "test-item");
    row.dataset.paper = p.id;
    var t = el("span", "test-name"), done = st.runs.filter(function (r) { return r.paper === p.id; });
    t.appendChild(el("b", null, p.title));
    var parts = p.parts ? p.parts.length : p.passages;
    t.appendChild(el("span", "test-dim", (p.from === "ai" ? "Written by AI" : "My own") + " · "
      + (parts ? plural(parts, "passage", "passages") + " · " : "") + plural(p.count, "question", "questions")
      + " · " + p.minutes + " min" + (done.length ? " · done " + plural(done.length, "time", "times") : "")
      + (!p.up && canWriteSheet() ? " · not in the sheet yet" : "")));
    row.appendChild(t);
    if (mayAdd()) {
      row.appendChild(testBtn("Edit", "btn-quiet", function () {
        wholePaper(p.id).then(openTestForm, function (err) { toast(testWhy(err)); });
      }));
      row.appendChild(testBtn("Delete", "btn-quiet", function () { dropPaper(p); }));
    }
    row.appendChild(testBtn(done.length ? "Take again" : "Start", "", function () { startSit(p.id); }));
    return row;
  }

  function dropPaper(p) {
    if (sitting() && sit.paper === p.id) { toast("That test is under way. Hand it in first."); return; }
    if (!window.confirm("Delete “" + p.title + "”" + (p.up ? ", here and in the sheet" : "")
      + "? Its results keep their scores, but the questions cannot be looked at again.")) return;
    (p.up ? (canWriteSheet() ? callSheet({ action: "deltest", id: p.id })
      : Promise.reject(new Error("It is in the sheet too, and the sheet is not linked here."))) : Promise.resolve())
      .then(function () {
        delete testStore().papers[p.id];
        testSave();
        testRedraw();
      }, function (err) { toast("Not deleted: " + testWhy(err)); });
  }

  /* The passage on one side and its questions on the other, each scrolling by
     itself, and every number along the foot, the way the computer test has it. */
  function testShell(sets, bar, marks) {
    var w = el("div", "sit");
    w.id = "sit";
    w.dataset.show = "text";
    w.appendChild(bar);
    var x = sets[test.part], body = el("div", "sit-body");
    var left = el("div", "sit-text read"), prose = el("div", "prose");
    left.appendChild(el("h1", null, x.part.title));
    x.r.paras.forEach(function (p) { prose.appendChild(proseNode(p)); });
    left.appendChild(prose);
    var right = el("div", "sit-qs"), quiz = el("div", "quiz");
    x.set.tasks.forEach(function (t) { quiz.appendChild(taskNode(t, x.r)); });
    right.appendChild(quiz);
    body.appendChild(left);
    body.appendChild(right);
    w.appendChild(body);

    var foot = el("div", "sit-foot");
    /* On a phone there is room for one of the two, and this turns it over. */
    var turn = testBtn("Questions", "sit-turn", function () {
      var qs = w.dataset.show === "text";
      w.dataset.show = qs ? "qs" : "text";
      turn.textContent = qs ? "Passage" : "Questions";
    });
    foot.appendChild(turn);
    sets.forEach(function (s, i) {
      var g = el("div", "sit-part" + (i === test.part ? " on" : ""));
      var b = el("button", "sit-pick", "Passage " + (i + 1));
      b.type = "button";
      b.addEventListener("click", function () { test.part = i; drawDetail(); });
      g.appendChild(b);
      s.set.slots.forEach(function (q) {
        var d = el("button", "sit-n", String(q.n));
        d.type = "button";
        d.dataset.for = q.n;
        d.setAttribute("aria-label", "Question " + q.n);
        if (marks) { if (marks[q.n] && marks[q.n].ok !== undefined) d.classList.add(marks[q.n].ok ? "right" : "wrong"); }
        else if (s.r.sit.answers[q.n]) d.classList.add("done");
        d.addEventListener("click", function () {
          if (test.part !== i) { test.part = i; drawDetail(); }
          goToQuestion(q.n);
        });
        g.appendChild(d);
      });
      foot.appendChild(g);
    });
    w.appendChild(foot);
    /* One row on a phone, so the part being read is brought to the front of it. */
    setTimeout(function () {
      var on = foot.querySelector(".sit-part.on");
      if (on) foot.scrollLeft = on.offsetLeft - turn.offsetWidth - 24;
    }, 0);
    return w;
  }

  function goToQuestion(n) {
    var w = document.getElementById("sit");
    if (w && w.dataset.show === "text") w.querySelector(".sit-turn").click();
    var at = w && w.querySelector('.sit-qs [data-n~="' + n + '"]');
    if (!at) return;
    if (at.scrollIntoView) at.scrollIntoView({ block: "center" });
    var f = at.matches("input,select") ? at : at.querySelector("button");
    if (f && !f.disabled) f.focus({ preventScroll: true });
  }

  /* An answer put down during a test: into the sitting, and lit along the foot. */
  function sitAnswer(run, n, v) {
    if (run !== sit) return;
    if (v) run.answers[n] = v; else delete run.answers[n];
    keepSit();
    var d = document.querySelector('.sit-n[data-for="' + n + '"]');
    if (d) d.classList.toggle("done", !!v);
  }

  function sitView() {
    runClock();
    var p = testStore().papers[sit.paper], bar = el("div", "sit-bar");
    bar.appendChild(testBtn("← Pause", "btn-quiet", function () {
      sitTick();
      test.open = false;
      drawDetail();
    }, "sit-leave"));
    bar.appendChild(el("span", "sit-title", p.title));
    var c = el("span", "sit-clock" + (sit.left < 300000 ? " low" : ""), clockSay(sit.left));
    c.id = "sit-clock";
    c.setAttribute("role", "timer");
    bar.appendChild(c);
    bar.appendChild(testBtn("Hand in", "btn-primary", askEndSit, "sit-end"));
    return testShell(readPaper(p, sit), bar, null);
  }

  /* ---- afterwards ---------------------------------------------------------- */

  function openReview(r) {
    wholePaper(r.paper).then(function () {
      test.review = r.id;
      test.part = -1;
      testRedraw();
    }, function () {
      toast("The questions of that test have been deleted or are not on this device: only its score is left.");
    });
  }

  function reviewView() {
    var run = testStore().runs.filter(function (r) { return r.id === test.review; })[0];
    var p = run && testStore().papers[run.paper];
    if (!p || !p.parts) { test.review = null; return testView(); }
    var m = markPaper(p, run.answers || {}), by = {};
    m.rows.forEach(function (x) { by[x.n] = x; });
    var why = readKey(p.parts.map(function (x) { return x.why || ""; }).join("\n"));
    var bar = el("div", "sit-bar");
    bar.appendChild(testBtn("← Tests", "btn-quiet", function () { test.review = null; drawDetail(); }, "review-out"));
    bar.appendChild(el("span", "sit-title", p.title));
    if (test.part >= 0) {
      bar.appendChild(testBtn("Score", "", function () { test.part = -1; drawDetail(); }));
    }
    if (test.part < 0) return scoreView(run, p, m, bar);

    var sets = readPaper(p, { answers: run.answers || {} });
    var w = testShell(sets, bar, by);
    /* The questions as they were left, not to be changed, each saying what it
       should have been and why. */
    [].forEach.call(w.querySelectorAll(".sit-qs button, .sit-qs input, .sit-qs select"), function (b) { b.disabled = true; });
    [].forEach.call(w.querySelectorAll(".sit-qs [data-n]"), function (node) {
      var many = node.dataset.n.indexOf(" ") > -1;
      var after = el("span", "ans" + (many || node.closest(".gap") ? "" : " line"));
      node.dataset.n.split(" ").forEach(function (n) {
        var x = by[n];
        if (!x) return;
        after.appendChild(el("span", x.ok === undefined ? "" : x.ok ? "right" : "wrong",
          x.ok === undefined ? "No key" : many ? n + ": " + x.want + (x.ok ? " ✓" : " ✗")
            : x.ok ? "✓" : "✗ " + x.want));
      });
      node.parentNode.insertBefore(after, node.nextSibling);
    });
    var told = sets[test.part].set.slots.filter(function (s) { return why[s.n]; });
    if (told.length) {
      var box = el("section", "task why");
      box.appendChild(el("h3", "qhead", "Why"));
      told.forEach(function (s) {
        var q = el("p", "qline");
        q.appendChild(el("b", null, s.n + ". " + (by[s.n].want || "") + " "));
        q.appendChild(document.createTextNode(why[s.n]));
        box.appendChild(q);
      });
      w.querySelector(".sit-qs .quiz").appendChild(box);
    }
    /* Afterwards the words can be looked up. During the test they cannot. */
    var body = w.querySelector(".sit-body");
    body.addEventListener("mouseup", onSelectToLookUp);
    body.addEventListener("touchend", onSelectToLookUp);
    return w;
  }

  function scoreView(run, p, m, bar) {
    var w = el("div", "tests score");
    w.id = "test-score";
    w.appendChild(bar);
    var top = el("div", "score-top");
    top.appendChild(el("span", "score-band " + bandClass(m.band), bandSay(m.band)));
    var t = el("div");
    t.appendChild(el("b", null, m.raw + " of " + m.total + " right"));
    t.appendChild(el("p", "test-dim", (m.total ? "About this band"
      + (m.total < 36 ? ", going by a paper shorter than the real one" : "") + ". " : "There is no answer key, so nothing could be marked. ")
      + "Time: " + clockSay(run.used) + " of " + clockSay((p.minutes || 60) * 60000) + "."
      + (p.from === "ai" ? " The AI wrote the key too, so check a mark that looks wrong against the passage." : "")));
    var none = m.rows.length - m.total;
    if (none && m.total) t.appendChild(el("p", "test-dim", plural(none, "question has", "questions have") + " no key and is not counted."));
    top.appendChild(t);
    w.appendChild(top);

    function tally(head, of) {
      var by = {}, order = [];
      m.rows.forEach(function (x) {
        if (x.ok === undefined) return;
        var k = of(x);
        if (!by[k]) { by[k] = [0, 0]; order.push(k); }
        by[k][1]++;
        if (x.ok) by[k][0]++;
      });
      var tab = el("table", "qtable"), hr = el("tr");
      hr.appendChild(el("th", null, head));
      hr.appendChild(el("th", null, "Right"));
      tab.appendChild(hr);
      order.forEach(function (k) {
        var tr = el("tr");
        tr.appendChild(el("td", null, k));
        tr.appendChild(el("td", null, by[k][0] + " of " + by[k][1]));
        tab.appendChild(tr);
      });
      w.appendChild(tab);
    }
    if (m.total) {
      tally("Passage", function (x) { return (x.part + 1) + ". " + p.parts[x.part].title; });
      tally("Kind of question", function (x) { return KIND_SAY[x.kind] || x.kind; });
    }
    var row = el("div", "test-row");
    row.appendChild(testBtn("Go through the answers", "btn-primary", function () { test.part = 0; drawDetail(); }, "score-review"));
    w.appendChild(row);
    return w;
  }

  /* ---- a paper of the reader's own ------------------------------------------ */

  function openTestForm(p) {
    var parts = (p ? p.parts : []).map(function (x) { return { title: x.title, text: x.text, quiz: x.quiz, why: x.why || "" }; });
    while (parts.length < (p ? 1 : 3)) parts.push({ title: "", text: "", quiz: "", why: "" });
    test.form = { id: p && p.id, from: p ? p.from : "mine", title: p ? p.title : "", minutes: p ? p.minutes : 60, parts: parts,
                  key: p ? p.parts.map(function (x) { return x.key || ""; }).filter(Boolean).join("\n") : "" };
    drawDetail();
  }

  /* What the form holds, as a paper: the empty parts left out, and the key on
     the first, since it is one key for the whole of it. */
  function formPaper() {
    var f = test.form;
    var parts = f.parts.filter(function (x) { return x.text.trim() || x.quiz.trim(); }).map(function (x, i) {
      return { title: x.title.trim() || "Passage " + (i + 1), text: x.text.trim(), quiz: x.quiz.trim(), why: x.why, key: "" };
    });
    if (parts.length) parts[0].key = f.key.trim();
    return { id: f.id || testId(), skill: "reading", from: f.from, title: f.title.trim(), minutes: Number(f.minutes) || 60,
             at: Date.now(), parts: parts };
  }

  function formSays() {
    var p = formPaper(), key = paperKey(p), slots = [], many = [];
    readPaper(p).forEach(function (x) { slots = slots.concat(x.set.slots); });
    slots.forEach(function (s) { if (!key[s.n] && !s.ans) many.push(s.n); });
    if (!slots.length) return "No questions found yet.";
    return plural(slots.length, "question", "questions") + " found, numbered " + slots[0].n + " to " + slots[slots.length - 1].n + ". "
      + (!many.length ? "Every one has an answer in the key."
        : many.length === slots.length ? "No answers in the key yet." : "No answer yet for " + many.join(", ") + ".");
  }

  function testForm() {
    var f = test.form, w = el("div", "tests test-form"), say = el("p", "test-dim"), wait = 0;
    w.id = "test-form";
    function look() { clearTimeout(wait); wait = setTimeout(function () { say.textContent = formSays(); }, 250); }
    function field(host, label, node, get, set, id) {
      var l = el("label", "field");
      l.appendChild(el("span", null, label));
      node.id = id;
      node.value = get;
      node.addEventListener("input", function () { set(node.value); look(); });
      l.appendChild(node);
      host.appendChild(l);
      return node;
    }
    function area(rows, hint) {
      var a = el("textarea");
      a.rows = rows;
      a.spellcheck = false;
      a.placeholder = hint;
      return a;
    }
    w.appendChild(el("h2", null, f.id ? "Edit the test" : "Put in my own test"));
    w.appendChild(el("p", "test-dim", "Kept in this browser" + (canWriteSheet() ? " and in the Tests tab of your sheet" : "")
      + ". It is never put on the public site."));
    var top = el("div", "test-row");
    field(top, "Name", el("input"), f.title, function (v) { f.title = v; }, "tf-title");
    var min = el("input");
    min.type = "number";
    min.min = 1;
    field(top, "Minutes", min, f.minutes, function (v) { f.minutes = v; }, "tf-min");
    w.appendChild(top);

    f.parts.forEach(function (x, i) {
      var sec = el("fieldset", "test-part");
      sec.appendChild(el("legend", null, "Passage " + (i + 1)));
      if (READINGS.length) {
        var pick = el("select");
        pick.setAttribute("aria-label", "Take passage " + (i + 1) + " from the notebook");
        pick.appendChild(el("option", null, "Take one from Passages…")).value = "";
        READINGS.forEach(function (r) { pick.appendChild(el("option", null, r.title)).value = r.id; });
        pick.addEventListener("change", function () {
          var r = byId[pick.value];
          if (!r) return;
          x.title = r.title;
          x.text = r.paras.map(function (q) { return (q.mark ? q.mark + ". " : "") + q.text; }).join("\n");
          if (r.quiz) x.quiz = r.quiz;
          drawDetail();
        });
        sec.appendChild(pick);
      }
      field(sec, "Title", el("input"), x.title, function (v) { x.title = v; }, "tf-t" + i);
      field(sec, "The passage", area(7, "Paste it here, a line to a paragraph. Letters A, B, C at the start of paragraphs are read as their labels."),
        x.text, function (v) { x.text = v; }, "tf-p" + i);
      var q = field(sec, "The questions", area(7, "Paste them here with their instructions, then press Read the questions."),
        x.quiz, function (v) { x.quiz = v; }, "tf-q" + i);
      /* The page's own setting-out, while the clipboard still has it. */
      q.addEventListener("paste", function (ev) {
        var page = "";
        try { page = ev.clipboardData ? fromHtml(ev.clipboardData.getData("text/html")) : ""; } catch (err) { page = ""; }
        setTimeout(function () { read(page); }, 0);
      });
      var seen = el("details", "test-seen"), shown = el("div");
      seen.appendChild(el("summary", null, "See them as they will look"));
      seen.appendChild(shown);
      function preview() {
        shown.textContent = "";
        if (seen.open) shown.appendChild(quizBody({ paras: testParas(x.text), sit: { answers: {} } }, x.quiz));
      }
      seen.addEventListener("toggle", preview);
      /* The reading the Questions place does of a paste, on this box. */
      function read(page) {
        var raw = q.value;
        if (/^\s*\?\s*[A-Za-z]/m.test(raw)) {
          var mend = mendMarks(raw);
          if (mend) raw = mend.text;
        } else {
          var said = tidyQuiz(page || raw);
          if (parseQuiz(said, []).slots.length) raw = said;
        }
        x.quiz = q.value = raw;
        look();
        preview();
      }
      sec.appendChild(testBtn("Read the questions", "", function () { read(""); }, "tf-read" + i));
      sec.appendChild(seen);
      w.appendChild(sec);
    });

    field(w, "The answer key, one to a line", area(8, "1 TRUE\n2 NOT GIVEN\n3 taxi / cab\n21-22 B, D"),
      f.key, function (v) { f.key = v; }, "tf-key");
    say.id = "tf-say";
    say.textContent = formSays();
    w.appendChild(say);
    var acts = el("div", "test-row");
    acts.appendChild(testBtn("Save the test", "btn-primary", saveTestForm, "tf-save"));
    acts.appendChild(testBtn("Cancel", "btn-quiet", function () {
      if (!window.confirm("Leave without saving this test?")) return;
      test.form = null;
      drawDetail();
    }, "tf-cancel"));
    w.appendChild(acts);
    return w;
  }

  function saveTestForm() {
    var p = formPaper();
    if (!p.title) { toast("Give the test a name."); return; }
    p.count = paperCount(p);
    if (!p.count) { toast("There are no questions to answer yet."); return; }
    if (sitting() && sit.paper === p.id) { toast("That test is under way. Hand it in before changing it."); return; }
    var st = testStore(), was = st.papers[p.id];
    st.papers[p.id] = p;
    if (!testSave()) {
      if (was) st.papers[p.id] = was; else delete st.papers[p.id];
      toast("Not saved: this browser is out of room. Delete a test that is only here and try again.");
      return;
    }
    test.form = null;
    drawDetail();
    if (!canWriteSheet()) { toast("Saved in this browser", true); return; }
    sendPaper(p).then(function () { toast("Saved, here and in the sheet", true); testRedraw(); },
      function (err) { toast("Saved in this browser, not in the sheet: " + testWhy(err)); });
  }

  function canTranslate() {
    return MODE === "static" && typeof fetch === "function";
  }

  function trText() {
    return trOut.map(function (p) { return p.vi || ""; }).join("\n\n").trim();
  }

  function translateView() {
    var w = el("div", "translate");
    var card = el("div", "tr-card");

    /* --- what you are writing --- */
    var left = el("div", "tr-half tr-src");
    var lhead = el("div", "tr-head");
    var from = el("span", "tr-lang", LANGS[trFrom()]);
    from.id = "tr-from";
    lhead.appendChild(from);
    left.appendChild(lhead);

    var ta = el("textarea");
    ta.id = "tr-in";
    ta.placeholder = "Type or paste here…";
    ta.value = trSource;
    ta.setAttribute("aria-label", "The text to translate");
    ta.addEventListener("input", function () {
      trSource = ta.value;
      trTyped();
      paintTrButtons();
    });
    left.appendChild(ta);

    var lfoot = el("div", "tr-foot");
    lfoot.appendChild(sayThis("tr-say-in", function () { return trSource; },
      function () { return trFrom(); }));
    lfoot.appendChild(copyThis("tr-copy-in", function () { return trSource; }));
    var clear = el("button", "tr-act tr-x");
    clear.type = "button";
    clear.id = "tr-clear";
    clear.title = "Clear it";
    clear.setAttribute("aria-label", clear.title);
    clear.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="2" stroke-linecap="round" aria-hidden="true">'
      + '<path d="M6 6l12 12M18 6L6 18"/></svg>';
    clear.addEventListener("click", function () {
      trSource = ""; trOut = []; trState = ""; trMsg = "";
      var box = document.getElementById("tr-in");
      if (box) { box.value = ""; box.focus(); }
      paintTranslation();
    });
    lfoot.appendChild(clear);
    lfoot.appendChild(el("span", "grow"));
    var count = el("span", "tr-count", "");
    count.id = "tr-count";
    lfoot.appendChild(count);
    left.appendChild(lfoot);
    card.appendChild(left);

    /* --- the turn between them, on the join itself --- */
    var swap = el("button", "tr-swap", "⇄");
    swap.type = "button";
    swap.id = "tr-swap";
    swap.title = "Translate the other way";
    swap.setAttribute("aria-label", swap.title);
    swap.addEventListener("click", swapDirection);
    card.appendChild(swap);

    /* --- what it says --- */
    var right = el("div", "tr-half tr-dst");
    var rhead = el("div", "tr-head");
    rhead.appendChild(el("span", "grow"));
    var to = el("span", "tr-lang", LANGS[trTo()]);
    to.id = "tr-to";
    rhead.appendChild(to);
    right.appendChild(rhead);

    var out = el("div", "tr-out");
    out.id = "tr-out";
    /* Select-to-look-up, but only where the answer is English: the notebook is
       an English notebook, and a Vietnamese word selected in it would be
       looked up in the one language it cannot help with. */
    if (trTo() === "en") {
      out.addEventListener("mouseup", onSelectToLookUp);
      out.addEventListener("touchend", onSelectToLookUp);
    }
    right.appendChild(out);

    var rfoot = el("div", "tr-foot");
    rfoot.appendChild(sayThis("tr-say-out", trText, function () { return trTo(); }));
    rfoot.appendChild(copyThis("tr-copy-out", trText));
    rfoot.appendChild(el("span", "grow"));
    var msg = el("span", "tr-msg", "");
    msg.id = "tr-msg";
    rfoot.appendChild(msg);
    right.appendChild(rfoot);
    card.appendChild(right);

    w.appendChild(card);
    return w;
  }

  /* The two buttons every box carries. A button with nothing to act on is
     dimmed rather than taken away: a row of them that comes and goes is a row
     that moves everything else with it. */
  function sayThis(id, textOf, langOf) {
    var b = el("button", "tr-act");
    b.type = "button";
    b.id = id;
    b.title = "Read it out";
    b.setAttribute("aria-label", b.title);
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"'
      + ' aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>'
      + '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'
      + '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    b.hidden = !canSpeak();
    b.addEventListener("click", function () { speak(textOf(), langOf()); });
    return b;
  }

  function copyThis(id, textOf) {
    var b = el("button", "tr-act");
    b.type = "button";
    b.id = id;
    b.title = "Copy it";
    b.setAttribute("aria-label", b.title);
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"'
      + ' aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/>'
      + '<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    b.addEventListener("click", function () { copyText(textOf()); });
    return b;
  }

  function copyText(text) {
    if (!text) return;
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      toast("This browser will not let the page copy for you.");
      return;
    }
    navigator.clipboard.writeText(text).then(function () {
      toast("Copied");
    }, function () {
      toast("Could not copy it.");
    });
  }

  /* Swapping puts the answer in the box you type into, which is what you
     wanted it for: check the Vietnamese by reading it back as English. */
  function swapDirection() {
    var answer = trText();
    trDir = trDir === "en-vi" ? "vi-en" : "en-vi";
    trSource = answer || trSource;
    trOut = [];
    trState = "";
    trMsg = "";
    drawDetail();
    runTranslate();
  }

  function trTyped() {
    if (trTimer) clearTimeout(trTimer);
    trTimer = setTimeout(function () { trTimer = 0; runTranslate(); }, TR_WAIT);
  }

  function paintTranslation() {
    var box = document.getElementById("tr-out");
    if (!box) return;
    box.textContent = "";
    if (!trOut.length) {
      box.appendChild(el("p", "tr-none", "Translation"));
    } else {
      trOut.forEach(function (p) {
        var b = el("div", "tr-para");
        if (p.vi) {
          b.appendChild(el("p", "vi", p.vi));
        } else if (p.err) {
          b.appendChild(el("p", "none", "Neither translator would answer for this."));
          var a = document.createElement("a");
          a.className = "btn";
          a.target = "_blank";
          a.rel = "noopener";
          a.href = translateUrl(p.en, trFrom(), trTo());
          a.textContent = "Open it in Google Translate";
          b.appendChild(a);
        } else {
          b.appendChild(el("p", "vi waiting", p.en));
        }
        box.appendChild(b);
      });
    }
    var msg = document.getElementById("tr-msg");
    if (msg) {
      msg.className = "tr-msg" + (trState === "working" ? " warn" : "");
      msg.textContent = trMsg;
    }
    paintTrButtons();
  }

  /* What can be acted on, and how much there is of it. */
  function paintTrButtons() {
    var src = (trSource || "").trim(), answer = trText();
    [["tr-say-in", src], ["tr-copy-in", src], ["tr-clear", src],
     ["tr-say-out", answer], ["tr-copy-out", answer]].forEach(function (pair) {
      var b = document.getElementById(pair[0]);
      if (b) b.disabled = !pair[1];
    });
    var count = document.getElementById("tr-count");
    if (count) {
      count.textContent = src ? fmt(src.length) + " characters" : "";
    }
  }

  function runTranslate() {
    var text = (trSource || "").trim();
    var mine = ++trRun;                      // anything older than this is stale
    if (!text) {
      trOut = []; trState = ""; trMsg = "";
      paintTranslation();
      return;
    }
    if (!canTranslate()) {
      trState = "";
      trMsg = "This copy of the page cannot reach a translator — open the site itself.";
      paintTranslation();
      return;
    }
    var paras = [];
    text.split(/\n+/).forEach(function (p) {
      var one = p.trim();
      if (one) paras.push({ en: one, vi: "", via: "", err: false });
    });
    if (!paras.length) return;
    trOut = paras;
    trState = "working";
    trMsg = "Translating…";
    paintTranslation();

    var seq = Promise.resolve(), from = trFrom(), to = trTo();
    paras.forEach(function (p) {
      seq = seq.then(function () {
        if (mine !== trRun) return null;     // typed again since; let it go
        return translateLong(p.en, from, to).then(function (got) {
          p.vi = got.text;
          p.via = got.via;
        }, function () {
          p.err = true;
        }).then(function () {
          if (mine === trRun) paintTranslation();
        });
      });
    });
    seq.then(function () {
      if (mine !== trRun) return;
      trState = "done";
      var by = {};
      trOut.forEach(function (p) { if (p.via) by[p.via] = true; });
      var names = Object.keys(by);
      var lost = trOut.filter(function (p) { return p.err; }).length;
      trMsg = !names.length ? "Nothing came back."
        : (lost ? plural(lost, "paragraph", "paragraphs") + " did not come back. " : "")
          + "Machine translation, by " + names.join(" and ");
      paintTranslation();
    });
  }

  /* A paragraph goes over in pieces: both translators take the text in the
     URL, and a URL is no place for a page of prose. The cuts are made at the
     ends of sentences, so each piece is still something a translator can
     read; a sentence longer than a piece is cut at a space. */
  function trChunks(text) {
    if (text.length <= TR_CHUNK) return [text];
    var out = [], cur = "";
    var sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) || [text];
    sentences.forEach(function (s) {
      while (s.length > TR_CHUNK) {
        var cut = s.lastIndexOf(" ", TR_CHUNK);
        if (cut < 1) cut = TR_CHUNK;
        if (cur.trim()) { out.push(cur); cur = ""; }
        out.push(s.slice(0, cut));
        s = s.slice(cut).replace(/^\s+/, "");
      }
      if ((cur + s).length > TR_CHUNK) { out.push(cur); cur = s; }
      else cur += s;
    });
    if (cur.trim()) out.push(cur);
    return out.map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function translateLong(text, from, to) {
    var parts = trChunks(text);
    var got = [], via = "";
    var seq = Promise.resolve();
    parts.forEach(function (bit) {
      seq = seq.then(function () {
        return machineTranslate(bit, from, to).then(function (one) {
          got.push(one.text);
          via = one.via;
        });
      });
    });
    return seq.then(function () { return { text: got.join(" "), via: via }; });
  }

  /* ---- the passage in Vietnamese, beside the English ----------------------

     Not the machine translation the selection card falls back on: that is for
     a phrase nobody wrote a gloss for. This is the whole passage put into
     Vietnamese by the same model that writes the Vietnamese column, read down
     the right of the English it belongs to, paragraph beside paragraph.

     It is asked for, never automatic: it costs a call to somebody's API key,
     and a reader who wants to read the English first should be allowed to. */
  var aiPane = null;             // { id, state, paras, by, msg }

  /* A passage is a thousand words and the model is asked for all of them, so
     it is asked a few paragraphs at a time and each answer is put up as it
     lands: the first of it is readable in seconds rather than the whole of it
     in a minute, and a passage that fails halfway keeps what it has.

     What comes back is kept, too. Pressing a tab and coming back used to mean
     asking — and paying — for the same translation again. */
  var AI_BATCH = 4;
  /* Twelve rather than six now that a chapter of a book can be translated
     too: a reader working through a book would otherwise push every passage's
     translation out within an evening. */
  var AI_KEEP = 12;                       // passages and chapters kept, oldest dropped first
  var AI_STORE_KEY = "engrowdict:aitr:v1";

  function aiStore() {
    try {
      var raw = localStorage.getItem(AI_STORE_KEY);
      var got = raw ? JSON.parse(raw) : {};
      return (got && typeof got === "object") ? got : {};
    } catch (err) { return {}; }
  }

  function aiStoreWrite(all) {
    var ids = Object.keys(all);
    if (ids.length > AI_KEEP) {
      ids.sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0); });
      while (ids.length > AI_KEEP) delete all[ids.shift()];
    }
    try { localStorage.setItem(AI_STORE_KEY, JSON.stringify(all)); }
    catch (err) { /* quota: the translation is worth less than the words */ }
  }

  /* Enough of the English to know it is still the same English: a passage that
     has been edited since is translated again rather than shown a translation
     of what it used to say. */
  function aiStamp(r) {
    var text = (r.paras || []).map(function (p) { return p.text; }).join("");
    return r.paras.length + ":" + text.length;
  }

  function aiKept(r) {
    var one = aiStore()[r.id];
    return (one && one.stamp === aiStamp(r)) ? one : null;
  }

  function aiKeep(r, done) {
    var all = aiStore();
    all[r.id] = {
      stamp: aiStamp(r), at: Date.now(),
      by: aiPane.by, paras: aiPane.paras, shut: !!(done === "shut"),
      plain: !!aiPane.plain,
      /* The title is kept beside the English it was made from rather than
         folded into the stamp above. Putting it in the stamp would have thrown
         away every translation already paid for, on the day this page learned
         to translate titles at all — and the paragraphs of those are still
         perfectly good. A passage whose title has changed since, or which was
         translated before there was a title to translate, asks for the one
         line and keeps the rest. */
      title: aiPane.title || "", en: r.title
    };
    aiStoreWrite(all);
  }

  /* The translation held for a passage, if it is of the title it has now. */
  function aiKeptTitle(r, kept) {
    return (kept && kept.en === r.title && kept.title) ? kept.title : "";
  }

  function aiShut(r, yes) {
    var all = aiStore();
    if (!all[r.id]) return;
    all[r.id].shut = !!yes;
    aiStoreWrite(all);
  }

  /* A chapter of a book is put into Vietnamese by Google Translate and
     nothing else. It is a chapter, not a passage: five thousand words, where
     the model would be minutes and somebody's API key, and the reader asked
     for it to be quick. Same column, same pairing paragraph for paragraph. */
  function openPlainPane(r) {
    var kept = aiKept(r);
    if (kept && kept.paras && kept.paras.length) {
      aiPane = { id: r.id, state: "done", paras: kept.paras, by: kept.by || "",
                 msg: "", title: aiKeptTitle(r, kept), plain: true, machine: true };
      aiShut(r, false);
      drawDetail();
      syncAiScroll();
      return;
    }
    if (aiPane && aiPane.id === r.id) { drawDetail(); return; }
    aiPane = { id: r.id, state: "working", paras: [], by: "", msg: "", done: 0,
               title: "", plain: true, machine: true };
    drawDetail();
    runAiTranslate(r);
  }

  function openAiPane(r) {
    var kept = aiKept(r);
    if (kept && kept.paras && kept.paras.length) {
      aiPane = { id: r.id, state: "done", paras: kept.paras, by: kept.by || "",
                 msg: "", title: aiKeptTitle(r, kept) };
      aiShut(r, false);
      drawDetail();
      syncAiScroll();
      if (!aiPane.title && canWriteSheet()) runAiTitle(r);
      return;
    }
    if (!canWriteSheet()) {
      toast("This goes through the sheet's Web App link — set it in Settings first.");
      return;
    }
    if (aiPane && aiPane.id === r.id) { drawDetail(); return; }
    aiPane = { id: r.id, state: "working", paras: [], by: "", msg: "", done: 0, title: "" };
    drawDetail();
    runAiTranslate(r);
  }

  /* Opening a passage that has one already puts it back up, unless it was the
     reader who closed it. */
  function restoreAiPane(r) {
    if (!r) return;
    var kept = aiKept(r);
    if (!kept || kept.shut || !kept.paras || !kept.paras.length) return;
    aiPane = { id: r.id, state: "done", paras: kept.paras, by: kept.by || "",
               msg: "", title: aiKeptTitle(r, kept) };
    if (kept.plain) { aiPane.plain = aiPane.machine = true; return; }
    /* The way most translations are seen again is this one — a passage opened
       from the list, not from the menu — so a heading still owing is fetched
       here too, or the passages kept from before titles would never get one. */
    if (!aiPane.title && canWriteSheet()) runAiTitle(r);
  }

  function closeAiPane() {
    // by the pane's own id: in a book there is no selectedRead, only a chapter
    if (aiPane) aiShut({ id: aiPane.id }, true);
    aiPane = null;
    drawDetail();
  }

  /* The title rides in as the first line of the first batch. It is a line of
     English like any other, so the sheet needs to know nothing new about it —
     no redeploy of the script for the sake of one heading — and it costs no
     extra call, because that batch was being sent anyway. */
  /* Who did the translating, as a line to put in the header. More than one
     hand can be in it — the model until it stopped answering, the translator
     after that — and the column should say so rather than pick one. */
  function noteSource(name) {
    if (!name || !aiPane) return;
    if (!aiPane.from) aiPane.from = aiPane.by ? [aiPane.by] : [];
    if (aiPane.by && aiPane.by.indexOf(name) > -1) return;
    aiPane.from.push(name);
    aiPane.by = aiPane.from.length > 1
      ? aiPane.from.slice(0, -1).join(", ") + " and " + aiPane.from[aiPane.from.length - 1]
      : aiPane.from[0];
  }

  function runAiTranslate(r) {
    var want = r.id;
    var lines = [r.title].concat(r.paras.map(function (p) { return stripMarks(p.text); }));
    var at = 0;

    function fill(k, said) {
      if (k === 0) aiPane.title = said; else aiPane.paras[k - 1] = said;
    }

    function landed(from, count) {
      // the count is of paragraphs; the title is not one of them
      aiPane.done = Math.min(r.paras.length, Math.max(0, at - 1));
      aiKeep(r);                                        // as far as it has got
      drawDetail();
      syncAiScroll();
      next();
    }

    /* The model is somebody else's server, and a busy one answers 503. Google
       Translate is not as good and does not pretend to be, but a passage left
       half translated is worse than one translated plainly — so the rest goes
       that way, and the header says whose words they are.

       The rest, not just the lines it refused: a model that is overloaded now
       will be overloaded a second later, and asking it again for every batch
       only makes the reader wait for the same answer. Press ↻ to try it. */
    function byMachine(from, batch) {
      var got = [], via = "";
      var seq = Promise.resolve();
      function one(line, i) {
        return translateLong(line, "en", "vi").then(function (it) {
          got[i] = it.text;
          via = it.via || via;
        }, function () { got[i] = ""; });
      }
      /* A chapter asks for its batch all at once: it is only Google, and a
         hundred paragraphs one after another is a minute of waiting. */
      if (aiPane && aiPane.plain) seq = Promise.all(batch.map(one));
      else batch.forEach(function (line, i) {
        seq = seq.then(function () { return one(line, i); });
      });
      seq.then(function () {
        if (!aiPane || aiPane.id !== want) return;
        var any = false;
        got.forEach(function (one, i) { if (one) { fill(from + i, one); any = true; } });
        if (!any) {
          // nobody would answer: this is the failure it always was
          aiPane.state = aiPane.paras.length ? "part" : "failed";
          aiPane.msg = aiPane.why || "It would not answer.";
          drawDetail();
          return;
        }
        noteSource(via || "Google Translate");
        landed(from, batch.length);
      });
    }

    function next() {
      if (!aiPane || aiPane.id !== want) return;          // closed, or another
      if (at >= lines.length) {
        aiPane.state = "done";
        aiKeep(r);
        drawDetail();
        syncAiScroll();
        return;
      }
      var from = at, batch = lines.slice(at, at + (aiPane.plain ? 8 : AI_BATCH));
      at += batch.length;
      if (aiPane.machine) { byMachine(from, batch); return; }
      callSheet({ action: "aitranslate", paras: batch }).then(function (res) {
        if (!aiPane || aiPane.id !== want) return;
        (res.paras || []).forEach(function (one, i) { fill(from + i, one); });
        noteSource(res.by || "the model");
        landed(from, batch.length);
      }, function (err) {
        if (!aiPane || aiPane.id !== want) return;
        aiPane.why = (err && err.message) ? err.message : String(err);
        aiPane.machine = true;
        byMachine(from, batch);
      });
    }
    next();
  }

  /* Just the heading, for a passage whose paragraphs are already translated
     and kept. One line, one call, and the rest is not asked for again. */
  function runAiTitle(r) {
    var want = r.id;
    callSheet({ action: "aitranslate", paras: [r.title] }).then(function (res) {
      if (!aiPane || aiPane.id !== want) return;
      var said = (res.paras || [])[0];
      if (!said) return;
      aiPane.title = said;
      noteSource(res.by || "the model");
      aiKeep(r);
      drawDetail();
      syncAiScroll();
    }, function () {
      translateLong(r.title, "en", "vi").then(function (got) {
        if (!aiPane || aiPane.id !== want || !got || !got.text) return;
        aiPane.title = got.text;
        noteSource(got.via || "Google Translate");
        aiKeep(r);
        drawDetail();
        syncAiScroll();
      }, function () { /* the paragraphs are the point; a heading can wait */ });
    });
  }

  function aiPaneView(r, tabs) {
    var w = el("aside", "aipane");
    w.id = "ai-pane";

    var head = el("div", "ai-head");
    head.appendChild(tabs || el("span", "ai-title", "Vietnamese"));
    var howFar = aiPane.done && r.paras.length
      ? "translating… " + aiPane.done + " of " + r.paras.length : "translating…";
    var by = el("span", "ai-by",
      aiPane.state === "working" ? howFar
        : aiPane.by ? "by " + aiPane.by : "");
    by.id = "ai-by";
    head.appendChild(by);
    head.appendChild(el("span", "grow"));
    var again = el("button", "iconbtn", "↻");
    again.type = "button";
    again.id = "ai-again";
    again.title = "Ask again";
    again.disabled = aiPane.state === "working";
    again.disabled = aiPane.state === "working";
    again.addEventListener("click", function () {
      var plain = !!aiPane.plain;
      aiPane = { id: r.id, state: "working", paras: [], by: "", msg: "",
                 done: 0, title: "", from: [], machine: plain, why: "", plain: plain };
      aiShut(r, false);
      drawDetail();
      runAiTranslate(r);
    });
    head.appendChild(again);
    var x = el("button", "iconbtn", "×");
    x.type = "button";
    x.id = "ai-close";
    x.title = "Close";
    x.setAttribute("aria-label", "Close the translation");
    x.addEventListener("click", closeAiPane);
    head.appendChild(x);
    w.appendChild(head);

    var body = el("div", "ai-body");
    body.id = "ai-body";
    if (aiPane.state === "failed") {
      body.appendChild(el("p", "ai-none", aiPane.msg || "It would not answer."));
    } else {
      if (aiPane.state === "part") {
        body.appendChild(el("p", "ai-none",
          "It stopped partway: " + aiPane.msg + " Press ↻ to ask for the rest."));
      }
      /* Not a failure, so not in the colour of one: the passage is all here,
         and the line says which of it the model did not do. */
      if (aiPane.machine && !aiPane.plain
        && aiPane.state !== "failed" && aiPane.state !== "part") {
        body.appendChild(el("p", "ai-note",
          "The model would not answer, so the rest of this is machine "
          + "translation. Press ↻ to ask it again."));
      }
      /* The heading, over its own column. Not an .ai-para: the paragraphs are
         numbered against the English ones on the other side, and everything
         that pairs the two columns — the scrolling that keeps them level, the
         wash under a selected sentence — counts on that numbering. A title
         woven in among them would shift every paragraph by one. */
      if (aiPane.title || aiPane.state === "working") {
        var h = el("p", "ai-h1" + (aiPane.title ? "" : " waiting"),
          aiPane.title || "…");
        body.appendChild(h);
      }
      r.paras.forEach(function (p, i) {
        var b = el("div", "ai-para");
        if (p.mark) {
          var m = el("span", "pmark", p.mark);
          m.setAttribute("aria-hidden", "true");
          b.appendChild(m);
        }
        var said = aiPane.paras[i];
        var line = el("p", said ? "vi" : "vi waiting");
        if (said) viInto(line, said);
        else line.textContent = aiPane.state === "working" ? "…" : "";
        b.appendChild(line);
        body.appendChild(b);
      });
    }
    w.appendChild(body);
    return w;
  }

  /* ---- what stands beside the passage -------------------------------------

     Two things want the room to the right of a passage: what it says in
     Vietnamese, and the questions set on it. Either, both or neither, because
     they answer different wants — one is for a passage being understood and
     the other for one being tested on, and a reader doing both at once is
     doing the thing the two of them together are for.

     Which are open is not a setting. It is which of them has been asked for
     on this passage: the translation says so by aiPane, the questions by the
     passage they were opened on. Both are forgotten when another passage is
     opened, which is the right answer to "did I want this here too?". */
  var quizOpen = null;              // the passage whose questions are showing

  /* About this much window, and three columns of prose can each hold a line
     of it. Under it they cannot, so the two on the right take turns. */
  var THREE_WIDE = 1200;
  var rightTab = "quiz";            // which of them the shared column shows

  function tightWindow() { return (window.innerWidth || 1200) < THREE_WIDE; }

  function rightPanes(r) {
    var out = [];
    if (!r) return out;
    if (aiPane && aiPane.id === r.id) out.push("ai");
    if (quizOpen === r.id && hasQuiz(r)) out.push("quiz");
    return out;
  }

  function paneView(which, r, tabs) {
    return which === "ai" ? aiPaneView(r, tabs) : quizPaneView(r, tabs);
  }

  /* The right-hand column when there is only room for one of them: the two
     names where the pane's own name would have been, so the strip that says
     what this column is is also the thing that changes it. */
  function sharedPane(r, panes) {
    if (panes.indexOf(rightTab) < 0) rightTab = panes[0];
    var tabs = el("span", "pane-tabs");
    panes.forEach(function (which) {
      var b = el("button", "pane-tab", which === "ai" ? "Vietnamese" : "Questions");
      b.type = "button";
      b.id = "pane-tab-" + which;
      b.setAttribute("aria-pressed", String(rightTab === which));
      b.addEventListener("click", function () {
        if (rightTab === which) return;
        rightTab = which;
        drawDetail();
      });
      tabs.appendChild(b);
    });
    return paneView(rightTab, r, tabs);
  }

  /* The widths of the panes to the right of a passage, and the rules between
     them. One function for both because they are the same rule: it stands to
     the left of a pane and drags that pane wider, and which pane that is, is
     the only thing either of them knows that the other does not. */
  var PANE = {
    ai:   { v: "--ai-w", id: "ai-pane", key: "ai", min: 280, max: 760, def: 420 },
    quiz: { v: "--q-w", id: "quiz-pane", key: "quizw", min: 300, max: 760, def: 440 }
  };

  function paneWidth(which, px) {
    var p = PANE[which];
    document.documentElement.style.setProperty(
      p.v, Math.round(Math.min(p.max, Math.max(p.min, px))) + "px");
  }

  function paneWidthNow(which) {
    var p = PANE[which];
    return parseInt(document.documentElement.style.getPropertyValue(p.v), 10) || p.def;
  }

  function savePaneWidth(which) {
    try {
      var s = JSON.parse(localStorage.getItem(LIST_KEY) || "{}");
      s[PANE[which].key] = paneWidthNow(which);
      localStorage.setItem(LIST_KEY, JSON.stringify(s));
    } catch (err) { /* private mode */ }
  }

  /* The rule between two columns, dragged to give the one on its right more
     room. Measured off that pane's own right-hand edge rather than the split's,
     which is the same number while it is the last column and is not once there
     is another one past it. */
  function paneSplitter(which) {
    var bar = el("div", "aisplit");
    bar.id = which === "ai" ? "ai-split" : "quiz-split";
    bar.dataset.pane = which;
    bar.setAttribute("role", "separator");
    bar.setAttribute("aria-orientation", "vertical");
    bar.tabIndex = 0;

    var dragging = false;
    function move(ev) {
      if (!dragging) return;
      var pane = document.getElementById(PANE[which].id);
      if (!pane) return;
      var x = ev.touches ? ev.touches[0].clientX : ev.clientX;
      paneWidth(which, pane.getBoundingClientRect().right - x);
    }
    function stop() {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("resizing");
      savePaneWidth(which);
    }
    bar.addEventListener("mousedown", function (ev) {
      dragging = true;
      document.body.classList.add("resizing");
      ev.preventDefault();
    });
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", stop);
    bar.addEventListener("touchstart", function () { dragging = true; }, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", stop);
    bar.addEventListener("keydown", function (ev) {
      var now = paneWidthNow(which);
      if (ev.key === "ArrowLeft") paneWidth(which, now + 24);
      else if (ev.key === "ArrowRight") paneWidth(which, now - 24);
      else return;
      ev.preventDefault();
      savePaneWidth(which);
    });
    return bar;
  }

  /* ---- passages of your own -----------------------------------------------

     The passages the page ships with come out of the sheet, so a passage added
     here goes into the sheet as well: two rows, the numbered title and the
     body under it, exactly where parse_sheet.py and the sync both look for
     them. It shows up in the list at once, and it stays on this device until a
     publish brings it back down as one of the sheet's own. */
  var MINE_READ_KEY = "engrowdict:passages:v1";

  function myPassages() {
    try {
      var raw = localStorage.getItem(MINE_READ_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (err) { return []; }
  }

  function keepPassages(list) {
    try { localStorage.setItem(MINE_READ_KEY, JSON.stringify(list)); }
    catch (err) { /* quota */ }
  }

  function indexPassage(r, id) {
    r.id = id;
    r.paras = (r.paras || []).map(function (p) {
      return typeof p === "string" ? { text: p } : p;
    });
    r._text = r.paras.map(function (x) { return stripMarks(x.text); }).join(" ");
    r._w = norm(r.title);
    r._all = norm(r.title + " " + r._text);
    return r;
  }

  /* ---- how a passage is written -------------------------------------------

     A passage lives in one cell of the sheet and comes down in data.json as
     plain strings, so the formatting has to live in the text itself. Marks
     rather than markup: **bold**, *italic*, __underline__, `code`, [red]…[/]
     for one of four colours, and at the start of a line # for a heading, - for
     a bullet and > for a step of indent, repeated for more.

     Which means the sheet still reads as a passage to anybody looking at it,
     parse_sheet.py and the sync need not know any of this, and a passage
     written before today renders exactly as it did. The buttons over the box
     put the marks in; nobody has to remember them. */
  var COLOURS = [["red", "Red"], ["green", "Green"], ["amber", "Amber"], ["grey", "Grey"]];
  var INLINE_RE = new RegExp("(\\*\\*[^*\\n]+\\*\\*|__[^_\\n]+__|\\*[^*\\n]+\\*|`[^`\\n]+`|\\[(?:red|green|amber|grey)\\][^\\[\\]\\n]*\\[\\/\\])", "g");

  function inlineInto(host, text) {
    var at = 0, m;
    INLINE_RE.lastIndex = 0;
    while ((m = INLINE_RE.exec(text))) {
      if (m.index > at) host.appendChild(document.createTextNode(text.slice(at, m.index)));
      var t = m[0];
      if (t.slice(0, 2) === "**") host.appendChild(el("b", null, t.slice(2, -2)));
      else if (t.slice(0, 2) === "__") host.appendChild(el("u", null, t.slice(2, -2)));
      else if (t.charAt(0) === "*") host.appendChild(el("i", null, t.slice(1, -1)));
      else if (t.charAt(0) === "`") host.appendChild(el("code", null, t.slice(1, -1)));
      else {
        var shut = t.indexOf("]");
        host.appendChild(el("span", "c-" + t.slice(1, shut),
          t.slice(shut + 1, t.lastIndexOf("[/]"))));
      }
      at = m.index + t.length;
    }
    if (at < text.length) host.appendChild(document.createTextNode(text.slice(at)));
  }

  /* The line's own shape: what it is, and how far in it sits. */
  function blockOf(text) {
    var t = String(text || ""), depth = 0, kind = "p";
    while (/^>[ \t]?/.test(t)) { depth++; t = t.replace(/^>[ \t]?/, ""); }
    if (/^#[ \t]+/.test(t)) { kind = "h"; t = t.replace(/^#[ \t]+/, ""); }
    else if (/^-[ \t]+/.test(t)) { kind = "li"; t = t.replace(/^-[ \t]+/, ""); }
    return { kind: kind, depth: Math.min(depth, 4), text: t };
  }

  /* The same line with the marks taken off, for the places that hold no
     formatting: the list, the search, the count of words. */
  function stripMarks(text) {
    var b = blockOf(text);
    INLINE_RE.lastIndex = 0;
    return b.text.replace(INLINE_RE, function (t) {
      if (t.slice(0, 2) === "**" || t.slice(0, 2) === "__") return t.slice(2, -2);
      if (t.charAt(0) === "*" || t.charAt(0) === "`") return t.slice(1, -1);
      var shut = t.indexOf("]");
      return t.slice(shut + 1, t.lastIndexOf("[/]"));
    });
  }

  /* One paragraph, as it is meant to be read. */
  function proseNode(x) {
    var b = blockOf(x.text);
    var node = el(b.kind === "h" ? "h2" : "p",
      (b.kind === "li" ? "bullet" : "") + (x.mark ? " labelled" : "")
      + (b.depth ? " in" + b.depth : ""));
    if (x.mark) {
      var m = el("span", "pmark", x.mark);
      m.setAttribute("aria-hidden", "true");
      node.appendChild(m);
    }
    inlineInto(node, b.text);
    return node;
  }

  /* ---- writing a passage --------------------------------------------------

     What you type is what it looks like: the box is the passage, set the way
     the reader will see it, and the buttons act on what is selected in it. The
     marks are still what goes to the sheet — a passage is one cell there and a
     plain string in data.json — but they are put on when it is saved and taken
     off when it is opened, so nobody has to look at them.

     The wrapping is done with ranges rather than execCommand: the old command
     is deprecated, it writes whatever markup the browser fancies, and half of
     what it writes would have to be untangled again on the way out. */
  function passEditor() { return document.getElementById("pass-body"); }

  function editorFromParas(paras) {
    var box = passEditor();
    if (!box) return;
    box.textContent = "";
    var lines = (paras && paras.length) ? paras : [{ text: "" }];
    lines.forEach(function (x) { box.appendChild(proseNode(x)); });
  }

  /* Back out again: one line to a block, with the marks put on. */
  function parasFromEditor() {
    var box = passEditor(), out = [];
    if (!box) return out;
    for (var i = 0; i < box.childNodes.length; i++) {
      var n = box.childNodes[i];
      if (n.nodeType === 3) {                 // typed straight into the box
        var loose = String(n.nodeValue).replace(/[ \t\n]+/g, " ").trim();
        if (loose) out.push(loose);
        continue;
      }
      if (n.nodeType !== 1 || n.tagName === "BR") continue;
      var line = lineMarks(n);
      if (line) out.push(line);
    }
    return out;
  }

  function lineMarks(node) {
    var cls = String(node.className || ""), pre = "";
    var deep = /in(\d)/.exec(cls);
    var depth = deep ? Number(deep[1]) : 0;
    while (depth-- > 0) pre += "> ";
    if (node.tagName === "H1" || node.tagName === "H2" || node.tagName === "H3") pre += "# ";
    else if (node.tagName === "LI" || cls.indexOf("bullet") > -1) pre += "- ";
    var body = inlineMarks(node).replace(/[ \t\n]+/g, " ").trim();
    return body ? pre + body : "";
  }

  function inlineMarks(node) {
    var out = "";
    for (var i = 0; i < node.childNodes.length; i++) {
      var n = node.childNodes[i];
      if (n.nodeType === 3) { out += n.nodeValue; continue; }
      if (n.nodeType !== 1) continue;
      var cls = String(n.className || "");
      if (cls.indexOf("pmark") > -1) continue;     // the A/B/C label is not text
      if (n.tagName === "BR") { out += " "; continue; }
      var inner = inlineMarks(n);
      var colour = /c-(red|green|amber|grey)/.exec(cls);
      if (n.tagName === "B" || n.tagName === "STRONG") out += "**" + inner + "**";
      else if (n.tagName === "I" || n.tagName === "EM") out += "*" + inner + "*";
      else if (n.tagName === "U") out += "__" + inner + "__";
      else if (n.tagName === "CODE" || n.tagName === "TT") out += "`" + inner + "`";
      else if (colour) out += "[" + colour[1] + "]" + inner + "[/]";
      else out += inner;
    }
    return out;
  }

  /* ---- what the buttons do ------------------------------------------------ */

  /* Where the caret was last seen in the box. Pressing a button can only ever
     be about what was selected before it was pressed, and a browser that hands
     focus to the button on the way takes the selection with it. */
  var lastRange = null;

  function liveRange() {
    var sel = window.getSelection && window.getSelection();
    var box = passEditor();
    if (!box || !sel || !sel.rangeCount) return null;
    var range = sel.getRangeAt(0);
    if (!box.contains(range.commonAncestorContainer)) return null;
    return { sel: sel, range: range };
  }

  function editorRange() {
    var got = liveRange();
    if (got) return got;
    var sel = window.getSelection && window.getSelection();
    var box = passEditor();
    if (!sel || !box || !lastRange) return null;
    if (!box.contains(lastRange.commonAncestorContainer)) return null;
    sel.removeAllRanges();
    sel.addRange(lastRange);
    return { sel: sel, range: lastRange };
  }

  function rememberRange() {
    var got = liveRange();
    if (got) lastRange = got.range.cloneRange();
    syncMarkBar();
  }

  function tagIs(tag) {
    return function (n) { return n.tagName === tag; };
  }
  function classIs(cls) {
    return function (n) { return String(n.className || "").indexOf(cls) > -1; };
  }

  /* The buttons for what the caret is standing in are lit: pressing one of
     those takes that formatting off again, and it should look like it will. */
  function syncMarkBar() {
    var bar = document.querySelector("#pass-dlg .markbar");
    var box = passEditor();
    if (!bar || !box) return;
    var got = liveRange();
    var at = got ? got.range.startContainer : null;
    var on = {};
    if (at) {
      on.Bold = !!inside(at, tagIs("B"));
      on.Italic = !!inside(at, tagIs("I"));
      on.Underline = !!inside(at, tagIs("U"));
      on.Monospace = !!inside(at, tagIs("CODE"));
      COLOURS.forEach(function (c) { on[c[1]] = !!inside(at, classIs("c-" + c[0])); });
      var block = inside(at, function (n) { return n.parentNode === box; });
      if (block) {
        on.Heading = block.tagName === "H2";
        on.Bullet = String(block.className || "").indexOf("bullet") > -1;
      }
    }
    var btns = bar.querySelectorAll(".markbtn");
    for (var i = 0; i < btns.length; i++) {
      var lit = !!on[btns[i].dataset.act];
      btns[i].setAttribute("aria-pressed", String(lit));
      if (btns[i].classList) btns[i].classList.toggle("on", lit);
    }
  }

  /* The element of this kind the selection sits inside, if it sits inside one:
     pressing Bold on something already bold takes the bold off. */
  function inside(node, test) {
    var box = passEditor();
    while (node && node !== box) {
      if (node.nodeType === 1 && test(node)) return node;
      node = node.parentNode;
    }
    return null;
  }

  function unwrap(node) {
    var parent = node.parentNode;
    while (node.firstChild) parent.insertBefore(node.firstChild, node);
    parent.removeChild(node);
  }

  function toggleInline(tag, cls) {
    var got = editorRange();
    if (!got) return;
    var test = function (n) {
      return cls ? String(n.className || "").indexOf(cls) > -1 : n.tagName === tag;
    };
    var had = inside(got.range.startContainer, test)
      || inside(got.range.endContainer, test);
    if (had) {
      /* The words that were inside it stay selected — not the paragraph they
         sit in, or the next press would act on the whole of it. */
      var first = had.firstChild, last = had.lastChild;
      unwrap(had);
      if (first && last) {
        var back = document.createRange();
        back.setStartBefore(first);
        back.setEndAfter(last);
        var sel = window.getSelection && window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(back); }
        lastRange = back.cloneRange();
      }
      return;
    }
    if (got.range.collapsed) return;
    var wrap = document.createElement(tag);
    if (cls) wrap.className = cls;
    try {
      wrap.appendChild(got.range.extractContents());
      got.range.insertNode(wrap);
      keepSelection(wrap);
    } catch (err) { /* a selection across two paragraphs: leave it alone */ }
  }

  /* The words that were acted on stay selected, so the next button acts on
     them too and the caret does not walk off to the end of the box. */
  function keepSelection(node) {
    var sel = window.getSelection && window.getSelection();
    if (!sel || !node) return;
    var range = document.createRange();
    range.selectNodeContents(node);
    sel.removeAllRanges();
    sel.addRange(range);
    lastRange = range.cloneRange();
  }

  /* Every block the selection touches, for the buttons that work on lines. */
  function blocksTouched() {
    var box = passEditor();
    if (!box) return [];
    var got = editorRange();
    if (!got) return [];
    var from = inside(got.range.startContainer, function (n) { return n.parentNode === box; });
    var to = inside(got.range.endContainer, function (n) { return n.parentNode === box; });
    if (!from) return [];
    var out = [], on = from;
    while (on) {
      out.push(on);
      if (on === to || !to) break;
      on = on.nextSibling;
    }
    return out;
  }

  function swapTag(node, tag) {
    var made = document.createElement(tag);
    made.className = node.className;
    while (node.firstChild) made.appendChild(node.firstChild);
    node.parentNode.replaceChild(made, node);
    return made;
  }

  function setDepth(node, by) {
    var cls = String(node.className || "");
    var deep = /in(\d)/.exec(cls);
    var depth = Math.max(0, Math.min(4, (deep ? Number(deep[1]) : 0) + by));
    cls = cls.replace(/ ?in\d/g, "").trim();
    node.className = (cls + (depth ? " in" + depth : "")).trim();
  }

  function markButtons(onChange) {
    var bar = el("div", "markbar");

    function press(label, title, run, cls) {
      var b = el("button", "markbtn" + (cls ? " " + cls : ""), label);
      b.type = "button";
      b.title = title;
      b.setAttribute("aria-label", title);
      b.dataset.act = title;
      // mousedown, not click: the box must not lose what is selected in it
      b.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
      b.addEventListener("click", function (ev) {
        ev.preventDefault();
        run();
        onChange();
      });
      bar.appendChild(b);
      return b;
    }

    press("B", "Bold", function () { toggleInline("B", ""); }, "mb-b");
    press("I", "Italic", function () { toggleInline("I", ""); }, "mb-i");
    press("U", "Underline", function () { toggleInline("U", ""); }, "mb-u");
    press("</>", "Monospace", function () { toggleInline("CODE", ""); }, "mb-code");
    bar.appendChild(el("span", "mb-sep"));

    press("H", "Heading", function () {
      blocksTouched().forEach(function (b) {
        swapTag(b, b.tagName === "H2" ? "P" : "H2");
      });
    }, "mb-h");
    press("\u2022", "Bullet", function () {
      blocksTouched().forEach(function (b) {
        var cls = String(b.className || "");
        b.className = cls.indexOf("bullet") > -1
          ? cls.replace(/ ?bullet/, "").trim() : (cls + " bullet").trim();
      });
    });
    press("\u2192", "Indent", function () {
      blocksTouched().forEach(function (b) { setDepth(b, 1); });
    });
    press("\u2190", "Outdent", function () {
      blocksTouched().forEach(function (b) { setDepth(b, -1); });
    });
    bar.appendChild(el("span", "mb-sep"));

    COLOURS.forEach(function (c) {
      var b = press("", c[1], function () { toggleInline("SPAN", "c-" + c[0]); },
        "mb-c c-dot-" + c[0]);
      b.appendChild(el("span", "dot"));
    });
    press("\u232b", "Take the marks off", function () {
      blocksTouched().forEach(function (b) {
        var text = b.textContent;
        b.textContent = "";
        b.className = String(b.className || "").replace(/ ?in\d| ?bullet/g, "").trim();
        var plain = b.tagName === "H2" ? swapTag(b, "P") : b;
        plain.textContent = text;
      });
    });
    return bar;
  }


  /* ---- writing a set of questions ----------------------------------------

     Not the editor the passage gets. There the marks are scaffolding and the
     box shows the passage the way it will be read, because what is being
     written is prose and the marks are in the way of seeing it. Here the
     marks are the thing: `? tfng` is not a decoration on a question, it is
     what makes the next six lines questions. A box that hid them would be
     hiding the only part of this anybody has to get right.

     So: a plain box, the lines as they are, and a row of buttons that put in
     the shapes nobody should have to remember — which is the same bargain the
     passage editor strikes, made the other way up. */
  var QUIZ_BITS = [
    ["! ", "Instruction", "The line in the box over a task"],
    ["? tfng", "True / False / Not given", "Each line below is a statement"],
    ["? ynng", "Yes / No / Not given", "Each line below is a claim"],
    ["? choice", "Multiple choice", "A question, then its answers as - lines"],
    ["? tfng 27", "Starts at…", "The number this set's first question takes"],
    ["? notes", "Note completion", "Notes with ___{} blanks typed into"],
    ["? sentence", "Sentence completion", "One sentence a line, each with a ___{}"],
    ["? summary", "Summary completion", "A summary with ___{} blanks in it"],
    ["? table", "Table completion", "Rows written | label | what is asked"],
    ["? match", "Matching", "Answered with the passage's own A, B, C"],
    ["? short", "Short answer", "A question, an answer typed in"],
    ["@ ", "Figure", "A diagram or a map — or paste one straight into the box"],
    ["___{}", "Blank", "A numbered blank, and what it wants"],
    ["* A ", "Word for the box", "One of the words a task picks from"],
    [" = ", "Answer", "What this line's blank wants"]
  ];


  /* ---- a paste, tidied ----------------------------------------------------

     Questions are copied off a page that already set them out, and what comes
     across is the setting-out without the page: a number on a line of its own,
     the options under it each on theirs, "TRUE FALSE NOT GIVEN" printed as
     three lines because they were three buttons, a (31) where a box was, and
     the site's own "! Report" caught in the middle of it.

     All of which is regular. The shape is still in the text — it is just in
     the shape the other page used — so this reads it back out rather than
     asking anybody to retype it or asking a model to guess at it. A model
     could not supply the one thing missing anyway: the answers are not in what
     was copied, because the page was not showing them.

     What it cannot work out it leaves alone and says so. The box is still the
     box: nothing is saved from here, it is written back for the reader to look
     at, and the answers are theirs to fill in. */

  /* The line a paper opens a task with, and what that line means it is. The
     claims and the views are looked for before the information, because
     "agree with the claims of the writer" also contains the other one. */
  var TELLS = [
    /* Loose on the wording, because every site words it its own way: "Do the
       following statements agree with the information given in the Reading
       Passage?" and "Do the statements below agree with the information
       provided in the Reading Passage?" are the same instruction, and a
       recogniser tied to one of them reads the other as a question. */
    [/statements\b.*\bagree with the (claims|views|opinions)/i, "ynng"],
    [/statements\b.*\bagree with the information/i, "tfng"],
    [/^(true|false|not given)\b.*\bif\b/i, "tfng"],
    [/choose the correct letter/i, "choice"],
    [/choose (one|two|three|four) letters/i, "choice"],
    /* "Complete the summary" and "Complete the following summary of the
       paragraphs of Reading Passage" are the same instruction. Room is left
       for the words a page puts in between, and no more than that: the
       instruction is still the thing that has to be recognised. */
    [/complete the (\w+\s+){0,3}summary/i, "summary"],
    /* A table is rows against a column of labels, and read as notes it comes
       out as one long list with the labels stranded in it. */
    [/complete the (\w+\s+){0,3}table/i, "table"],
    [/complete the (\w+\s+){0,3}sentences/i, "sentence"],
    [/complete the (\w+\s+){0,3}(notes|flow-?chart|diagram)/i, "notes"],
    [/label the (diagram|map|plan|picture)/i, "notes"],
    [/choose the correct heading/i, "match"],
    /* Two lists side by side, matched against each other: "Match the year
       with the correct event in the history of the can." Nothing in that
       says heading or paragraph, and a matching task that is not about
       paragraphs is still a matching task. */
    [/\bmatch (the|each)\b[^.]*\b(with|to|against)\b/i, "match"],
    [/list of headings/i, "match"],
    [/which (paragraph|section)\b/i, "match"],
    [/^(reading passage|the passage) has \w+ (paragraphs|sections)/i, "match"],
    [/answer the questions below/i, "short"],
    [/^choose (one|two|no more than)\b/i, "notes"]
  ];

  /* What the other page left behind that means nothing here: its own report
     link, the row of letters standing in for a box, the second line of an
     instruction that only says again how to write the answer down. */
  var QNOISE = /^(!|report|[A-Z]\s*[-–]\s*[A-Z]|write (the|your) (correct )?(letter|answer)s?\b.*|questions?\s+\d+\s*[-–]\s*\d+|(list of )?headings?|list of words|options?|select \d+ answers?.*)$/i;

  /* "27." is the number over a question. "(31)" is a box in the middle of a
     sentence that the paste broke onto a line of its own. The brackets are
     the whole of the difference, and getting it wrong turns a summary into
     five questions with no words in them. */
  /* The numerals a list of headings is numbered with, longest first so that
     viii is read as viii and not as v followed by iii. */
  var ROMANS = "xiii|xii|viii|vii|iii|ix|iv|vi|xi|ii|x|v|i";
  var ROMAN_RUN = new RegExp("(?:^|\\s)(" + ROMANS + ")[.)]\\s+", "gi");

  /* A list of headings that came across as one line, which is how it comes
     across when the page set them out as a block and the clipboard took the
     block as a paragraph. Three numerals in order is a list; two is a
     coincidence, and a sentence with "i." in it twice is not worth breaking
     a paragraph over. */
  function headingsFrom(line) {
    ROMAN_RUN.lastIndex = 0;
    var marks = [], m;
    while ((m = ROMAN_RUN.exec(line))) {
      marks.push({ lab: m[1].toLowerCase(), at: m.index, from: ROMAN_RUN.lastIndex });
    }
    if (marks.length < 3) return null;
    var items = [];
    for (var i = 0; i < marks.length; i++) {
      var to = i + 1 < marks.length ? marks[i + 1].at : line.length;
      var text = line.slice(marks[i].from, to).trim();
      if (text) items.push({ lab: marks[i].lab, text: text });
    }
    if (items.length < 3) return null;
    return { head: line.slice(0, marks[0].at).trim(), items: items };
  }

  /* The answer set of a matching task, printed as a row of letters under the
     word Options: A B C D E F G H I J K. It is not a question — it is what
     the questions are answered with. Three at the least, or two initials in
     a line of prose would be read as a set. */
  var LETTER_SET = /^(?:options?\s*[:.]?\s*)?([A-Za-z](?:\s*[,、·]?\s+[A-Za-z]){2,})$/i;

  var QNUM = /^(\d{1,2})\s*[.):]?$/;                // 27.  27)  27
  var QGAP = /^\((\d{1,2})\)$/;                     // (31)
  /* A. …  B) …  iii. …  7. …
     Labels only: a single letter, a numeral, or a number. Anything wider
     would read "Mr. Smith arrived" as the option Smith arrived, labelled
     Mr — and a page of questions has more abbreviations in it than it has
     options. The numerals go first in the alternation, or viii reads as v
     followed by iii. */
  var QOPT = new RegExp("^\\(?(" + ROMANS + "|[A-Za-z]|\\d{1,2})\\)?[.)]\\s+(.+)$");
  /* The buttons, printed. One to a line where the page stacked them, or all
     three on one where it did not.

     These are worth more than the instruction above. A page may word its
     instruction any way it likes, but a statement to be judged true or false
     is always followed by the words TRUE, FALSE and NOT GIVEN, because they
     were the three things to press. So where the instruction was not
     recognised, these say what the task is — and where it was, they agree. */
  /* An empty answer box, as the clipboard takes it. A page draws the box and
     writes something faint inside to show it is a box — three dots, a row of
     underscores, a dash or two — and copying the page copies the something
     faint, because that is the only part of a box that is text.

     On a line of its own it stands in front of what it is labelling; at the
     start of a line it is already in front of it. Either way it is where the
     answer goes. */
  var DOTS = /^[.\u2026_\u2013\u2014\-]{2,}$/;
  var DOTS_LEAD = /^[.\u2026_\u2013\u2014\-]{2,}\s+(\S.*)$/;
  /* And at the end of one, which is where note completion puts it: "close to
     a trackway called the ......". Only inside a body, where a blank is a
     blank; at the end of a question in a list the answer box is already
     where the task says it is, and the dots are the box it was drawn in. */
  var DOTS_TAIL = /\s+[.\u2026_\u2013\u2014\-]{2,}\s*$/;

  /* The boxes a line says its answers go in. "questions 33-38" and "boxes
     33-38" are the same claim made twice in the same breath, and the first
     of them is enough to know which task is being talked about. */
  var QRANGE =
    /\b(?:boxes?|questions?)\s+(\d{1,2})\s*(?:[-\u2013\u2014]|to)\s*(\d{1,2})\b/i;

  function rangeIn(text) {
    var m = QRANGE.exec(text || "");
    return m ? { from: Number(m[1]), to: Number(m[2]) } : null;
  }

  /* The label down the side of a table: 1st, 2nd, Stage 3, Second. It says
     which row this is, so it is never a place an answer goes and never the
     thing a box at the end of it belongs to. */
  var ROW_LAB =
    /^(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d{1,2}|(?:stage|step|phase|day|week|year|type|part)\s+\w{1,8})$/i;

  function rowLab(text) {
    return String(text || "").length < 20 && ROW_LAB.test(String(text || "").trim());
  }

  var QJUDGE = /^(true|false|not given|yes|no)$/i;
  var QJUDGE3 = /^(true\s+false|yes\s+no)\s+not\s*given$/i;
  /* And the same three where a page printed them on the end of the statement
     rather than under it. */
  var QJUDGE_TAIL = /[\s.]+((?:true\s+false|yes\s+no)\s+not\s*given)\s*$/i;

  /* ---- a paste, as the page had it ---------------------------------------

     Every reading below this point is an attempt to work out, from plain
     text, something the page it came off knew and the plain text threw away:
     which lines were one row of a table, which were headings, where a box
     stood and what number it had. Copying a web page flattens all of that
     into characters, and the flattening loses a different thing on every
     paper — which is why each new kind of task has arrived with a new way of
     coming out wrong.

     It need not be worked out. A copy from a browser carries the page as
     well as the text: the clipboard holds text/html beside text/plain, and
     the html still has the rows, the cells, the headings and the boxes. Read
     that instead and there is nothing to guess.

     What comes out of here is not marks. It is the same plain text the other
     path gets, only flattened the way the page meant it rather than the way
     the clipboard managed — one line to a row, boxes where boxes were — and
     the reading that follows is the reading that was already there. */

  /* The words of one block, with anything that was a box written as a box. */
  function sayHtml(node) {
    var said = "";
    (function go(n) {
      if (n.nodeType === 3) { said += n.nodeValue; return; }
      if (n.nodeType !== 1) return;
      var tag = (n.tagName || "").toLowerCase();
      if (tag === "script" || tag === "style" || tag === "noscript") return;
      /* The places a page gives somebody to write in. */
      if (tag === "input" || tag === "select" || tag === "textarea") {
        said += " ... ";
        return;
      }
      if (tag === "br") { said += " "; return; }
      /* And the box it drew rather than offered: an element of its own whose
         whole content is the faint something a page writes inside a box. */
      if (!n.children.length && DOTS.test((n.textContent || "").trim())) {
        said += " ... ";
        return;
      }
      for (var i = 0; i < n.childNodes.length; i++) go(n.childNodes[i]);
    })(node);
    return said.replace(/\s+/g, " ").trim();
  }

  /* A number in brackets and the box drawn beside it are one box, and the
     number is the part worth keeping: it is what says where the task's
     numbering starts. */
  function oneBox(line) {
    return line.replace(/(\(\d{1,2}\))\s*[.\u2026_\u2013\u2014-]{2,}/g, "$1")
      .replace(/[.\u2026_\u2013\u2014-]{2,}\s*(\(\d{1,2}\))/g, "$1")
      .replace(/(\S)(\(\d{1,2}\))/g, "$1 $2");
  }

  var HTML_BLOCK = "p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,figcaption,dt,dd";

  function fromHtml(html) {
    if (!html || !window.DOMParser) return "";
    var doc;
    try { doc = new DOMParser().parseFromString(html, "text/html"); }
    catch (err) { return ""; }
    if (!doc || !doc.body) return "";

    var out = [], seen = [];

    /* A row of a table is a row, its cells divided by tabs — which is what
       the reading below already takes a tab to mean. A block anywhere else
       is a line. Taken in document order, and never twice: a cell inside a
       row is the row's, not a block of its own. */
    function already(node) {
      for (var i = 0; i < seen.length; i++) {
        if (seen[i] === node || seen[i].contains(node)) return true;
      }
      return false;
    }

    var rows = doc.body.querySelectorAll("tr");
    var blocks = doc.body.querySelectorAll(HTML_BLOCK);
    var all = [];
    var i;
    for (i = 0; i < rows.length; i++) all.push(rows[i]);
    for (i = 0; i < blocks.length; i++) all.push(blocks[i]);
    /* Document order, so a table in the middle of a page stays in the
       middle of what comes out of it. */
    all.sort(function (a, b) {
      if (a === b) return 0;
      var how = a.compareDocumentPosition(b);
      return (how & 4) ? -1 : 1;              // 4: b follows a
    });

    for (i = 0; i < all.length; i++) {
      var node = all[i];
      if (already(node)) continue;
      var said;
      if ((node.tagName || "").toLowerCase() === "tr") {
        var cells = node.children, bits = [];
        for (var c = 0; c < cells.length; c++) {
          bits.push(oneBox(sayHtml(cells[c])));
        }
        while (bits.length && !bits[bits.length - 1]) bits.pop();
        said = bits.join("\t");
      } else {
        said = oneBox(sayHtml(node));
      }
      seen.push(node);
      if (said) out.push(said);
    }

    /* Nothing with a block in it: a copy of a run of words out of the
       middle of a paragraph, which the text of the paste says better. */
    if (!out.length) return "";
    return out.join("\n");
  }

  function tidyQuiz(raw) {
    var lines = String(raw || "").split(/\r?\n/);
    var out = [], kind = "", opened = false, firstN = 0;
    /* Where this task's ? line sits in `out`. The kind is sometimes not known
       until a line or two after the task has started — the words that say so
       come under the first statement, not over it — so the line is written
       where it belongs and put right when the answer arrives. */
    var kindAt = -1;
    /* Whether anything so far says these are questions at all. A paragraph of
       prose dropped in the box is a paragraph of prose, and opening a task
       over it would turn every sentence into a question with no answer — so
       a task opens on evidence: a number against a line, a box to fill, a
       lettered option, or an instruction that named the kind outright. */
    var sawQ = false;
    /* A box read a line before the words it belongs to. The next line that
       has anything in it is what it is labelling. */
    var boxNext = false;
    var said = [];            // the question being gathered, a line at a time
    var body = [];            // a summary being gathered, likewise
    var bank = 0;             // how many words the open task's box has taken
    var seenBlank = false;    // whether this task's body has started
    /* A box already read, waiting to see whether the next line is the dots
       the page drew it with. A page prints "(17)" and then the box itself,
       and both of them are the one box — counted twice, a summary of three
       gaps became six and every question after it moved three along. */
    var justGap = false;
    /* How much of this task has been written down, and whether a blank line
       stands just behind. A title is the thing over a block, so it is the
       first line of one — anywhere else a short line without a full stop is
       a line of the block, and reading every one of them as a title turned
       a table into a stack of headings. */
    var laid = 0, afterGap = true;
    /* How many lines of this task came in carrying the page's own bullet. */
    var starred = 0;
    /* The label of the table row being filled, held until the line it labels
       arrives: a paper puts it on a line of its own above them. */
    var tabLab = "";
    /* The open task's own instruction, kept so that the next instruction can
       be told from a line of it. */
    var tellNow = "";
    /* How many questions have been taken under it. Nothing taken yet is what
       separates a list to choose from, which comes over the questions, from
       a list of answers, which comes under one. */
    var took = 0;

    function flushSaid() {
      if (!said.length) return;
      var text = mend(said.join(" "));
      /* Some pages print the three buttons on the end of the statement rather
         than under it, and a statement is not asking anybody whether it is
         true, false or not given — it is the thing being judged. */
      var tail = QJUDGE_TAIL.exec(text);
      if (tail) {
        text = text.slice(0, tail.index).replace(/[\s.]+$/, "") + ".";
        if (kind !== "tfng" && kind !== "ynng") {
          sayKind(/^yes/i.test(tail[1]) ? "ynng" : "tfng");
        }
      }
      /* The answer is not in what was copied — the page was not showing it —
         so the place for it is left open rather than guessed at. */
      out.push(text + " = ");
      took++;
      said = [];
    }

    function flushBody() {
      if (!body.length) return;
      out.push(mend(body.join(" ")));
      took++;
      body = [];
    }

    /* A sentence put back together out of the lines a page broke it into.
       The break fell where the box was, so the space that stood in for the
       box is now standing in front of the full stop that followed it. */
    function mend(text) {
      return text.replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1")
        /* The dashes or underscores a page leaves where its answer box was.
           "Section A --" is asking about Section A; the dashes were the box. */
        .replace(/[\s]*[-\u2013\u2014_]{2,}\s*$/, "")
        .trim();
    }

    function openTask(k) {
      flushSaid();
      flushBody();
      kind = k;
      opened = false;
      kindAt = -1;
      bank = 0;
      took = 0;
      tellNow = "";
      laid = 0;
      afterGap = true;
      starred = 0;
      tabLab = "";
      justGap = false;
      seenBlank = false;
      /* A box left waiting by the task before this one has nothing to label
         here. It was the dashes under the last of that task's questions,
         where a list has no use for one. */
      boxNext = false;
    }

    /* What this task turns out to be, said late. */
    function sayKind(k) {
      kind = k;
      if (opened && kindAt > -1) out[kindAt] = "? " + k;
    }

    /* Held back until the first number is known, so the set can be told where
       it starts in the one place that needs telling. */
    function ensureOpen() {
      if (opened) return;
      if (!kind && !sawQ) return;      // nothing yet says these are questions
      /* Without the number: the first one read is the one that matters and it
         may not have been read yet. It is written into the first ? line at
         the end, and the tasks after it follow on by themselves.

         And with a kind even where none has been said yet. Numbered questions
         with nothing under them to choose from are answered by typing, which
         is what short means; if the three words turn up two lines later, the
         line is put right then. */
      out.push("? " + (kind || "short"));
      kindAt = out.length - 1;
      opened = true;
    }

    /* Put the box back on the end of the line it was taken off. A heading is
       not a place for an answer and neither is a table's row label, so
       neither of them takes it: what it belongs to is then the line after,
       and boxNext is how that is said. */
    function backBox() {
      for (var k = out.length - 1; k >= 0; k--) {
        var l = out[k];
        if (!l || !l.trim()) return false;
        var cell = /^\|/.test(l) ? l.slice(l.lastIndexOf("|") + 1).trim() : "";
        if (/^[?!*@#]/.test(l)) return false;
        if (/^\|/.test(l) && !cell) return false;
        if (!/^[-|]/.test(l)) return false;
        if (rowLab(cell || l.replace(/^-\s*/, ""))) return false;
        out[k] = l.replace(/\s+$/, "") + " ___{}";
        return true;
      }
      return false;
    }

    function blanks(text) {
      return text.replace(/\((\d{1,2})\)/g, function (all, n) {
        if (!firstN) firstN = Number(n);
        return "___{}";
      });
    }

    /* Whether the line after this one carries straight on from it: a box
       where the rest of the sentence should be, or the punctuation that
       followed the box. A line that runs on is half a sentence, however
       short it is and whatever it does not end with — and half a sentence
       is not the title of anything. */
    function runsOn(i) {
      for (var j = i + 1; j < lines.length; j++) {
        var next = lines[j].trim();
        if (!next) continue;
        return DOTS.test(next) || !!DOTS_LEAD.exec(next) || QGAP.test(next)
          || /^[.,;:)]/.test(next);
      }
      return false;
    }

    lines.forEach(function (raw2, at) {
      /* A tab between two things on one line is the gap between two columns.
         Collapsed into a space with the rest of the whitespace it was the
         one part of a pasted table that said where its columns were. */
      var cols = raw2.indexOf("\t") > -1
        ? raw2.split("\t").map(function (c) { return c.replace(/\s+/g, " ").trim(); })
          .filter(function (c) { return c; })
        : null;
      var line = raw2.replace(/\s+/g, " ").trim();
      if (!line) { afterGap = true; justGap = false; return; }
      if (QNOISE.test(line)) return;
      var wasGap = justGap;
      justGap = false;

      /* An instruction opens a task and says what kind it is. */
      var told = null;
      for (var t = 0; t < TELLS.length; t++) {
        if (TELLS[t][0].test(line)) { told = TELLS[t]; break; }
      }
      /* A list of numbered headings, which may have the instruction that
         introduces it run together on the same line — that is how it arrives
         when the page set the list out as a block and the clipboard took the
         block as one paragraph. What stands in front of the first numeral is
         the instruction, less the word that introduced the list. */
      var heads = headingsFrom(line);
      if (heads) {
        openTask(told ? told[1] : "match");
        if (out.length) out.push("");
        var lead = heads.head.replace(/\b(list of )?headings?\b[\s:]*$/i, "").trim();
        if (lead) { out.push("! " + lead); tellNow = lead; }
        ensureOpen();
        heads.items.forEach(function (h) {
          out.push("* " + h.lab + ". " + h.text);
        });
        return;
      }

      if (told) {
        openTask(told[1]);
        out.push(out.length ? "" : null);
        out.push("! " + line);
        tellNow = line;
        return;
      }

      /* Not recognised, but it names the boxes its answers go in, and they
         are not the boxes the open task named. That is a second instruction,
         however it chose to word itself, and what follows belongs to it.

         Without this the second task's list of options piles onto the first
         task's list of headings and its questions carry on the first task's
         numbering — which the count under the instruction then reports as a
         disagreement it can see and cannot do anything about. */
      var mine = line.length > 40 ? rangeIn(line) : null;
      if (mine) {
        var his = rangeIn(tellNow);
        /* An instruction wide enough to need two lines, the boxes named on
           the second of them. Nothing has been asked under it yet, so there
           is nothing for this to be the start of: it is the rest of what is
           already written, and joining it on is what lets the line after it
           be compared against the whole instruction. */
        if (!his && tellNow && !took && !said.length && !bank && !body.length) {
          for (var k = out.length - 1; k >= 0; k--) {
            if (out[k] && out[k].charAt(0) === "!") {
              out[k] = out[k] + " " + line;
              break;
            }
          }
          tellNow = tellNow + " " + line;
          return;
        }
        if (his ? his.from !== mine.from : took > 0) {
          openTask("");
          out.push(out.length ? "" : null);
          out.push("! " + line);
          tellNow = line;
          return;
        }
      }

      /* The three words a paper prints under a statement were three buttons,
         and the task says which three they are once it knows. Where it does
         not, they are what tells it: an instruction can be worded any way at
         all, but a statement to be judged is always followed by these. */
      if (QJUDGE.test(line) || QJUDGE3.test(line)) {
        if (kind !== "tfng" && kind !== "ynng") {
          if (/^yes\b/i.test(line)) sayKind("ynng");
          else if (/^(true|false)\b/i.test(line)) sayKind("tfng");
          else if (/^no$/i.test(line)) sayKind("ynng");
        }
        return;
      }

      var m;

      if ((m = LETTER_SET.exec(line)) && (!kind || kind === "match")) {
        var set = m[1].split(/[^A-Za-z]+/).filter(Boolean);
        if (set.length > 2) {
          if (kind !== "match") sayKind("match");
          sawQ = true;
          ensureOpen();
          set.forEach(function (L) { out.push("* " + L.toUpperCase()); });
          return;
        }
      }

      /* The box, alone on its line or at the start of one. Labelling a
         diagram is the one task where the answer comes before the words,
         and a page that draws it that way copies it that way. */
      /* A box in a summary stands in the sentence, between the words either
         side of it: "called ...... . He separated" is one sentence with a
         gap in it. A box in a set of notes stands in front of the thing it
         labels, on a line of its own, because that is how a diagram is
         labelled. Same three dots, two different places, and which it is is
         which kind of task they are in.

         Run as a label in a summary, the last box of all had nothing after
         it to label and was simply lost — which is a question the reader can
         see on the page and cannot answer. */
      if (DOTS.test(line)) {
        /* The box this page drew for the number on the line before. One box,
           printed as a number and then as the space to write in. */
        if (wasGap) { justGap = true; return; }
        sawQ = true;
        if (!kind) sayKind("notes");
        if (kind === "summary") { ensureOpen(); body.push("___{}"); seenBlank = true; }
        else boxNext = true;
        return;
      }
      if ((m = DOTS_LEAD.exec(line))) {
        if (wasGap) { line = m[1]; }      // the same box, and then the words
        else {
        sawQ = true;
        if (!kind) sayKind("notes");
        if (kind === "summary") { line = "___{} " + m[1]; seenBlank = true; }
        else { boxNext = true; line = m[1]; }
        }
      }

      if ((m = QGAP.exec(line))) {
        if (!firstN) firstN = Number(m[1]);
        seenBlank = true;
        sawQ = true;
        took++;
        justGap = true;
        ensureOpen();
        if (kind === "summary") { body.push("___{}"); return; }
        /* A row whose label has arrived and whose words have not: the box is
           in the words, which are the line after this one. */
        if (!tabLab && backBox()) return;
        boxNext = true;
        return;
      }
      if ((m = QNUM.exec(line))) {
        if (!firstN) firstN = Number(m[1]);
        sawQ = true;
        took++;
        ensureOpen();
        flushSaid();
        /* And the paragraph as well as the question. A summary numbered 6
           and 7 is two sentences with a gap in each, not one paragraph with
           two — and run together, the second gap landed in the middle of the
           first sentence's words. */
        flushBody();
        return;
      }

      if ((m = QOPT.exec(line))) {
        /* The same shape twice over: under a question it is one of its
           answers, and over a summary it is one of the words the summary
           picks from. Which it is, is which kind of task is open. */
        if (kind === "summary" || kind === "match" || kind === "notes") {
          if (!seenBlank) {
            ensureOpen();
            /* As written, and with the stop kept, so the one that reads it
               back knows the label from the words. A box of words is
               lettered in capitals and a list of headings is numbered in
               small letters, and whoever copied it had them right. */
            out.push("* " + m[1] + ". " + m[2]);
            bank++;
            return;
          }
        } else if (!kind && !took && !said.length) {
          /* A to G under an instruction that has not asked anything yet.
             Options belong under the question they answer, so a lettered
             list with no question over it is the bank the questions draw
             from, and the task is a matching one. */
          sawQ = true;
          ensureOpen();
          sayKind("match");
          out.push("* " + m[1] + ". " + m[2]);
          bank++;
          return;
        } else if (kind || sawQ) {
          ensureOpen();
          flushSaid();
          out.push("- " + m[1].toUpperCase() + ". " + m[2]);
          took++;
          return;
        }
      }

      var hasBlank = /\(\d{1,2}\)/.test(line);
      if (hasBlank) seenBlank = true;

      if (kind === "table") {
        ensureOpen();
        var cell = blanks(line.replace(DOTS_TAIL, " ___{}"));
        /* Columns the paste kept: a header row, or a whole row on one line. */
        if (cols && cols.length > 1) {
          out.push("| " + cols.map(function (c) {
            return blanks(c.replace(DOTS_TAIL, " ___{}"));
          }).join(" | "));
          laid++;
          tabLab = "";
          afterGap = false;
          return;
        }
        if (!laid && !/[.:;,]$/.test(cell) && cell.length < 70 && !runsOn(at)) {
          out.push("# " + cell);         // the name over the table
          laid++;
          afterGap = false;
          return;
        }
        if (rowLab(cell)) { tabLab = cell; afterGap = false; return; }
        if (boxNext) { cell = "___{} " + cell; boxNext = false; seenBlank = true; }
        out.push("| " + tabLab + " | " + cell);
        tabLab = "";
        laid++;
        afterGap = false;
        return;
      }

      if (kind === "summary" || kind === "notes" || kind === "sentence") {
        /* A short line with no stop at the end of it is a title over a set
           of notes — unless a box is standing in front of it, in which case
           it is the thing the box is labelling, and the shortness is only
           because a label on a diagram is short. */
        if (!boxNext && !seenBlank && !bank && body.length === 0
            && (!laid || afterGap)
            && line.length < 70 && !/[.:;,]$/.test(line) && !runsOn(at)) {
          ensureOpen();
          out.push("# " + line);           // the title over a set of notes
          laid++;
          afterGap = false;
          return;
        }
        /* And the heading over the next block of them. The page bulleted its
           notes and did not bullet this, which is the page saying so; a line
           that opens in the middle of a sentence is not a heading however it
           is punctuated, and neither is one with a box in it. */
        if (kind === "notes" && starred && !/^[*\u2022]\s/.test(line)
            && line.length < 60 && !boxNext
            && !/\(\d{1,2}\)|___\{/.test(line)
            && /^[A-Z"'\u201c]/.test(line) && !/[.:;,]$/.test(line)) {
          ensureOpen();
          out.push("# " + line);
          laid++;
          afterGap = false;
          return;
        }
        if (/^[*\u2022]\s/.test(line)) starred++;
        ensureOpen();
        laid++;
        afterGap = false;
        var said2 = blanks(line.replace(DOTS_TAIL, " ___{}"));
        if (said2 !== blanks(line)) seenBlank = true;
        if (boxNext) { said2 = "___{} " + said2; boxNext = false; seenBlank = true; }
        if (kind === "notes" || kind === "sentence") {
          out.push("- " + said2); took++; seenBlank = true;
        } else body.push(said2);
        return;
      }

      /* A figure already written as a mark is a figure, not a question. */
      if (/^@\s+\S/.test(line)) { ensureOpen(); out.push(line); return; }

      /* Anything else is the words of a question, which a paste often breaks
         over several lines because the page it came off was narrow. */
      if (hasBlank) { ensureOpen(); out.push(blanks(line)); return; }

      /* Unless the three buttons are on the end of it, in which case the line
         is a whole statement and says so: nothing else in a reading paper
         ends in those words. It opens the task where no instruction did, and
         it closes the statement, because the next line is the next one. */
      if (QJUDGE_TAIL.test(line)) {
        sawQ = true;
        if (kind !== "tfng" && kind !== "ynng") {
          sayKind(/\bYES\s+NO\b/i.test(line) ? "ynng" : "tfng");
        }
        ensureOpen();
        said.push(line);
        flushSaid();
        return;
      }

      ensureOpen();
      said.push(line);
    });

    flushSaid();
    flushBody();

    /* The number is known only once the first one has been read, and by then
       the ? line is already written. */
    if (firstN > 1) {
      for (var i = 0; i < out.length; i++) {
        if (out[i] && out[i].charAt(0) === "?") {
          out[i] = out[i].replace(/^\?\s*(\w+).*$/, "? $1 " + firstN);
          break;
        }
      }
    }
    /* The same reading the repair pass does, done here as well: a paste and
       a set saved by an older build are the same marks arriving by two
       doors, and a rule that holds at one of them holds at the other. */
    var said3 = out.filter(function (x) { return x !== null; });
    mendBody(said3);
    return said3.join("\n").trim() + "\n";
  }

  var editingQuiz = null;        // the passage whose questions are being written

  function quizBox() { return document.getElementById("quiz-body"); }

  function quizDialog() {
    var dlg = document.createElement("dialog");
    dlg.id = "quiz-dlg";

    var head = el("div", "dlg-head");
    var h = el("h2", null, "Add questions");
    h.id = "quiz-head";
    head.appendChild(h);
    head.appendChild(el("p", null,
      "Which passage they are on, then the questions themselves."));
    dlg.appendChild(head);

    var body = el("div", "dlg-body");

    var pick = el("label", "field");
    pick.appendChild(el("span", null, "The passage"));
    var sel = el("select");
    sel.id = "quiz-for";
    /* Which passage decides the letters a matching task offers, so the
       preview is a different thing on a different passage. */
    sel.addEventListener("change", queuePreview);
    pick.appendChild(sel);
    body.appendChild(pick);

    var f = el("div", "field");
    var top = el("div", "field-top");
    top.appendChild(el("span", null, "The questions"));
    top.appendChild(el("span", "grow"));
    /* Copied off a page that already set them out, what comes across is that
       page's setting-out. This reads it back into marks rather than asking
       anybody to retype it — and writes the answer back into the box, not
       into the sheet, because what it could not work out is for the reader to
       put right before anything is saved. */
    var tidy = el("button", "btn tidybtn", "Tidy up a paste");
    tidy.type = "button";
    tidy.id = "quiz-tidy";
    tidy.title = "Turn questions copied off a page into the marks below";
    tidy.addEventListener("click", runTidy);
    top.appendChild(tidy);
    f.appendChild(top);
    f.appendChild(quizBits());
    var box = el("textarea", "mono quiz-edit");
    box.id = "quiz-body";
    box.rows = 12;          // the height is the stylesheet's; this is a floor
    box.spellcheck = false;
    box.setAttribute("aria-label", "The questions");
    box.addEventListener("input", queuePreview);
    /* A paste is the moment the tidying is for, so the paste does it. Asking
       for a button afterwards means knowing there is one, and what arrives
       in the box before it is pressed is a page of prose with nothing
       answerable in it — which is exactly what it looks like in the preview,
       and exactly as useless.

       Only when there is nothing in marks already, and only when reading it
       actually finds questions. Anything else is left where it was put. */
    box.addEventListener("paste", function (ev) {
      /* A picture first: a paste carrying one is a paste of a picture, and
         whatever text came with it is the page's caption for it, not the
         questions. */
      var pic = pictureIn(ev.clipboardData);
      if (pic) { ev.preventDefault(); takeFigure(pic); return; }
      /* Read now: the clipboard is only the clipboard while the paste is
         happening, and by the time a timeout runs there is nothing left on
         it to ask. */
      var page = "";
      try {
        page = ev.clipboardData
          ? fromHtml(ev.clipboardData.getData("text/html")) : "";
      } catch (err) { page = ""; }
      setTimeout(function () { autoTidy(page); }, 0);
    });
    box.addEventListener("dragover", function (ev) {
      if (pictureIn(ev.dataTransfer)) ev.preventDefault();
    });
    box.addEventListener("drop", function (ev) {
      var pic = pictureIn(ev.dataTransfer);
      if (!pic) return;
      ev.preventDefault();
      takeFigure(pic);
    });
    f.appendChild(box);
    f.appendChild(el("p", "hint",
      "One task to a ? line. Numbers are not written against the questions: "
      + "they are the order the blanks come in, so nothing can fall out of "
      + "step. A set that does not open at 1 says so once — ? choice 27 — and "
      + "the rest follow on. A diagram goes in where the caret is: paste it, "
      + "or drop the file on the box."));

    /* Beside it, the same thing as the reader will meet it. The marks are
       written to be read by the page and not by a person, so a form that
       showed only the marks was asking its writer to hold the rendering in
       their head and check it there. The question a writer has is always
       whether this is right yet, and the only honest answer to it is the
       thing itself. */
    var pv = el("div", "field");
    var pvTop = el("div", "field-top");
    pvTop.appendChild(el("span", null, "How it will read"));
    pvTop.appendChild(el("span", "grow"));
    var tally = el("span", "tally");
    tally.id = "quiz-tally";
    pvTop.appendChild(tally);
    pv.appendChild(pvTop);
    var prev = el("div", "quiz-prev");
    prev.id = "quiz-preview";
    pv.appendChild(prev);

    var split = el("div", "quiz-split");
    split.appendChild(f);
    split.appendChild(pv);
    body.appendChild(split);
    dlg.appendChild(body);

    var foot = el("div", "dlg-foot");
    var row = el("label", "checkrow");
    row.id = "quiz-to-sheet-row";
    var cb = el("input");
    cb.type = "checkbox";
    cb.id = "quiz-to-sheet";
    cb.checked = true;
    row.appendChild(cb);
    row.appendChild(el("span", null, "Write straight into the sheet"));
    foot.appendChild(row);
    var msg = el("span", "dlg-msg");
    msg.id = "quiz-msg";
    foot.appendChild(msg);
    foot.appendChild(el("span", "spacer2"));
    var drop = el("button", "btn danger", "Remove");
    drop.type = "button";
    drop.id = "quiz-drop";
    drop.addEventListener("click", dropQuiz);
    foot.appendChild(drop);
    var cancel = el("button", "btn", "Cancel");
    cancel.type = "button";
    cancel.id = "quiz-cancel";
    cancel.addEventListener("click", function () { dlg.close(); });
    foot.appendChild(cancel);
    var save = el("button", "btn btn-primary", "Save questions");
    save.type = "button";
    save.id = "quiz-save";
    save.addEventListener("click", saveQuiz);
    foot.appendChild(save);
    dlg.appendChild(foot);
    return dlg;
  }

  /* The shapes, as buttons. Each drops its own text in at the caret, and the
     ones that wrap something — the blank, the answer — leave the caret where
     the writing goes next. */
  function quizBits() {
    var bar = el("div", "markbar quizbar");
    QUIZ_BITS.forEach(function (bit) {
      var b = el("button", "markbtn mb-w", bit[1]);
      b.type = "button";
      b.title = bit[2];
      b.addEventListener("click", function () { putQuizBit(bit[0]); });
      bar.appendChild(b);
    });
    return bar;
  }

  function putQuizBit(text) {
    var box = quizBox();
    if (!box) return;
    var at = box.selectionStart, to = box.selectionEnd;
    var all = box.value;
    /* A line mark belongs at the start of its own line; an answer or a blank
       belongs where the caret is. The difference is which of them makes sense
       halfway through a sentence. */
    var ownLine = text.charAt(0) === "?" || text.charAt(0) === "!"
      || text.charAt(0) === "*";
    var put = text;
    if (ownLine) {
      var head = all.slice(0, at);
      if (head && head.charAt(head.length - 1) !== "\n") put = "\n" + put;
      put += "\n";
    }
    box.value = all.slice(0, at) + put + all.slice(to);
    /* Inside the braces of a blank, which is the only place a caret has
       anywhere to be after one of these. */
    var caret = at + put.length - (text === "___{}" ? 1 : 0);
    if (text.charAt(0) === "@") caret = at + put.length - 1;   // before the newline
    box.focus();
    box.setSelectionRange(caret, caret);
  }

  /* Drawn a moment after the typing stops rather than on the keystroke: a
     set is parsed and rendered whole, and doing that per letter is work
     nobody sees the end of. */
  var previewWait = 0;

  function queuePreview() {
    clearTimeout(previewWait);
    previewWait = setTimeout(drawQuizPreview, 220);
  }

  function drawQuizPreview() {
    var host = document.getElementById("quiz-preview");
    var tally = document.getElementById("quiz-tally");
    if (!host) return;
    host.textContent = "";
    if (tally) tally.textContent = "";
    var text = String((quizBox() || {}).value || "");
    if (!text.trim()) {
      host.appendChild(el("p", "none",
        "Whatever you write appears here, the way it will be read."));
      return;
    }
    var sel = document.getElementById("quiz-for");
    var on = byId[sel && sel.value];
    /* A passage with no id of its own, so the slots draw and take nothing:
       what is put into them here is a writer checking their own work, not a
       reader answering, and it has no business in the answers. */
    var set = parseQuiz(text, quizMarks(on));
    if (!set.slots.length) {
      /* Drawn as it stands, a paste is a page of prose with nothing in it
         anybody can answer — which is true, and useless to be shown. What it
         wants saying is what it is and what to do with it. */
      var raw = !/^\s*\?\s*[A-Za-z]/m.test(text);
      var note = el("div", "prev-note");
      note.appendChild(el("p", "lead", raw
        ? "This still looks like a paste."
        : "Nothing here can be answered yet."));
      note.appendChild(el("p", "sub", raw
        ? "Read it into questions and it will appear here, the way it will "
          + "be read."
        : "A task needs a ? line, and a note needs a ___{} blank."));
      if (raw) {
        var go = el("button", "btn btn-primary", "Tidy up a paste");
        go.type = "button";
        go.id = "prev-tidy";
        go.addEventListener("click", runTidy);
        note.appendChild(go);
      }
      host.appendChild(note);
      return;
    }
    host.appendChild(quizBody({ paras: (on && on.paras) || [] }, text));
    if (tally && set.slots.length) {
      var first = set.slots[0].n, last = set.slots[set.slots.length - 1].n;
      var owing = 0;
      set.slots.forEach(function (x) { if (!x.ans) owing++; });
      tally.textContent = plural(set.slots.length, "question", "questions")
        + (last > first ? " · " + first + "–" + last : " · " + first)
        + (owing ? " · " + owing + " unanswered" : "");
      tally.className = "tally" + (owing ? " owing" : " done");
    }
  }

  /* ---- putting right what is already in marks ----------------------------

     A set written by an older build of this page carries whatever that build
     could not read — a list of headings glued to the end of a question,
     because nothing then knew a numeral could be a label; the dashes a page
     drew its answer box with, left in the words. Re-reading the whole thing
     is not on offer: the answers in it were typed by hand and a fresh read
     would throw them away. This puts right only what is unmistakably wrong
     and leaves every other line exactly as it stands.

     Eight numerals in order inside one question is not a question. */
  /* One heading on its own line, numbered. Three of those in a row is the
     same list as eight numerals inside one line, broken differently. */
  var ROMAN_ONE = new RegExp("^(" + ROMANS + ")[.)]\\s+(\\S.*)$");

  /* A task whose instruction asks for one more answer than it has places to
     put one, and whose last line stops without a place and without a full
     stop: the gap that went missing was the last of them, and it went
     missing at the end.

     This is a guess about where, and a small one. "…used in a medical
     application in as early as the year of" is not a sentence, and the
     paper's own count says one is owing. Guessing wrong puts a box a few
     words from where it belongs, which a reader can see and move; not
     guessing leaves a question printed on the page that nothing can
     answer, which a reader can see and do nothing about. */
  function mendShort(lines) {
    var mended = 0, tell = "", pending = "", at = -1, gaps = 0, body = false;

    function close() {
      if (!body || at < 0) return;
      var want = boxesIn(tell);
      if (!want || want - gaps !== 1) return;
      if (/___\{[^}]*\}\s*$/.test(lines[at]) || /[.!?:;]\s*$/.test(lines[at])) return;
      lines[at] = lines[at].replace(/\s+$/, "") + " ___{}";
      mended++;
    }

    lines.forEach(function (line, i) {
      var m = /^\s*\?\s*([A-Za-z]+)/.exec(line);
      if (m) {
        close();
        tell = pending;
        pending = "";
        at = -1;
        gaps = 0;
        body = qShape(m[1].toLowerCase()) === "body";
        return;
      }
      var t = /^\s*!\s*(.*)$/.exec(line);
      /* Held for the task it introduces, which is the one after it. Given to
         the task already open only where that task has none — an instruction
         written under its ? line rather than over it. Taken either way, the
         next task's instruction replaced the one belonging to the task being
         measured, a line before it was measured. */
      if (t) { pending = t[1]; if (body && !tell) tell = t[1]; return; }
      if (!line.trim() || /^\s*[*@#>]/.test(line)) return;
      gaps += (line.match(/___\{[^}]*\}/g) || []).length;
      at = i;
    });
    close();
    return mended;
  }

  /* A label on an item in the box of words a task is answered from: the i of
     a list of headings, the A of a list of events. Lettered as the paper
     lettered it, or standing alone where the box held bare words. */
  var BANK_LAB = /^\s*\*\s*([A-Za-z]{1,4}|\d{1,2})(?:[.)]\s+\S.*|\s*)$/;

  function bankLab(line) {
    var m = BANK_LAB.exec(line);
    return m ? m[1].toLowerCase() : "";
  }

  var ROMAN_SEQ = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix",
                   "x", "xi", "xii", "xiii", "xiv", "xv"];

  /* Whether this label carries on from the one before it. A box of words
     lettered A to K has an I in the middle of it, and i is also the first
     numeral a list of headings is numbered with — so what makes a label the
     start of something is not its spelling but that nothing it could be
     carrying on from came before it. */
  function labRuns(prev, lab) {
    if (!prev) return true;
    if (/^\d+$/.test(prev)) return lab === String(Number(prev) + 1);
    var r = ROMAN_SEQ.indexOf(prev);
    if (r > -1 && ROMAN_SEQ[r + 1] === lab) return true;
    return prev.length === 1 && lab.length === 1
      && lab.charCodeAt(0) === prev.charCodeAt(0) + 1;
  }

  /* Two tasks saved as one, which is what the build before this one made of
     a paper that printed one matching task under another with nothing
     between them but a Report link.

     The box of words gives it away. A box is one run of labels — i to xi, or
     A to G — so a label that starts a run again, under a box that already
     has a run in it, is a second box, and a second box belongs to a second
     task. Nothing else in a reading paper does that.

     What the second task's instruction is stuck to the end of the first
     task's last question, where the paste ran them together. Where the
     questions above it are all the same shape — six lines reading Paragraph
     B to Paragraph G, which is how a matching task is printed — that shape
     says where the question stops and the instruction starts. Where they are
     not, the split is still made and the instruction is left where it is,
     because a task in the wrong place is worse than an instruction in the
     wrong place. */
  function gluedTell(said, sibs, his) {
    var mine = rangeIn(said);
    if (!mine || (his && his.from === mine.from)) return null;
    if (sibs.length < 2) return null;
    var w = sibs.map(function (x) { return x.split(/\s+/); });
    var n = w[0].length, head = w[0][0], k;
    for (k = 1; k < w.length; k++) {
      if (w[k].length !== n || w[k][0] !== head) return null;
    }
    var mw = said.split(/\s+/);
    if (mw.length <= n || mw[0] !== head) return null;
    var tell = mw.slice(n).join(" ");
    return rangeIn(tell) ? { row: mw.slice(0, n).join(" "), tell: tell } : null;
  }

  /* A body of notes, a summary or a table, as an older build left it.

     That build read the box a page prints twice — "(17)" and then the space
     to write in — as two boxes, and read every short line without a full
     stop as a heading. Both of those are still legible in what it wrote: two
     blanks with no words between them were one blank, a blank alone on a
     line was the end of the line above it, and a heading is the thing over a
     block rather than every other line of one.

     What is not legible is where a table's columns divided. That was a tab
     in the paste and the old reading collapsed it, so the row of column
     names stays one line and the original wants pasting again for that. */
  function mendBody(lines) {
    var mended = 0, kind = "", heads = 0, joined = false;

    function isBody(l) {
      return l && l.trim() && !/^\s*[?!*@]/.test(l);
    }
    function bare(l) { return /^\s*___\{\}\s*$/.test(l); }
    function words(l) { return l.replace(/^\s*[-#]\s*/, ""); }

    for (var i = 0; i < lines.length; i++) {
      var q = /^\s*\?\s*([A-Za-z]+)/.exec(lines[i]);
      if (q) { kind = q[1].toLowerCase(); heads = 0; joined = false; continue; }
      if (qShape(kind) !== "body" || !isBody(lines[i])) {
        if (lines[i] && lines[i].trim()) joined = false;
        continue;
      }

      /* Two boxes with nothing between them were one box, printed as its
         number and then as the space to write in. */
      if (/___\{\}\s+___\{\}/.test(lines[i])) {
        var was = lines[i];
        lines[i] = lines[i].replace(/___\{\}(\s+___\{\})+/g, "___{}");
        mended += (was.match(/___\{\}/g) || []).length
          - (lines[i].match(/___\{\}/g) || []).length;
      }

      var head = /^\s*#\s+(.*)$/.exec(lines[i]);
      if (head) {
        /* A paper heads the next block before it says what is in it, so a
           heading with an instruction or a ? line under it belongs to the
           task after this one and is no part of this block at all. */
        var over = -1, k2;
        for (k2 = i + 1; k2 < lines.length; k2++) {
          if (!lines[k2] || !lines[k2].trim()) continue;
          if (/^\s*#/.test(lines[k2])) continue;
          over = k2;
          break;
        }
        if (over > -1 && /^\s*[?!]/.test(lines[over])) { heads = 0; joined = false; continue; }
        heads++;
        /* A heading is not half a sentence. One standing over a line that
           opens with a box is the beginning of that line. */
        var next = -1, j;
        for (j = i + 1; j < lines.length; j++) {
          if (lines[j] && lines[j].trim()) { next = j; break; }
        }
        if (next > -1 && isBody(lines[next])
            && /^\s*(?:-\s*)?___\{\}\s+\S/.test(lines[next])) {
          lines[next] = lines[next].replace(/^(\s*(?:-\s*)?)/,
            "$1" + head[1].replace(/\s+$/, "") + " ");
          lines.splice(i, 1);
          i--;
          heads--;
          mended++;
          continue;
        }
        /* And the rest of a block is the block, not a stack of headings —
           a stack being headings with nothing between them. One standing
           over notes of its own is the heading it looks like. */
        if (heads > 1) { lines[i] = "- " + head[1]; mended++; }
        else { joined = false; continue; }
      }

      if (bare(lines[i])) {
        /* The end of the line above, which is where the page had it before
           the paste broke the line — unless that line is a table's row
           label, which names a row and is not a place for an answer. Then
           it belongs to the line below, where the old reading already put a
           copy of it. */
        var back = -1;
        for (j = i - 1; j >= 0; j--) {
          if (!lines[j] || !lines[j].trim()) break;
          if (!isBody(lines[j])) break;
          back = j;
          break;
        }
        var over = back > -1 ? /^\s*#\s+(.*)$/.exec(lines[back]) : null;
        var put = back > -1
          && !rowLab(words(lines[back]).replace(/^___\{\}\s*/, ""));
        if (put) {
          if (over) { lines[back] = "- " + over[1]; heads--; mended++; }
          lines[back] = lines[back].replace(/\s+$/, "") + " ___{}";
        } else {
          /* Nothing behind it to join: the line above names a row and does
             not take an answer. So it belongs to the words below, where the
             old reading already put a copy of it — and where there is no
             copy, it is put there now. */
          for (j = i + 1; j < lines.length; j++) {
            if (!lines[j] || !lines[j].trim()) continue;
            if (!isBody(lines[j])) break;
            if (!/^\s*(?:-\s*)?___\{\}/.test(lines[j])) {
              lines[j] = lines[j].replace(/^(\s*(?:-\s*)?)/, "$1___{} ");
            }
            break;
          }
        }
        lines.splice(i, 1);
        i--;
        joined = put;
        mended++;
        continue;
      }

      /* The same box again, standing in front of the words it was drawn
         after. One of the two has already been put where it belongs. */
      if (joined && /^\s*(?:-\s*)?___\{\}\s+\S/.test(lines[i])) {
        lines[i] = lines[i].replace(/^(\s*(?:-\s*)?)___\{\}\s+/, "$1");
        mended++;
      }
      joined = false;
      /* A line of the block ends whatever run of headings came before it.
         A heading does not, even once it has been read as a line: what the
         run is counting is headings written one after another. */
      if (!head) heads = 0;

      /* A sentence to complete is numbered before it and has its box after
         it, so the box the paste broke onto its own line belongs to the end
         of the line above. Put in front of the line below instead, every
         sentence in the task came out holding the box of the one before it,
         and the last box of all had nothing left to be put in front of and
         was simply dropped.

         The line above says so itself: it has no box of its own and it
         stops without stopping — "having to deal with the potential risk
         of" is not a sentence, and nothing but a box goes there. */
      if (/^\s*(?:-\s*)?___\{\}\s+\S/.test(lines[i])) {
        var up = -1;
        for (j = i - 1; j >= 0; j--) {
          if (!lines[j] || !lines[j].trim()) break;
          if (!isBody(lines[j]) || /^\s*[#|]/.test(lines[j])) break;
          up = j;
          break;
        }
        if (up > -1 && lines[up].indexOf("___{") < 0
            && !/[.!?:;]\s*$/.test(lines[up])
            && !rowLab(words(lines[up]))) {
          lines[up] = lines[up].replace(/\s+$/, "") + " ___{}";
          lines[i] = lines[i].replace(/^(\s*(?:-\s*)?)___\{\}\s+/, "$1");
          mended++;
        }
      }
    }

    /* And a line that begins in the middle of a sentence, with nothing in
       front of it to begin it: "is one example of a psychological technique"
       has no subject, and the only thing that goes where a subject is
       missing is the box that was there. The mirror of a line that stops
       halfway, and the box dropped above has to land somewhere. */
    kind = "";
    for (var n = 0; n < lines.length; n++) {
      var q2 = /^\s*\?\s*([A-Za-z]+)/.exec(lines[n]);
      if (q2) { kind = q2[1].toLowerCase(); continue; }
      if (kind !== "notes" && kind !== "sentence") continue;
      var li2 = /^(\s*-\s+)([a-z]\S*\s.*[.!?])\s*$/.exec(lines[n]);
      if (!li2 || lines[n].indexOf("___{") > -1) continue;
      lines[n] = li2[1] + "___{} " + li2[2];
      mended++;
    }
    return mended;
  }

  /* A table saved as notes. Its instruction says table, and the column of
     labels down its side is still there: 1st, 2nd, 3rd, one to a line, each
     with the lines it labels under it. That is the table, and it is only
     the row of column names that cannot be put back, because the tab that
     divided them is not in what was saved. */
  /* Sentence completion saved as note completion, which is what it was read
     as before the two were told apart. The instruction says which it is, and
     saying so is the whole of the difference: a sentence is a question and
     carries its number in the margin, where a paper prints it. */
  function mendSaid(lines) {
    var mended = 0;
    for (var i = 0; i < lines.length; i++) {
      if (!/^\s*\?\s*notes\b/.test(lines[i])) continue;
      var tell = "", j;
      for (j = i - 1; j >= 0; j--) {
        if (/^\s*\?\s*[A-Za-z]/.test(lines[j])) break;
        var t = /^\s*!\s*(.*)$/.exec(lines[j]);
        if (t) { tell = t[1]; break; }
      }
      if (!/\bsentences\b/i.test(tell)) continue;
      lines[i] = lines[i].replace(/^(\s*\?\s*)notes/, "$1sentence");
      mended++;
    }
    return mended;
  }

  /* A block of notes under one heading and then another block under
     another, saved as one long list because nothing was looking for the
     second heading. The page says which lines are the notes by putting its
     own bullet on them, and a line among them without one, carrying no box
     and starting a sentence it does not finish, is the heading over the
     next lot. */
  function mendHeads(lines) {
    var mended = 0, kind = "", starred = 0, mine = [];

    function flush() {
      if (starred > 1) {
        mine.forEach(function (at) { lines[at] = lines[at].replace(/^(\s*)-\s+/, "$1# "); mended++; });
      }
      mine = [];
      starred = 0;
    }

    for (var i = 0; i < lines.length; i++) {
      var q = /^\s*\?\s*([A-Za-z]+)/.exec(lines[i]);
      if (q) { flush(); kind = q[1].toLowerCase(); continue; }
      if (kind !== "notes") continue;
      var li = /^\s*-\s+(.*)$/.exec(lines[i]);
      if (!li) { if (lines[i].trim() && !/^\s*#/.test(lines[i])) flush(); continue; }
      if (/^[*\u2022]\s/.test(li[1])) { starred++; continue; }
      if (li[1].length < 60 && !/___\{/.test(li[1])
          && /\s/.test(li[1].trim())
          && /^[A-Z"'\u201c]/.test(li[1]) && !/[.:;,]$/.test(li[1])) {
        mine.push(i);
      }
    }
    flush();
    return mended;
  }

  function mendTable(lines) {
    var mended = 0;

    for (var i = 0; i < lines.length; i++) {
      var q = /^\s*\?\s*([A-Za-z]+)/.exec(lines[i]);
      if (!q || q[1].toLowerCase() !== "notes") continue;
      var tell = "", j;
      for (j = i - 1; j >= 0; j--) {
        if (/^\s*\?\s*[A-Za-z]/.test(lines[j])) break;
        var t = /^\s*!\s*(.*)$/.exec(lines[j]);
        if (t) { tell = t[1]; break; }
      }
      if (!/\btable\b/i.test(tell)) continue;

      /* Where its rows begin, which is the first label in the column. */
      var at = -1, ends = lines.length;
      for (j = i + 1; j < lines.length; j++) {
        if (/^\s*[?!]/.test(lines[j])) { ends = j; break; }
        var li = /^\s*-\s+(.*)$/.exec(lines[j]);
        if (li && rowLab(li[1]) && at < 0) at = j;
      }
      if (at < 0) continue;

      var made = [], lab = "";
      for (j = at; j < ends; j++) {
        var one2 = /^\s*-\s+(.*)$/.exec(lines[j]);
        if (!one2) { made.push(lines[j]); continue; }
        if (rowLab(one2[1])) { lab = one2[1]; continue; }
        made.push("| " + lab + " | " + one2[1]);
        lab = "";
      }
      if (!made.length) continue;
      lines[i] = lines[i].replace(/^(\s*\?\s*)notes/i, "$1table");
      lines.splice.apply(lines, [at, ends - at].concat(made));
      mended++;
    }
    return mended;
  }

  function mendTwo(lines) {
    function isQ(l) { return /^\s*\?\s*[A-Za-z]/.test(l); }
    function isTell(l) { return /^\s*!/.test(l); }
    function bare(l) {
      var t = TAIL_RE.exec(l);
      return (t ? l.slice(0, t.index) : l).trim();
    }

    for (var i = 0; i < lines.length; i++) {
      if (!isQ(lines[i])) continue;
      var kind = (/^\s*\?\s*([A-Za-z]+)/.exec(lines[i]) || [])[1] || "match";
      var tell = "", k;
      for (k = i - 1; k >= 0; k--) {
        if (isQ(lines[k])) break;
        var t = /^\s*!\s*(.*)$/.exec(lines[k]);
        if (t) { tell = t[1]; break; }
      }

      /* Where the second run of labels starts, and what was asked before it. */
      var cutAt = -1, banked = 0, was = "", sibs = [], j;
      for (j = i + 1; j < lines.length; j++) {
        if (isQ(lines[j]) || isTell(lines[j])) break;
        var lab = bankLab(lines[j]);
        if (lab) {
          if (banked > 1 && !labRuns(was, lab)
              && (lab === "a" || lab === "i" || lab === "1")) {
            cutAt = j;
            break;
          }
          banked++;
          was = lab;
        } else if (/^\s*[*#@>-]/.test(lines[j])) {
          banked = banked;            // another mark, neither a label nor a row
        } else if (bare(lines[j])) {
          sibs.push(bare(lines[j]));
        }
      }
      if (cutAt < 0) continue;

      /* The first thing asked under the second box, which is where the
         instruction for it ended up. */
      var glued = null, at = -1;
      for (j = cutAt; j < lines.length; j++) {
        if (isQ(lines[j]) || isTell(lines[j])) break;
        if (bankLab(lines[j]) || /^\s*[*#@>-]/.test(lines[j]) || !lines[j].trim()) continue;
        glued = gluedTell(bare(lines[j]), sibs, rangeIn(tell));
        at = j;
        break;
      }

      var head = lines.slice(0, cutAt);
      var rest = lines.slice(cutAt);
      var block = [""];
      if (glued) {
        var ans = TAIL_RE.exec(lines[at]);
        head.push(glued.row + (ans ? lines[at].slice(ans.index) : " = "));
        rest.splice(at - cutAt, 1);
        block.push("! " + glued.tell);
        block.push("? match");
      } else {
        block.push("? " + kind);
      }
      var made = head.concat(block, rest);
      lines.length = 0;
      Array.prototype.push.apply(lines, made);
      return true;
    }
    return false;
  }

  function mendMarks(text) {
    var lines = String(text).split(/\r?\n/);
    var out = [], kindAt = -1, mended = 0, i = 0;

    function marked(l) {
      return !l.trim() || /^\s*[!*@#>-]/.test(l) || /^\s*\?\s*[A-Za-z]/.test(l);
    }
    /* The words of a line, with whatever answer was typed after them kept
       aside: the answer stays with its question, whatever happens in front
       of it. */
    function split(l) {
      var t = TAIL_RE.exec(l);
      return t ? { bare: l.slice(0, t.index), ans: l.slice(t.index) }
               : { bare: l, ans: "" };
    }
    function asMatch() {
      if (kindAt > -1) {
        out[kindAt] = out[kindAt].replace(/^(\s*\?\s*)[A-Za-z]+/, "$1match");
      }
    }
    /* The line a list of headings was standing under was its instruction,
       and was read as a question only because nothing had split the list
       off it yet. */
    function leadWasInstruction() {
      var last = out.length - 1;
      if (last < 0 || marked(out[last])) return;
      var said = split(out[last]).bare
        .replace(/\b(list of )?headings?\b[\s:]*$/i, "").trim();
      if (said) out[last] = "! " + said; else out.pop();
    }

    while (i < lines.length) {
      var line = lines[i];
      if (/^\s*\?\s*[A-Za-z]/.test(line)) { kindAt = out.length; out.push(line); i++; continue; }
      if (marked(line)) { out.push(line); i++; continue; }

      var cut = split(line);
      var said = cut.bare.trim();

      /* A row of letters is what the questions are answered with, and the
         line a page prints to count the answers is not a question at all.
         Both read as questions to anything that had not been taught
         otherwise, which is every build before the one that was. */
      var row = LETTER_SET.exec(said);
      if (row) {
        var set = row[1].split(/[^A-Za-z]+/).filter(Boolean);
        if (set.length > 2) {
          set.forEach(function (L) { out.push("* " + L.toUpperCase()); });
          asMatch();
          mended++;
          i++;
          continue;
        }
      }
      if (QNOISE.test(said)) { mended++; i++; continue; }

      /* The whole list inside this one line. */
      var heads = headingsFrom(cut.bare);
      if (heads) {
        var lead = heads.head.replace(/\b(list of )?headings?\b[\s:]*$/i, "").trim();
        if (lead) out.push("! " + lead);
        heads.items.forEach(function (h) { out.push("* " + h.lab + ". " + h.text); });
        asMatch();
        mended++;
        i++;
        continue;
      }

      /* Or the same list, a heading to a line, each read as a question of
         its own — which is what it looks like once something has broken the
         line up without knowing what it was breaking. */
      var run = [], j = i;
      while (j < lines.length && !marked(lines[j])) {
        var m2 = ROMAN_ONE.exec(split(lines[j]).bare.trim());
        if (!m2) break;
        run.push({ lab: m2[1].toLowerCase(), text: m2[2].trim() });
        j++;
      }
      if (run.length >= 3) {
        leadWasInstruction();
        run.forEach(function (h) { out.push("* " + h.lab + ". " + h.text); });
        asMatch();
        mended += run.length;
        i = j;
        continue;
      }

      var less = cut.bare.replace(DOTS_TAIL, "");
      if (less !== cut.bare && less.trim()) {
        out.push(less + cut.ans);
        mended++;
        i++;
        continue;
      }
      out.push(line);
      i++;
    }

    /* One split at a time, and each one leaves the rest to be looked at
       again: a paper that ran three tasks together runs them apart in
       three passes. */
    for (var g = 0; g < 20 && mendTwo(out); g++) mended++;
    mended += mendBody(out);
    mended += mendHeads(out);
    mended += mendSaid(out);
    mended += mendTable(out);
    mended += mendShort(out);
    return mended ? { text: out.join("\n"), mended: mended } : null;
  }

  /* The same reading the button does, done without being asked, and silent
     about everything except what it found. */
  function autoTidy(page) {
    var box = quizBox();
    var raw = String(box.value || "");
    /* What the page itself said, where the clipboard was carrying it. The
       box holds the flattened text either way — that is what a textarea
       takes — so this is the same paste, set out the way the page had it
       rather than the way the copying managed. */
    if (page && !/^\s*\?\s*[A-Za-z]/m.test(raw)) raw = page;
    if (!raw.trim()) { queuePreview(); return; }
    /* Marks pasted in are a set written somewhere else, carrying whatever
       the build that wrote it could not read. Marks arrive three ways — the
       button, the form opening on a saved set, and a paste — and the paste
       was the one doing nothing about it. The same reading, at the moment
       the reader is looking straight at the result of it. */
    if (/^\s*\?\s*[A-Za-z]/m.test(raw)) {
      var mend = mendMarks(raw);
      if (!mend) { queuePreview(); return; }
      box.value = mend.text;
      drawQuizPreview();
      quizMsg(plural(mend.mended, "line", "lines") + " put right — the rest is "
        + "left exactly as it was.", "warn");
      return;
    }
    var said = tidyQuiz(raw);
    var set = parseQuiz(said, []);
    if (!set.slots.length) { queuePreview(); return; }
    box.value = said;
    drawQuizPreview();
    quizMsg(foundSaid(set), "warn");
  }

  /* What a reading of a paste amounts to, in a line. The answers are always
     all of them owing: a page showing its questions is not showing them. */
  function foundSaid(set) {
    var owing = 0;
    set.slots.forEach(function (x) { if (!x.ans) owing++; });
    return plural(set.slots.length, "question", "questions") + " read"
      + (owing ? " — " + owing + " still want an answer after the ="
        : ", all answered");
  }

  function runTidy() {
    var box = quizBox();
    var raw = String(box.value || "");
    if (!raw.trim()) { quizMsg("Paste the questions in first.", ""); return; }
    if (/^\s*\?\s*[A-Za-z]/m.test(raw)) {
      /* Already in marks, which is not the same as already right. A set
         written by an older build carries what that build could not read,
         and saying "nothing to tidy" over one of those was saying something
         untrue about a thing the reader could see was wrong. */
      var mend = mendMarks(raw);
      if (!mend) {
        drawQuizPreview();
        quizMsg("That is already written in marks, and nothing in it needs "
          + "putting right. If it still reads wrongly, clear the box and "
          + "paste the original again — what can be read out of a paste has "
          + "changed since this one was written.", "");
        return;
      }
      box.value = mend.text;
      drawQuizPreview();
      quizMsg(plural(mend.mended, "line", "lines") + " put right — the rest is "
        + "left exactly as it was.", "warn");
      return;
    }
    var said = tidyQuiz(raw);
    var set = parseQuiz(said, []);
    if (!set.slots.length) {
      drawQuizPreview();
      quizMsg("Nothing in that looked like questions. Leaving it as it is.", "");
      return;
    }
    box.value = said;
    drawQuizPreview();
    quizMsg(foundSaid(set), "warn");
  }

  /* Whether the script this link runs knows how to file questions, asked when
     the form opens rather than found out by a save that fails.

     The script in a sheet is a copy taken by hand and deployed by hand, so it
     is older than this page whenever this page has learnt something new. The
     page cannot tell from here — it can only ask for the new thing and be
     refused — which is a refusal arriving after fourteen questions have been
     typed. The ping says what the copy knows how to be asked; one that knows
     nothing about it answers without the field at all, which is the answer. */
  function askCanFile() {
    var row = document.getElementById("quiz-to-sheet-row");
    if (!canWriteSheet() || !row) return;
    callSheet({ action: "ping" }).then(function (res) {
      var can = res && res.can && res.can.indexOf("questions") > -1;
      if (can || !document.getElementById("quiz-dlg").open) return;
      /* Said, and nothing more. The first version of this took the tick off
         as well, to spare the reader a save that fails — and then a script
         that could file questions perfectly well, but was one line older than
         the field that says so, was stopped from filing any. A missing field
         is weak evidence, and weak evidence should not be allowed to act.

         It need not act, either: a save that fails now says why and keeps the
         work on this device regardless. Trying and being told beats being
         told without trying, when the telling might be wrong. */
      var msg = document.getElementById("quiz-msg");
      var said = msg && msg.textContent ? msg.textContent + " " : "";
      quizMsg(said + "This sheet's Apps Script may be older than the page: it "
        + "did not say it can file questions. Saving will try anyway, and will "
        + "keep them here if it cannot.", "warn");
    }, function () { /* the save will say so, with the reason */ });
  }

  /* ---- a figure, pasted ---------------------------------------------------

     Put the caret where it belongs and press Ctrl+V, or drop the file on the
     box. What goes in at the caret is the mark; what appears in the preview
     beside it is the picture. That split is the same one the rest of this
     form makes and makes for the same reason: the box is where the marks
     live, and `? tfng` is what turns the next six lines into questions.

     Nothing waits for a network. The picture is narrowed, squeezed and put
     in this browser before the mark is written, so pasting is as quick as
     pasting; what the sheet needs is sent when the sheet is written to, and
     a set that stays here sends nothing ever. */
  var FIG_WIDE = 1200;              // points across, past which nobody looks closer
  var FIG_BYTES = 8 * 1024 * 1024;  // and a file this big is a photograph, not a figure

  /* Narrowed to something a column can hold, and squeezed. A diagram keeps
     its PNG — flat colour and hard edges are what PNG is for, and a JPEG of
     one comes back fuzzy round every line — and anything else goes to JPEG,
     where a photograph belongs. */
  function squeeze(file) {
    return new Promise(function (yes, no) {
      var png = /png/i.test(file.type);
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) { URL.revokeObjectURL(url); no(new Error("not a picture")); return; }
        var by = Math.min(1, FIG_WIDE / w);
        var cv = document.createElement("canvas");
        cv.width = Math.round(w * by);
        cv.height = Math.round(h * by);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(function (blob) {
          if (blob) yes({ blob: blob, ext: png ? "png" : "jpg" });
          else no(new Error("could not be squeezed"));
        }, png ? "image/png" : "image/jpeg", png ? undefined : 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); no(new Error("not a picture")); };
      img.src = url;
    });
  }

  /* Named after the passage it is on and a handful of random letters: the
     name is read by people looking through docs/img, and no two pastes two
     seconds apart may land on the same one. */
  function figName(ext) {
    var sel = document.getElementById("quiz-for");
    var r = byId[sel && sel.value];
    var stem = norm((r && r.title) || "figure").replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "").slice(0, 28) || "figure";
    var tag = Math.random().toString(16).slice(2, 8);
    return stem + "-" + tag + "." + ext;
  }

  /* The picture out of whatever was pasted or dropped, or nothing. */
  function pictureIn(data) {
    if (!data) return null;
    var list = data.files && data.files.length ? data.files : null;
    if (list) {
      for (var i = 0; i < list.length; i++) {
        if (/^image\//i.test(list[i].type)) return list[i];
      }
    }
    var items = data.items || [];
    for (var j = 0; j < items.length; j++) {
      if (items[j].kind === "file" && /^image\//i.test(items[j].type)) {
        var f = items[j].getAsFile();
        if (f) return f;
      }
    }
    return null;
  }

  function takeFigure(file) {
    if (file.size > FIG_BYTES) {
      quizMsg("That picture is " + Math.round(file.size / 1048576)
        + " MB. Shrink it first — a figure is a diagram, not a photograph.", "");
      return;
    }
    quizMsg("Taking the picture in…", "warn");
    squeeze(file).then(function (got) {
      var name = figName(got.ext);
      return keepFigure(name, got.blob).then(function () {
        putQuizBit("@ " + name);
        drawQuizPreview();
        quizMsg(name + " · " + Math.round(got.blob.size / 1024) + " KB · "
          + "it goes into the sheet's own folder when this is saved", "warn");
      });
    }, function (err) {
      quizMsg("That did not come in as a picture: "
        + (err && err.message ? err.message : err), "");
    });
  }

  function quizMsg(text, tone) {
    var msg = document.getElementById("quiz-msg");
    if (!msg) return;
    msg.className = "dlg-msg" + (tone ? " " + tone : "");
    msg.textContent = text;
  }

  function openQuizForm(existing) {
    if (!mayAdd()) { openSettings(true); return; }
    var dlg = document.getElementById("quiz-dlg");
    if (!dlg) return;
    editingQuiz = existing || null;

    /* Every passage is offered, with the ones that already carry a set said
       to be carrying one — picking one of those is how they are edited, and
       finding that out by saving over them would be finding it out too late. */
    var sel = document.getElementById("quiz-for");
    sel.textContent = "";
    READINGS.forEach(function (r) {
      var o = el("option", null, r.title + (hasQuiz(r) ? " — has questions" : ""));
      o.value = r.id;
      sel.appendChild(o);
    });
    if (existing) sel.value = existing.id;
    sel.disabled = !!existing;

    quizBox().value = existing ? String(existing.quiz || "") : "";
    /* A set saved by a build that could not read part of what it was given
       carries that part still unread, and the reader is looking at it now
       with a preview drawn from it standing alongside. Waiting to be asked
       meant the preview said something the page already knew was wrong, and
       a button had to be found before it would stop saying it.

       Nothing is written anywhere by this. The box is a draft until Save is
       pressed, and Cancel leaves what was saved exactly as it was. */
    var mend = quizBox().value.trim() ? mendMarks(quizBox().value) : null;
    if (mend) quizBox().value = mend.text;
    document.getElementById("quiz-head").textContent = existing && hasQuiz(existing)
      ? "Edit the questions" : "Add questions";
    document.getElementById("quiz-drop").hidden = !(existing && hasQuiz(existing));
    var row = document.getElementById("quiz-to-sheet-row");
    if (row) row.hidden = !canWriteSheet();
    quizMsg(mend
      ? plural(mend.mended, "line", "lines") + " put right as this opened — "
        + "what can be read out of a set has changed since it was saved. "
        + "Nothing is written until you save."
      : "", mend ? "warn" : "");
    drawQuizPreview();
    askCanFile();
    dlg.showModal();
    (existing ? quizBox() : sel).focus();
  }

  /* What the form says, checked before anything is written: a set nobody can
     answer is not a set, and the sheet is the wrong place to find that out. */
  function readQuizForm() {
    var sel = document.getElementById("quiz-for");
    var r = byId[sel && sel.value];
    if (!passageOrNothing(r)) return { err: "Pick the passage they are on." };
    var text = String(quizBox().value || "").trim();
    if (!text) return { err: "Write the questions themselves." };
    var set = parseQuiz(text, quizMarks(r));
    if (!set.slots.length) {
      return { err: "Nothing in that can be answered. A task needs a ? line, "
        + "and a note needs a ___{} blank." };
    }
    var blank = 0;
    set.slots.forEach(function (x) { if (!x.ans) blank++; });
    return { r: r, text: text, slots: set.slots.length, blank: blank };
  }

  /* Why a write did not land, in the words of whatever refused it rather
     than in one sentence that fits every refusal. "Could not reach the
     sheet" was printed over a sheet that had been reached perfectly well and
     had answered — and what it answered was the thing worth knowing.

     The script in a sheet is a copy taken by hand, so it is older than this
     page whenever this page has learnt something new. That is the one
     refusal a reader cannot be expected to decode, so it is decoded here. */
  function sheetWhy(err) {
    var said = (err && err.message) || "";
    if (/unknown request/i.test(said)) {
      return "The sheet's Apps Script is older than this page: it does not "
        + "know how to file questions yet. Open the sheet, Extensions → Apps "
        + "Script, paste in the latest sheet-sync.gs and deploy it again.";
    }
    /* The last of these is what a reply with nothing in it comes back as, and
       a reply with nothing in it is a sheet that may as well not have
       answered. None of the three says anything a reader can act on, so all
       three say the one thing they have in common. */
    if (!said || /failed to fetch|networkerror|load failed/i.test(said)
        || /^the sheet rejected the request$/i.test(said)) {
      return "Could not reach the sheet.";
    }
    return said;
  }

  /* ---- the figures a set is carrying -------------------------------------

     The names written into it that are names rather than addresses: those
     are ours, and the sheet's copy needs them beside the page before the
     cell that mentions them is any use to anybody else.

     Sent one at a time, which is slower and is the right way round: a set
     with four diagrams in it is four writes to a repo, and four at once is
     four commits racing for the same branch tip. */
  function figsIn(text) {
    var out = [], seen = {}, m;
    var re = /^@\s+(\S+)/gm;
    while ((m = re.exec(String(text || "")))) {
      var at = m[1];
      if (/^(https?:|data:|blob:)/i.test(at) || seen[at]) continue;
      seen[at] = 1;
      out.push(at);
    }
    return out;
  }

  function asBase64(blob) {
    return new Promise(function (yes, no) {
      var fr = new FileReader();
      fr.onload = function () {
        yes(String(fr.result || "").replace(/^data:[^,]*,/, ""));
      };
      fr.onerror = function () { no(fr.error || new Error("unreadable")); };
      fr.readAsDataURL(blob);
    });
  }

  /* Each in turn, and a name this browser has never heard of is one that came
     down with the sheet and is already where it belongs. */
  function sendFigs(names, say) {
    var sent = 0;
    return names.reduce(function (seq, name) {
      return seq.then(function () {
        return myFigure(name).then(function (blob) {
          if (!blob) return null;                 // not ours to send
          if (say) say(name, sent + 1, names.length);
          return asBase64(blob).then(function (b64) {
            return callSheet({ action: "figure", name: name, data: b64 })
              .then(function () { sent++; });
          });
        });
      });
    }, Promise.resolve()).then(function () { return sent; });
  }

  function saveQuiz() {
    var got = readQuizForm();
    if (got.err) { quizMsg(got.err, ""); return; }
    var tick = document.getElementById("quiz-to-sheet");
    var toSheet = canWriteSheet() && (!tick || tick.checked);
    var btn = document.getElementById("quiz-save");
    btn.disabled = true;
    quizMsg(toSheet ? "Writing them into the sheet…" : "Saving…", "warn");

    /* The figures first. A cell that names one the sheet has not got is a
       cell that draws a broken picture for everybody but the browser it was
       written in. */
    var figs = toSheet ? figsIn(got.text) : [];
    var job = toSheet
      ? sendFigs(figs, function (name, n, of) {
          quizMsg("Sending " + (of > 1 ? n + " of " + of + ", " : "") + name + "…", "warn");
        }).then(function () {
          quizMsg("Writing them into the sheet…", "warn");
          return callSheet({ action: "questions", passage: got.r.title, body: got.text });
        })
      : Promise.resolve({ ok: true });

    function land(why) {
      got.r.quiz = got.text;
      keepMyQuiz(got.r.title, got.text);
      document.getElementById("quiz-dlg").close();
      quizOpen = got.r.id;
      if (onPassage()) { select(got.r.id); showDetail(); }
      refresh();
      syncViewButtons();
      if (why) banner(why + " The questions are on this device, and will go "
        + "into the sheet the next time one is saved.", null, null);
      else {
        toast(plural(got.slots, "question", "questions") + " on “" + got.r.title + "”"
          + (got.blank ? ", " + got.blank + " with no answer set" : ""));
      }
    }

    job.then(function () {
      btn.disabled = false;
      land("");
    }, function (err) {
      /* Kept here even so. Fourteen questions are not typed out a second time
         because a web app was not reachable, and the page has somewhere of
         its own to put them — the same somewhere a passage written here waits
         in until a publish brings it back down. */
      btn.disabled = false;
      land(sheetWhy(err));
    });
  }

  function dropQuiz() {
    var r = editingQuiz;
    if (!r) return;
    if (!window.confirm("Remove the questions on “" + r.title + "”?")) return;
    var toSheet = canWriteSheet();
    var job = toSheet
      ? callSheet({ action: "questions", passage: r.title, body: "" })
      : Promise.resolve({ ok: true });
    function gone(why) {
      delete r.quiz;
      keepMyQuiz(r.title, "");
      document.getElementById("quiz-dlg").close();
      quizOpen = null;
      if (view === "quiz") { selectedRead = null; refresh(); }
      drawDetail();
      syncViewButtons();
      if (why) banner(why + " They are off this device either way.", null, null);
      else toast("The questions on “" + r.title + "” were removed");
    }

    job.then(function () { gone(""); }, function (err) { gone(sheetWhy(err)); });
  }

  /* ---- a set written here, before the sheet sends it back -----------------

     The same bargain the passages of your own strike: it is in the page at
     once, it is on this device until a publish brings it down as one of the
     sheet's own, and a copy that cannot write to a sheet at all keeps it here
     and nowhere else. */
  var MINE_QUIZ_KEY = "engrowdict:quizzes:v1";

  function myQuizzes() {
    try {
      var raw = localStorage.getItem(MINE_QUIZ_KEY);
      var all = raw ? JSON.parse(raw) : {};
      return (all && typeof all === "object") ? all : {};
    } catch (err) { return {}; }
  }

  function keepMyQuiz(title, text) {
    var all = myQuizzes();
    if (text) all[title] = text; else delete all[title];
    try { localStorage.setItem(MINE_QUIZ_KEY, JSON.stringify(all)); }
    catch (err) { /* private mode: it lasts as long as the page does */ }
  }

  /* Put back over whatever came down in data.json, because a set written here
     a moment ago is newer than the build the page was served. A set the sheet
     has since taken back is gone from both. */
  function applyMyQuizzes() {
    var mine = myQuizzes();
    READINGS.forEach(function (r) {
      if (Object.prototype.hasOwnProperty.call(mine, r.title)) {
        if (mine[r.title]) r.quiz = mine[r.title];
        else delete r.quiz;
      }
    });
  }

  function passageDialog() {
    var dlg = document.createElement("dialog");
    dlg.id = "pass-dlg";

    var head = el("div", "dlg-head");
    var h = el("h2", null, "Add a passage");
    h.id = "pass-head";
    head.appendChild(h);
    head.appendChild(el("p", null, "The title, then the passage itself."));
    dlg.appendChild(head);

    var body = el("div", "dlg-body");
    body.appendChild(field("Title", "ptitle", "The Hemp Revival", false));

    var f = el("div", "field");
    f.appendChild(el("span", null, "The passage"));
    var box = el("div", "prose pass-edit");
    box.id = "pass-body";
    box.setAttribute("contenteditable", "true");
    box.setAttribute("role", "textbox");
    box.setAttribute("aria-multiline", "true");
    box.setAttribute("aria-label", "The passage");
    /* Pasting brings whatever markup the page it came from was built out of.
       Only the words are taken, a line to a paragraph, and this page decides
       how they look. */
    box.addEventListener("paste", function (ev) {
      if (!ev.clipboardData) return;
      ev.preventDefault();
      var text = ev.clipboardData.getData("text/plain") || "";
      var made = document.createDocumentFragment();
      text.split(/\n+/).forEach(function (line) {
        var one = line.replace(/[ \t]+/g, " ").trim();
        if (one) made.appendChild(el("p", null, one));
      });
      var got = editorRange();
      if (got) { got.range.deleteContents(); got.range.insertNode(made); }
      else box.appendChild(made);
    });
    box.addEventListener("keyup", rememberRange);
    box.addEventListener("mouseup", rememberRange);
    box.addEventListener("focus", rememberRange);
    box.addEventListener("input", rememberRange);
    f.appendChild(markButtons(syncMarkBar));
    f.appendChild(box);
    f.appendChild(el("p", "hint",
      "It is set here the way it will be read. Lettered paragraphs — A, B, C — "
      + "are kept as labels, the way the passages already here have them."));
    body.appendChild(f);
    dlg.appendChild(body);

    var foot = el("div", "dlg-foot");
    var toSheetRow = el("label", "checkrow");
    toSheetRow.id = "pass-to-sheet-row";
    toSheetRow.hidden = true;
    var cb = el("input");
    cb.type = "checkbox";
    cb.id = "pass-to-sheet";
    cb.checked = true;
    toSheetRow.appendChild(cb);
    toSheetRow.appendChild(el("span", null, "Write straight into the sheet"));
    foot.appendChild(toSheetRow);
    var msg = el("span", "dlg-msg");
    msg.id = "pass-msg";
    foot.appendChild(msg);
    foot.appendChild(el("span", "spacer2"));
    var cancel = el("button", "btn", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", function () { dlg.close(); });
    foot.appendChild(cancel);
    var save = el("button", "btn btn-primary", "Save passage");
    save.type = "button";
    save.id = "pass-save";
    save.addEventListener("click", savePassage);
    foot.appendChild(save);
    dlg.appendChild(foot);
    return dlg;
  }

  /* Add and Edit are the same form; what it was opened on is what tells Save
     whether to write another passage or put one right. */
  var editingPassage = null;

  function openPassageForm(existing) {
    if (!mayAdd()) { openSettings(true); return; }
    editingPassage = existing || null;
    var dlg = document.getElementById("pass-dlg");
    dlg.querySelector("[name=ptitle]").value = existing ? existing.title : "";
    editorFromParas(existing ? existing.paras : []);
    document.getElementById("pass-head").textContent = existing
      ? "Edit a passage" : "Add a passage";
    document.getElementById("pass-save").textContent = existing
      ? "Save changes" : "Save passage";
    var tick = document.getElementById("pass-to-sheet");
    if (tick) tick.checked = existing ? !!existing.inSheet || !existing.mine : true;
    passMsg("", "");
    syncMarkBar();
    dlg.showModal();
    dlg.querySelector("[name=ptitle]").focus();
  }

  function passMsg(text, tone) {
    var msg = document.getElementById("pass-msg");
    if (!msg) return;
    msg.className = "dlg-msg" + (tone ? " " + tone : "");
    msg.textContent = text;
  }

  function readPassageForm() {
    var dlg = document.getElementById("pass-dlg");
    var title = dlg.querySelector("[name=ptitle]").value.trim();
    if (!title) return { err: "Give it a title first." };
    var paras = parasFromEditor();
    if (!paras.length) return { err: "Write the passage itself." };
    return { title: title, paras: paras };
  }

  function savePassage() {
    var got = readPassageForm();
    if (got.err) { passMsg(got.err, ""); return; }
    var dlg = document.getElementById("pass-dlg");
    var btn = document.getElementById("pass-save");
    var tick = document.getElementById("pass-to-sheet");
    var toSheet = canWriteSheet() && (!tick || tick.checked);
    var was = editingPassage;
    btn.disabled = true;
    passMsg(toSheet ? "Writing it into the sheet…" : "Saving…", "warn");

    var job;
    if (was) {
      job = toSheet
        ? callSheet({ action: "editpassage", was: { title: was.title },
                      entry: { title: got.title, paras: got.paras } })
        : Promise.resolve({ ok: true });
    } else {
      job = toSheet
        ? callSheet({ action: "passage", entry: { title: got.title, paras: got.paras } })
        : Promise.resolve({ ok: true });
    }

    job.then(function (res) {
      var one = was || { index: "", mine: true };
      one.title = got.title;
      one.paras = got.paras.map(function (t) { return { text: t }; });
      if (res && res.index) one.index = String(res.index);
      if (toSheet) one.inSheet = true;
      if (was) {
        indexPassage(one, one.id);
      } else {
        one.mine = true;
        one.inSheet = !!toSheet;
        READINGS.push(indexPassage(one, "m" + (READINGS.length + 1)));
      }
      if (one.mine) keepMine(one, was);
      rebuild();
      dlg.close();
      editingPassage = null;
      if (view !== "read") {
        view = "read";
        selectedRead = null;
        query = "";
        if (qInput) qInput.value = "";
        syncViewButtons();
      }
      refresh();
      select(one.id);
      showDetail();
      toast((was ? "Corrected “" : "Saved “") + one.title
        + (toSheet ? "” in the sheet" : "” on this device"), true);
    }, function (err) {
      passMsg("Could not write it into the sheet: "
        + (err && err.message ? err.message : String(err)), "");
    }).then(function () {
      btn.disabled = false;
    });
  }

  /* The device's own copy of a passage: added here, or edited here before a
     publish has brought the sheet's version back down. */
  function keepMine(one, existing) {
    var list = myPassages().filter(function (r) {
      return !existing || r.title !== existing.title;
    });
    list.push({ title: one.title, index: one.index, mine: true,
                inSheet: !!one.inSheet, paras: one.paras });
    keepPassages(list);
  }

  /* What can be done to a passage, behind the same one button an entry has. */

  /* ---- the questions a passage carries ------------------------------------

     A passage is one cell of the sheet and its shape lives in its own text.
     The questions that go with it are another cell and work the same way:
     marks rather than markup, so the sheet still reads as a page of questions
     to anybody looking at it, parse_sheet.py and the sync carry a string and
     need know nothing else, and the language below can be changed tomorrow
     without a migration or a re-sync.

     Four marks on top of the ones a passage already has — # for a heading,
     - for a bullet, > for a step of indent, **bold** and the rest:

       ! …             the line of instruction, the one in the box
       ? tfng          opens a task, and says what kind it is
       * A solution    an item in the box of words a task picks from
       ___{Ridgeway}   a blank, carrying what it wants

     and ` = FALSE` at the end of a question line, which is that line's blank
     written the way an answer key writes it.

     However many kinds of question a paper has, everything answerable is a
     slot, and a slot is one of two things: a choice out of a set, or a word
     to be typed. The kinds differ only in where the slots sit and what the
     set is. So there are two shapes underneath — a list of questions, and a
     body of text with blanks in it — and the seven kinds are those two with
     different sets.

     The slots are numbered straight through the set in the order they are
     met. That is how a paper numbers 1 to 13 across four different kinds of
     question, and it means nobody writing one types a number or keeps one in
     step. */

  var TFNG = ["TRUE", "FALSE", "NOT GIVEN"];
  var YNNG = ["YES", "NO", "NOT GIVEN"];

  /* What an answer key is allowed to say. Nobody marking thirteen statements
     writes "NOT GIVEN" thirteen times, and the papers themselves print F and
     NG, so the short forms are the ones to expect and the long ones the ones
     to be lenient about. */
  var SHORTHAND = {
    T: "TRUE", F: "FALSE", NG: "NOT GIVEN", Y: "YES", N: "NO",
    TRUE: "TRUE", FALSE: "FALSE", YES: "YES", NO: "NO", "NOT GIVEN": "NOT GIVEN"
  };

  /* shape: "list" — every line is a question, its slot at the end of it.
     shape: "body" — the lines are prose, and the slots are the blanks in it. */
  var QKINDS = {
    tfng:    { shape: "list", opts: TFNG },
    ynng:    { shape: "list", opts: YNNG },
    choice:  { shape: "list", opts: null },   // lettered from its own options
    match:   { shape: "list", opts: null },   // the bank, or the passage's letters
    short:   { shape: "list", opts: null },   // typed
    notes:   { shape: "body" },
    sentence: { shape: "body" },
    summary: { shape: "body" },
    table:   { shape: "body" }
  };

  /* How many answers the instruction says this task has. A paper writes it
     down — "in boxes 6-7 on your answer sheet" — and that is a count nobody
     has to be trusted for: it can be held against the number of places this
     page found to put an answer in.

     Worth holding, because the two came apart more than once and neither the
     page nor the reader could see it. A gap lost out of a summary left a
     question printed with nothing to answer it, and the only sign was a
     sentence that stopped halfway. */
  /* The first box an instruction names. A paper says which boxes a task
     fills — "in boxes 8-10 on your answer sheet" — and that is where its
     numbering starts, said by the paper itself rather than worked out by
     counting everything in front of it.

     Which matters because counting forward makes every task depend on every
     task before it being perfect. One gap lost out of a summary moved the
     three questions after it to 7-9, under an instruction that said 8-10 —
     one fault showing up as two, in a place it had nothing to do with. */
  function firstBox(tell) {
    var m = /\bboxes?\s+(\d{1,2})\b/i.exec(tell || "");
    return m ? Number(m[1]) : 0;
  }

  function boxesIn(tell) {
    var m = /\bboxes?\s+(\d{1,2})\s*(?:[-–—]|to)\s*(\d{1,2})\b/i.exec(tell || "");
    if (m) return Math.abs(Number(m[2]) - Number(m[1])) + 1;
    return /\bbox\s+\d{1,2}\b/i.test(tell || "") ? 1 : 0;
  }

  /* "Please choose THREE research fields" — three answers to one
     instruction, written into three boxes on the answer sheet, and the
     order they go in is nobody's business. A paper sets them out as one
     list of six with three to be picked from it, and that is one question
     only if you are counting instructions rather than answers. */
  var NUMWORD = { one: 1, two: 2, three: 3, four: 4, five: 5 };

  function wantsIn(tell) {
    var m = /\bchoose\s+(one|two|three|four|five|\d)\b/i.exec(tell || "");
    if (m) return NUMWORD[String(m[1]).toLowerCase()] || Number(m[1]) || 1;
    return boxesIn(tell) || 1;
  }

  function qShape(kind) {
    return (QKINDS[kind] || QKINDS.notes).shape;
  }

  /* A, B, C … for the options under a stem and the items in a bank. */
  function letterAt(i) {
    return String.fromCharCode(65 + i);
  }

  /* One item out of a box of words or a list of headings, and what it is
     called. A box of words is lettered A to J; a list of headings is
     numbered i to viii, which is three characters where the other is one and
     is why a single letter was not enough to read either.

     A label with a stop after it is certainly a label. Without one, only a
     single letter counts — "A opinions" names A and means opinions, while
     "The benefits of asking" names nothing and means all four words. */
  function bankItem(rest, n) {
    if (!rest) return null;
    /* Matching a paragraph to a statement is answered with a letter and
       nothing else: the set is A to K, and there is no word against any of
       them because the words are the paragraphs. */
    if (/^([A-Za-z]|\d{1,2})$/.test(rest)) return { letter: rest, text: "" };
    var m = /^([A-Za-z]{1,6}|\d{1,2})[.)]\s+(.+)$/.exec(rest);
    if (!m) m = /^([A-Za-z])\s+(.+)$/.exec(rest);
    if (!m) return { letter: letterAt(n), text: rest };
    /* As written. A box of words is lettered A to J and a list of headings
       is numbered i to viii, and the one character that is both — i is a
       letter and i is one — cannot be told apart on its own line. Whoever
       wrote it knew which they meant, so it is printed the way they wrote
       it, and only a label nobody wrote is one this makes up. */
    return { letter: m[1], text: m[2].trim() };
  }

  /* An answer as it will be compared. Case and spacing are not what is being
     tested, and a key that says "F" means the same as one that says "False". */
  function ansOf(text, kind) {
    var a = String(text == null ? "" : text).trim().replace(/\s+/g, " ");
    if (kind === "tfng" || kind === "ynng") {
      var up = a.toUpperCase();
      return SHORTHAND[up] || up;
    }
    return a;
  }

  /* A figure: the diagram a set of questions labels, the map it asks about,
     the chart it reads off. One to a line, the file or the address of it,
     and whatever should be written under it after a bar.

         @ 90p1-a7f3c2.png
         @ 90p1-a7f3c2.png | The aqueduct, as surveyed
         @ https://example.org/figure.png

     A name with no scheme in front of it is one of ours, and lives either in
     docs/img beside the page or — for a set that never went to the sheet —
     in this browser. Where it lives is not the writer's business, so the mark
     does not say. */
  var FIG_RE = /^@\s+(\S+)\s*(?:\|\s*(.*))?$/;

  var BLANK_RE = /___\{([^}]*)\}|___/g;
  /* The answer at the end of a question line. The last one on the line, so a
     statement that happens to contain " = " keeps it. */
  var TAIL_RE = /\s=\s*([^=]*)$/;

  function parseQuiz(text, paraMarks) {
    var set = { tasks: [], slots: [] };
    if (!text) return set;
    var task = null;
    /* The number the next blank takes. One in a paper is rarely question one:
       a reading test numbers 1 to 40 across three passages, so the third one
       opens at 27. The ? line may say where to start — `? choice 27` — and
       everything after it follows on, through the other tasks and the other
       kinds, so the number is written once per set and never again. */
    var nextN = 1;
    /* A paper puts the heading over the task — "Questions 1-7", then what to
       do with them — so the heading is written before the line that says what
       kind they are. It is held until that line arrives rather than opening a
       task of its own, which would make every set one task longer than it is
       and put the heading in the wrong one. */
    var held = [];

    function open(kind, from) {
      if (from > 0) nextN = from;
      task = { kind: QKINDS[kind] ? kind : "notes", tell: "", bank: [], rows: [],
               slots: [], told: from > 0 };
      while (held.length) {
        var bit = held.shift();
        if (bit.tell) sayTell(bit.tell); else task.rows.push(bit.row);
      }
      set.tasks.push(task);
      return task;
    }

    /* The instruction, and where it says this task's answers go. A number
       written on the ? line is somebody saying it on purpose and wins; the
       instruction fills it in where nobody did. Only before the first answer
       of the task has been counted, or it would move the ones already made. */
    function sayTell(text) {
      task.tell = text;
      if (task.told || task.slots.length) return;
      var at = firstBox(text);
      if (at > 0) nextN = at;
    }

    /* The set a slot in this task chooses from, or null for one to be typed
       in. A bank of words is an answer set wherever it appears, which is what
       makes summary-with-a-list and note completion the same thing with and
       without one. */
    function pickFor(t) {
      var k = QKINDS[t.kind] || {};
      if (k.opts) return k.opts.slice();
      if (t.bank.length) return t.bank.map(function (b) { return b.letter; });
      if (t.kind === "match") return (paraMarks || []).slice();
      return null;
    }

    function slot(ans) {
      var s = { n: nextN++, ans: ansOf(ans, task.kind), pick: pickFor(task) };
      set.slots.push(s);
      task.slots.push(s);
      return s;
    }

    /* A line of body text, cut at its blanks: the words between them and the
       slots themselves, in the order they are read. */
    function partsOf(line) {
      var parts = [], at = 0, m;
      BLANK_RE.lastIndex = 0;
      while ((m = BLANK_RE.exec(line))) {
        if (m.index > at) parts.push(line.slice(at, m.index));
        parts.push(slot(m[1] || ""));
        at = m.index + m[0].length;
      }
      if (at < line.length) parts.push(line.slice(at));
      return parts;
    }

    var lines = String(text).split(/\r?\n/);

    /* A heading or an instruction belongs to the task it stands over, and the
       line that says which task that is comes after it. So one of them is the
       next task's whenever the next thing with anything in it is a ? line —
       looked ahead for rather than guessed at, because a heading inside a page
       of notes and a heading over the next group of questions are written the
       same way, and only what follows them tells the two apart. */
    function headsNext(i) {
      for (var j = i + 1; j < lines.length; j++) {
        var one = lines[j].trim();
        if (!one) continue;
        if (/^\?\s*[A-Za-z]/.test(one)) return true;
        if (one.charAt(0) === "#" || one.charAt(0) === "!") continue;
        return false;
      }
      return false;
    }

    lines.forEach(function (raw, i) {
      var line = raw.replace(/\s+$/, "");
      if (!line.trim()) return;
      var m;

      if ((m = /^\?\s*([A-Za-z]+)(?:\s+(\d+))?\s*$/.exec(line))) {
        open(m[1].toLowerCase(), Number(m[2] || 0));
        return;
      }

      var ahead = headsNext(i);
      if ((m = /^!\s*(.*)$/.exec(line))) {
        if (task && !ahead) sayTell(m[1].trim());
        else held.push({ tell: m[1].trim() });
        return;
      }
      if ((m = FIG_RE.exec(line))) {
        var fig = { kind: "img", src: m[1], cap: (m[2] || "").trim() };
        /* A figure above the line that says what kind of task this is belongs
           to that task, the way a heading does: it is what the questions
           under it are about. */
        if (task && !ahead) task.rows.push(fig); else held.push({ row: fig });
        return;
      }
      if (!task || ahead) {
        var h = blockOf(line);
        if (h.kind === "h") {
          held.push({ row: { kind: "h", depth: h.depth, parts: [h.text] } });
          return;
        }
        if (!task) open("notes");       // a cell that starts straight in
      }
      if ((m = /^\*\s+(.*)$/.exec(line))) {
        var b = bankItem(m[1].trim(), task.bank.length);
        if (b) task.bank.push(b);
        return;
      }

      /* A row of a table, its cells divided by the bar. The cells are read
         left to right, which is the order they are answered in, so the
         numbering falls out of the reading without being counted. */
      if (qShape(task.kind) === "body" && line.charAt(0) === "|") {
        task.rows.push({ kind: "tr", cells: line.slice(1).split("|")
          .map(function (c) { return partsOf(c.trim()); }) });
        return;
      }

      var b = blockOf(line);
      if (b.kind === "h") { task.rows.push({ kind: "h", depth: b.depth, parts: [b.text] }); return; }

      if (task.kind === "sentence") {
        task.rows.push({ kind: "q", depth: b.depth, parts: partsOf(b.text),
                         opts: [] });
        return;
      }
      if (qShape(task.kind) === "body") {
        task.rows.push({ kind: b.kind === "li" ? "li" : "p", depth: b.depth,
                         parts: partsOf(b.text) });
        return;
      }

      /* A list task. A bullet under a question is one of its answers — which
         is what a multiple choice is — and anything else is a new question.

         Answers with no question over them belong to the instruction: that
         is how "choose THREE of the following" is set out, the six options
         standing under the instruction and nothing else between. They are
         given a question with no words rather than being read as questions
         themselves, which turned the first answer into the stem and left the
         other five as its options. */
      var last = task.rows[task.rows.length - 1];
      if (b.kind === "li" && (!last || (last.kind !== "q" && last.kind !== "many"))) {
        /* How many of them are wanted is in the instruction, and the answer
           sheet agrees: three letters, three boxes, 8 to 10. One box each,
           so the numbering keeps counting the way it counts everywhere
           else, and so the instruction's own total has something to be held
           against. */
        var want = wantsIn(task.tell);
        var mine = [];
        for (var q = 0; q < want; q++) mine.push(slot(""));
        task.rows.push({ kind: "many", depth: 0, opts: [], slots: mine });
        last = task.rows[task.rows.length - 1];
      }
      if (b.kind === "li" && last && last.kind === "many") {
        last.opts.push(b.text.replace(/^[A-Za-z][.)]\s+/, ""));
        var lets = last.opts.map(function (_, k) { return letterAt(k); });
        last.slots.forEach(function (x) { x.pick = lets; });
        return;
      }
      if (b.kind === "li" && last && last.kind === "q") {
        /* Pasted off a paper an option carries its own "A." in front of it.
           The letters here are the options there turn out to be, counted
           down the list, so a letter written into the words would be printed
           twice — and one pasted out of order would disagree with where it
           actually sits. It comes off. */
        last.opts.push(b.text.replace(/^[A-Za-z][.)]\s+/, ""));
        /* The letters are the options there turn out to be, so the set is
           settled again each time one more arrives. */
        if (last.slot) {
          last.slot.pick = last.opts.map(function (_, i) { return letterAt(i); });
        }
        return;
      }

      var tail = TAIL_RE.exec(b.text);
      var said = tail ? b.text.slice(0, tail.index) : b.text;
      /* "Choose TWO letters, A-E" over a question is two answers to that
         question, written into two boxes on the answer sheet. One question
         with one box under it left the paper's own count disagreeing with
         the page, and the second answer with nowhere to go. */
      var asks = task.kind === "choice" ? wantsIn(task.tell) : 1;
      if (asks > 1) {
        var ours = [];
        for (var w = 0; w < asks; w++) ours.push(slot(""));
        task.rows.push({ kind: "many", depth: b.depth, opts: [],
                         parts: [said], slots: ours });
        return;
      }
      var row = { kind: "q", depth: b.depth, parts: [said], opts: [] };
      /* The question's own blank. A line with a blank written into it has
         said where it wants one; a line without gets one at its end, which is
         where a statement to be judged true or false carries it. */
      BLANK_RE.lastIndex = 0;
      if (BLANK_RE.test(said)) {
        row.parts = partsOf(said);
      } else {
        row.slot = slot(tail ? tail[1] : "");
      }
      if (tail && row.slot) row.slot.ans = ansOf(tail[1], task.kind);
      task.rows.push(row);
    });

    return set;
  }

  /* ---- what the reader sees ----------------------------------------------

     The pane beside the passage, the way the translation is a pane beside the
     passage: the same header, the same splitter, so a reader who has used one
     has used the other. */
  function quizMarks(r) {
    return (r && r.paras ? r.paras : []).map(function (p) { return p.mark; })
      .filter(function (m) { return !!m; });
  }

  function quizPaneView(r, tabs) {
    var w = el("aside", "quizpane");
    w.id = "quiz-pane";
    var head = el("div", "ai-head");
    head.appendChild(tabs || el("span", "ai-title", "Questions"));
    head.appendChild(el("span", "grow"));
    if (canWriteSheet()) {
      var up = el("button", "iconbtn", "⇡");
      up.type = "button";
      up.id = "quiz-push";
      up.title = "Send these answers to the sheet";
      up.setAttribute("aria-label", up.title);
      up.addEventListener("click", function () { pushAnswers(r, up); });
      head.appendChild(up);
    }
    if (mayAdd()) {
      var edit = el("button", "iconbtn", "✎");
      edit.type = "button";
      edit.id = "quiz-edit";
      edit.title = "Edit these questions";
      edit.addEventListener("click", function () { openQuizForm(r); });
      head.appendChild(edit);
    }
    var wipe = el("button", "iconbtn", "⌫");
    wipe.type = "button";
    wipe.id = "quiz-clear";
    wipe.title = "Clear all the answers to these questions";
    wipe.setAttribute("aria-label", wipe.title);
    wipe.addEventListener("click", function () { clearAnswers(r); });
    head.appendChild(wipe);
    var x = el("button", "iconbtn", "×");
    x.type = "button";
    x.id = "quiz-close";
    x.title = "Close the questions";
    x.addEventListener("click", function () { quizOpen = null; drawDetail(); });
    head.appendChild(x);
    w.appendChild(head);
    w.appendChild(quizBody(r));
    /* The questions carry as much unfamiliar English as the passage does,
       and more of it per line. Pressing a button or typing in a box leaves
       no selection, so the card stays out of the way of answering. */
    w.addEventListener("mouseup", onSelectToLookUp);
    w.addEventListener("touchend", onSelectToLookUp);
    return w;
  }

  function quizBody(r, text) {
    var box = el("div", "quiz");
    var set = parseQuiz(text != null ? text : (r && r.quiz), quizMarks(r));
    if (!set.slots.length && !set.tasks.length) {
      box.appendChild(el("p", "none", "No questions for this passage yet."));
      return box;
    }
    set.tasks.forEach(function (t) { box.appendChild(taskNode(t, r)); });
    return box;
  }

  function taskNode(t, r) {
    var box = el("section", "task");
    /* Several answers to one instruction have no line of their own to carry
       a number, so the task carries it — the way a paper heads the block
       "Questions 8 – 10" and then numbers nothing inside it. Everywhere else
       each question says its own number in the margin and a heading would
       only say it twice. */
    var many = null;
    t.rows.forEach(function (x) { if (x.kind === "many") many = x; });
    if (many && many.slots.length) {
      var ns = many.slots.map(function (x) { return x.n; });
      box.appendChild(el("p", "task-head", ns.length > 1
        ? "Questions " + ns[0] + " – " + ns[ns.length - 1]
        : "Question " + ns[0]));
    }
    if (t.tell) box.appendChild(el("p", "tell", t.tell));
    /* And how many are still to choose, under the instruction that asked for
       them rather than under the list they are chosen from. */
    var tally = many ? el("p", "many-count") : null;
    if (tally) box.appendChild(tally);
    var want = boxesIn(t.tell);
    var got = (t.slots || []).length;
    if (want && got !== want) {
      box.appendChild(el("p", "task-off",
        "Its instruction asks for " + plural(want, "answer", "answers")
        + ", and " + (got === 1 ? "one place was found to put one"
          : got + " places were found to put them") + "."));
    }
    if (t.bank.length) {
      /* Two to a row for a box of single words, one to a row for a list of
         headings: a heading is a sentence, and two sentences side by side in
         a narrow column are four lines of torn text. */
      var wordy = false, bare = true;
      t.bank.forEach(function (b) {
        if (b.text.length > 34) wordy = true;
        if (b.text) bare = false;
      });
      /* Letters with no words against them are a row of counters, not a
         table of two columns with one of them empty. */
      var bank = el("div", "bank" + (bare ? " chips" : wordy ? " tall" : ""));
      /* Letters on their own say nothing about themselves, so the box they
         sit in says it for them — which is what a paper prints over them. */
      if (bare) bank.appendChild(el("span", "bank-lab", "Options"));
      t.bank.forEach(function (b) {
        var one = el("div", "bank-item");
        one.appendChild(el("span", "bank-l", b.letter));
        if (b.text) one.appendChild(el("span", "bank-t", b.text));
        bank.appendChild(one);
      });
      box.appendChild(bank);
    }
    var body = el("div", "qbody" + (qShape(t.kind) === "body" ? " notes" : ""));
    /* Rows of a table are one table, so they are gathered up rather than
       drawn one at a time: a row on its own is a row of nothing. */
    for (var i = 0; i < t.rows.length; i++) {
      if (t.rows[i].kind !== "tr") {
        body.appendChild(rowNode(t.rows[i], r, tally));
        continue;
      }
      var run = [];
      while (i < t.rows.length && t.rows[i].kind === "tr") run.push(t.rows[i++]);
      i--;
      body.appendChild(tableNode(run, r));
    }
    box.appendChild(body);
    return box;
  }

  /* The cells of a table, as they are read: words and the places an answer
     goes, in one row each. */
  function partsInto(node, parts, r) {
    parts.forEach(function (bit) {
      if (typeof bit === "string") inlineInto(node, bit);
      else node.appendChild(slotNode(bit, r));
    });
  }

  function cellEmpty(parts) {
    return !parts.length
      || (parts.length === 1 && typeof parts[0] === "string" && !parts[0].trim());
  }

  function cellText(parts) {
    return (parts || []).map(function (bit) {
      return typeof bit === "string" ? bit : "";
    }).join("").trim();
  }

  function rowAsks(row) {
    var asks = false;
    row.cells.forEach(function (c) {
      c.forEach(function (bit) { if (typeof bit !== "string") asks = true; });
    });
    return asks;
  }

  function tableNode(rows, r) {
    var tab = el("table", "qtable");
    var from = 0;
    /* A first row with nothing to answer in it is the row of column names,
       which is what a paper puts there and never asks about — unless it
       carries a row label, because a row of column names never does. The
       first row of a table whose names were lost is still a row. */
    if (rows.length > 1 && !rowAsks(rows[0]) && !rowLab(cellText(rows[0].cells[0]))) {
      var thead = el("thead"), hr = el("tr");
      rows[0].cells.forEach(function (c) {
        var th = el("th");
        partsInto(th, c, r);
        hr.appendChild(th);
      });
      thead.appendChild(hr);
      tab.appendChild(thead);
      from = 1;
    }
    var tb = el("tbody");
    /* A label stands against every row it labels, and a paper draws it once
       down the side of all of them. An empty first cell is that cell still
       going, not a cell with nothing in it. */
    var down = null;
    for (var k = from; k < rows.length; k++) {
      var tr = el("tr");
      rows[k].cells.forEach(function (c, ci) {
        if (ci === 0 && down && cellEmpty(c)) {
          down.rowSpan = (down.rowSpan || 1) + 1;
          return;
        }
        var td = el("td", ci === 0 ? "qt-lab" : null);
        partsInto(td, c, r);
        tr.appendChild(td);
        if (ci === 0) down = td;
      });
      tb.appendChild(tr);
    }
    tab.appendChild(tb);
    return tab;
  }

  /* Past this many, a row of buttons is a wall. Three words to judge a
     statement by are three buttons and read as three buttons; eight headings
     to hang on six sections are forty-eight, and a paper does not print
     them that way either — it prints the list once, above, and leaves a
     box to write the number in. */
  var AS_LIST = 4;

  /* The marks a page sets its notes against, as the paste brings them. */
  var PAGE_BUL = /^\s*[*\u2022\u2023\u00b7\u25cf\u25aa\u2043]\s/;

  function rowNode(row, r, tally) {
    if (row.kind === "img") return figNode(row);
    if (row.kind === "many") return manyNode(row, r, tally);
    if (row.kind === "h") {
      var h = el("h3", "qhead" + (row.depth ? " in" + row.depth : ""));
      inlineInto(h, String(row.parts[0] || ""));
      return h;
    }
    var tag = row.kind === "q" ? "div" : (row.kind === "li" ? "li" : "p");
    /* Unless the line came with one. A paper prints its notes against its
       own mark and the paste brings the mark along, so a line that already
       says "*" wants nothing in front of it. */
    var own = row.kind === "li"
      && typeof row.parts[0] === "string" && PAGE_BUL.test(row.parts[0]);
    var node = el(tag, (row.kind === "q" ? "qrow" : "qline")
      + (row.kind === "li" ? (own ? " own" : " bullet") : "")
      + (row.depth ? " in" + row.depth : ""));

    if (row.kind === "q") {
      node.appendChild(el("span", "qnum", String(firstSlot(row) || "") + "."));
    }
    var text = el("span", "qtext");
    var inMargin = row.kind === "q" ? firstSlot(row) : 0;
    row.parts.forEach(function (bit) {
      if (typeof bit === "string") inlineInto(text, bit);
      else text.appendChild(slotNode(bit, r, bit.n === inMargin));
    });
    node.appendChild(text);

    /* A multiple choice carries its own answers under it, lettered as they
       were written. Anything else takes the set its task gave it. */
    if (row.kind === "q" && row.slot) {
      var opts = row.opts.length
        ? row.opts.map(function (text, i) { return { v: letterAt(i), text: text }; })
        : (row.slot.pick || []).map(function (v) { return { v: v, text: "" }; });
      var bare = !row.opts.length;           // labels alone, with no words
      if (bare && opts.length > AS_LIST) {
        /* At the end of the line the question is on, not under it: a letter
           is a short answer and a paper puts the box for it in the margin,
           where the eye can run down a column of them. */
        node.className += " aside";
        var box = el("div", "opts");
        box.appendChild(pickOne(row.slot, row.slot.pick || [], r));
        node.appendChild(box);
      } else if (opts.length) {
        node.appendChild(picker(row.slot, opts, r));
      } else {
        node.appendChild(typeIn(row.slot, r));
      }
    }
    return node;
  }

  /* A figure, and the finding of it.

     The address may be one anybody can fetch, or it may be a name — and a
     name is looked for in this browser first and beside the page second,
     because a set written here has its figures here before it has them
     anywhere, and a set that came down from the sheet has them beside the
     page and never here. Looked for in that order, both work without the
     mark having to say which kind it is.

     The looking is a promise and the drawing is not, so the picture is put in
     when it is found. An <img> with no src draws nothing and takes no room,
     which is what should be there while nothing is known. */
  var figUrls = {};                 // what has already been found, by name

  function figNode(row) {
    var fig = el("figure", "qfig");
    var img = document.createElement("img");
    img.loading = "lazy";
    img.alt = row.cap || "Figure";
    fig.appendChild(img);
    if (row.cap) fig.appendChild(el("figcaption", null, row.cap));
    figSrc(row.src).then(function (url) { if (url) img.src = url; },
      function () { /* a figure nobody can find is a figure nobody draws */ });
    /* Bigger than the column it stands in, on a press. A diagram read at the
       width of a narrow column is a diagram nobody can read. */
    fig.addEventListener("click", function () {
      if (img.src) window.open(img.src, "_blank", "noopener");
    });
    return fig;
  }

  function figSrc(src) {
    var at = String(src || "");
    if (!at) return Promise.resolve("");
    if (/^(https?:|data:|blob:)/i.test(at)) return Promise.resolve(at);
    if (figUrls[at]) return Promise.resolve(figUrls[at]);
    return myFigure(at).then(function (blob) {
      var url = blob ? URL.createObjectURL(blob) : figBeside(at);
      figUrls[at] = url;
      return url;
    }, function () { return figBeside(at); });
  }

  /* Beside the page: the folder the sheet's own figures are published into. */
  function figBeside(name) {
    return "img/" + name;
  }

  /* Several answers to one instruction: the letters are pressed rather than
     picked one at a time, because what is being said is "these three", and
     which of the three boxes each one lands in is not a question anybody is
     being asked.

     Pressing one that is already down takes it back off. Pressing one when
     all the boxes are full does nothing: a reader who has chosen three and
     wants a different three takes one off first, which is the same thing
     the paper makes them do. */
  function manyNode(row, r, tally) {
    var wrap = el("div", "manyrow");
    /* The question itself, where it has one. "Choose TWO letters" is the
       instruction; "Which TWO facts about the withdrawal are mentioned?" is
       what is being asked, and it stands over the list as a paper has it. */
    if (row.parts && row.parts.length) {
      var stem = el("p", "many-stem");
      row.parts.forEach(function (bit) {
        if (typeof bit === "string") inlineInto(stem, bit);
      });
      if (stem.textContent.trim()) wrap.appendChild(stem);
    }
    var box = el("div", "opts stack");
    box.dataset.n = row.slots.map(function (x) { return x.n; }).join(" ");
    if (!tally) { tally = el("p", "many-count"); wrap.appendChild(tally); }

    /* What is in each box, held here as well as written down. The preview in
       the form draws against a passage with no id, so that nothing a writer
       presses while checking their own work is mistaken for an answer — and
       a set of buttons that reads its state back out of the one place it is
       not allowed to write to is a set of buttons that never lights up. */
    var mine = row.slots.map(function (x) { return answerOf(r, x.n); });

    function draw() {
      var on = mine.filter(Boolean);
      var all = box.querySelectorAll(".opt");
      for (var i = 0; i < all.length; i++) {
        all[i].setAttribute("aria-pressed",
          String(on.indexOf(all[i].dataset.v) > -1));
      }
      tally.textContent = on.length + " of " + row.slots.length + " chosen";
      tally.className = "many-count" + (on.length === row.slots.length ? " done" : "");
    }

    function press(v) {
      var at = mine.indexOf(v);
      if (at > -1) { put(at, ""); return; }       // pressed again: back off
      var free = mine.indexOf("");
      if (free < 0) return;                       // all of them chosen already
      put(free, v);
    }

    function put(at, v) {
      mine[at] = v;
      keepAnswer(r, row.slots[at].n, v);
      draw();
    }

    row.opts.forEach(function (text, i) {
      var v = letterAt(i);
      var b = el("button", "opt box");
      b.type = "button";
      b.dataset.v = v;
      /* Something to tick rather than something to light up: three of six
         are being taken, and a row of chips says nothing about how many of
         them may be. */
      b.appendChild(el("span", "tick"));
      b.appendChild(el("span", "opt-l", v + "."));
      var said = el("span", "opt-t");
      inlineInto(said, text);
      b.appendChild(said);
      b.addEventListener("click", function () { press(v); });
      box.appendChild(b);
    });

    wrap.appendChild(box);
    draw();
    return wrap;
  }

  function firstSlot(row) {
    if (row.kind === "many") return row.slots[0].n;
    if (row.slot) return row.slot.n;
    for (var i = 0; i < row.parts.length; i++) {
      if (typeof row.parts[i] !== "string") return row.parts[i].n;
    }
    return 0;
  }

  /* A blank inside a line of notes: the number it answers, and room to put
     the answer in. Lettered where the task hands it a set to choose from,
     typed where it does not. */
  function slotNode(s, r, said) {
    var box = el("span", "gap");
    /* Unless the row already says it. A sentence to complete carries its
       number in the margin, the way a paper prints it, and the box inside
       the sentence saying it over again is the same number twice. */
    if (!said) box.appendChild(el("span", "gap-n", String(s.n)));
    if (s.pick && s.pick.length) box.appendChild(pickOne(s, s.pick, r));
    else box.appendChild(typeIn(s, r, true));
    return box;
  }

  function picker(s, opts, r) {
    var row = el("div", "opts");
    row.dataset.n = s.n;
    opts.forEach(function (o) {
      var b = el("button", "opt");
      b.type = "button";
      b.dataset.v = o.v;
      if (o.text) {
        b.appendChild(el("span", "opt-l", o.v));
        var said = el("span", "opt-t");
        inlineInto(said, o.text);
        b.appendChild(said);
      } else {
        b.textContent = o.v;
      }
      b.setAttribute("aria-pressed", String(answerOf(r, s.n) === o.v));
      b.addEventListener("click", function () {
        var now = answerOf(r, s.n) === o.v ? "" : o.v;
        keepAnswer(r, s.n, now);
        var all = row.querySelectorAll(".opt");
        for (var i = 0; i < all.length; i++) {
          all[i].setAttribute("aria-pressed", String(!!now && all[i].dataset.v === now));
        }
      });
      row.appendChild(b);
    });
    return row;
  }

  /* The same thing again, small, for a blank sitting inside a line rather
     than under one. */
  function pickOne(s, opts, r) {
    var sel = el("select", "gap-pick");
    sel.dataset.n = s.n;
    /* Nothing chosen, and nothing chosen is not a dash: an option with no
       value of its own answers with whatever is written in it, and a reader
       who has not answered would have answered "–". */
    var none = el("option", null, "–");
    none.value = "";
    sel.appendChild(none);
    opts.forEach(function (v) {
      var o = el("option", null, v);
      o.value = v;
      sel.appendChild(o);
    });
    sel.value = answerOf(r, s.n) || "";
    sel.addEventListener("change", function () { keepAnswer(r, s.n, sel.value); });
    return sel;
  }

  function typeIn(s, r, inline) {
    var i = el("input", "gap-in" + (inline ? "" : " wide"));
    i.type = "text";
    i.autocomplete = "off";
    i.spellcheck = false;
    i.setAttribute("aria-label", "Answer for question " + s.n);
    i.dataset.n = s.n;
    i.value = answerOf(r, s.n) || "";
    i.addEventListener("input", function () { keepAnswer(r, s.n, i.value); });
    return i;
  }

  /* ---- what the reader has put down --------------------------------------

     Kept where the mark and the highlights are kept, under the same key the
     reading place uses, because it is the same kind of thing: the reader's
     own work on one passage, which belongs to them and not to the sheet. */
  var ANS_KEY = "engrowdict:ans:v1";
  var answers = null;

  function readAnswers() {
    if (answers) return answers;
    try { answers = JSON.parse(localStorage.getItem(ANS_KEY) || "{}"); }
    catch (err) { answers = {}; }
    if (!answers || typeof answers !== "object") answers = {};
    return answers;
  }

  function answerOf(r, n) {
    if (r && r.sit) return r.sit.answers[n] || "";      // a test keeps its own
    var all = readAnswers();
    var mine = all[quizKey(r)];
    /* Kept under the passage's place in the list until now, which is not the
       same place on another device, nor on this one once a passage added here
       is published. Read from there once and moved to the title. */
    var old = r && r.id ? "q:" + r.id : "";
    if (!mine && old && all[old]) {
      mine = all[quizKey(r)] = all[old];
      delete all[old];
      writeAnswers();
    }
    return (mine && mine[n]) || "";
  }

  function writeAnswers() {
    try { localStorage.setItem(ANS_KEY, JSON.stringify(readAnswers())); }
    catch (err) { /* private mode: it lasts as long as the page does */ }
  }

  function keepAnswer(r, n, v) {
    if (r && r.sit) { sitAnswer(r.sit, n, v); return; }
    var key = quizKey(r);
    if (!key) return;
    var all = readAnswers();
    var mine = all[key] || (all[key] = {});
    if (v) mine[n] = v; else delete mine[n];
    if (!Object.keys(mine).length) delete all[key];
    writeAnswers();
    ansStamp()[key] = Date.now();
    writeAnsStamps();
  }

  /* The passage, not the pane: the answers belong to the questions, and the
     questions belong to one passage. By its title, because that is the one
     thing about a passage every device agrees on. */
  function quizKey(r) {
    return r && r.title ? "t:" + norm(r.title) : "";
  }

  /* ---- the answers, on every device ---------------------------------------

     Answers typed on the laptop were on the laptop. The sheet is the one
     place every device of the reader's already reaches, so they go there — a
     tab of their own, one row a passage — but only when the reader sends
     them, with the ⇡ over the questions. Nothing goes while answering: a set
     half done is the reader's own business until they say it is ready.

     Down is the Sync button's job, as it always was: it reads the sheet, and
     the answers are part of what it reads. Whoever wrote last wins, passage
     by passage: each set carries the time it was last changed, and the newer
     of the two is the one kept. */
  var ANS_AT_KEY = "engrowdict:ans-at:v1";
  var ansAt = null, ansOld = false;

  function ansStamp() {
    if (ansAt) return ansAt;
    try { ansAt = JSON.parse(localStorage.getItem(ANS_AT_KEY) || "{}"); }
    catch (err) { ansAt = {}; }
    if (!ansAt || typeof ansAt !== "object") ansAt = {};
    return ansAt;
  }

  function writeAnsStamps() {
    try { localStorage.setItem(ANS_AT_KEY, JSON.stringify(ansStamp())); }
    catch (err) { /* private mode */ }
  }

  function sendAnswers(title, key) {
    return callSheet({ action: "answers", passage: title,
                       answers: readAnswers()[key] || {}, at: ansStamp()[key] || Date.now() });
  }

  /* A copy of the script older than this page does not know the request. It
     is said once, and the answers go on being kept here as they always were. */
  function answersRefused(err) {
    var why = err && err.message ? err.message : String(err);
    if (/unknown request/i.test(why)) {
      ansOld = true;
      return "answers stay on this device until the sheet's Apps Script is updated";
    }
    return "the answers could not be synced: " + why;
  }

  /* Pressed with Sync: what the sheet holds that is newer than what is here
     comes down. Nothing goes up. Resolves to a line for the toast, or "" when
     nothing moved. */
  function syncAnswers() {
    if (!canWriteSheet()) return Promise.resolve("");
    return callSheet({ action: "getanswers" }).then(function (res) {
      return takeAnswers(res.answers || {});
    }).catch(answersRefused);
  }

  function takeAnswers(there) {
    var all = readAnswers(), at = ansStamp(), got = 0;
    var theirs = {};
    Object.keys(there).forEach(function (title) {
      theirs["t:" + norm(title)] = there[title] || {};
    });
    Object.keys(theirs).forEach(function (key) {
      var one = theirs[key], when = Number(one.at) || 0;
      if (when <= (at[key] || 0)) return;
      var a = one.a && typeof one.a === "object" ? one.a : {};
      if (Object.keys(a).length) all[key] = a; else delete all[key];
      at[key] = when;
      got++;
    });
    if (got) {
      writeAnswers();
      writeAnsStamps();
      /* Put up on the questions that are showing, unless the reader is typing
         into them: the box under the caret is not redrawn out from under it. */
      var pane = document.getElementById("quiz-pane");
      if (pane && !pane.contains(document.activeElement)) drawDetail();
    }
    return got ? "answers to " + plural(got, "passage", "passages") + " brought down" : "";
  }

  /* The ⌫ over the questions: every answer to this passage gone, after asking.
     A passage put right in the sheet keeps its title, and the answers kept
     under the title were answers to the old one. Cleared here as a change like
     any other — stamped now — and sent up, so the sheet and the other devices
     let them go too rather than handing them back at the next Sync. */
  function clearAnswers(r) {
    var key = quizKey(r);
    var mine = key && readAnswers()[key];
    var n = mine ? Object.keys(mine).length : 0;
    if (!n) { toast("There are no answers here to clear."); return; }
    var toSheet = canWriteSheet();
    if (!window.confirm("Clear all " + plural(n, "answer", "answers") + " to the questions on “" + r.title + "”?"
      + (toSheet ? " They are cleared in the sheet too." : "") + " This cannot be undone.")) return;
    delete readAnswers()[key];
    writeAnswers();
    ansStamp()[key] = Date.now();
    writeAnsStamps();
    drawDetail();
    if (!toSheet) { toast("Answers cleared", true); return; }
    sendAnswers(r.title, key).then(function (res) {
      toast(res && res.stale
        ? "Cleared here, but the sheet has newer answers from another device — they come back with ↻."
        : "Answers cleared, here and in the sheet", !(res && res.stale));
    }, function (err) {
      toast("Cleared here; the sheet still has them: " + answersRefused(err));
    });
  }

  /* The ⇡ over the questions: this passage's answers, up to the sheet. */
  function pushAnswers(r, btn) {
    var key = quizKey(r);
    if (!ansStamp()[key]) { toast("No answers here to send yet."); return; }
    if (btn) btn.disabled = true;
    sendAnswers(r.title, key).then(function (res) {
      toast(res && res.stale
        ? "The sheet has newer answers from another device — press ↻ to bring them down."
        : "Answers sent to the sheet", !(res && res.stale));
    }, function (err) {
      var why = answersRefused(err);
      toast(why.charAt(0).toUpperCase() + why.slice(1));
    }).then(function () { if (btn) btn.disabled = false; });
  }

  function passageMenu(r) {
    var m = makeMenu("☰", "Options for this passage");
    var edit = el("button", "menu-item", "Edit passage");
    edit.type = "button";
    edit.id = "passage-edit";
    edit.addEventListener("click", function () {
      m.close();
      openPassageForm(r);
    });
    m.menu.appendChild(edit);
    var ai = el("button", "menu-item", "AI translate");
    ai.type = "button";
    ai.id = "passage-ai";
    ai.addEventListener("click", function () {
      m.close();
      openAiPane(r);
    });
    m.menu.appendChild(ai);
    /* Questions sit beside the passage the way the translation does, and are
       reached the same way. The item says which of the two things it will do,
       because a passage with no questions on it yet is the common case and
       "Questions" alone would promise some. */
    var qs = el("button", "menu-item",
      hasQuiz(r) ? "Questions" : "Add questions");
    qs.type = "button";
    qs.id = "passage-quiz";
    qs.addEventListener("click", function () {
      m.close();
      if (hasQuiz(r)) { quizOpen = r.id; drawDetail(); } else openQuizForm(r);
    });
    if (hasQuiz(r) || mayAdd()) m.menu.appendChild(qs);
    var del = el("button", "menu-item danger", "Delete this passage");
    del.type = "button";
    del.id = "passage-delete";
    del.addEventListener("click", function () {
      m.close();
      removePassage(r);
    });
    m.menu.appendChild(del);
    return m.wrap;
  }

  function removePassage(r) {
    if (!window.confirm("Remove “" + r.title + "” from the passages?")) return;
    var fromSheet = canWriteSheet() && (r.inSheet || !r.mine);
    var job = fromSheet
      ? callSheet({ action: "delpassage", was: { title: r.title } })
      : Promise.resolve({ ok: true });
    job.then(function () {
      keepPassages(myPassages().filter(function (x) { return x.title !== r.title; }));
      READINGS = READINGS.filter(function (x) { return x.id !== r.id; });
      selectedRead = null;
      selectedId = null;
      rebuild();
      refresh();
      toast("Removed “" + r.title + "”");
    }, function (err) {
      toast("Could not remove it: " + (err && err.message ? err.message : String(err)));
    });
  }

  /* ---- books --------------------------------------------------------------

     A book arrives as a shelf entry — its title and the names of its chapters
     — and its text only when a chapter is opened. That is what keeps a library
     from costing anything until it is read. Once open, a chapter is a passage
     like any other: the same prose, the same select-to-look-up. */

  /* Books added here live in IndexedDB rather than in localStorage: a novel is
     the best part of a megabyte and localStorage is a few, and it already holds
     the words waiting to be pushed to the sheet. */
  var BOOK_DB = "engrowdict-books";

  /* Two stores now, so version two. The figures pasted into a set of
     questions are the same kind of thing a book is — too big for
     localStorage and nobody's business but this browser's — so they live
     beside the books rather than in a database of their own.

     The upgrade adds what is missing and touches nothing else. A reader who
     has had this page open since before there were figures has a shelf in
     here, and a migration that took a shelf out to put a folder in would be
     a migration nobody forgives. */
  var DB_V = 2;

  function withDB() {
    return new Promise(function (yes, no) {
      if (!window.indexedDB) { no(new Error("no IndexedDB")); return; }
      var req = window.indexedDB.open(BOOK_DB, DB_V);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains("books")) {
          db.createObjectStore("books", { keyPath: "slug" });
        }
        if (!db.objectStoreNames.contains("images")) {
          db.createObjectStore("images", { keyPath: "name" });
        }
      };
      req.onsuccess = function () {
        /* Another tab of this page, opened before the store for figures
           existed, holds the version this one is replacing. Every connection
           opened here lets go when it is asked, so the asking is enough. */
        req.result.onversionchange = function () { req.result.close(); };
        yes(req.result);
      };
      req.onerror = function () { no(req.error); };

      /* Blocked is not failed. Something is holding the version before this
         one and is about to let go of it — and refusing the moment the event
         arrives turns a wait of a few milliseconds into a shelf with nothing
         on it.

         But a tab left open on a build of this page from before any of this
         has no handler to be asked with, and will hold it until somebody
         closes that tab. Waiting for ever on that looks exactly like an empty
         shelf too, and is a different thing to put right — so it is waited
         out, and then said. */
      var held = false;
      req.onblocked = function () { held = true; };
      setTimeout(function () {
        if (!held) return;
        no(new Error("Another tab of this page is holding the older store. "
          + "Close it and reload."));
      }, 4000);
    });
  }

  function inStore(mode, run, which) {
    var name = which || "books";
    return withDB().then(function (db) {
      return new Promise(function (yes, no) {
        var tx = db.transaction(name, mode);
        var req = run(tx.objectStore(name));
        req.onsuccess = function () { yes(req.result); };
        req.onerror = function () { no(req.error); };
      });
    });
  }

  /* ---- the figures this browser is holding -------------------------------

     A figure pasted into a set is here the moment it is pasted, before any
     of it has been anywhere else: the writer sees it drawn in the preview
     without having waited for a network, and a set that never goes to the
     sheet never sends it anywhere at all. Saving to the sheet is what sends
     the ones the sheet will need. */
  function keepFigure(name, blob) {
    return inStore("readwrite", function (st) {
      return st.put({ name: name, blob: blob, at: Date.now() });
    }, "images");
  }

  function myFigure(name) {
    return inStore("readonly", function (st) { return st.get(name); }, "images")
      .then(function (got) { return (got && got.blob) || null; },
            function () { return null; });
  }

  function dropFigure(name) {
    return inStore("readwrite", function (st) { return st.delete(name); }, "images")
      .then(function () { return true; }, function () { return false; });
  }

  function myBooks() {
    return inStore("readonly", function (st) { return st.getAll(); })
      .then(function (list) { return list || []; }, function () { return []; });
  }

  function keepBook(book) {
    return inStore("readwrite", function (st) { return st.put(book); });
  }

  function dropBook(slug) {
    return inStore("readwrite", function (st) { return st.delete(slug); });
  }

  function loadBook(book) {
    var slug = book.slug;
    if (bookText[slug]) return Promise.resolve(bookText[slug]);
    var get = book.mine
      ? inStore("readonly", function (st) { return st.get(slug); })
      : book.fromSheet ? bookFromSheet(slug)
      : fetch("books/" + slug + ".json").then(function (r) {
          if (!r.ok) throw new Error("books/" + slug + ".json " + r.status);
          return r.json();
        });
    return get.then(function (b) {
      if (!b || !b.chapters) throw new Error("empty book");
      bookText[slug] = b;
      return b;
    });
  }

  function chapterAsPassage(book, c) {
    var paras = c.paras.map(function (t) { return { text: t }; });
    return {
      id: book.id + "#" + c.n,
      title: c.title,
      index: c.n,
      paras: paras,
      _text: c.paras.join(" ")
    };
  }

  function contentsView(book) {
    var w = el("div", "read contents");
    w.appendChild(el("h1", null, book.title));
    var words = 0;
    book.chapters.forEach(function (c) { words += c.words || 0; });
    w.appendChild(el("p", "meta",
      (book.author ? book.author + " · " : "")
      + plural(book.chapters.length, "chapter", "chapters")
      + (words ? " · " + fmt(words) + " words" : "")));
    if (book.mine || book.inSheet) {
      var nav = el("div", "entry-nav");
      nav.appendChild(el("span", "grow"));
      /* The sheet first: it is the reader's own, so it is where a book read
         for oneself belongs — every device with the Web App link reaches it,
         and nobody else does. */
      if (canWriteSheet()) {
        if (book.mine) {
          var toSheet = el("button", "btn",
            book.inSheet ? "Replace in the sheet" : "Save to the sheet");
          toSheet.type = "button";
          toSheet.id = "book-to-sheet";
          toSheet.addEventListener("click", function () { sendBookToSheet(book, toSheet); });
          nav.appendChild(toSheet);
        }
        if (book.inSheet) {
          var offSheet = el("button", "btn", "Remove from the sheet");
          offSheet.type = "button";
          offSheet.id = "book-off-sheet";
          offSheet.addEventListener("click", function () { takeBookOffSheet(book, offSheet); });
          nav.appendChild(offSheet);
        }
      } else if (book.inSheet) {
        nav.appendChild(el("span", "shelf-msg good", "In the sheet"));
      }
      /* A book added before the token was set, or added with the tick clear,
         is still only on this device: this is the way it gets to the others
         without being picked all over again. */
      if (canPublishBooks() && book.mine) {
        var up = el("button", "btn",
          onSite(book.slug) ? "Replace on the site" : "Save to the site");
        up.type = "button";
        up.addEventListener("click", function () { sendBook(book, up); });
        nav.appendChild(up);
      } else if (onSite(book.slug)) {
        nav.appendChild(el("span", "shelf-msg good", "On the site"));
      }
      if (book.mine) {
        var rm = el("button", "btn", "Remove from this device");
        rm.type = "button";
        rm.addEventListener("click", function () { forgetBook(book); });
        nav.appendChild(rm);
      }
      w.appendChild(nav);
    }
    var list = el("div", "toc");
    book.chapters.forEach(function (c) {
      var b = el("button", "toc-row");
      b.type = "button";
      b.appendChild(el("span", "idx", String(c.n)));
      b.appendChild(el("span", "hw", c.title));
      if (c.words) b.appendChild(el("span", "gloss", fmt(c.words) + " words"));
      b.addEventListener("click", function () { openChapter = c.n; drawDetail(); });
      list.appendChild(b);
    });
    w.appendChild(list);
    return w;
  }

  function chapterView(book, full) {
    var at = -1;
    for (var i = 0; i < full.chapters.length; i++) {
      if (full.chapters[i].n === openChapter) at = i;
    }
    if (at < 0) { openChapter = 0; return contentsView(book); }
    var c = full.chapters[at];
    var r = chapterAsPassage(book, c);
    /* Another chapter, another translation: the one that was open belongs to
       the chapter it was made of, and this one may have its own kept. */
    if (!aiPane || aiPane.id !== r.id) {
      aiPane = null;
      if (canTranslate()) restoreAiPane(r);
    }
    var beside = !!(aiPane && aiPane.id === r.id);
    var w = readingView(r, "Chapter " + c.n + " of " + book.title);

    function toContents() { openChapter = 0; drawDetail(); }
    var top = el("div", "entry-nav" + (beside ? " read-head" : ""));
    var up = el("button", "btn", "← Contents");
    up.type = "button";
    up.addEventListener("click", toContents);
    top.appendChild(up);
    if (canTranslate()) {
      top.appendChild(el("span", "grow"));
      top.appendChild(chapterMenu(r));
    }
    w.insertBefore(top, w.firstChild);

    var nav = el("div", "entry-nav");
    var back = el("button", "btn", "← Contents");
    back.type = "button";
    back.addEventListener("click", toContents);
    nav.appendChild(back);
    nav.appendChild(el("span", "grow"));
    [[-1, "Previous"], [1, "Next"]].forEach(function (d) {
      var to = full.chapters[at + d[0]];
      var b = el("button", "btn", d[1]);
      b.type = "button";
      b.disabled = !to;
      if (to) {
        b.addEventListener("click", function () {
          openChapter = to.n;
          drawDetail();          // which puts the pane where this chapter was left
        });
      }
      nav.appendChild(b);
    });
    w.appendChild(nav);
    if (!beside) return w;
    var split = el("div", "readsplit");
    split.dataset.panes = "1";
    split.dataset.pane = "ai";
    split.appendChild(w);
    split.appendChild(paneSplitter("ai"));
    split.appendChild(aiPaneView(r, null));
    return split;
  }

  /* What can be done to a chapter, behind the same ☰ a passage has. */
  function chapterMenu(r) {
    var m = makeMenu("☰", "Options for this chapter");
    var tr = el("button", "menu-item", "Translate (Google)");
    tr.type = "button";
    tr.id = "chapter-translate";
    tr.addEventListener("click", function () {
      m.close();
      openPlainPane(r);
    });
    m.menu.appendChild(tr);
    return m.wrap;
  }

  function bookView(book) {
    if (!openChapter) return contentsView(book);
    var full = bookText[book.slug];
    if (full) return chapterView(book, full);
    var w = el("div", "read");
    w.appendChild(el("h1", null, book.title));
    w.appendChild(el("p", "meta", "Opening the book…"));
    var want = book.slug, chapter = openChapter;
    loadBook(book).then(function () {
      if (view === "book" && selectedBook && selectedBook.slug === want
        && openChapter === chapter) drawDetail();
    }, function () {
      if (view === "book" && selectedBook && selectedBook.slug === want) {
        openChapter = 0;
        drawDetail();
        toast("Could not open " + book.title);
      }
    });
    return w;
  }

  /* ---- adding a book ------------------------------------------------------

     The file never leaves the machine. pdf.js reads it here, bookify.js cuts it
     into chapters here, and the result goes into this browser's own storage —
     which also means a book added on the phone is on the phone, and adding it
     again on the laptop is the way it gets there. Unless the tick beside the
     button says otherwise: then the same book is also written to the site, and
     every device has it. */

  /* The artifact is one file with nothing beside it, so it cannot reach
     bookify.js or pdf.js; the static copy can. */
  function canAddBooks() {
    return MODE === "static" && !!window.indexedDB;
  }

  /* ---- the links, carried from device to device --------------------------

     The Google Sheet link, the Web App link and the sync key live in this
     browser and nowhere else, which is what stops a stranger with the address
     from writing into the sheet — and what makes every new device a trip
     through Settings with three fields copied off another screen.

     So they can be published, encrypted with the passcode: docs/link.json is
     a salt, a nonce and a block of AES-GCM, and the passcode is the only way
     back out of it. A device that has the passcode types it once and has the
     links; anyone else has a file of noise. The passcode is never published,
     never stored beside the file, and never leaves the browser it is typed in.

     Which makes the passcode the whole of the security: pick a long one. */
  var LINK_FILE = "docs/link.json";
  var LINK_ROUNDS = 210000;

  function canCrypto() {
    return !!(window.crypto && window.crypto.subtle && window.TextEncoder);
  }

  function bytesToB64(bytes) {
    var out = "", i;
    for (i = 0; i < bytes.length; i += 0x8000) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(out);
  }

  function b64ToBytes(text) {
    var raw = atob(String(text).replace(/\s/g, ""));
    var bytes = new Uint8Array(raw.length), i;
    for (i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  /* A passcode is a short human thing, so it is stretched before it is a key:
     210,000 rounds is a fraction of a second here and a long afternoon for
     anyone working through a dictionary of them. */
  function keyFromPass(pass, salt) {
    var enc = new TextEncoder();
    return window.crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2",
      false, ["deriveKey"]).then(function (base) {
      return window.crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: salt, iterations: LINK_ROUNDS, hash: "SHA-256" },
        base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }

  function sealLinks(pass, payload) {
    var salt = window.crypto.getRandomValues(new Uint8Array(16));
    var iv = window.crypto.getRandomValues(new Uint8Array(12));
    return keyFromPass(pass, salt).then(function (key) {
      return window.crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key,
        new TextEncoder().encode(JSON.stringify(payload)));
    }).then(function (sealed) {
      return JSON.stringify({
        v: 1, rounds: LINK_ROUNDS,
        salt: bytesToB64(salt), iv: bytesToB64(iv),
        data: bytesToB64(new Uint8Array(sealed))
      });
    });
  }

  function openLinks(pass, text) {
    var file = JSON.parse(text);
    var salt = b64ToBytes(file.salt);
    var iv = b64ToBytes(file.iv);
    return keyFromPass(pass, salt).then(function (key) {
      return window.crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key,
        b64ToBytes(file.data));
    }).then(function (plain) {
      return JSON.parse(new TextDecoder().decode(plain));
    });
  }

  function canShareLinks() {
    return MODE === "static" && unlocked() && canCrypto()
      && !!settings.ghToken && !!ghRepo()
      && !!settings.webApp && !!settings.key;
  }

  /* What is missing, by name. A button that does nothing when it is pressed
     is the same bug twice over: it was disabled, and being disabled it could
     not say why. */
  function whyNotShare() {
    if (MODE !== "static") return "The claude.ai copy cannot write to the repo.";
    if (!canCrypto()) return "This browser has no WebCrypto, so nothing can be locked.";
    if (!unlocked()) return "Unlock with the passcode first.";
    if (!settings.webApp || !settings.key) {
      return "Fill in the Web App link and the Sync key above first.";
    }
    if (!ghRepo()) {
      return "This page is not served from a GitHub repo, so there is nowhere "
        + "to put the file. Name the repo under This page's own repo, below.";
    }
    if (!settings.ghToken) {
      return "No GitHub token yet — open This page's own repo, just below, and "
        + "put one in. That is the whole of the setting up.";
    }
    return "";
  }

  function shareLinks() {
    var why = whyNotShare();
    if (why) { setMsg(why, false); return; }
    var btn = document.getElementById("share-links");
    btn.disabled = true;
    setMsg("Locking the links with the passcode…", true);
    sealLinks(settings.code, {
      sheetUrl: settings.sheetUrl, webApp: settings.webApp, key: settings.key
    }).then(function (text) {
      return ghRead(LINK_FILE).then(function (got) {
        return ghWrite(LINK_FILE, text, got && got.sha,
          "Publish the links, locked with the passcode");
      });
    }).then(function () {
      setMsg("Published. Another device asks for the passcode and gets these "
        + "links — nothing else can read them.", true);
    }, function (err) {
      setMsg("Not published: " + (err && err.message ? err.message : err), false);
    }).then(function () { btn.disabled = false; });
  }

  /* Three answers, because they mean three different things to whoever typed
     the passcode: there is no file, the file will not open with this, or here
     are the links. Silence covered all three and told nobody anything. */
  function pickUpLinks(pass) {
    if (MODE !== "static" || !canCrypto() || typeof fetch !== "function") {
      return Promise.resolve("none");
    }
    return fetch("link.json", { cache: "no-store" }).then(function (r) {
      if (!r || !r.ok || typeof r.text !== "function") return "none";
      return r.text().then(function (text) {
        return openLinks(pass, text).then(function (got) {
          if (!got || !got.webApp || !got.key) return "locked";
          settings.sheetUrl = got.sheetUrl || settings.sheetUrl;
          settings.webApp = got.webApp;
          settings.key = got.key;
          writeSettings();
          return "got";
        }, function () { return "locked"; });
      });
    }, function () { return "none"; });
  }

  /* ---- putting a book on the site ----------------------------------------

     A book added on a device is on that device. Ticking Put it on the site
     writes it to docs/books/ in the repo this page is served from — the same
     two files import_books.py --publish writes, reached over the GitHub API
     instead of from a terminal — and from there every device reads it off the
     shelf. GitHub Pages takes a minute or so to publish the commit.

     It needs a fine-grained token with Contents: write, which is kept in this
     browser beside the sheet key and never ships inside the page, so nobody
     else who opens the address can write to the repo. docs/ is public, so this
     is for books that are out of copyright, and the tick is off by default
     because that is a decision worth making on purpose. */

  var BOOKS_DIR = "docs/books/";

  /* owner/name, worked out from the address the page is served from, the way
     the links in Settings are. The field in Settings is for a custom domain,
     where the address says nothing about the repo behind it. */
  function ghRepo() {
    if (settings.repo) {
      return settings.repo.replace(/^https?:\/\/github\.com\//, "")
        .replace(/\.git$/, "").replace(/^\/+|\/+$/g, "");
    }
    var host = location.hostname || "";
    if (host.slice(-10) !== ".github.io") return "";
    var owner = host.slice(0, -10);
    var seg = location.pathname.split("/").filter(Boolean)[0];
    return owner + "/" + (seg || host);
  }

  function canPublishBooks() {
    return canAddBooks() && unlocked() && !!settings.ghToken && !!ghRepo();
  }

  /* The shelf the site published, read when the page opened. A book on it is
     on every device already, which is what the buttons below go by. */
  function onSite(slug) {
    for (var i = 0; i < SHELF_NET.length; i++) {
      if (SHELF_NET[i] && SHELF_NET[i].slug === slug) return true;
    }
    return false;
  }

  /* The API wants base64 of the bytes, and btoa wants one byte per character,
     so the text goes through UTF-8 first — a book of Vietnamese notes or curly
     quotes would come out wrong otherwise. */
  function b64(text) {
    var bytes = new TextEncoder().encode(text), out = "", i;
    for (i = 0; i < bytes.length; i += 0x8000) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(out);
  }

  function unb64(text) {
    var raw = atob(String(text).replace(/\s/g, ""));
    var bytes = new Uint8Array(raw.length), i;
    for (i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function gh(path, init) {
    init = init || {};
    init.headers = {
      // a token pasted with a space or a line break after it is a wrong token
      Authorization: "Bearer " + String(settings.ghToken || "").trim(),
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
    return fetch("https://api.github.com/repos/" + ghRepo() + "/contents/" + path, init);
  }

  /* null for a file that is not there yet — the first book, or the first
     shelf — which is the normal case, not a failure. */
  function ghRead(path) {
    return gh(path).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) return ghBlame(r);
      return r.json();
    });
  }

  function ghWrite(path, text, sha, message) {
    var body = { message: message, content: b64(text) };
    if (sha) body.sha = sha;
    return gh(path, { method: "PUT", body: JSON.stringify(body) })
      .then(function (r) { return r.ok ? r.json() : ghBlame(r); });
  }

  /* GitHub says why in the body; a bare status code is no help to anyone. */
  function ghBlame(r) {
    return r.json().then(function (e) {
      /* What GitHub said, word for word, beside what it usually means. The
         line this used to be put every refusal down to Contents: write, and
         a reader whose token had that already was left with nowhere to look:
         "Bad credentials" and "not accessible" are different fixes. */
      var said = e && e.message ? " (GitHub: " + r.status + " " + e.message + ")" : " (GitHub: " + r.status + ")";
      var why = "GitHub answered " + r.status + said;
      if (r.status === 401) {
        why = "the token was not accepted — mistyped, expired or revoked: paste a fresh one" + said;
      } else if (r.status === 403) {
        why = "the token cannot write to " + ghRepo() + " — under Repository access it must list "
          + "this repo, with Contents: Read and write" + said;
      } else if (r.status === 404) {
        why = ghRepo() + " was not found, or the token cannot see it — check Repository access" + said;
      }
      var err = new Error(why);
      err.status = r.status;
      throw err;
    }, function () {
      var err = new Error("GitHub answered " + r.status);
      err.status = r.status;
      throw err;
    });
  }

  /* The book first and the shelf after it: a shelf is read by every device
     that opens the page, and it must never name a file that is not there.

     The repo is asked what it already has before anything is written. A book
     of that name up there is either this book or a better copy of it, and
     which one wins is not for a file picker to decide — so it comes back
     already: true, and replacing it takes a second, deliberate press. */
  function publishBook(book, replace) {
    var file = BOOKS_DIR + book.slug + ".json";
    return ghRead(file).then(function (got) {
      if (got && !replace) return { already: true };
      return ghWrite(file, JSON.stringify(book), got && got.sha,
        got ? "Replace " + book.title + " on the shelf"
            : "Add " + book.title + " to the shelf")
        .then(function () { return putOnShelf(book, 0); })
        .then(function () { return { already: false, replaced: !!got }; });
    });
  }

  function putOnShelf(book, tried) {
    var path = BOOKS_DIR + "index.json";
    return ghRead(path).then(function (got) {
      var list = [];
      if (got && got.content) {
        try { list = JSON.parse(unb64(got.content)); } catch (err) { list = []; }
      }
      if (!Array.isArray(list)) list = [];
      var entry = onShelf(book);
      delete entry.mine;                 // it is the site's copy now, not this device's
      list = list.filter(function (b) { return b && b.slug !== book.slug; });
      list.push(entry);
      list.sort(function (a, b) { return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0; });
      return ghWrite(path, JSON.stringify(list), got && got.sha,
        "Put " + book.title + " on the shelf");
    }).catch(function (err) {
      // another device wrote the shelf between the read and the write
      if (tried < 2 && (err.status === 409 || err.status === 422)) {
        return putOnShelf(book, tried + 1);
      }
      throw err;
    });
  }

  function buildAdd() {
    var row = el("div", "shelf-add");
    row.id = "shelf-add";
    row.hidden = true;

    var pick = el("input");
    pick.type = "file";
    pick.id = "book-file";
    pick.accept = ".pdf,.epub,application/pdf,application/epub+zip";
    pick.hidden = true;

    var b = el("button", "btn add-book", "＋ Add a book");
    b.type = "button";
    b.id = "book-add";
    b.addEventListener("click", function () { pick.value = ""; pick.click(); });

    /* Off unless it is asked for: the button on its own writes to this
       browser, and this one writes to the public site. */
    var pub = el("label", "shelf-pub");
    pub.id = "book-pub-row";
    pub.hidden = true;
    pub.title = "Commit it to docs/books/, where every device reads the shelf";
    var tick = el("input");
    tick.type = "checkbox";
    tick.id = "book-pub";
    pub.appendChild(tick);
    pub.appendChild(el("span", null, "Put it on the site too"));

    var msg = el("span", "shelf-msg");
    msg.id = "book-msg";

    pick.addEventListener("change", function () {
      if (pick.files && pick.files[0]) takeBook(pick.files[0]);
    });

    row.appendChild(b);
    row.appendChild(pick);
    row.appendChild(pub);
    row.appendChild(msg);
    return row;
  }

  function bookMsg(text, tone) {
    var n = document.getElementById("book-msg");
    if (!n) return;
    n.textContent = text || "";
    n.className = "shelf-msg" + (tone ? " " + tone : "");
  }

  /* Fetched the first time a file is picked, and never on a visit that picks
     none. Kept behind a hook because the test harness runs the page in jsdom,
     which has no dynamic import to run. */
  function readBookFile(file, say) {
    if (window.bookifyStub) return Promise.resolve(window.bookifyStub(file, say));
    return import("./bookify.js").then(function (mod) { return mod.bookify(file, say); });
  }

  function takeBook(file) {
    var add = document.getElementById("book-add");
    if (add) add.disabled = true;
    bookMsg("Reading " + file.name + "…", "warn");
    readBookFile(file, function (at, all) {
      bookMsg("Reading page " + fmt(at) + " of " + fmt(all) + "…", "warn");
    }).then(function (book) {
      var tick = document.getElementById("book-pub");
      var alsoSite = !!(tick && tick.checked) && canPublishBooks();
      return keepBook(book).then(function () {
        bookText[book.slug] = book;
        bookMsg(book.title + " · "
          + plural(book.chapters.length, "chapter", "chapters")
          + (alsoSite ? " · putting it on the site…" : ""),
          alsoSite ? "warn" : "good");
        return refreshShelf().then(function () {
          var found = null;
          BOOKS.forEach(function (b) { if (b.slug === book.slug) found = b; });
          if (found) { select(found.id); showDetail(); }
        });
      }).then(function () {
        /* The book is readable here already; the site is the slow half, so it
           is reported when it lands rather than waited for first. */
        if (!alsoSite) return null;
        return publishBook(book).then(function (res) {
          if (tick) tick.checked = false;
          if (res.already) {
            markOnSite(book);
            bookMsg(book.title + " is on the site already — nothing was sent. "
              + "Open it and press Replace on the site to put this copy up "
              + "instead.", "warn");
            return;
          }
          markOnSite(book);
          bookMsg(book.title + " is on the site — every device has it once "
            + "GitHub Pages has published the commit, a minute or so.", "good");
        }, function (err) {
          bookMsg("On this device, but not on the site — "
            + (err && err.message ? err.message : "unknown"), "bad");
        });
      });
    }).catch(function (err) {
      bookMsg("Could not read that file — " + (err && err.message ? err.message : "unknown"),
        "bad");
    }).then(function () {
      if (add) add.disabled = false;
    });
  }

  /* The shelf entry knows the chapter names and not one word of the text, so
     the book is read back out of this device's storage before it is sent. */
  function sendBook(book, btn) {
    var replacing = onSite(book.slug);
    var was = btn.textContent;
    btn.disabled = true;
    btn.textContent = replacing ? "Replacing…" : "Saving…";
    loadBook(book).then(function (full) {
      return publishBook(full, replacing).then(function (res) {
        if (res.already) {
          toast(book.title + " is on the site already");
        } else {
          toast(book.title + (res.replaced ? " replaced on the site" : " is on the site")
            + " — a minute for GitHub Pages to publish it");
        }
        markOnSite(full);
      });
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = was;
      toast("Not sent — " + (err && err.message ? err.message : "unknown"));
    });
  }

  /* The site's shelf is read once, when the page opens, so what was just put
     on it is put on this copy of it too — the button reads its state from
     there, and so does the next book added with the same name. */
  function markOnSite(full) {
    if (!onSite(full.slug)) {
      var entry = onShelf(full);
      delete entry.mine;
      SHELF_NET = SHELF_NET.concat([entry]);
      indexShelf();
    }
    drawDetail();
  }

  function forgetBook(book) {
    dropBook(book.slug).then(function () {
      delete bookText[book.slug];
      selectedBook = null;
      openChapter = 0;
      return refreshShelf();
    }).then(function () {
      toast(book.title + " removed from this device");
    }, function () {
      toast("Could not remove that book");
    });
  }

  /* ---- the card that opens over a selection -------------------------------

     Long enough for all but the longest sentence in the passages — ninety-nine
     in every hundred fit, where a hundred and twenty characters turned away
     two in every five — and short enough that selecting a paragraph is plainly
     not a request to have one phrase translated. A paragraph has the
     Vietnamese column for that. */
  var LOOKUP_MAX = 300;
  var lookupCard = null;

  /* Anything being read: the passage, its title, and the questions set on
     it. Not the list beside them and not the chrome — only the places where
     the words are the point. */
  function onSelectToLookUp(ev) {
    /* Where the pointer came down, before the selection is looked at: a click
       on a highlight with nothing selected is a reader pointing at one of
       their own marks, and the only thing they can mean by it is take it off.
       Read now because the card, once it opens, is what they will be clicking
       next. */
    var washed = ev && washUnder(ev.target);
    // let the browser settle the selection first
    setTimeout(function () {
      var sel = window.getSelection && window.getSelection();
      if (!sel || sel.isCollapsed) {
        if (washed) return offerUnwash(washed);
        hideLookup();
        dimAiParas();
        return;
      }
      var range = null;
      try { range = sel.getRangeAt(0); } catch (err) { range = null; }
      litAiParas(range);
      markSpot = spotOf(range);       // where the button in the card would mark
      hlSpan = spanOf(range);         // and what the highlighter would wash
      var text = String(sel).trim();
      var far = null;
      try { far = range ? range.getBoundingClientRect() : null; }
      catch (err) { far = null; }
      if (!text) { hideLookup(); return; }
      /* Too long to be a question about a phrase — but a reader who has just
         dragged over a whole paragraph has said something all the same, which
         is that those are the words they want kept. The card comes back with
         only the highlighter in it. */
      if (text.length > LOOKUP_MAX) {
        if (hlSpan) showLookup(text, far, true); else hideLookup();
        return;
      }
      alignPhrase(text);              // and the Vietnamese for these very words
      var rect = far;
      if (popOpen()) {
        var inp = popQ();
        inp.value = text;
        popPicked = lookupText(text);
        popAt = -1;             // a new selection, so the walk starts over
        drawPopDict();
        return;
      }
      showLookup(text, rect);
    }, 0);
  }

  function hideLookup() {
    if (lookupCard) lookupCard.hidden = true;
  }

  /* A highlight pressed with nothing selected. The card opens on it the way
     it opens on a selection, so taking one off is the same two steps as
     putting one on — and a press that was only a press, because the reader
     was finding their line with a finger, costs a card they can close rather
     than a highlight they have to put back. */
  function offerUnwash(node) {
    hlSpan = hiliteAt(node);
    if (!hlSpan) { hideLookup(); dimAiParas(); return; }
    markSpot = null;
    var rect = null;
    try { rect = node.getBoundingClientRect(); } catch (err) { rect = null; }
    showLookup(node.textContent || "", rect, true);
  }

  /* `brief` is the card with the highlighter and nothing else: what opens
     over a paragraph, or over a highlight being pressed. Neither is a
     question about a word, and answering one with a translation of four
     hundred characters would bury the one button that was wanted. */
  function showLookup(text, rect, brief) {
    if (!lookupCard) {
      lookupCard = el("div", "lookup");
      lookupCard.id = "lookup";
      document.getElementById("app").appendChild(lookupCard);
      document.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape") { hideLookup(); dimAiParas(); }
      });
      /* The passage moving out from under the card takes the card with it.
         The senses scrolling inside it are the card being read, and closing
         it there would make the list unreadable by touching it. */
      window.addEventListener("scroll", function (ev) {
        var t = ev.target;
        if (t && t.nodeType === 1 && lookupCard.contains(t)) return;
        hideLookup();
      }, true);
    }
    lookupCard.textContent = "";

    var close = el("button", "x", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", hideLookup);
    lookupCard.appendChild(close);

    if (brief) {
      /* A line of it, so the card says which words it is open on without
         reprinting the paragraph they came from. */
      var some = text.replace(/\s+/g, " ").trim();
      if (some.length > 88) some = some.slice(0, 87).replace(/\s\S*$/, "") + "…";
      lookupCard.appendChild(el("div", "picked line", some));
      hlRow(lookupCard);
      lookupCard.hidden = false;
      place(lookupCard, rect);
      return;
    }

    var found = lookupText(text);

    /* What was picked out decides how it is answered. A word, or a phrase that
       is itself an entry, is answered by the notebook. A line is answered by
       what the line says — because that is what was asked, and a reader who
       selects a sentence and is handed "in turn", found somewhere in the
       middle of it, has had their question swapped for a different one rather
       than answered.

       The entry is not thrown away for it. It goes under the translation,
       which is how a reader still meets "make up for" without having known to
       select exactly those three words. */
    var asLine = !found || countWords(text) > countWords(found.word) + 1;
    var word = asLine ? text : found.word;
    var picked = el("div", "picked" + (word.length > 60 ? " line" : ""), word);
    /* The word is a word wherever it is read: the same speaker as the entry. */
    if (canSpeak()) picked.appendChild(sayButton(word));
    /* And, in a passage, the dot that says you read this far. */
    if (markSpot) picked.appendChild(markButton(markSpot));
    lookupCard.appendChild(picked);

    if (asLine) lineInto(lookupCard, text, rect, found);

    if (found) {
      if (asLine) {
        var also = el("div", "also");
        also.appendChild(el("span", "also-lab", "In the notebook"));
        also.appendChild(el("span", "also-word", found.word));
        lookupCard.appendChild(also);
      }
      var bits = [];
      if (found.pos) bits.push(found.pos + ".");
      var sub = el("div", "sub");
      if (bits.length) sub.appendChild(document.createTextNode(bits.join(" ") + " "));
      if (found.ipa) sub.appendChild(el("span", "ipa-inline", found.ipa));
      /* How many there are: on a phone the scrollbar is drawn only while the
         finger moves, so the count is what says the rest are there. */
      if (found.senses.length > 1) {
        sub.appendChild(el("span", "n-senses",
          (sub.textContent ? " · " : "") + found.senses.length + " senses"));
      }
      if (sub.textContent) lookupCard.appendChild(sub);

      /* All of them. Four was as many as fitted, and a word is not four
         senses long. The card keeps its size and the senses scroll inside it,
         so the headword and Open entry stay where they are. */
      var box = el("div", "glosses senses");
      found.senses.forEach(function (s) {
        var g = defInto(el("div", "g"), s.vi || s.def);
        /* The English under the Vietnamese carries the lead-in — "fair
           enough: something you say…" — and it is marked here the way it is
           marked in the entry itself. Read twice in two places, it should not
           be two different things to look at. */
        if (s.vi && s.def) g.appendChild(defInto(el("em"), s.def));
        box.appendChild(g);
      });
      lookupCard.appendChild(box);

      var row = el("div", "row");
      var open = el("button", "btn", "Open entry");
      open.type = "button";
      open.addEventListener("click", function () {
        markPlace();            // the passage, and the line of it, to come back to
        hideLookup();
        view = "vocab";
        selectedId = found.id;
        selectedRead = null;
        query = "";
        if (qInput) qInput.value = "";
        syncViewButtons();
        refresh();
        select(found.id);
        showDetail();
      });
      row.appendChild(open);
      lookupCard.appendChild(row);
    }

    /* Last, under everything the card already offered: the reader's own mark
       on the words, which is theirs to leave whatever the notebook said. */
    hlRow(lookupCard);

    lookupCard.hidden = false;
    place(lookupCard, rect);
  }

  /* What the selection says, whole, from the machine translator. The card is
     put back in its place afterwards because the answer arrives late and
     changes how tall it is. */
  function lineInto(host, text, rect, found) {
    var box = el("div", "glosses");
    var line = el("div", "g", "Translating…");
    box.appendChild(line);
    host.appendChild(box);

    var row = el("div", "row");
    var gt = document.createElement("a");
    gt.className = "btn";
    gt.target = "_blank";
    gt.rel = "noopener";
    gt.href = translateUrl(text);
    gt.textContent = "Open in Google Translate";
    row.appendChild(gt);
    host.appendChild(row);

    machineTranslate(text).then(function (got) {
      line.textContent = got.text;
      line.appendChild(el("em", null, got.via + ", not from the notebook"));
      place(host, rect);
    }, function () {
      line.remove();
      /* "Not in the notebook" is only half of the card's news when the
         notebook does have something for part of the line, sitting directly
         underneath saying so. */
      box.appendChild(el("p", "none", found
        ? "The translator could not be reached."
        : "Not in the notebook, and the translator could not be reached."));
      place(host, rect);
    });
  }

  function place(card, rect) {
    if (!rect) return;
    var pad = 10;
    var w = card.offsetWidth || 320;
    var h = card.offsetHeight || 160;
    var vw = window.innerWidth || 1024;
    var vh = window.innerHeight || 768;
    var left = Math.min(Math.max(pad, rect.left + rect.width / 2 - w / 2), vw - w - pad);
    var top = rect.bottom + 8;
    if (top + h > vh - pad) top = Math.max(pad, rect.top - h - 8);
    card.style.left = Math.round(left) + "px";
    card.style.top = Math.round(top) + "px";
  }

  function blankView() {
    var w = el("div", "blank");
    if (view === "book") {
      w.appendChild(el("p", "lead", "Pick a book"));
      w.appendChild(el("p", "sub",
        "Every book is split into chapters. Open one and select any word or "
        + "phrase in it, the same as in a passage."));
      return w;
    }
    if (view === "quiz") {
      w.appendChild(el("p", "lead", "Pick a set of questions"));
      w.appendChild(el("p", "sub",
        "Each set belongs to one passage, and opens beside it. Passages with "
        + "no questions on them are in the Passages tab."));
      return w;
    }
    if (view === "read") {
      w.appendChild(el("p", "lead", "Pick a passage"));
      w.appendChild(el("p", "sub", "Type in the search box to filter by title or by what is inside."));
      return w;
    }
    w.appendChild(el("p", "lead", "Look a word up, or flip through by letter"));
    w.appendChild(el("p", "sub",
      "Type English or Vietnamese — the search covers the word, its phonetics, "
      + "the English definition and the Vietnamese meaning. Vietnamese without "
      + "tone marks works too: “thoai vi” finds abdicate."));

    var stats = el("div", "stats");
    [[entries.length, "entries"],
     [senseCount(entries), "senses"],
     [counts.phrasal || 0, "phrasal verbs"],
     [counts.idiom || 0, "idioms"]].forEach(function (p) {
      if (!p[0]) return;
      var s = el("div", "stat");
      s.appendChild(el("b", null, fmt(p[0])));
      s.appendChild(el("span", null, p[1]));
      stats.appendChild(s);
    });
    w.appendChild(stats);

    var keys = el("div", "keys");
    keys.appendChild(el("h3", null, "Keyboard"));
    var dl = el("dl");
    [[["/"], "jump to the search box"],
     [["↑", "↓"], "move through the list"],
     [["←", "→"], "previous / next entry"],
     [["Esc"], "clear the search box"]].forEach(function (p) {
      var dt = el("dt");
      p[0].forEach(function (k) { dt.appendChild(el("span", null, k)); });
      dl.appendChild(dt);
      dl.appendChild(el("dd", null, p[1]));
    });
    keys.appendChild(dl);
    w.appendChild(keys);

    var foot = el("div", "foot");
    var rnd = el("button", "btn", "Random entry");
    rnd.type = "button";
    rnd.addEventListener("click", function () {
      if (!hits.length) return;
      select(hits[Math.floor(Math.random() * hits.length)].id);
      paint(true);
      showDetail();
    });
    foot.appendChild(rnd);
    if (!unlocked()) {
      var unlock = el("button", "btn", "Unlock adding words");
      unlock.type = "button";
      unlock.addEventListener("click", function () { openSettings(true); });
      foot.appendChild(unlock);
    }
    w.appendChild(foot);

    if (MODE === "static" && unlocked() && !canWriteSheet()) {
      w.appendChild(el("p", "local-note",
        "Words you add here are kept in this browser only, and are not sent "
        + "anywhere. Use Back up .json to keep them for good, or set a sync link "
        + "in Settings to write them straight into the Google Sheet."));
    }
    return w;
  }

  /* ---- add / remove a word ------------------------------------------------ */
  function newSenseRow(n) {
    var box = el("div", "sense-edit");
    var row = el("div", "row");
    /* The number is the handle: a word's senses come back in the dictionary's
       order of importance, which is not the order they matter to the person
       learning it. */
    var grip = el("button", "sense-grip");
    grip.type = "button";
    grip.title = "Drag to reorder, or use the arrow keys";
    grip.setAttribute("aria-label", "Move this sense");
    grip.appendChild(el("span", "grip-dots", "⠿"));
    grip.appendChild(el("span", "lab", "Sense " + n));
    dragSense(box, grip);
    row.appendChild(grip);
    /* In the empty middle of the head, where nothing else is: the sense does
       not grow a line for it. */
    var eg = el("button", "btn btn-quiet sense-eg", "+ example");
    eg.type = "button";
    eg.hidden = true;
    eg.title = "Put the dictionary's examples under this definition";
    eg.addEventListener("click", function () { addExamples(box); });
    row.appendChild(eg);

    var drop = el("button", "btn btn-quiet drop", "Remove");
    drop.type = "button";
    drop.addEventListener("click", function () { box.remove(); renumberSenses(); });
    row.appendChild(drop);
    box.appendChild(row);

    var f1 = el("label", "field");
    f1.appendChild(el("span", null, "English definition"));
    var ta = el("textarea");
    ta.name = "def";
    ta.placeholder = "to become less strong";
    f1.appendChild(ta);
    box.appendChild(f1);

    var f2 = el("label", "field");
    f2.appendChild(el("span", null, "Vietnamese meaning"));
    var inp = el("input");
    inp.name = "vi";
    inp.placeholder = "yếu đi / giảm đi";
    f2.appendChild(inp);
    box.appendChild(f2);

    /* A sense belongs where it belongs: this puts one in the gap under this
       box rather than at the end of eighteen of them. It sits in the gap
       itself, so the list is still nothing but senses. */
    var add = el("button", "sense-add", "+");
    add.type = "button";
    add.title = "Add a sense here";
    add.setAttribute("aria-label", "Add a sense after this one");
    add.addEventListener("click", function () { addSenseAfter(box); });
    box.appendChild(add);
    return box;
  }

  function addSenseAfter(box) {
    var list = document.getElementById("sense-list");
    var fresh = newSenseRow(0);
    list.insertBefore(fresh, box.nextSibling);
    renumberSenses();
    fresh.querySelector("[name=def]").focus();
    return fresh;
  }
  /* The examples the draft brought for whichever sense is in this box. The
     senses can be reordered, added to and taken out, so they are matched on
     the definition they carry rather than on where they sit. */
  function egFor(def) {
    var res = current && current.fill && current.fill.res;
    var senses = res && res.entry && res.entry.senses;
    if (!senses || !def) return [];
    var want = norm(def);
    for (var i = 0; i < senses.length; i++) {
      if (norm(senses[i].def || "") === want) return senses[i].eg || [];
    }
    return [];
  }

  /* The head of the definition is the definition; the lines under it are the
     examples already put there. */
  function defHead(text) {
    return String(text || "").split("\n")[0].trim();
  }

  function egMissing(box) {
    var ta = box.querySelector("[name=def]");
    if (!ta) return [];
    var text = ta.value;
    return egFor(defHead(text)).filter(function (x) {
      return text.indexOf(x) < 0;
    });
  }

  function addExamples(box) {
    var ta = box.querySelector("[name=def]");
    var more = egMissing(box);
    if (!ta || !more.length) return;
    more.forEach(function (x) { ta.value += "\n- " + x; });
    renumberSenses();
    ta.focus();
  }

  /* Reordering is moving the box in the list and renumbering: the form is read
     off the DOM when it is saved and when it is put on the rail, so there is
     nothing else to keep in step. */
  function moveSense(box, by) {
    var list = document.getElementById("sense-list");
    var kids = [].slice.call(list.children);
    var at = kids.indexOf(box);
    var to = at + by;
    if (at < 0 || to < 0 || to >= kids.length) return;
    if (by > 0) list.insertBefore(box, kids[to].nextSibling);
    else list.insertBefore(box, kids[to]);
    renumberSenses();
  }

  function dragSense(box, grip) {
    grip.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowUp") { ev.preventDefault(); moveSense(box, -1); grip.focus(); }
      else if (ev.key === "ArrowDown") { ev.preventDefault(); moveSense(box, 1); grip.focus(); }
    });

    grip.addEventListener("mousedown", function (ev) {
      if (ev.button !== 0) return;
      var list = document.getElementById("sense-list");
      ev.preventDefault();
      box.classList.add("lifting");
      /* Where the pointer is against the middle of every other box: past the
         middle of the one above and it goes above it, and the same downwards. */
      var move = function (on) {
        var kids = [].slice.call(list.children);
        var me = kids.indexOf(box);
        for (var i = 0; i < kids.length; i++) {
          if (i === me) continue;
          var r = kids[i].getBoundingClientRect();
          var mid = r.top + r.height / 2;
          if (i < me && on.clientY < mid) { list.insertBefore(box, kids[i]); break; }
          if (i > me && on.clientY > mid) { list.insertBefore(box, kids[i].nextSibling); break; }
        }
        renumberSenses();
      };
      var up = function () {
        box.classList.remove("lifting");
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", up);
      };
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    });
  }

  function renumberSenses() {
    var boxes = document.querySelectorAll("#sense-list .sense-edit");
    for (var i = 0; i < boxes.length; i++) {
      boxes[i].querySelector(".lab").textContent = "Sense " + (i + 1);
      boxes[i].querySelector(".drop").hidden = boxes.length === 1;
      var add = boxes[i].querySelector(".sense-add");
      if (add) add.hidden = i === boxes.length - 1;   // the wide button is there
      var eg = boxes[i].querySelector(".sense-eg");
      if (eg) eg.hidden = !egMissing(boxes[i]).length;
    }
  }

  /* Add word with one already open puts that one on the rail rather than
     throwing it away — the whole point of the rail. */
  function openForm(prefill) {
    if (!mayAdd()) { openSettings(true); return; }
    if (current) hideCurrent();
    var card = newCard(prefill || "");
    current = card;
    paintCard(card);
    drawRail();
    var dlg = document.getElementById("form-dlg");
    placeForm();
    if (!dlg.open) dlg.show();
    dlg.querySelector("[name=word]").focus();
  }

  /* Correcting a word that is already in the notebook. The same form, the same
     rail: an edit is a card like any other, only one that knows what it came
     from — so Save puts the word back where it was instead of adding a second
     copy of it beside it. */
  function openEdit(entry) {
    if (!mayAdd()) { openSettings(true); return; }
    if (current) hideCurrent();
    var card = newCard(entry.word);
    card.editing = {
      id: entry.id, type: entry.type, word: entry.word,
      verb: entry.verb || "", particle: entry.particle || "",
      mine: !!entry.mine, inSheet: !!entry.inSheet
    };
    card.type = entry.type || "word";
    card.pos = entry.pos || "";
    card.ipa = entry.ipa || "";
    card.note = entry.note || "";
    card.senses = (entry.senses || []).map(function (sn) {
      return { def: sn.def || "", eg: (sn.eg || []).slice(), vi: sn.vi || "" };
    });
    current = card;
    paintCard(card);
    drawRail();
    var dlg = document.getElementById("form-dlg");
    placeForm();
    if (!dlg.open) dlg.show();
    dlg.querySelector("[name=word]").focus();
  }

  /* The form's one line of feedback: amber while it is working, green when
     something came back, red when nothing did. */
  function formMsg(text, tone) {
    var msg = document.getElementById("form-msg");
    msg.className = "dlg-msg" + (tone ? " " + tone : "");
    msg.textContent = text;
  }

  /* ---- forms that are still being filled in ------------------------------

     A lookup takes as long as Cambridge and the model take, and a form that
     will not answer until then is a form you cannot use. So a form is a card:
     Hide puts it on the rail down the right-hand side, still being looked up,
     and Add word opens another beside it. Press a card on the rail to have it
     back, with whatever came for it while it was away.

     The form itself is one dialog, shown without a backdrop so that the rail
     and the Add word button stay live behind it. One card is on screen at a
     time; the rest keep their fields, their word and their lookup in here. */
  var cards = [];
  var current = null;
  var cardSeq = 0;
  var FILLS_AT_ONCE = 2;

  function newCard(word) {
    var card = {
      id: "c" + (++cardSeq),
      saving: null,          // "sheet" or "device" while Save word is running
      editing: null,         // the entry being corrected, when it is not a new one
      word: word || "",
      pos: "", ipa: "", type: "word", note: "",
      senses: [],
      /* The Vietnamese is the column the notebook is kept for, so it is asked
         for by default; the examples are not. */
      want: { eg: false, vi: true },
      fill: null,            // {state, res, err, stop} once Auto Fill is pressed
      shown: true,           // whether what came back is already in the boxes
      msg: "", msgTone: ""
    };
    cards.push(card);
    return card;
  }

  function cardState(card) {
    if (card.saving) return card.saving === "sheet" ? "writing" : "saving";
    return card.fill ? card.fill.state : "draft";
  }

  function cardName(card) {
    return card.word || "a new word";
  }

  /* Four cards saying "rough" would be four of the same thing otherwise. */
  function cardLabel(card) {
    return cardName(card) + (card.pos ? " · " + card.pos : "");
  }

  /* ---- the rail ---------------------------------------------------------- */
  function buildRail() {
    var rail = el("div", "card-rail");
    rail.id = "card-rail";
    rail.hidden = true;
    var head = el("div", "card-rail-head", "Waiting");
    head.id = "card-rail-head";
    rail.appendChild(head);
    var list = el("div", "card-list");
    list.id = "card-list";
    rail.appendChild(list);
    return rail;
  }

  function stateWord(state) {
    return state === "writing" ? "writing to the sheet…"
      : state === "saving" ? "saving…"
      : state === "filling" ? "looking up…"
      : state === "waiting" ? "in line"
      : state === "failed" ? "no luck"
      : state === "ready" ? "ready" : "draft";
  }

  function drawRail() {
    var rail = document.getElementById("card-rail");
    if (!rail) return;
    var parked = cards.filter(function (c) { return c !== current; });
    rail.hidden = !parked.length;
    var list = document.getElementById("card-list");
    list.textContent = "";
    parked.forEach(function (card) {
      var state = cardState(card);
      /* Still going is amber, come back is green, and a card that wants
         reading carries a mark: a rail of quiet grey lines is easy to work
         beside and easy to forget. */
      var row = el("div", "card-row"
        + (state === "ready" ? " is-ready" : state === "failed" ? " is-failed" : ""));
      row.dataset.word = card.word;
      var open = el("button", "card-open");
      open.type = "button";
      open.appendChild(el("span", "card-word", cardLabel(card)));
      open.appendChild(el("span", "card-state s-" + state, stateWord(state)));
      open.addEventListener("click", function () { showCard(card); });
      row.appendChild(open);
      if (state === "ready" || state === "failed") {
        var mark = el("span", "card-bell", "!");
        mark.setAttribute("aria-hidden", "true");
        mark.title = state === "ready" ? "Ready to look over" : "Nothing came back";
        row.appendChild(mark);
      }
      var x = el("button", "card-x", "×");
      x.type = "button";
      x.title = "Throw " + cardName(card) + " away";
      x.setAttribute("aria-label", "Throw " + cardName(card) + " away");
      x.addEventListener("click", function () { dropCard(card); });
      row.appendChild(x);
      list.appendChild(row);
    });
  }

  /* ---- the form as a window ----------------------------------------------

     Dragged by its head, the way a window is, because a form that stays put
     over the one paragraph you wanted to read is no better than a modal. Where
     it is put is kept for the rest of the session: the next card off the rail
     opens where you left the last one. Two taps on the head puts it back in
     the middle. */
  var formPos = null;
  var formSize = null;
  var MIN_W = 380;
  var MIN_H = 260;

  /* Dragging fires a mousemove for every pixel and the form is a fixed box
     with a wide shadow: writing its style on each one asks the browser to lay
     it out again dozens of times a frame, which is exactly what it looked
     like. One write per frame instead. */
  var formFrame = 0;

  function placeFormSoon() {
    if (formFrame) return;
    var soon = window.requestAnimationFrame
      || function (fn) { return setTimeout(fn, 16); };
    formFrame = soon(function () {
      formFrame = 0;
      placeForm();
    });
  }

  function placeForm() {
    var dlg = document.getElementById("form-dlg");
    if (!dlg) return;
    if (formPos) {
      dlg.style.left = formPos.left + "px";
      dlg.style.top = formPos.top + "px";
      dlg.style.transform = "none";
    } else {
      dlg.style.left = "";
      dlg.style.top = "";
      dlg.style.transform = "";
    }
    /* A form given a height of its own hands it to the middle section: the
       head and the foot keep theirs and the senses take what is left. */
    if (formSize) {
      dlg.style.width = formSize.w + "px";
      dlg.style.height = formSize.h + "px";
      dlg.classList.add("sized");
    } else {
      dlg.style.width = "";
      dlg.style.height = "";
      dlg.classList.remove("sized");
    }
  }

  /* Enough of it stays on screen to be caught again by whichever edge it was
     pushed towards. */
  function clampForm(box) {
    if (formSize) {
      formSize.w = Math.max(MIN_W, Math.min(formSize.w, window.innerWidth));
      formSize.h = Math.max(MIN_H, Math.min(formSize.h, window.innerHeight));
    }
    if (!formPos) return;
    var w = (formSize && formSize.w) || (box && box.width) || 0;
    formPos.left = Math.max(90 - w, Math.min(formPos.left, window.innerWidth - 90));
    formPos.top = Math.max(0, Math.min(formPos.top, window.innerHeight - 40));
  }

  function onHeadItself(ev) {
    return !(ev.target && ev.target.closest
      && ev.target.closest("button, input, select, textarea, a"));
  }

  function dragForm(head) {
    head.addEventListener("mousedown", function (ev) {
      if (ev.button !== 0 || !onHeadItself(ev)) return;
      var dlg = document.getElementById("form-dlg");
      var box = dlg.getBoundingClientRect();
      var dx = ev.clientX - box.left;
      var dy = ev.clientY - box.top;
      ev.preventDefault();
      head.classList.add("dragging");
      dlg.classList.add("moving");
      var move = function (on) {
        formPos = { left: on.clientX - dx, top: on.clientY - dy };
        clampForm(box);
        placeFormSoon();
      };
      var up = function () {
        head.classList.remove("dragging");
        dlg.classList.remove("moving");
        placeForm();
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", up);
      };
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
    });

    head.addEventListener("dblclick", function (ev) {
      if (!onHeadItself(ev)) return;
      formPos = null;
      formSize = null;
      placeForm();
    });
  }

  /* ---- and pulled about by its edges -------------------------------------

     Eight strips laid over the border: the four sides and, since they cost
     nothing once the sides are there, the four corners. A side moved inwards
     takes the opposite side with it — pulling the left edge right moves the
     form as well as narrows it, which is what an edge is expected to do. */
  var GRIPS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

  function buildGrips(dlg) {
    GRIPS.forEach(function (dir) {
      var grip = el("div", "rs rs-" + dir);
      grip.dataset.dir = dir;
      grip.addEventListener("mousedown", function (ev) {
        if (ev.button === 0) startResize(dir, ev);
      });
      dlg.appendChild(grip);
    });
  }

  function startResize(dir, ev) {
    var dlg = document.getElementById("form-dlg");
    var box = dlg.getBoundingClientRect();
    var x0 = ev.clientX, y0 = ev.clientY;
    var from = { left: box.left, top: box.top, w: box.width, h: box.height };
    ev.preventDefault();
    dlg.classList.add("resizing");
    var move = function (on) {
      var dx = on.clientX - x0, dy = on.clientY - y0;
      var left = from.left, top = from.top, w = from.w, h = from.h;
      if (dir.indexOf("e") > -1) w = from.w + dx;
      if (dir.indexOf("s") > -1) h = from.h + dy;
      if (dir.indexOf("w") > -1) { w = from.w - dx; left = from.left + dx; }
      if (dir.indexOf("n") > -1) { h = from.h - dy; top = from.top + dy; }
      if (w < MIN_W) {
        if (dir.indexOf("w") > -1) left -= MIN_W - w;
        w = MIN_W;
      }
      if (h < MIN_H) {
        if (dir.indexOf("n") > -1) top -= MIN_H - h;
        h = MIN_H;
      }
      formSize = { w: w, h: h };
      formPos = { left: left, top: top };
      placeFormSoon();
    };
    var up = function () {
      dlg.classList.remove("resizing");
      placeForm();
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  }

  /* ---- moving a card on and off the screen -------------------------------- */
  /* What is in the boxes right now, so the card comes back as it was left. */
  function snapCurrent() {
    if (!current) return;
    var dlg = document.getElementById("form-dlg");
    current.word = dlg.querySelector("[name=word]").value.trim();
    current.pos = dlg.querySelector("[name=pos]").value;
    current.ipa = dlg.querySelector("[name=ipa]").value;
    current.type = dlg.querySelector("[name=type]").value;
    current.note = dlg.querySelector("[name=note]").value;
    current.want = {
      eg: document.getElementById("fill-eg").checked,
      vi: document.getElementById("fill-vi").checked
    };
    current.senses = [];
    var boxes = document.querySelectorAll("#sense-list .sense-edit");
    for (var i = 0; i < boxes.length; i++) {
      current.senses.push({
        def: boxes[i].querySelector("[name=def]").value,
        vi: boxes[i].querySelector("[name=vi]").value,
        eg: []
      });
    }
    current.msg = document.getElementById("form-msg").textContent;
  }

  /* Hide shuts the form, always. Whether there is a card behind it to keep is
     a separate question from whether the thing on screen goes away: a form
     that stays put when Hide is pressed is the one thing this must not do. */
  function hideCurrent() {
    /* Keeping the card is worth a try; shutting the window is not optional. A
       fault in the first must not swallow the second, and must not be silent
       either — a button that does nothing at all is the worst kind. */
    try {
      if (current) snapCurrent();
    } catch (err) {
      toast("The form was hidden, but what was typed in it could not be kept: "
        + (err && err.message ? err.message : err));
    }
    current = null;
    var dlg = document.getElementById("form-dlg");
    if (dlg && dlg.open) dlg.close();
    try { drawRail(); } catch (err2) { /* the rail redraws on the next change */ }
  }

  function paintCard(card) {
    var dlg = document.getElementById("form-dlg");
    document.getElementById("fill-eg").checked = !!card.want.eg;
    document.getElementById("fill-vi").checked = !!card.want.vi;
    applyDraft({ type: card.type, word: card.word, verb: "", particle: "",
                 pos: card.pos, ipa: card.ipa, senses: card.senses },
               { eg: true, vi: true });
    dlg.querySelector("[name=word]").value = card.word || "";
    dlg.querySelector("[name=note]").value = card.note || "";
    formMsg(card.msg || "", card.msgTone || "");
    paintSaveButton(card);
  }

  function showCard(card) {
    if (current === card) return;
    if (current) hideCurrent();
    current = card;
    paintCard(card);
    /* Whatever came back while it was on the rail goes into the boxes now. */
    if (!card.shown) landIntoForm(card);
    drawRail();
    var dlg = document.getElementById("form-dlg");
    placeForm();
    if (!dlg.open) dlg.show();
    dlg.querySelector("[name=word]").focus();
  }

  function dropCard(card) {
    if (card.fill && card.fill.state === "filling" && card.fill.stop) {
      try { card.fill.stop.abort(); } catch (err) { /* older browsers */ }
    }
    if (card.fill) card.fill.state = "dropped";
    cards = cards.filter(function (c) { return c !== card; });
    if (current === card) {
      current = null;
      document.getElementById("form-dlg").close();
    }
    drawRail();
    pumpFills();
  }

  /* ---- the lookups themselves --------------------------------------------- */
  /* Two at a time. Each is its own request to the same Apps Script, which
     answers them side by side; more than a couple only queues them at the far
     end, where nothing can be called off. */
  function pumpFills() {
    var going = 0, i;
    for (i = 0; i < cards.length; i++) {
      if (cards[i].fill && cards[i].fill.state === "filling") going++;
    }
    for (i = 0; i < cards.length && going < FILLS_AT_ONCE; i++) {
      if (cards[i].fill && cards[i].fill.state === "waiting") {
        startFill(cards[i]);
        going++;
      }
    }
  }

  function startFill(card) {
    var f = card.fill;
    f.state = "filling";
    drawRail();
    /* A card thrown away while its lookup is in the air tells the browser to
       stop; where it cannot, the answer is ignored when it arrives. */
    if (typeof AbortController === "function") f.stop = new AbortController();
    /* The examples are asked for whether or not the box is ticked: Cambridge
       has already parsed them, they cost nothing to carry, and a sense that
       wants one later can have it without the whole lookup happening again.
       The box decides what lands in the form, not what is fetched. The
       Vietnamese is different — that one is a model request, so it is asked
       for only when it is wanted. */
    callSheet({ action: "draft", word: card.word, eg: true, vi: card.want.vi },
      f.stop && f.stop.signal).then(function (res) {
      if (f.state === "dropped") return;
      f.state = "ready";
      f.res = res;
      card.shown = false;
      landFill(card);
    }, function (err) {
      if (f.state === "dropped") return;
      f.state = "failed";
      f.err = err && err.message ? err.message : String(err);
      card.shown = false;
      landFill(card);
    });
  }

  function landFill(card) {
    if (current === card) {
      landIntoForm(card);
    } else if (card.fill.state === "failed") {
      toast(cardName(card) + ": " + card.fill.err);
    } else {
      toast(cardName(card) + " came back — it is on the rail", true);
    }
    drawRail();
    pumpFills();
  }

  /* The draft into the boxes, and the line under them saying where it came
     from. Done when the card is on screen, and left waiting when it is not. */
  function landIntoForm(card) {
    card.shown = true;
    if (card.fill.state === "failed") {
      card.msg = card.fill.err;
      card.msgTone = "";
      formMsg(card.msg, "");
      return;
    }
    applyDraft(card.fill.res.entry, card.want);
    card.msg = fillSays(card.fill.res);
    card.msgTone = "good";
    formMsg(card.msg, "good");
    snapCurrent();
  }

  function fillSays(res) {
    res = res || {};
    var bits = [res.source === "Cambridge"
      ? "Filled from Cambridge."
      : "Cambridge had no entry — filled from " + (res.source || "the dictionary") + "."];
    if (res.glossed) {
      bits.push("The Vietnamese for " + plural(res.glossed, "sense", "senses")
        + " was written by " + (res.by || "the model") + ".");
    }
    if (res.translated) {
      bits.push(plural(res.translated, "sense", "senses")
        + " came back machine-translated — look at those twice.");
    }
    if (res.dropped) {
      bits.push("Cambridge lists " + plural(res.dropped, "sense", "senses")
        + " more than fitted here.");
    }
    if (res.warning) bits.push(res.warning);
    bits.push("Then press Save word.");
    return bits.join(" ");
  }


  /* Cambridge fills the form in and stops there: nothing is written until you
     read it over and press Save word yourself. */
  function fillFromCambridge() {
    var dlg = document.getElementById("form-dlg");
    var word = dlg.querySelector("[name=word]").value.trim();
    if (!word) { formMsg("Type the word first.", ""); return; }
    if (!canWriteSheet()) {
      formMsg("This goes through the sheet's Web App link — set it in Settings first.", "");
      return;
    }
    var want = {
      eg: document.getElementById("fill-eg").checked,
      vi: document.getElementById("fill-vi").checked
    };
    if (!current) return;                       // no card, nothing to fill in
    current.word = word;
    current.want = want;
    current.fill = { state: "waiting", res: null, err: "", stop: null };
    current.shown = true;
    current.msg = "Looking " + word + " up…";
    current.msgTone = "warn";
    formMsg(current.msg, "warn");
    /* Sent, and out of the way: the form is on the rail with the lookup still
       going, and the word that comes back is there when it is wanted. Nothing
       to watch, and nothing to shut by hand. */
    hideCurrent();
    pumpFills();
  }

  /* One sense per box, the examples under their own definition the way the
     sheet writes them. */
  function applyDraft(e, want) {
    if (!e) return;
    /* Left to itself a draft carries everything it found; the boxes beside the
       button decide how much of it lands in the form. */
    var wantEg = want ? !!want.eg : true;
    var wantVi = want ? !!want.vi : true;
    var dlg = document.getElementById("form-dlg");
    dlg.querySelector("[name=word]").value = e.type === "phrasal"
      ? (e.verb + " " + e.particle).trim() : (e.word || "");
    dlg.querySelector("[name=pos]").value = e.pos || "";
    dlg.querySelector("[name=ipa]").value = e.ipa || "";
    dlg.querySelector("[name=type]").value = e.type || "word";
    var list = document.getElementById("sense-list");
    list.textContent = "";
    (e.senses || []).forEach(function (s, i) {
      var box = newSenseRow(i + 1);
      box.querySelector("[name=def]").value = senseText(s, { eg: wantEg });
      box.querySelector("[name=vi]").value = wantVi ? (s.vi || "") : "";
      list.appendChild(box);
    });
    if (!list.children.length) list.appendChild(newSenseRow(1));
    renumberSenses();
  }

  /* A definition with its examples under it, the way the sheet writes them. */
  function senseText(s, want) {
    var def = s.def || "";
    if (want && want.eg) {
      (s.eg || []).forEach(function (x) { def += "\n- " + x; });
    }
    return def;
  }

  function collectForm() {
    var dlg = document.getElementById("form-dlg");
    var word = dlg.querySelector("[name=word]").value.trim();
    if (!word) return { err: "Enter the word first." };
    var senses = [];
    var boxes = document.querySelectorAll("#sense-list .sense-edit");
    for (var i = 0; i < boxes.length; i++) {
      var def = boxes[i].querySelector("[name=def]").value.trim();
      var vi = boxes[i].querySelector("[name=vi]").value.trim();
      if (def || vi) senses.push({ def: def, vi: vi, eg: [] });
    }
    if (!senses.length) return { err: "Add at least one sense — a definition or a Vietnamese meaning." };
    var type = dlg.querySelector("[name=type]").value;
    var bits = word.split(/\s+/);
    return {
      entry: {
        id: "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        type: type,
        word: word,
        verb: type === "phrasal" && bits.length > 1 ? bits[0] : "",
        particle: type === "phrasal" && bits.length > 1 ? bits.slice(1).join(" ") : "",
        pos: dlg.querySelector("[name=pos]").value.trim(),
        ipa: dlg.querySelector("[name=ipa]").value.trim(),
        note: dlg.querySelector("[name=note]").value.trim(),
        senses: senses,
        mine: true,
        at: new Date().toISOString().slice(0, 10)
      }
    };
  }

  /* The Save button says what the card is doing, so a card put on the rail
     mid-write and brought back again does not look idle. */
  function paintSaveButton(card) {
    var btn = document.getElementById("form-save");
    if (!btn) return;
    var doing = card && card.saving;
    var fixing = !!(card && card.editing);
    btn.disabled = !!doing;
    btn.textContent = doing === "sheet" ? "Writing to the sheet…"
      : doing ? "Saving…" : fixing ? "Save changes" : "Save word";
    var head = document.querySelector("#form-dlg .dlg-head h2");
    if (head) head.textContent = fixing ? "Edit a word" : "Add a word";
  }

  /* Writing a word to the sheet is a second or two of somebody else's server,
     and there is no reason to watch that either: Hide puts the card on the
     rail mid-write, the rail says what it is doing, and the toast at the
     bottom says when it is done. */
  function saveForm() {
    var got = collectForm();
    if (got.err) { formMsg(got.err, ""); return; }
    var card = current;
    if (card && card.editing) { saveEdit(card, got.entry); return; }

    /* Checked here rather than after the write, because the write is the
       thing being prevented: a second copy in the sheet is a row somebody has
       to read both halves of before they can delete either. Another sense of
       a word already held belongs on the entry that holds it, so the message
       says where to put it. */
    var twin = twinOf(got.entry.word, got.entry.type);
    if (twin) {
      formMsg("“" + twin.word + "” is already in the notebook. Open it and add "
        + "the sense there rather than the word again.", "warn");
      return;
    }

    var box = document.getElementById("to-sheet");
    var wantSheet = canWriteSheet() && box && box.checked;
    if (card) {
      snapCurrent();
      card.saving = wantSheet ? "sheet" : "device";
      card.msg = wantSheet ? "Writing to the sheet…" : "Saving…";
      card.msgTone = "warn";
    }
    paintSaveButton(card);
    /* Out of the way at once: the sheet is somebody else's server and there is
       nothing to do while it answers. The rail says what is happening and the
       line at the bottom says when it is done. */
    hideCurrent();

    var sheetErr = null, sheetHad = false;
    var toSheet = wantSheet
      ? callSheet({ action: "add", entry: got.entry }).then(function () {
        got.entry.inSheet = true;
      }, function (err) {
        /* Another device put it there since this one last published, so the
           check upstairs had nothing to go on. The word is in the sheet, which
           is all that was being asked for; nothing failed, and nothing is left
           queued to be tried again. */
        if (err && err.duplicate) { got.entry.inSheet = true; sheetHad = true; return; }
        sheetErr = err && err.message ? err.message : String(err);
      })
      : Promise.resolve();

    toSheet.then(function () {
      var next = ADDED.concat([got.entry]);
      return persist(next).then(function (res) {
        /* The card is done with, wherever it was when it finished. */
        if (card) {
          card.saving = null;
          cards = cards.filter(function (c) { return c !== card; });
        }
        /* Reopened while it was being written, it closes now that it is not. */
        if (current === card && card) {
          current = null;
          var dlg = document.getElementById("form-dlg");
          if (dlg.open) dlg.close();
        }
        paintSaveButton(null);
        drawRail();
        if (res.ok && res.reload) { toast("Saved “" + got.entry.word + "”", true); return; }
        ADDED = next;
        rebuild();
        /* Only the dictionary redraws. Redrawing the list redraws the detail
           with it, and the detail may be a passage somebody is halfway down: a
           word saved out of it is no reason to render it again and put them
           back at the top of it. The other views pick the new word up when
           they are next looked at, which is when it matters to them. */
        if (view === "vocab") {
          refresh();
          select(got.entry.id);
          showDetail();
        } else {
          refreshChrome();
        }
        if (!res.ok) { banner(res.msg, "Sync", syncPending); return; }
        if (sheetHad) {
          toast("“" + got.entry.word + "” was already in the sheet", true);
          return;
        }
        if (got.entry.inSheet) {
          toast("Wrote “" + got.entry.word + "” into the sheet", true);
          return;
        }
        if (sheetErr) {
          banner("Saved in this browser, but not written to the sheet: " + sheetErr,
            "Try again", pushToSheet);
          return;
        }
        toast("Saved “" + got.entry.word + "” in this browser", true);
      });
    });
  }

  /* Saving a correction rather than a new word. The entry keeps the identity
     it had, and the sheet is told which one to rewrite instead of being handed
     another copy to put beside it.

     A word that came from the sheet is only ever corrected in the sheet: the
     site is rebuilt out of it, so anything mended here alone would be undone
     by the next publish. What the page shows changes at once all the same —
     waiting for a publish to see your own correction is no way to work. */
  function saveEdit(card, made) {
    var was = card.editing;
    var had = byId[was.id];
    var next = {
      id: was.id, type: made.type, word: made.word,
      verb: made.verb, particle: made.particle,
      pos: made.pos, ipa: made.ipa, note: made.note, senses: made.senses,
      mine: was.mine, at: (had && had.at) || made.at, inSheet: was.inSheet
    };
    /* Renaming one word into another that is already there makes the same
       pair of copies as adding it twice. */
    var twin = twinOf(next.word, next.type, was.id);
    if (twin) {
      formMsg("“" + twin.word + "” is already in the notebook.", "warn");
      return;
    }
    var inSheet = was.mine ? was.inSheet : true;
    if (inSheet && !canWriteSheet()) {
      formMsg("This word lives in the sheet, and correcting it there needs the "
        + "sheet's Web App link — set it in Settings first.", "");
      return;
    }

    snapCurrent();
    card.saving = inSheet ? "sheet" : "device";
    card.msg = inSheet ? "Correcting it in the sheet…" : "Saving…";
    card.msgTone = "warn";
    paintSaveButton(card);
    drawRail();
    hideCurrent();

    var job = inSheet
      ? callSheet({ action: "edit", was: was, entry: next })
      : Promise.resolve({ ok: true });

    job.then(function () {
      if (!was.mine) return { ok: true };
      return persist(ADDED.map(function (x) { return x.id === was.id ? next : x; }));
    }).then(function (res) {
      card.saving = null;
      cards = cards.filter(function (c) { return c !== card; });
      paintSaveButton(null);
      drawRail();
      if (res && res.ok && res.reload) { toast("Saved “" + next.word + "”", true); return; }
      if (was.mine) {
        ADDED = ADDED.map(function (x) { return x.id === was.id ? next : x; });
      } else {
        BASE.entries = BASE.entries.map(function (x) { return x.id === was.id ? next : x; });
      }
      rebuild();
      if (view === "vocab") {
        refresh();
        select(next.id);
        showDetail();
      } else {
        refreshChrome();
      }
      if (res && !res.ok) { banner(res.msg, "Sync", syncPending); return; }
      toast(inSheet ? "Corrected “" + next.word + "” in the sheet"
        : "Corrected “" + next.word + "” in this browser", true);
    }, function (err) {
      // the card comes back with what was typed in it, and why it did not save
      card.saving = null;
      card.msg = "Could not save the correction: "
        + (err && err.message ? err.message : String(err));
      card.msgTone = "";
      showCard(card);
      drawRail();
    });
  }

  /* Push words that have been added but not written into the sheet yet. */
  function unsynced() {
    return ADDED.filter(function (e) { return !e.inSheet; });
  }

  function pushToSheet() {
    if (!canWriteSheet()) { openSettings(); return; }
    var todo = unsynced();
    if (!todo.length) { toast("Nothing is waiting to be written."); return; }
    banner("Writing " + plural(todo.length, "word", "words") + " into the sheet…", null, null);
    var okN = 0, hadN = 0, lastErr = null;
    var chain = Promise.resolve();
    todo.forEach(function (e) {
      chain = chain.then(function () {
        return callSheet({ action: "add", entry: e }).then(function () {
          e.inSheet = true;
          okN++;
        }, function (err) {
          /* Already in the sheet is not a write that failed. Counted as one it
             would stay in the queue, and every press of Sync would ask the
             sheet again for a word it already has. */
          if (err && err.duplicate) { e.inSheet = true; hadN++; return; }
          lastErr = err && err.message ? err.message : String(err);
        });
      });
    });
    chain.then(function () {
      writeBackup(ADDED);
      rebuild();
      refresh();
      if ((okN || hadN) && !lastErr) {
        document.getElementById("banner").hidden = true;
        var said = okN ? "Wrote " + plural(okN, "word", "words") + " into the sheet"
          : "Nothing to write";
        if (hadN) said += okN ? ", and " + hadN + " were already there"
          : " — " + plural(hadN, "word", "words") + " already in the sheet";
        toast(said);
      } else if (okN || hadN) {
        banner("Wrote " + (okN + hadN) + ", then hit an error: " + lastErr,
          "Try again", pushToSheet);
      } else {
        banner("Could not write to the sheet: " + lastErr, "Try again", pushToSheet);
      }
    });
  }

  /* Pull the sheet in. The script republishes data.json and the page reloads
     it; if the repo is not set up, the entries come back inline instead and
     only last for this visit. */
  /* GitHub Pages takes thirty to sixty seconds to serve a commit, and the
     fetch straight after a sync is very often the copy that was already there.
     It answers 200, so nothing looked wrong — the dictionary simply did not
     change, and pressing Sync a second time a minute later "fixed" it.

     So the new copy is waited for by name: the sheet says how many entries it
     wrote, and data.json is asked for until it has that many. */
  /* Pages is sometimes ten seconds and sometimes a minute, so the first look
     back is quick and the rest settle down. */
  var SYNC_WAITS = [1500, 3000, 4000];
  var SYNC_TRIES = 16;                 // a little over a minute in all

  function sleep(ms) {
    return new Promise(function (done) { setTimeout(done, ms); });
  }

  function freshData(want, stamp, tries) {
    return fetch("data.json?ts=" + Date.now(), { cache: "reload" })
      .then(function (r) {
        if (!r.ok) throw new Error("data.json " + r.status);
        return r.json();
      })
      .then(function (fresh) {
        /* The stamp the sheet says it wrote is the only sure sign the file is
           the new one: a passage rewritten or a word put right leaves the
           count exactly where it was. Without a stamp — an older script — the
           count is all there is. */
        if (stamp) {
          if (fresh && fresh.at === stamp) return fresh;
        } else {
          var n = fresh && fresh.entries ? fresh.entries.length : 0;
          if (!want || n === want) return fresh;
        }
        if (tries >= SYNC_TRIES) throw new Error("still the old copy");
        banner("Sheet read, " + plural(want, "entry", "entries")
          + " published. Waiting for GitHub to serve the new copy…", null, null);
        return sleep(SYNC_WAITS[Math.min(tries, SYNC_WAITS.length - 1)])
          .then(function () { return freshData(want, stamp, tries + 1); });
      });
  }

  function syncFromSheet() {
    if (!canWriteSheet()) { openSettings(true); return; }
    var b = document.getElementById("sync-sheet");
    b.disabled = true;
    b.classList.add("turning");        // the arrows go round while it reads
    banner("Reading the sheet…", null, null);
    /* The answers ride with the same press, alongside the words. Their line
       is added to whatever the sync says at the end. */
    var ansNote = "", ansSaid = false;
    var answersDone = Promise.all([syncAnswers(), syncSheetShelf()]).then(function (said) {
      ansNote = said.filter(Boolean).join(" · ");
    });
    function withAnswers(text) {
      ansSaid = true;
      return ansNote ? text + " · " + ansNote : text;
    }
    callSheet({ action: "sync" }).then(function (res) {
      if (res.published) {
        banner("Sheet read, " + plural(res.entries, "entry", "entries")
          + " published. Loading the new copy…", null, null);
        return freshData(res.entries, res.at, 0)
          .then(function (fresh) {
            applySync(fresh, res.entries);
            document.getElementById("banner").hidden = true;
            return answersDone.then(function () {
              toast(withAnswers("Synced " + plural(res.entries, "entry", "entries")
                + " from the sheet"));
            });
          }, function () {
            banner("The sheet was published, but the site is still serving the old "
              + "copy after a minute of asking. Press Sync again in a moment.",
              "Sync", syncFromSheet);
          });
      }
      if (res.data && res.data.entries) {
        applySync(res.data, res.entries);
        banner("Showing " + plural(res.entries, "entry", "entries")
          + " read straight from the sheet, for this visit only. " + (res.error || ""),
          null, null);
        return;
      }
      banner("Could not read the sheet: " + (res.error || "unknown reason"),
        "Try again", syncFromSheet);
    }, function (err) {
      banner("Could not reach the sheet: " + (err && err.message ? err.message : err),
        "Try again", syncFromSheet);
    }).then(function () {
      b.disabled = false;
      b.classList.remove("turning");
      /* The words did not get as far as a toast of their own, but the answers
         may have moved all the same, and that is worth a line. */
      return answersDone.then(function () {
        if (ansNote && !ansSaid) toast(ansNote.charAt(0).toUpperCase() + ansNote.slice(1));
      });
    });
  }

  /* Words of mine that already reached the sheet now arrive as ordinary
     entries, so drop them from the local list to avoid showing both. */
  function applySync(fresh, count) {
    /* The passages come down with the words. They used to be held back — a
       payload with none of them would have taken every passage off the page,
       which was the risk when the sheet had no tab for them — but the script
       carries the published ones through now, so a file with passages in it is
       the truth about passages, and a file with none is still not worth
       believing. Without this, a passage put right in the sheet was never put
       right here: Sync updated the words around it and nothing else. */
    if (fresh.readings && fresh.readings.length) {
      READINGS = fresh.readings;
      READINGS.forEach(function (r, i) { indexPassage(r, "r" + i); });
      applyMyQuizzes();
      BASE = { entries: fresh.entries, readings: READINGS };
      selectedRead = null;
      quizOpen = null;
    } else {
      BASE = { entries: fresh.entries, readings: BASE.readings || [] };
    }
    var before = ADDED.length;
    ADDED = ADDED.filter(function (e) { return !e.inSheet; });
    if (ADDED.length !== before) writeBackup(ADDED);
    selectedId = null;
    rebuild();
    refresh();
  }

  function removeEntry(e) {
    if (!window.confirm("Remove “" + e.word + "” from the notebook?")) return;
    var next = ADDED.filter(function (x) { return x.id !== e.id; });
    persist(next).then(function (res) {
      if (res.ok && res.reload) { toast("Removed"); return; }
      ADDED = next;
      selectedId = null;
      rebuild();
      refresh();
      if (res.ok) { toast("Removed"); return; }
      banner(res.msg, "Sync", syncPending);
    });
  }

  function syncPending() {
    banner("Syncing…", null, null);
    persist(ADDED).then(function (res) {
      if (!res.ok) banner(res.msg, "Try again", syncPending);
    });
  }

  /* ---- export -------------------------------------------------------------- */
  function exportJson() {
    var payload = JSON.stringify({
      exportedAt: new Date().toISOString(),
      entries: entries.map(function (e) {
        return { word: e.word, pos: e.pos, ipa: e.ipa, type: e.type, note: e.note, senses: e.senses, mine: !!e.mine };
      })
    }, null, 1);
    if (MODE === "static") {
      var url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
      var a = document.createElement("a");
      a.href = url;
      a.download = "engrowdict.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast("Backup file created");
      return;
    }
    if (!window.claude || !window.claude.use) { toast("Downloads are not available in this copy."); return; }
    window.claude.use("downloads").then(function (dl) {
      if (!dl) { toast("Downloads are not available in this copy."); return; }
      return dl.save({ filename: "engrowdict.json", data: payload }).then(function () {
        toast("Backup file created");
      }, function () { toast("The file could not be saved."); });
    });
  }

  /* ---- notices -------------------------------------------------------------- */
  var toastTimer = null;
  /* A page kept open all day on a phone has no console to look at, and a
     script that falls over quietly looks exactly like a button that does
     nothing. The first few faults are said out loud; after that they would be
     noise. */
  var faultsSaid = 0;
  function sayFault(what) {
    if (faultsSaid >= 3) return;
    faultsSaid++;
    toast("Something went wrong: " + what);
  }

  function watchFaults() {
    window.addEventListener("error", function (ev) {
      if (ev && ev.error) sayFault(ev.message || String(ev.error));
    });
    window.addEventListener("unhandledrejection", function (ev) {
      var why = ev && ev.reason;
      sayFault((why && why.message) || String(why || "a promise was dropped"));
    });
  }

  function toast(text, good) {
    var t = document.getElementById("toast");
    t.textContent = text;
    t.className = "toast" + (good ? " good" : "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }
  function banner(text, actionLabel, fn) {
    var b = document.getElementById("banner");
    b.textContent = "";
    b.appendChild(el("span", null, text));
    if (actionLabel && fn) {
      var btn = el("button", "btn", actionLabel);
      btn.type = "button";
      btn.addEventListener("click", fn);
      b.appendChild(btn);
    }
    var x = el("button", "btn btn-quiet", "Dismiss");
    x.type = "button";
    x.addEventListener("click", function () { b.hidden = true; });
    b.appendChild(x);
    b.hidden = false;
  }

  /* ---- redraw --------------------------------------------------------------- */
  function refresh() {
    search();
    var total = layout();
    spacer.style.height = total + "px";
    scrollBox.scrollTop = 0;
    paint(true);
    drawChips();
    drawCount();
    drawAlpha();
    drawDetail();
    refreshChrome();
  }

  /* ---- putting the passages in order --------------------------------------

     The order they read in is the order the sheet keeps them in, which is the
     order they happened to be pasted in. Reorder turns the list into something
     that can be pushed about — a pair of arrows on every row rather than a
     drag, because the list is virtual and only draws the rows it can see — and
     the second button sends the order to the sheet, where it belongs.

     Until it is sent, the order is this browser's opinion; a Sync would undo
     it. Which is why the sending is a button and not a consequence. */
  var orderMode = false;
  var orderDirty = false;

  function canOrder() {
    return view === "read" && mayAdd() && hits.length > 1;
  }

  function toggleOrder() {
    orderMode = !orderMode;
    if (!orderMode) orderDirty = false;
    drawCount();
    paint(true);
  }

  function indexOfRead(id) {
    for (var i = 0; i < READINGS.length; i++) if (READINGS[i].id === id) return i;
    return -1;
  }

  /* The list is what is on screen; READINGS is what the page holds. Moving one
     means moving the other, and renumbering both. */
  function moveReadTo(id, to) {
    var at = indexOfRead(id);
    if (at < 0 || to < 0 || to >= READINGS.length || to === at) return;
    var one = READINGS[at];
    READINGS.splice(at, 1);
    READINGS.splice(to, 0, one);
    /* Numbered where they now stand, and each keeps the id it had: the id is
       what a selection and a saved place are hung on, and only the order
       changed. The sheet numbers them the same way when the order is sent. */
    READINGS.forEach(function (r, n) { r.index = String(n + 1); });
    BASE.readings = READINGS;
    orderDirty = true;
    relistPassages();
  }

  /* Just the list. Reordering changes neither what is in the passages nor what
     is open on the right, and redrawing those on every pixel of a drag is how
     a drag comes to stutter. */
  function relistPassages() {
    search();
    spacer.style.height = layout() + "px";
    paint(true);
    drawCount();
  }

  function moveRead(id, by) {
    moveReadTo(id, indexOfRead(id) + by);
    /* The row moved with it, so the arrows stay under the thumb. */
    var moved = windowBox.querySelector('.hit[data-order-id="' + id + '"]');
    if (moved) {
      var arrow = moved.querySelector(by > 0 ? ".ord-down" : ".ord-up");
      if (arrow) arrow.focus();
    }
  }

  /* ---- and the same by hand ----------------------------------------------

     Dragged rather than pressed, the way the senses in the word form are. The
     list is virtual, so where the pointer is is worked out from the layout the
     list already keeps — every row is one ROW_H tall — rather than from the
     rows themselves, which are thrown away and drawn again on every move. */
  var draggedRead = false;

  function readUnder(clientY) {
    var box = scrollBox.getBoundingClientRect();
    var y = clientY - box.top + scrollBox.scrollTop;
    var at = Math.floor(y / ROW_H);
    if (at < 0) at = 0;
    if (at > hits.length - 1) at = hits.length - 1;
    return hits[at];
  }

  function liftRead(id, on) {
    var row = windowBox.querySelector('.hit[data-order-id="' + id + '"]');
    if (row) row.classList.toggle("lifting", on !== false);
  }

  function dragRead(id, ev) {
    ev.preventDefault();
    draggedRead = false;
    liftRead(id, true);
    var move = function (at) {
      var over = readUnder(at.clientY);
      if (!over || over.id === id) return;
      draggedRead = true;
      moveReadTo(id, indexOfRead(over.id));
      liftRead(id, true);
    };
    var up = function () {
      liftRead(id, false);
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  }

  function sendOrder() {
    if (!canWriteSheet()) { openSettings(true); return; }
    var btn = document.getElementById("order-save");
    if (btn) btn.disabled = true;
    banner("Writing the order into the sheet…", null, null);
    callSheet({
      action: "orderpassages",
      titles: READINGS.map(function (r) { return r.title; })
    }).then(function (res) {
      orderDirty = false;
      document.getElementById("banner").hidden = true;
      toast(plural(res.passages || READINGS.length, "passage", "passages")
        + " put in that order in the sheet", true);
    }, function (err) {
      banner("Could not write the order: " + (err && err.message ? err.message : err),
        "Try again", sendOrder);
    }).then(function () {
      if (btn) btn.disabled = false;
      drawCount();
    });
  }

  function orderButtons(box) {
    if (!canOrder()) return;
    var strip = el("span", "count-acts");

    var toggle = el("button", "iconbtn ord-toggle");
    toggle.type = "button";
    toggle.id = "order-passages";
    toggle.setAttribute("aria-pressed", String(orderMode));
    toggle.title = orderMode ? "Done reordering" : "Change the order of the passages";
    toggle.setAttribute("aria-label", toggle.title);
    toggle.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
      + ' aria-hidden="true"><polyline points="8 7 12 3 16 7"/><line x1="12" y1="3" x2="12" y2="11"/>'
      + '<polyline points="16 17 12 21 8 17"/><line x1="12" y1="13" x2="12" y2="21"/></svg>';
    toggle.addEventListener("click", toggleOrder);
    strip.appendChild(toggle);

    if (orderMode) {
      var save = el("button", "iconbtn ord-save");
      save.type = "button";
      save.id = "order-save";
      save.disabled = !canWriteSheet();
      save.title = canWriteSheet()
        ? "Write this order into the sheet"
        : "The sheet's Web App link and key are needed for this";
      save.setAttribute("aria-label", "Write this order into the sheet");
      save.classList.toggle("wants", orderDirty);
      save.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
        + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
        + ' aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>'
        + '<polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';
      save.addEventListener("click", sendOrder);
      strip.appendChild(save);
    }
    box.appendChild(strip);
  }

  /* The two arrows a row carries while the order is being changed. */
  function orderArrows(b, e) {
    var pair = el("span", "ord-pair");
    [["ord-up", -1, "Move up", "▲"], ["ord-down", 1, "Move down", "▼"]]
      .forEach(function (one) {
        var arrow = el("button", "ord " + one[0], one[3]);
        arrow.type = "button";
        arrow.title = one[2] + " — " + e.title;
        arrow.setAttribute("aria-label", one[2] + ", " + e.title);
        arrow.addEventListener("click", function (ev) {
          ev.stopPropagation();               // the row itself opens the passage
          moveRead(e.id, one[1]);
        });
        pair.appendChild(arrow);
      });
    b.appendChild(pair);
  }

  function drawCount() {
    var box = document.getElementById("count");
    box.textContent = "";
    var q = query.trim();
    if (view === "quiz") {
      box.appendChild(document.createTextNode(plural(hits.length, "set", "sets")));
      return;
    }
    if (view === "read") {
      box.appendChild(document.createTextNode(plural(hits.length, "passage", "passages")));
      orderButtons(box);
      return;
    }
    if (view === "book") {
      box.appendChild(document.createTextNode(plural(hits.length, "book", "books")));
      return;
    }
    if (soloView()) return;
    box.appendChild(document.createTextNode(plural(hits.length, "entry", "entries")));
    box.appendChild(el("span", "dot", "·"));
    box.appendChild(document.createTextNode(fmt(senseCount(hits)) + " senses"));
    if (q) {
      box.appendChild(el("span", "dot", "·"));
      box.appendChild(document.createTextNode("matching “" + q + "”"));
    }
  }

  function drawChips() {
    var box = document.getElementById("chips");
    box.hidden = view !== "vocab";
    box.textContent = "";
    var defs = [["all", "All"]].concat(CHIP_KINDS.map(function (k) { return [k, KINDS[k].filter]; }));
    defs.forEach(function (d) {
      if (d[0] !== "all" && !counts[d[0]]) return;
      var b = el("button", "chip");
      b.type = "button";
      b.setAttribute("aria-pressed", String(kindFilter === d[0]));
      b.appendChild(document.createTextNode(d[1]));
      b.appendChild(el("span", "n", fmt(counts[d[0]] || 0)));
      b.addEventListener("click", function () { kindFilter = d[0]; refresh(); });
      box.appendChild(b);
    });
  }

  function drawAlpha() {
    var box = document.getElementById("alpha");
    box.hidden = view !== "vocab" || !!query.trim();
    if (box.hidden) return;
    if (box.dataset.done === kindFilter) return;
    box.dataset.done = kindFilter;
    box.textContent = "";
    var have = {};
    for (var i = 0; i < hits.length; i++) have[hits[i]._w.charAt(0)] = true;
    ALPHABET.forEach(function (L) {
      var b = el("button", null, L);
      b.type = "button";
      b.dataset.l = L;
      b.disabled = !have[L];
      b.title = "Jump to " + L.toUpperCase();
      b.addEventListener("click", function () { jumpTo(L); });
      box.appendChild(b);
    });
  }

  /* Everything whose visibility depends on settings or write access. */
  function refreshChrome() {
    var add = document.getElementById("add-word");
    if (add) {
      // the passages are a place words are read, not a place words are kept:
      // what is added there is a passage
      add.hidden = !canWrite || soloView();
      add.textContent = !mayAdd() ? "Unlock to add"
        : view === "quiz" ? "+ Add questions"
        : view === "read" ? "+ Add passage" : "+ Add word";
    }
    var addHere = document.getElementById("add-word-here");
    if (addHere) addHere.hidden = view !== "read" || !mayAdd();
    var open = document.getElementById("open-sheet");
    if (open) {
      open.hidden = !settings.sheetUrl;
      open.href = settings.sheetUrl || "#";
    }
    var push = document.getElementById("push-sheet");
    if (push) {
      var n = canWriteSheet() ? unsynced().length : 0;
      push.hidden = !n;
      push.textContent = "Write " + plural(n, "word", "words") + " to sheet";
    }
    var sync = document.getElementById("sync-sheet");
    if (sync) sync.hidden = !canWriteSheet();
    syncViewButtons();
    var row = document.getElementById("to-sheet-row");
    if (row) row.hidden = !canWriteSheet();
    var prow = document.getElementById("pass-to-sheet-row");
    if (prow) prow.hidden = !canWriteSheet();
  }

  /* ---- page chrome ---------------------------------------------------------- */
  /* ---- the look of the page -------------------------------------------------

     Five palettes and the machine's own choice. Paper is the stylesheet's
     base; the rest are written over it by a data-theme on <html>, which the
     head of the page sets before anything is drawn — so a reader in dark is
     not shown a white page while this file loads.

     Choosing nothing means the machine decides, as it did before there was
     anything to choose. That is settled here rather than in a media query,
     so each palette is written once in the stylesheet and has no second
     copy to drift away from. */
  var THEME_KEY = "engrowdict:theme:v1";
  var THEMES = [
    { id: "paper",    name: "Paper",    dark: false,
      page: "#eef0ec", edge: "#dfe4de", dot: "#0d6b4f" },
    { id: "sepia",    name: "Sepia",    dark: false,
      page: "#e7ddc8", edge: "#d8cbb0", dot: "#3f6b46" },
    { id: "slate",    name: "Slate",    dark: true,
      page: "#151917", edge: "#2f3733", dot: "#57bd93" },
    { id: "nord",     name: "Nord",     dark: true,
      page: "#2e3440", edge: "#4c566a", dot: "#88c0d0" },
    { id: "midnight", name: "Midnight", dark: true,
      page: "#0a0d0c", edge: "#222927", dot: "#4e9d80" }
  ];
  var themeMenu = null;                 // the button and its list, once built
  var themeWatched = false;

  function themeOf(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return null;
  }

  /* "light" and "dark" are what the first version of this switch kept. */
  function themeChosen() {
    try {
      var t = localStorage.getItem(THEME_KEY);
      if (t === "light") t = "paper";
      if (t === "dark") t = "slate";
      return themeOf(t) ? t : "";
    } catch (err) { return ""; }
  }

  function systemTheme() {
    try {
      return window.matchMedia
        && window.matchMedia("(prefers-color-scheme: dark)").matches ? "slate" : "paper";
    } catch (err) { return "paper"; }
  }

  function themeNow() { return themeChosen() || systemTheme(); }

  function applyTheme() {
    var t = themeOf(themeNow()) || THEMES[0];
    document.documentElement.setAttribute("data-theme", t.id);
    /* The browser's own bar reads the meta, not the page. */
    var metas = document.querySelectorAll("meta[name=theme-color]");
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute("content", t.page);
    paintThemeButton();
  }

  function pickTheme(id) {
    try {
      if (id) localStorage.setItem(THEME_KEY, id);
      else localStorage.removeItem(THEME_KEY);
    } catch (err) { /* this visit only */ }
    applyTheme();
  }

  var MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
    + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
    + ' aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  var SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
    + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
    + ' aria-hidden="true"><circle cx="12" cy="12" r="5"/>'
    + '<line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>'
    + '<line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>'
    + '<line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>'
    + '<line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>'
    + '<line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>'
    + '<line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';

  /* The button says which way the page is lit now — a sun on a dark page, a
     moon on a light one — and the list says which palette that is. */
  function paintThemeButton() {
    if (!themeMenu) return;
    var t = themeOf(themeNow()) || THEMES[0], chosen = themeChosen();
    themeMenu.trigger.innerHTML = t.dark ? SUN : MOON;
    themeMenu.trigger.title = "Theme: "
      + (chosen ? t.name : "System, which is " + t.name + " here");
    themeMenu.trigger.setAttribute("aria-label", "Theme");
    themeMenu.rows.forEach(function (r) {
      r.el.setAttribute("aria-checked", r.id === chosen ? "true" : "false");
    });
  }

  function watchSystemTheme() {
    if (themeWatched) return;
    themeWatched = true;
    try {
      var mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
      if (!mq) return;
      var follow = function () { if (!themeChosen()) applyTheme(); };
      if (mq.addEventListener) mq.addEventListener("change", follow);
      else if (mq.addListener) mq.addListener(follow);
    } catch (err) { /* no media queries here: the choice alone decides */ }
  }

  /* A palette in the list shows itself: the page it paints, ringed in its
     own rule, with a dot of its accent. Quicker to read than five words
     for grey. System shows the two it chooses between. */
  function themeSwatch(page, edge, dot) {
    var sw = el("span", "sw");
    sw.style.background = page;
    sw.style.borderColor = edge;
    if (dot) {
      var d = document.createElement("i");
      d.style.background = dot;
      sw.appendChild(d);
    }
    return sw;
  }

  function buildThemeMenu() {
    var m = makeMenu("", "Theme");
    m.trigger.className = "btn btn-icon";
    m.trigger.id = "theme-btn";
    m.menu.id = "theme-menu";
    m.menu.setAttribute("role", "menu");
    m.rows = [];

    function row(id, name, sw) {
      var b = el("button", "menu-item theme-item");
      b.type = "button";
      b.setAttribute("role", "menuitemradio");
      b.setAttribute("data-theme-id", id);
      b.appendChild(sw);
      b.appendChild(document.createTextNode(name));
      b.appendChild(el("span", "tick", "✓"));
      b.addEventListener("click", function () { m.close(); pickTheme(id); });
      m.menu.appendChild(b);
      m.rows.push({ id: id, el: b });
    }

    row("", "System", themeSwatch(
      "linear-gradient(135deg, #eef0ec 50%, #151917 50%)", "#9aa49e", ""));
    m.menu.appendChild(el("div", "menu-sep"));
    THEMES.forEach(function (t) {
      row(t.id, t.name, themeSwatch(t.page, t.edge, t.dot));
    });

    themeMenu = m;
    return m.wrap;
  }

  var qInput;
  var searchBox, topRow, actsBox, listPane, lookupBox;

  function build() {
    var app = document.getElementById("app");
    app.textContent = "";

    var top = el("header", "top");
    topRow = top;
    var brand = el("div", "brand");
    brand.appendChild(el("span", "mark", "EngrowDict"));
    top.appendChild(brand);


    var back = el("button", "btn btn-quiet back", "← List");
    back.type = "button";
    back.addEventListener("click", function () {
      document.body.dataset.view = "list";
      showTop();
    });
    top.appendChild(back);

    searchBox = el("div", "search");
    searchBox.id = "search";
    searchBox.innerHTML = '<svg class="glass" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';
    qInput = el("input");
    qInput.id = "q";
    qInput.type = "search";
    qInput.autocomplete = "off";
    qInput.spellcheck = false;
    qInput.setAttribute("aria-label", "Search");
    qInput.placeholder = "Search a word, a meaning, or Vietnamese…";
    searchBox.appendChild(qInput);
    var hk = el("div", "hintkeys");
    hk.appendChild(el("kbd", null, "/"));
    searchBox.appendChild(hk);
    top.appendChild(searchBox);

    /* The bar carries what gets used constantly; the rest lives under ⋯, so
       five things sit here rather than eight. */
    var acts = el("div", "acts");
    actsBox = acts;

    var pop = el("button", "btn", "Look up");
    pop.type = "button";
    pop.id = "popdict-btn";
    pop.hidden = true;
    pop.title = "A dictionary window you can keep open while reading (d)";
    pop.addEventListener("click", function () {
      if (popOpen()) closePopDict(); else openPopDict("");
    });
    acts.appendChild(pop);

    lookupBox = buildLookupBox();

    /* A passage is where words are met, so the notebook's own button belongs
       there as well: Add passage is what that tab makes, Add word is what the
       whole thing is for. */
    var addWord = el("button", "btn", "+ Add word");
    addWord.type = "button";
    addWord.id = "add-word-here";
    addWord.hidden = true;
    addWord.addEventListener("click", function () { openForm(""); });
    acts.appendChild(addWord);

    var add = el("button", "btn btn-primary", "+ Add word");
    add.type = "button";
    add.id = "add-word";
    add.addEventListener("click", function () {
      if (view === "quiz") openQuizForm();
      else if (view === "read") openPassageForm();
      else openForm(query.trim());
    });
    acts.appendChild(add);

    var more = makeMenu("⋯", "More actions");
    var push = el("button", "menu-item", "Write to sheet");
    push.type = "button";
    push.id = "push-sheet";
    push.hidden = true;
    push.addEventListener("click", function () { more.close(); pushToSheet(); });
    more.menu.appendChild(push);

    var openSheet = document.createElement("a");
    openSheet.className = "menu-item";
    openSheet.id = "open-sheet";
    openSheet.target = "_blank";
    openSheet.rel = "noopener";
    openSheet.textContent = "Open sheet";
    openSheet.hidden = true;
    more.menu.appendChild(openSheet);

    var exp = el("button", "menu-item", "Back up .json");
    exp.type = "button";
    exp.id = "backup-json";
    exp.addEventListener("click", function () { more.close(); exportJson(); });
    more.menu.appendChild(exp);
    acts.appendChild(more.wrap);

    /* Two arrows round a circle: what the button does is a turn of the
       handle, and on a phone the words for it took a third of the bar. The
       name lives on in the tooltip and in what a screen reader says. */
    var sync = el("button", "btn btn-icon");
    sync.type = "button";
    sync.id = "sync-sheet";
    sync.hidden = true;
    sync.title = "Sync from sheet — read the Google Sheet and refresh this page from it";
    sync.setAttribute("aria-label", "Sync from sheet");
    sync.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
      + ' aria-hidden="true"><polyline points="23 4 23 10 17 10"/>'
      + '<polyline points="1 20 1 14 7 14"/>'
      + '<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>'
      + '</svg>';
    sync.addEventListener("click", syncFromSheet);
    acts.appendChild(sync);

    var gear = el("button", "btn btn-quiet", "⚙");
    gear.type = "button";
    gear.id = "settings-btn";
    gear.title = "Settings";
    gear.setAttribute("aria-label", "Settings");
    gear.addEventListener("click", function () { openSettings(); });
    acts.appendChild(gear);

    /* Last in the bar, after the gear: Sync keeps its place beside Settings. */
    acts.appendChild(buildThemeMenu());

    top.appendChild(acts);
    app.appendChild(top);
    applyTheme();                     // now it is on the page, to be painted
    watchSystemTheme();

    var hint = addToHomeHint();
    if (hint) app.appendChild(hint);

    var bn = el("div", "banner");
    bn.id = "banner";
    bn.hidden = true;
    app.appendChild(bn);

    var work = el("div", "work");
    work.appendChild(buildNav());
    var alpha = el("nav", "alpha");
    alpha.id = "alpha";
    alpha.setAttribute("aria-label", "Jump by letter");
    work.appendChild(alpha);

    var list = el("div", "list");
    listPane = list;
    var chips = el("div", "chips");
    chips.id = "chips";
    list.appendChild(chips);
    list.appendChild(buildAdd());
    var count = el("div", "count");
    count.id = "count";
    list.appendChild(count);
    scrollBox = el("div", "scroll");
    spacer = el("div", "spacer");
    windowBox = el("div", "window");
    spacer.appendChild(windowBox);
    scrollBox.appendChild(spacer);
    list.appendChild(scrollBox);
    work.appendChild(list);

    work.appendChild(buildResizer());

    var detail = el("section", "detail");
    var inner = el("div", "detail-inner");
    inner.id = "detail-inner";
    detail.appendChild(inner);
    work.appendChild(detail);
    app.appendChild(work);

    var t = el("div", "toast");
    t.id = "toast";
    t.hidden = true;
    t.setAttribute("role", "status");
    app.appendChild(t);
    app.appendChild(buildRail());
    app.appendChild(buildDialog());
    app.appendChild(passageDialog());
    app.appendChild(quizDialog());
    app.appendChild(buildSettings());
    refreshChrome();
    restoreList();
    watchFaults();

    scrollBox.addEventListener("scroll", function () { paint(false); }, { passive: true });
    watchPlace(detail);
    watchTop(detail);
    detail.addEventListener("scroll", syncAiScroll, { passive: true });
    measureBar();
    watchKeys();
    watchBuild();
    // the bar is a different height once its own fonts arrive
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(measureBar);
    }
    var wasTight = tightWindow();
    window.addEventListener("resize", function () {
      /* The only width the passage pane cares about is the one where three
         columns stop fitting, and it is only worth a redraw when it is
         actually crossed — a redraw a pixel is a passage flickering under
         somebody dragging their window. */
      if (tightWindow() !== wasTight) {
        wasTight = tightWindow();
        if (onPassage() && rightPanes(selectedRead).length > 1) drawDetail();
      }
      paint(true);
      placeSearch();               // the breakpoint decides which home it has
      placeLookup();
      measureBar();
      if (!narrowScreen()) showTop();
      var dlg = document.getElementById("form-dlg");
      if (formPos && dlg) { clampForm(dlg.getBoundingClientRect()); placeForm(); }
    });

    /* On a phone the open word covers the list, so a search typed while one is
       open ranked matches onto a pane nobody could see. The first letter hands
       the screen back to the list, where the matches are; Back is no longer
       needed before looking something else up. Translate has no list behind
       it, so there it changes nothing. */
    qInput.addEventListener("input", function () {
      query = qInput.value;
      if (query.trim() && narrowScreen() && !soloView()
        && document.body.dataset.view === "detail") {
        document.body.dataset.view = "list";
        showTop();
      }
      refresh();
    });
    qInput.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") { qInput.value = ""; query = ""; refresh(); }
      else if (ev.key === "ArrowDown") { ev.preventDefault(); step(1); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); step(-1); }
      else if (ev.key === "Enter" && hits.length) {
        ev.preventDefault();
        if (!byId[selectedId]) select(hits[0].id);
        showDetail();
      }
    });
    document.addEventListener("keydown", function (ev) {
      // a divider being nudged with the arrow keys has already dealt with them;
      // stepping to the next entry as well is not what was asked for
      if (ev.defaultPrevented || isTyping(ev.target)) return;
      if (ev.target && ev.target.getAttribute
        && ev.target.getAttribute("role") === "separator") return;
      if (ev.key === "/") { ev.preventDefault(); qInput.focus(); qInput.select(); }
      else if (ev.key === "d" && (view === "read" || view === "book")) {
        ev.preventDefault();
        if (popOpen()) closePopDict(); else openPopDict("");
      }
      else if (ev.key === "ArrowLeft") step(-1);
      else if (ev.key === "ArrowRight") step(1);
      else if (ev.key === "ArrowDown") { ev.preventDefault(); step(1); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); step(-1); }
    });
  }

  function isTyping(t) {
    return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  }

  function buildDialog() {
    var dlg = document.createElement("dialog");
    dlg.id = "form-dlg";

    var head = el("div", "dlg-head");
    head.id = "form-head";
    head.appendChild(el("h2", null, "Add a word"));
    head.appendChild(el("p", null, "A word can carry several senses."));
    /* The × and Escape do what Hide does. A window shuts by its corner, and a
       form shown without a backdrop is not shut by Escape on its own. */
    var x = el("button", "dlg-x", "×");
    x.type = "button";
    x.id = "form-x";
    x.title = "Hide this form";
    x.setAttribute("aria-label", "Hide this form");
    x.addEventListener("click", hideCurrent);
    head.appendChild(x);
    dragForm(head);
    dlg.appendChild(head);
    dlg.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") { ev.preventDefault(); hideCurrent(); }
    });
    buildGrips(dlg);

    var body = el("div", "dlg-body");
    /* The word and the button that looks it up sit on one line: what you type
       and the thing that acts on it, side by side. Everything the lookup only
       ever fills in — part of speech, phonetics — waits on the line below. */
    var g = el("div", "grid-word");
    g.appendChild(field("Word", "word", "abate", false));
    g.appendChild(buildFillBox());
    body.appendChild(g);

    var g1 = el("div", "grid-2");
    g1.appendChild(field("Part of speech", "pos", "v", false));
    g1.appendChild(field("Phonetics", "ipa", "/əˈbeɪt/", true));
    body.appendChild(g1);

    var g2 = el("div", "grid-3");
    var ft = el("label", "field");
    ft.appendChild(el("span", null, "Group"));
    var sel = el("select");
    sel.name = "type";
    KIND_ORDER.forEach(function (k) {
      var o = el("option", null, KINDS[k].label);
      o.value = k;
      sel.appendChild(o);
    });
    ft.appendChild(sel);
    g2.appendChild(ft);
    var fn = field("Note", "note", "US: slaughterhouse", false);
    fn.style.gridColumn = "span 2";
    g2.appendChild(fn);
    body.appendChild(g2);

    var list = el("div", "field");
    list.id = "sense-list";
    list.style.gap = "12px";
    body.appendChild(list);

    var more = el("button", "btn", "+ Add another sense");
    more.type = "button";
    more.addEventListener("click", function () {
      list.appendChild(newSenseRow(list.children.length + 1));
      renumberSenses();
    });
    body.appendChild(more);
    dlg.appendChild(body);

    var foot = el("div", "dlg-foot");
    var toSheetRow = el("label", "checkrow");
    toSheetRow.id = "to-sheet-row";
    toSheetRow.hidden = true;
    var cb = el("input");
    cb.type = "checkbox";
    cb.id = "to-sheet";
    cb.checked = true;
    toSheetRow.appendChild(cb);
    toSheetRow.appendChild(el("span", null, "Write straight into the sheet"));
    foot.appendChild(toSheetRow);
    var msg = el("span", "dlg-msg");
    msg.id = "form-msg";
    foot.appendChild(msg);
    foot.appendChild(el("span", "spacer2"));
    /* Hide keeps the form and its lookup, on the rail; Cancel throws both
       away. Two different things, so two buttons. */
    var hide = el("button", "btn", "Hide");
    hide.type = "button";
    hide.id = "form-hide";
    hide.title = "Put this form on the rail and carry on";
    hide.addEventListener("click", hideCurrent);
    foot.appendChild(hide);
    var cancel = el("button", "btn", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", function () {
      if (current) dropCard(current);
      else dlg.close();
    });
    foot.appendChild(cancel);
    var save = el("button", "btn btn-primary", "Save word");
    save.type = "button";
    save.id = "form-save";
    save.addEventListener("click", saveForm);
    foot.appendChild(save);
    dlg.appendChild(foot);
    return dlg;
  }

  /* Auto Fill, and the two things it may bring along. Both start unticked: a
     draft is a definition and nothing else unless you ask for more. */
  function buildFillBox() {
    var box = el("div", "fill-box");
    var fill = el("button", "btn", "Auto Fill");
    fill.type = "button";
    fill.id = "form-fill";
    fill.addEventListener("click", fillFromCambridge);
    box.appendChild(fill);
    var opts = el("div", "fill-opts");
    opts.appendChild(fillOpt("fill-eg", "Include examples"));
    opts.appendChild(fillOpt("fill-vi", "Include Vietnamese meaning"));
    box.appendChild(opts);
    return box;
  }

  function fillOpt(id, label) {
    var row = el("label", "checkrow");
    var cb = el("input");
    cb.type = "checkbox";
    cb.id = id;
    row.appendChild(cb);
    row.appendChild(el("span", null, label));
    return row;
  }

  function field(label, name, placeholder, mono) {
    var f = el("label", "field");
    f.appendChild(el("span", null, label));
    var i = el("input", mono ? "mono" : null);
    i.name = name;
    i.placeholder = placeholder;
    i.autocomplete = "off";
    f.appendChild(i);
    return f;
  }


  /* ---- installing it on a phone ------------------------------------------- */
  /* Android offers its own install prompt; iOS offers nothing at all, so on an
     iPhone the page has to point at the Share menu itself. Shown once, and only
     to a Safari that is not already running the installed copy. */
  var A2HS_KEY = "engrowdict:a2hs:v1";

  function onIphone() {
    var ua = navigator.userAgent || "";
    var ios = /iPad|iPhone|iPod/.test(ua)
      || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);   // iPadOS
    var safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    return ios && safari;
  }

  function installed() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
      || navigator.standalone === true;
  }

  function addToHomeHint() {
    if (MODE !== "static" || installed() || !onIphone()) return null;
    try { if (localStorage.getItem(A2HS_KEY)) return null; } catch (err) { /* private mode */ }

    var bar = el("div", "a2hs");
    bar.id = "a2hs";
    var text = el("span");
    text.appendChild(el("b", null, "Keep it on your Home Screen. "));
    text.appendChild(document.createTextNode(
      "Share \u2191 → Add to Home Screen. It opens full screen and the whole "
      + "dictionary works with no signal."));
    bar.appendChild(text);
    var x = el("button", "x", "×");
    x.type = "button";
    x.setAttribute("aria-label", "Dismiss");
    x.addEventListener("click", function () {
      bar.remove();
      try { localStorage.setItem(A2HS_KEY, "1"); } catch (err) { /* private mode */ }
    });
    bar.appendChild(x);
    return bar;
  }

  /* ---- settings dialog ------------------------------------------------------ */
  /* Each link is shown as plain text and only becomes editable after its Edit
     button is pressed, so a stray click cannot repoint the sheet. */
  function setRow(id, label, key, placeholder, hint, secret) {
    var row = el("div", "setrow");
    row.id = "row-" + id;
    row.appendChild(el("span", "setlabel", label));

    var line = el("div", "setline");
    var val = el("span", "setval");
    val.id = "val-" + id;
    line.appendChild(val);

    var input = el("input", "mono");
    input.name = key;
    input.placeholder = placeholder;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.hidden = true;
    line.appendChild(input);

    var btn = el("button", "btn edit-btn", "Edit");
    btn.type = "button";
    btn.addEventListener("click", function () {
      if (input.hidden) {
        input.hidden = false;
        val.hidden = true;
        btn.textContent = "Cancel";
        input.focus();
      } else {
        input.hidden = true;
        input.value = settings[key] || "";
        val.hidden = false;
        btn.textContent = "Edit";
      }
    });
    line.appendChild(btn);
    row.appendChild(line);
    if (hint) row.appendChild(el("span", "hint", hint));
    row.dataset.secret = secret ? "1" : "";
    return row;
  }

  function showRowValue(id, key) {
    var row = document.getElementById("row-" + id);
    var val = document.getElementById("val-" + id);
    var input = row.querySelector("input");
    var raw = settings[key] || "";
    if (!raw) {
      val.textContent = "Not set yet";
      val.classList.add("unset");
    } else if (row.dataset.secret) {
      val.textContent = raw.slice(0, 3) + "•".repeat(Math.max(4, raw.length - 3));
      val.classList.remove("unset");
    } else {
      val.textContent = raw;
      val.classList.remove("unset");
    }
    val.hidden = false;
    input.hidden = true;
    input.value = raw;
    row.querySelector(".edit-btn").textContent = "Edit";
  }

  function buildSettings() {
    var dlg = document.createElement("dialog");
    dlg.id = "set-dlg";

    var head = el("div", "dlg-head");
    head.appendChild(el("h2", null, "Settings"));
    head.appendChild(el("p", null, "Kept in this browser only."));
    var x = el("button", "dlg-x", "×");
    x.type = "button";
    x.id = "set-x";
    x.setAttribute("aria-label", "Close");
    x.addEventListener("click", function () { dlg.close(); });
    head.appendChild(x);
    dlg.appendChild(head);

    var body = el("div", "dlg-body");

    /* --- passcode ------------------------------------------------------- */
    var gate = el("div", "gate");
    gate.id = "gate";
    body.appendChild(gate);

    /* --- the sheet, folded away until it is wanted ----------------------- */
    /* Swapping workbooks is one field out of the three, so the steps sit right
       above them rather than in a manual nobody opens. */
    var fold = el("details", "setfold");
    fold.id = "sheet-fold";
    var sum = el("summary", "setfold-head");
    sum.appendChild(el("span", "setfold-title", "The sheet"));
    var state = el("span", "setfold-state");
    state.id = "sheet-fold-state";
    sum.appendChild(state);
    fold.appendChild(sum);

    var inner = el("div", "setfold-body");
    inner.appendChild(el("p", "setfold-lede", "To change workbook:"));

    var steps = el("ol", "steps");
    [
      "Paste the new link below, then Test connection and Save.",
      "Press Sync in the top bar.",
      "To take a word out, delete its row in the sheet, then Sync again.",
    ].forEach(function (t) { steps.appendChild(el("li", null, t)); });
    inner.appendChild(steps);

    inner.appendChild(el("p", "setfold-note",
      "The other two fields never change: they belong to the Apps Script project, "
      + "not to a workbook."));

    /* Where those two come from, for whoever has not set them up before. */
    var first = el("details", "setfold sub");
    first.id = "first-fold";
    var fsum = el("summary", "setfold-head");
    fsum.appendChild(el("span", "setfold-title", "Where the link and key come from"));
    fsum.appendChild(el("span", "setfold-state", "once, ever"));
    first.appendChild(fsum);

    var fbody = el("div", "setfold-body");
    fbody.appendChild(el("p", "setfold-lede", "The sheet hands you both."));

    var fsteps = el("ol", "steps");
    fsteps.appendChild(el("li", null, "In the sheet: Extensions → Apps Script."));
    var li2 = el("li", null, "Paste in ");
    li2.appendChild(repoFileLink("sheet-sync.gs"));
    li2.appendChild(document.createTextNode(", then Save."));
    fsteps.appendChild(li2);
    [
      "Deploy → New deployment → Web app → Anyone → Deploy, and allow it.",
      "Reload the sheet: EngrowDict menu → Link for the web to write words.",
      "Copy both into the fields below → Test connection → Save.",
    ].forEach(function (t) { fsteps.appendChild(el("li", null, t)); });
    fbody.appendChild(fsteps);

    fbody.appendChild(el("p", "setfold-note",
      "Already deployed? Manage deployments → ✏️ → New version, which keeps the "
      + "same link. Done once, this covers every workbook after it."));
    first.appendChild(fbody);
    inner.appendChild(first);

    var links = el("div", "setgroup");
    links.id = "setgroup";
    links.appendChild(setRow("sheet", "Google Sheet link", "sheetUrl",
      "https://docs.google.com/spreadsheets/d/…",
      "Which workbook Add word and Sync use.", false));
    links.appendChild(setRow("webapp", "Sync Web App link", "webApp",
      "https://script.google.com/macros/s/…/exec",
      "EngrowDict menu → Link for the web to write words.", false));
    links.appendChild(setRow("key", "Sync key", "key", "",
      "Shown with that link.", true));
    inner.appendChild(links);

    /* Three fields copied off another screen is what a new device used to
       cost. Locked with the passcode and published, they are one passcode
       away instead. */
    var shareRow = el("div", "setrow");
    shareRow.id = "row-share";
    shareRow.appendChild(el("span", "setlabel", "These links, on every device"));
    var shareLine = el("div", "setline");
    var shareBtn = el("button", "btn", "Publish, locked with the passcode");
    shareBtn.type = "button";
    shareBtn.id = "share-links";
    shareBtn.addEventListener("click", shareLinks);
    shareLine.appendChild(shareBtn);
    shareRow.appendChild(shareLine);
    shareRow.appendChild(el("span", "hint",
      "Writes docs/link.json — a salt, a nonce and a block of AES-GCM. Another "
      + "device types the passcode and has these three fields; anyone else has "
      + "noise. Needs the token under This page's own repo, below, and a "
      + "passcode worth the name."));
    links.appendChild(shareRow);

    /* The key for the Vietnamese column belongs to the script, not to this
       browser, so it is typed here and sent straight on — this page is the one
       place that already knows which script it is talking to, and a sheet may
       hold a copy of that script whose properties do nothing. Sent, never
       stored, never read back: what comes back is only which service it is. */
    var aiRow = el("div", "setrow");
    aiRow.id = "row-ai";
    aiRow.appendChild(el("span", "setlabel", "Key for the Vietnamese column"));
    var aiLine = el("div", "setline");
    var aiIn = el("input", "mono");
    aiIn.id = "ai-in";
    aiIn.type = "password";
    aiIn.placeholder = "Gemini, Claude or OpenAI key";
    aiIn.autocomplete = "off";
    aiIn.spellcheck = false;
    aiLine.appendChild(aiIn);
    var aiSend = el("button", "btn", "Send to the sheet");
    aiSend.type = "button";
    aiSend.id = "ai-send";
    aiSend.addEventListener("click", sendAiKey);
    aiLine.appendChild(aiSend);
    aiRow.appendChild(aiLine);
    aiRow.appendChild(el("span", "hint",
      "Kept in the script, not in this browser. Empty sends nothing; "
      + "Test connection says which service is answering."));
    links.appendChild(aiRow);

    fold.appendChild(inner);
    body.appendChild(fold);

    /* --- the repo the page is served from -------------------------------- */
    /* One token, two uses: publishing the links so another device needs only
       the passcode, and putting a book on the shelf for every device. It was
       filed under books, which is why somebody wanting the first had to go
       looking under the second. */
    var gfold = el("details", "setfold");
    gfold.id = "books-fold";
    var gsum = el("summary", "setfold-head");
    gsum.appendChild(el("span", "setfold-title", "This page's own repo"));
    var gstate = el("span", "setfold-state");
    gstate.id = "books-fold-state";
    gsum.appendChild(gstate);
    gfold.appendChild(gsum);

    var ginner = el("div", "setfold-body");
    ginner.appendChild(el("p", "setfold-lede",
      "A token here lets this page commit to the repo it is served from: the "
      + "links above, locked with the passcode, and a book on the shelf for "
      + "every device."));

    var gsteps = el("ol", "steps");
    [
      "On GitHub: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.",
      "Repository access: only this repo. Permissions → Contents: Read and write.",
      "Paste the token below and Save. It stays in this browser.",
    ].forEach(function (t) { gsteps.appendChild(el("li", null, t)); });
    ginner.appendChild(gsteps);

    ginner.appendChild(el("p", "setfold-note",
      "The token stays in this browser and is never published. What it writes "
      + "is: docs/link.json, which is encrypted, and docs/books/, which is not "
      + "— so put out-of-copyright books there and keep the rest on the device. "
      + "GitHub Pages takes a minute to publish a commit."));

    var glinks = el("div", "setgroup");
    glinks.id = "setgroup-books";
    glinks.appendChild(setRow("repo", "GitHub repo", "repo", ghRepo() || "owner/name",
      "Only for a custom domain — otherwise the address says which repo.", false));
    glinks.appendChild(setRow("ghtoken", "GitHub token", "ghToken", "github_pat_…",
      "Fine-grained, Contents: read and write.", true));
    ginner.appendChild(glinks);

    gfold.appendChild(ginner);
    body.appendChild(gfold);

    var note = el("p", "set-note");
    note.id = "set-note";
    body.appendChild(note);
    dlg.appendChild(body);

    var foot = el("div", "dlg-foot");
    var msg = el("span", "dlg-msg");
    msg.id = "set-msg";
    foot.appendChild(msg);
    foot.appendChild(el("span", "spacer2"));
    var testBtn = el("button", "btn", "Test connection");
    testBtn.type = "button";
    testBtn.id = "set-test";
    testBtn.addEventListener("click", function () {
      readForm();
      if (!settings.webApp || !settings.key) { setMsg("Both the Web App link and the key are needed.", false); return; }
      setMsg("Trying…", true);
      callSheet({ action: "ping" }).then(function (res) {
        /* The one thing about the sheet that cannot be seen from here is
           whether a key for the Vietnamese was ever put in, so the ping says. */
        var old = !(res.can && res.can.indexOf("questions") > -1);
        setMsg((old
          ? "Connected, but this script is older than the page: it cannot file "
            + "questions yet. Paste in the latest sheet-sync.gs and deploy a "
            + "new version. "
          : "Connected. ") + (res.ai
          ? "Auto Fill asks " + res.ai + " for the Vietnamese"
            + (res.aiModel ? " (" + res.aiModel + ")" : "") + "."
          : "No key for the Vietnamese column is set in the script this link "
            + "runs" + (res.script ? " (" + res.script + ")" : "")
            + ", so that column is Google Translate. Put it in there, not in a "
            + "copy: EngrowDict menu in that script's own sheet, or Project "
            + "Settings, Script properties, SOTRATU_AI_KEY."), true);
      }, function (err) {
        setMsg("No luck: " + (err && err.message ? err.message : err), false);
      });
    });
    foot.appendChild(testBtn);
    var save = el("button", "btn btn-primary", "Save");
    save.type = "button";
    save.id = "set-save";
    save.addEventListener("click", function () {
      readForm();
      writeSettings();
      drawSettings();
      syncViewButtons();      // a token just pasted in puts the tick on the shelf
      refresh();
      dlg.close();
      toast("Settings saved");
    });
    foot.appendChild(save);
    dlg.appendChild(foot);

    /* Straight into the script's own properties. An empty box takes the key
       back out, which is the way to go back to Google Translate. */
    function sendAiKey() {
      var box = document.getElementById("ai-in");
      var btn = document.getElementById("ai-send");
      readForm();
      if (!settings.webApp || !settings.key) {
        setMsg("The Web App link and the Sync key are needed first.", false);
        return;
      }
      var raw = box.value.trim();
      btn.disabled = true;
      setMsg(raw ? "Sending the key to the script…" : "Taking the key out…", true);
      callSheet({ action: "setai", aiKey: raw }).then(function (res) {
        box.value = "";
        setMsg(res.ai
          ? "Saved in the script. Auto Fill asks " + res.ai
            + (res.aiModel ? " (" + res.aiModel + ")" : "") + " for the Vietnamese."
          : "The key is out. The Vietnamese column is Google Translate again.",
          true);
      }, function (err) {
        setMsg("Not saved: " + (err && err.message ? err.message : err), false);
      }).then(function () { btn.disabled = false; });
    }

    function readForm() {
      ["sheet:sheetUrl", "webapp:webApp", "key:key",
       "repo:repo", "ghtoken:ghToken"].forEach(function (pair) {
        var p = pair.split(":");
        var row = document.getElementById("row-" + p[0]);
        var input = row.querySelector("input");
        if (!input.hidden) settings[p[1]] = input.value.trim();
      });
    }
    return dlg;
  }

  function setMsg(text, good) {
    var m = document.getElementById("set-msg");
    m.textContent = text;
    m.classList.toggle("good", !!good);
  }

  /* Redraw the parts of Settings that depend on lock state. */
  function drawSettings() {
    var gate = document.getElementById("gate");
    gate.textContent = "";

    if (!unlocked()) {
      gate.appendChild(el("p", "gate-title", "Locked"));
      gate.appendChild(el("p", "gate-sub",
        "Enter the passcode to add words and to change these links."));
      var row = el("div", "gate-row");
      var inp = el("input", "mono");
      inp.type = "password";
      inp.id = "pass-in";
      inp.placeholder = "Passcode";
      inp.autocomplete = "off";
      row.appendChild(inp);
      var go = el("button", "btn btn-primary", "Unlock");
      go.type = "button";
      go.id = "pass-go";
      go.addEventListener("click", function () {
        var typed = inp.value.trim();
        if (typed === settings.code) {
          letIn(typed);
          return;
        }
        /* The passcode that opens the published links is a passcode for this
           page as well. A browser that has never been set up knows only the
           one the page shipped with, which is nobody's passcode: without this,
           the right passcode is refused on exactly the devices it is for. */
        setMsg("Trying that against the links on the site…", true);
        pickUpLinks(typed).then(function (how) {
          if (how !== "got") {
            setMsg("Wrong passcode.", false);
            inp.select();
            return;
          }
          settings.code = typed;
          letIn(typed, true);
        });
      });

      /* In, and then whatever is left to say about the links. */
      function letIn(typed, hadLinks) {
        settings.unlocked = true;
        writeSettings();
        drawSettings();
        refresh();
        if (hadLinks) {
          toast("The links came with the passcode — this device can sync", true);
          return;
        }
        toast("Unlocked");
        if (settings.webApp && settings.key) return;
        pickUpLinks(typed).then(function (how) {
          drawSettings();
          refreshChrome();
          if (how === "got") {
            toast("The links came with the passcode — this device can sync", true);
          } else if (how === "locked") {
            setMsg("The links published on the site were locked with a "
              + "different passcode, so this device still needs them typed in.",
              false);
          }
        });
      }
      inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") go.click(); });
      row.appendChild(go);
      gate.appendChild(row);
    } else {
      gate.appendChild(el("p", "gate-title good", "Unlocked"));
      gate.appendChild(el("p", "gate-sub", "You can add words and edit the links below."));
      var row2 = el("div", "gate-row");
      var np = el("input", "mono");
      np.type = "text";
      np.id = "pass-new";
      np.placeholder = "New passcode";
      np.autocomplete = "off";
      row2.appendChild(np);
      var ch = el("button", "btn", "Change passcode");
      ch.type = "button";
      ch.id = "pass-change";
      ch.addEventListener("click", function () {
        var v = np.value.trim();
        if (v.length < 4) { setMsg("Use at least 4 characters.", false); return; }
        settings.code = v;
        writeSettings();
        np.value = "";
        setMsg("Passcode changed.", true);
      });
      row2.appendChild(ch);
      var lk = el("button", "btn btn-quiet", "Lock again");
      lk.type = "button";
      lk.id = "pass-lock";
      lk.addEventListener("click", function () {
        settings.unlocked = false;
        writeSettings();
        drawSettings();
        refresh();
        toast("Locked");
      });
      row2.appendChild(lk);
      gate.appendChild(row2);
    }

    showRowValue("sheet", "sheetUrl");
    showRowValue("webapp", "webApp");
    showRowValue("key", "key");
    showRowValue("repo", "repo");
    showRowValue("ghtoken", "ghToken");

    document.getElementById("books-fold-state").textContent =
      !ghRepo() ? "not on GitHub Pages"
        : settings.ghToken ? "token set" : "no token yet";

    var ready = !!settings.sheetUrl && !!settings.webApp && !!settings.key;
    var fold = document.getElementById("sheet-fold");
    if (fold && !ready) fold.open = true;      // left alone once it is all filled in
    document.getElementById("sheet-fold-state").textContent = ready
      ? "linked" : "not set up yet";

    var on = unlocked();
    document.getElementById("setgroup").classList.toggle("disabled", !on);
    document.getElementById("setgroup-books").classList.toggle("disabled", !unlocked());
    var btns = document.querySelectorAll("#setgroup .edit-btn, #setgroup-books .edit-btn");
    for (var i = 0; i < btns.length; i++) btns[i].disabled = !on;
    document.getElementById("ai-send").disabled = !on;
    var share = document.getElementById("share-links");
    if (share) {
      share.disabled = !on;               // locked is the only reason to bar it
      share.title = whyNotShare() || "Publish these three fields, locked with the passcode";
    }
    document.getElementById("set-test").disabled = !on;
    document.getElementById("set-save").disabled = !on;

    document.getElementById("set-note").textContent = MODE === "static"
      ? "With a Web App link and a key set, every word you add is inserted straight into the right tab of the sheet, in alphabetical order. Neither ever leaves this device, so other visitors cannot write to your sheet. The passcode only guards this interface — it is visible to anyone who reads the page source."
      : "The claude.ai copy is not allowed to call out to other sites, so writing into the sheet only works on the public web copy.";
  }

  function openSettings(focusPass) {
    drawSettings();
    setMsg("", false);
    var dlg = document.getElementById("set-dlg");
    dlg.showModal();
    if (focusPass && !unlocked()) {
      var p = document.getElementById("pass-in");
      if (p) p.focus();
    }
  }

  /* The shelf is read after the page is already usable: a missing books folder
     is the normal case, not a failure, and the tab simply stays hidden. What
     the site publishes and what was added on this device are one shelf. */
  function indexShelf() {
    var seen = {};
    var sheetHas = {};
    SHELF_SHEET.forEach(function (b) { if (b && b.slug) sheetHas[b.slug] = true; });
    BOOKS = SHELF_MINE.concat(SHELF_SHEET, SHELF_NET).filter(function (b) {
      if (!b || !b.title || !b.chapters || !b.chapters.length) return false;
      if (seen[b.slug]) return false;    // a device copy stands in for the site's
      seen[b.slug] = true;
      return true;
    }).map(function (b, i) {
      b.id = "b" + i;
      b.index = String(i + 1);
      b.inSheet = !!sheetHas[b.slug];
      b._w = norm(b.title);
      b._all = norm(b.title + " " + (b.author || "") + " "
        + b.chapters.map(function (c) { return c.title; }).join(" "));
      return b;
    });
    rebuild();
    syncViewButtons();
    if (view === "book") refresh();
  }

  function onShelf(book) {
    return {
      slug: book.slug,
      title: book.title,
      author: book.author,
      mine: true,
      chapters: book.chapters.map(function (c) {
        return {
          n: c.n,
          title: c.title,
          words: c.paras.reduce(function (n, p) { return n + p.split(/\s+/).length; }, 0)
        };
      })
    };
  }

  /* ---- books in the sheet ----------------------------------------------------

     The shelf the sheet holds is kept in this browser between visits, so the
     books are there when the page opens without the sheet being asked, and
     Sync is what asks it again — the same button that brings everything else
     down. A book's text is fetched when a chapter of it is first opened, and
     kept on this device from then on: the next time, it opens at once and
     with no network at all. */
  var SHEET_SHELF_KEY = "engrowdict:sheetshelf:v1";

  function readSheetShelf() {
    try {
      var got = JSON.parse(localStorage.getItem(SHEET_SHELF_KEY) || "[]");
      return Array.isArray(got) ? got : [];
    } catch (err) { return []; }
  }

  function keepSheetShelf(list) {
    SHELF_SHEET = list.map(function (b) {
      return { slug: b.slug, title: b.title, author: b.author || "",
               fromSheet: true, chapters: b.chapters || [] };
    });
    try { localStorage.setItem(SHEET_SHELF_KEY, JSON.stringify(SHELF_SHEET)); }
    catch (err) { /* quota: the shelf is read again on the next Sync */ }
    indexShelf();
  }

  /* With Sync. Resolves to a line for the toast, or "". A script older than
     the page does not know the request, and says nothing about it here: the
     books are the least of what Sync is for. */
  function syncSheetShelf() {
    if (!canWriteSheet()) return Promise.resolve("");
    var before = SHELF_SHEET.length;
    return callSheet({ action: "bookshelf" }).then(function (res) {
      keepSheetShelf(res.books || []);
      var now = SHELF_SHEET.length;
      return now !== before ? plural(now, "book", "books") + " in the sheet" : "";
    }, function () { return ""; });
  }

  function bookFromSheet(slug) {
    if (!canWriteSheet()) {
      return Promise.reject(new Error("this book is in the sheet — set the Web App link in Settings"));
    }
    return callSheet({ action: "getbook", slug: slug }).then(function (res) {
      var b = res.book;
      if (!b || !b.chapters) throw new Error("the sheet sent no book");
      /* Kept here from now on, as a book of this device's, so it is read
         without the network next time. Removing it from this device drops
         the copy and leaves the sheet's alone. */
      var keep = { slug: b.slug, title: b.title, author: b.author || "",
                   chapters: b.chapters, fromSheet: true };
      keepBook(keep).then(refreshShelf, function () { /* no room: read it from the sheet again */ });
      return keep;
    });
  }

  function bookForSheet(full) {
    return {
      slug: full.slug, title: full.title, author: full.author || "",
      chapters: full.chapters.map(function (c) {
        return { n: c.n, title: c.title, paras: c.paras };
      })
    };
  }

  function sendBookToSheet(book, btn) {
    var was = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Saving to the sheet…";
    loadBook(book).then(function (full) {
      return callSheet({ action: "putbook", book: bookForSheet(full) }).then(function (res) {
        var list = SHELF_SHEET.filter(function (b) { return b.slug !== full.slug; });
        var entry = onShelf(full);
        delete entry.mine;
        list.push(entry);
        keepSheetShelf(list);
        toast(full.title + (res.replaced ? " replaced in the sheet" : " is in the sheet")
          + " — press ↻ on another device to see it there", true);
        drawDetail();
      });
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = was;
      var why = err && err.message ? err.message : "unknown";
      if (/unknown request/i.test(why)) why = "the sheet's Apps Script is older than the page — update it and deploy a new version";
      toast("Not saved — " + why);
    });
  }

  function takeBookOffSheet(book, btn) {
    if (!window.confirm("Take “" + book.title + "” out of the sheet? "
      + (book.mine ? "The copy on this device stays." : "Other devices lose it at their next Sync."))) return;
    btn.disabled = true;
    callSheet({ action: "delbook", slug: book.slug }).then(function () {
      keepSheetShelf(SHELF_SHEET.filter(function (b) { return b.slug !== book.slug; }));
      if (!book.mine) { selectedBook = null; openChapter = 0; }
      toast(book.title + " taken out of the sheet");
      drawDetail();
    }, function (err) {
      btn.disabled = false;
      toast("Not removed — " + (err && err.message ? err.message : "unknown"));
    });
  }

  function refreshShelf() {
    return myBooks().then(function (list) {
      SHELF_MINE = list.map(onShelf);
      indexShelf();
    });
  }

  function shelf() {
    SHELF_SHEET = readSheetShelf();
    refreshShelf();
    if (typeof fetch !== "function") return;   // the artifact, opened from a file
    fetch("books/index.json").then(function (r) {
      return r.ok ? r.json() : [];
    }).then(function (list) {
      // a folder with no shelf in it can answer with anything at all
      if (!Array.isArray(list)) return;
      SHELF_NET = list;
      indexShelf();
    }, function () { /* no shelf, no tab */ });
  }

  /* ---- start ----------------------------------------------------------------- */
  function start(data) {
    readSettings();
    BASE = data;
    READINGS = data.readings || [];
    // tolerate an older data.json still serving plain strings
    READINGS.forEach(function (r, i) { indexPassage(r, "r" + i); });

    /* Passages added here stay on this device until a publish brings them back
       down as the sheet's own; then the local copy is dropped rather than
       shown twice. */
    var published = {};
    READINGS.forEach(function (r) { published[r._w] = true; });
    var waiting = myPassages().filter(function (r) {
      return r && r.title && !published[norm(r.title)];
    });
    if (waiting.length !== myPassages().length) keepPassages(waiting);
    waiting.forEach(function (r, i) {
      r.mine = true;
      READINGS.push(indexPassage(r, "m" + i));
    });
    applyMyQuizzes();

    var backup = readBackup();
    var known = {};
    ADDED.forEach(function (e) { known[e.id] = true; });
    var pending = backup.filter(function (e) { return e && e.id && !known[e.id]; });
    if (pending.length) {
      ADDED = ADDED.concat(pending);
      if (MODE !== "static") {
        banner(plural(pending.length, "word", "words")
          + " in the local backup are not on the server yet.", "Sync", syncPending);
      }
    } else if (backup.length !== ADDED.length) {
      writeBackup(ADDED);
    }

    build();
    rebuild();
    refresh();
    shelf();
    openFromLink();
    window.addEventListener("hashchange", openFromLink);

    if (MODE === "static") return;
    if (!checkWrite()) {
      window.addEventListener("load", function () {
        setTimeout(function () { if (!checkWrite()) goReadOnly(); }, 300);
      });
    }
  }

  /* #w=look%20at opens that word in the dictionary: the link the Chrome
     extension's "Open in the dictionary" follows. The hash is cleared once it
     has been read, so a reload lands where the reader is, not back here. */
  function openFromLink() {
    if (!/^#w=/.test(location.hash || "")) return;
    var p = new URLSearchParams(location.hash.slice(1));
    var want = norm((p.get("w") || "").trim()), type = p.get("t") || "";
    history.replaceState(null, "", location.pathname + location.search);
    var e = null, i;
    for (i = 0; i < entries.length && !e; i++) {
      if (entries[i]._w === want && (!type || entries[i].type === type)) e = entries[i];
    }
    for (i = 0; i < entries.length && !e; i++) if (entries[i]._w === want) e = entries[i];
    if (!e) return;
    view = "vocab";
    kindFilter = "all";
    selectedRead = null;
    query = "";
    if (qInput) qInput.value = "";
    syncViewButtons();
    refresh();
    select(e.id);
    showDetail();
  }

  function checkWrite() {
    if (!window.claude || !window.claude.use) return false;
    window.claude.use("artifact").then(function (a) { if (!a) goReadOnly(); });
    return true;
  }

  function showLoading(text) {
    var app = document.getElementById("app");
    app.textContent = "";
    var box = el("div", "loading");
    var bar = el("div", "bar");
    bar.appendChild(el("i"));
    box.appendChild(bar);
    box.appendChild(el("p", null, text));
    app.appendChild(box);
  }

  var embedded = document.getElementById("base");
  if (embedded) {
    start(JSON.parse(embedded.textContent));
  } else {
    showLoading("Loading the notebook…");
    fetch("data.json").then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(start, function () {
      showLoading("Could not load the data. Try reloading the page.");
    });
  }
})();
