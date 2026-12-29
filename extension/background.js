/* The service worker: keeps the notebook, answers the page and the popup.

   The notebook is fetched from the published site, cut down (dict.js), kept in
   chrome.storage.local and fetched again once a day. Translation is fetched
   here and not in the page, because a content script may not ask another site. */

importScripts('dict.js');

var D = EngrowDict;
var DAY = 24 * 60 * 60 * 1000;
var dict = null, meta = { at: 0, count: 0, checked: 0 }, fetching = null;

function fetchNotebook() {
  if (fetching) return fetching;
  fetching = fetch(D.DATA_URL, { cache: 'no-cache' })
    .then(function (r) {
      if (!r.ok) throw new Error('the notebook answered ' + r.status);
      return r.json();
    })
    .then(function (data) {
      var rows = D.slim(data);
      if (!rows.length) throw new Error('the notebook is empty');
      return defsWanted().then(function (want) {
        var next = D.index(rows);
        next.defs = want ? D.definitions(data) : null;
        meta = { at: Number(data.at) || Date.now(), count: rows.length, checked: Date.now() };
        var keep = { rows: rows, meta: meta };
        if (next.defs) keep.defs = next.defs;
        return chrome.storage.local.set(keep)
          .then(function () { return next.defs ? null : chrome.storage.local.remove('defs'); })
          .then(function () { dict = next; return dict; });
      });
    })
    .finally(function () { fetching = null; });
  return fetching;
}

/** The notebook, from memory, from storage, or from the site — in that order. */
function notebook() {
  if (dict) {
    if (Date.now() - meta.checked > DAY) fetchNotebook().catch(function () {});
    return Promise.resolve(dict);
  }
  return chrome.storage.local.get(['rows', 'meta', 'defs']).then(function (got) {
    if (got.rows && got.rows.length) {
      dict = D.index(got.rows);
      dict.defs = got.defs && got.defs.length === got.rows.length ? got.defs : null;
      meta = got.meta || meta;
      if (Date.now() - (meta.checked || 0) > DAY) fetchNotebook().catch(function () {});
      return dict;
    }
    return fetchNotebook();
  });
}

/* The English definitions are off unless the reader turns them on (⚙ in the
   popup). Turning them on or off fetches the notebook again, with or without. */
function defsWanted() {
  return chrome.storage.sync.get({ defs: false }).then(function (v) { return !!v.defs; });
}
chrome.storage.onChanged.addListener(function (ch, area) {
  if (area === 'sync' && ch.defs) fetchNotebook().catch(function () {});
});

/** An entry with its senses, definition and Vietnamese, when those are on. */
function withDefs(e) {
  if (e && dict && dict.defs && dict.defs[e.id]) e.senses = dict.defs[e.id];
  return e;
}

function google(text, to, withDict, from) {
  return fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=' + (from || 'auto') + '&tl=' + to
    + '&dt=t' + (withDict ? '&dt=bd' : '') + '&q=' + encodeURIComponent(text))
    .then(function (r) {
      if (!r.ok) throw new Error('Google Translate answered ' + r.status);
      return r.json();
    })
    .then(D.readGoogle);
}

function myMemory(text, from, to) {
  return fetch('https://api.mymemory.translated.net/get?langpair=' + from + '%7C' + to
    + '&q=' + encodeURIComponent(text.slice(0, 480)))
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var t = d && d.responseData && d.responseData.translatedText;
      if (!t || /MYMEMORY WARNING|INVALID/i.test(t)) throw new Error('MyMemory had no translation');
      return { text: t, from: from, alts: [] };
    });
}

/* English to Vietnamese, unless what was selected is Vietnamese: then the
   other way. Google says which it was; asked "to Vietnamese" about Vietnamese
   it hands the text back, so it is asked again for English. The popup can say
   which way instead (dir: en2vi or vi2en), and then that is what is asked. */
function translate(text, dir) {
  var short = text.trim().split(/\s+/).length <= 3;
  var parts = D.pieces(text);
  var fixed = dir === 'en2vi' ? 'en' : dir === 'vi2en' ? 'vi' : '';
  var to = fixed ? (fixed === 'en' ? 'vi' : 'en') : D.looksVietnamese(text) ? 'en' : 'vi';
  function all(lang) {
    return Promise.all(parts.map(function (p) { return google(p, lang, short, fixed); }))
      .then(function (got) {
        return {
          text: got.map(function (g) { return g.text; }).join(' '),
          from: got[0].from, to: lang, alts: got.length === 1 ? got[0].alts : [],
          via: 'Google Translate'
        };
      });
  }
  return all(to)
    .then(function (r) { return !fixed && r.from === 'vi' && to === 'vi' ? all('en') : r; })
    .catch(function (err) {
      var from = to === 'en' ? 'vi' : 'en';
      return myMemory(text, from, to).then(function (r) {
        r.to = to; r.via = 'MyMemory'; return r;
      }, function () { throw err; });
    });
}

/** What to show for a selection: the notebook's entry, or a translation. */
function answer(text, dir) {
  text = String(text || '').trim().slice(0, 5000);
  if (!text) return Promise.resolve({ ok: false, error: 'Chưa chọn chữ nào' });
  return notebook().catch(function () { return null; }).then(function (nb) {
    var said = dir === 'vi2en' ? { entry: null, found: [] } : D.lookup(nb, text);
    if (said.entry) return { ok: true, text: text, entry: withDefs(said.entry) };
    return translate(text, dir).then(function (mt) {
      return { ok: true, text: text, mt: mt, found: said.found };
    }, function (err) {
      return { ok: false, text: text, found: said.found, error: 'Không dịch được: ' + err.message };
    });
  });
}

chrome.runtime.onMessage.addListener(function (msg, sender, reply) {
  if (!msg) return false;
  if (msg.type === 'translate') { answer(msg.text, msg.dir).then(reply); return true; }
  if (msg.type === 'search') {
    notebook().then(function (nb) { reply({ ok: true, hits: D.search(nb, msg.q, 30).map(withDefs) }); },
                    function (err) { reply({ ok: false, hits: [], error: err.message }); });
    return true;
  }
  if (msg.type === 'status') {
    notebook().then(function () { reply({ ok: true, meta: meta }); },
                    function (err) { reply({ ok: false, error: err.message, meta: meta }); });
    return true;
  }
  if (msg.type === 'refresh') {
    fetchNotebook().then(function () { reply({ ok: true, meta: meta }); },
                         function (err) { reply({ ok: false, error: err.message, meta: meta }); });
    return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(function () {
  chrome.contextMenus.create({
    id: 'engrow-translate', title: 'Dịch “%s” với EngrowDict', contexts: ['selection']
  });
  fetchNotebook().catch(function () {});
});

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (info.menuItemId !== 'engrow-translate' || !tab || tab.id == null) return;
  chrome.tabs.sendMessage(tab.id, { type: 'show', text: info.selectionText }).catch(function () {
    /* A page opened before the extension was, or one Chrome keeps to itself
       (the Web Store, chrome:// pages): no script there to show it. */
  });
});

chrome.commands.onCommand.addListener(function (cmd, tab) {
  if (cmd !== 'translate-selection' || !tab || tab.id == null) return;
  chrome.tabs.sendMessage(tab.id, { type: 'show-selection' }).catch(function () {});
});
