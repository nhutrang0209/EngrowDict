/* EngrowDict for Chrome: the notebook, and translation for what is not in it.

   Pure functions only, so the service worker (importScripts) and the tests
   (require) load the same file. The notebook comes from the published site;
   only the headword, what kind of entry it is, its part of speech, its IPA and
   its Vietnamese are kept. The English definitions are not shown, here or
   anywhere in the extension. */

var EngrowDict = (function () {
  var DATA_URL = 'https://nhutrang0209.github.io/EngrowDict/data.json';
  var SITE_URL = 'https://nhutrang0209.github.io/EngrowDict/';

  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');
  }

  /* Text a Vietnamese reader wrote. The notebook is English, and norm() takes
     the marks off, so without this "ban" would find the English "ban". */
  var VI_MARKS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
  function looksVietnamese(text) { return VI_MARKS.test(String(text || '')); }

  /* The other names an entry answers to, the way the web page finds them:
     its note ("by-law = bye-law"), and the lead-in of a definition ("cast a
     look: ..." — the words before the colon, never the definition after it).
     A name is four words at most and is not a label like "formal". */
  var LABEL_WORDS = {};
  ('abbreviation formal informal old use fashioned old-fashioned literary slang '
    + 'offensive humorous specialized specialised approving disapproving figurative '
    + 'noun verb adjective adverb adj adv n v us uk br am plural singular countable '
    + 'uncountable also see compare opposite or and')
    .split(' ').forEach(function (w) { LABEL_WORDS[w] = true; });
  var PLACEHOLDERS = /\b(sb|sth|somebody|someone|something|sb's|sth's|one's|oneself)\b/gi;

  function leadInEnd(text) {
    var t = String(text || '');
    var i = t.indexOf(':');
    return (i > 0 && i <= 70 && (t.charAt(i + 1) === ' ' || i === t.length - 1)) ? i : -1;
  }

  function namesIn(text) {
    var out = [];
    String(text || '').replace(/\b(US|UK|Am|Br|AmE|BrE)\s*:/g, ';')
      .split(/\s+=\s+|\s*\|\s*|\s*~\s*|\s+\/\s+|;|,\s*/)
      .forEach(function (bit) {
        var t = bit.replace(/\([^)]*\)/g, ' ').replace(PLACEHOLDERS, ' ')
          .replace(/\betc\.?/gi, ' ').replace(/\s+/g, ' ').trim();
        if (!t || !/[a-z]/i.test(t) || /[ˈː]/.test(t) || /^\/|\/$/.test(t)) return;
        var slash = t.match(/(\S+\/\S+)/);
        var vars = slash ? slash[1].split('/').slice(0, 4).map(function (o) {
          return t.replace(slash[1], o);
        }) : [t];
        vars.forEach(function (v) {
          v = v.replace(/\s+/g, ' ').trim();
          var ws = v.split(' ');
          if (!v || ws.length > 4) return;
          if (ws.every(function (x) { return LABEL_WORDS[x.toLowerCase()]; })) return;
          out.push(v);
        });
      });
    return out;
  }

  function altNames(e) {
    var raw = namesIn(e.note);
    for (var i = 0; i < (e.senses || []).length; i++) {
      var d = e.senses[i].def || '';
      var c = leadInEnd(d);
      if (c > -1) raw = raw.concat(namesIn(d.slice(0, c)));
    }
    var seen = {}, out = [];
    seen[norm(e.word)] = true;
    raw.forEach(function (r) {
      var k = norm(r);
      if (!seen[k]) { seen[k] = true; out.push(r); }
    });
    return out;
  }

  /** The published data, cut down to what the extension shows. */
  function slim(data) {
    var out = [];
    var list = (data && data.entries) || [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || !e.word) continue;
      var vi = [], seen = {};
      for (var s = 0; s < (e.senses || []).length; s++) {
        var v = String(e.senses[s].vi || '').trim();
        if (v && !seen[v]) { seen[v] = true; vi.push(v); }
      }
      if (!vi.length) continue;
      var alts = altNames(e);
      out.push(alts.length ? [String(e.word), e.type || 'word', e.pos || '', e.ipa || '', vi, alts]
                           : [String(e.word), e.type || 'word', e.pos || '', e.ipa || '', vi]);
    }
    return out;
  }

  /* The English definitions, for a reader who turns them on in the settings:
     one list per row of slim(), in the same order, each sense as
     [definition, Vietnamese]. Kept apart from the rows so that with the
     setting off they are never fetched into storage at all. */
  function definitions(data) {
    var out = [];
    var list = (data && data.entries) || [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || !e.word) continue;
      var senses = [], anyVi = false;
      for (var s = 0; s < (e.senses || []).length; s++) {
        var d = String(e.senses[s].def || '').trim(), v = String(e.senses[s].vi || '').trim();
        if (v) anyVi = true;
        if (d || v) senses.push([d, v]);
      }
      if (anyVi) out.push(senses);
    }
    return out;
  }

  function entryOf(row, n) {
    return { id: n, word: row[0], type: row[1], pos: row[2], ipa: row[3], vi: row[4],
             link: SITE_URL + '#w=' + encodeURIComponent(row[0]) + '&t=' + encodeURIComponent(row[1]) };
  }

  function index(rows) {
    var byWord = {};
    for (var i = 0; i < rows.length; i++) {
      var k = norm(rows[i][0]);
      if (!(k in byWord)) byWord[k] = i;
    }
    return { rows: rows, byWord: byWord };
  }

  /* The same crude stemming the web page uses: enough to get from
     "explained" or "carrying" back to a headword the notebook holds. */
  function lemmas(w) {
    var out = [w];
    function add(x) { if (x && x.length > 1 && out.indexOf(x) < 0) out.push(x); }
    if (/ies$/.test(w)) add(w.replace(/ies$/, 'y'));
    if (/(ches|shes|sses|xes|zes)$/.test(w)) add(w.slice(0, -2));
    if (/s$/.test(w) && !/ss$/.test(w)) add(w.slice(0, -1));
    if (/ied$/.test(w)) add(w.replace(/ied$/, 'y'));
    if (/ed$/.test(w)) { add(w.slice(0, -2)); add(w.slice(0, -1)); }
    if (/ing$/.test(w)) { add(w.slice(0, -3)); add(w.slice(0, -3) + 'e'); }
    if (/([bdfglmnprt])\1(ed|ing)$/.test(w)) add(w.replace(/([bdfglmnprt])\1(ed|ing)$/, '$1'));
    if (/est$/.test(w)) add(w.slice(0, -3));
    if (/er$/.test(w)) add(w.slice(0, -2));
    if (/ly$/.test(w)) add(w.slice(0, -2));
    return out;
  }

  function words(text) {
    var clean = norm(String(text || '').replace(/[“”"'‘’(),.;:!?—–\[\]{}<>«»…]/g, ' ')
      .replace(/\s+/g, ' ').trim());
    return clean ? clean.split(' ') : [];
  }

  var RUN_MAX = 5;

  function one(dict, w) {
    var forms = lemmas(w);
    for (var j = 0; j < forms.length; j++) {
      if (forms[j] in dict.byWord) return dict.byWord[forms[j]];
    }
    return -1;
  }

  /**
   * What the notebook says about a selection.
   * entry: the whole selection is a headword (or a form of one).
   * found: for a longer selection, the notebook's words inside it, in order.
   */
  function lookup(dict, text) {
    var res = { entry: null, found: [] };
    if (!dict || looksVietnamese(text)) return res;
    var ws = words(text);
    if (!ws.length) return res;
    var whole = ws.join(' ');
    if (whole in dict.byWord) { res.entry = entryOf(dict.rows[dict.byWord[whole]], dict.byWord[whole]); return res; }
    if (ws.length === 1) {
      var at = one(dict, ws[0]);
      if (at > -1) res.entry = entryOf(dict.rows[at], at);
      return res;
    }
    var taken = {};
    for (var i = 0; i < ws.length && res.found.length < 8;) {
      var hit = -1, len = 0;
      for (var n = Math.min(RUN_MAX, ws.length - i); n >= 2 && hit < 0; n--) {
        var run = ws.slice(i, i + n).join(' ');
        if (run in dict.byWord) { hit = dict.byWord[run]; len = n; }
      }
      if (hit < 0 && ws[i].length > 2) { hit = one(dict, ws[i]); len = 1; }
      if (hit > -1 && !taken[hit]) { taken[hit] = true; res.found.push(entryOf(dict.rows[hit], hit)); }
      i += Math.max(len, 1);
    }
    return res;
  }

  /* Google's answer to translate_a/single: [sentences, dictionary, source].
     The dictionary part (dt=bd) is there only for a word or two. */
  function readGoogle(d) {
    if (!d || !d[0] || !d[0].length) throw new Error('Google Translate sent nothing back');
    var text = '';
    for (var i = 0; i < d[0].length; i++) if (d[0][i] && d[0][i][0]) text += d[0][i][0];
    if (!text.trim()) throw new Error('Google Translate sent nothing back');
    var alts = [];
    if (Array.isArray(d[1])) {
      for (var p = 0; p < d[1].length && alts.length < 4; p++) {
        var g = d[1][p];
        /* A short list is a word's meanings ("happy": hạnh phúc, sung sướng).
           A long one is everything any phrase with the word was ever turned
           into, in no order — "run" opens with đâm xuyên qua — and is left out. */
        if (!g || !g[0] || !Array.isArray(g[1]) || g[1].length > 8) continue;
        alts.push({ pos: String(g[0]), terms: g[1].slice(0, 5).map(String) });
      }
    }
    return { text: text.trim(), from: typeof d[2] === 'string' ? d[2] : '', alts: alts };
  }

  /* Long selections go in pieces: a GET has room for about two thousand
     characters, and sentences are where it can be cut without harm. */
  function pieces(text, size) {
    size = size || 1200;
    var out = [], cur = '';
    var parts = String(text).match(/[^.!?\n]+[.!?\n]*\s*/g) || [String(text)];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      while (p.length > size) { if (cur) { out.push(cur); cur = ''; } out.push(p.slice(0, size)); p = p.slice(size); }
      if ((cur + p).length > size) { out.push(cur); cur = ''; }
      cur += p;
    }
    if (cur) out.push(cur);
    return out;
  }

  /**
   * The lookup box, ranked the way the web page ranks it: the word itself,
   * then headwords starting with it, then a word inside a phrase starting with
   * it, then anywhere in the headword, and last the Vietnamese meanings — so
   * "hạnh phúc" finds "happy". A form like "carried" reaches "carry" when
   * nothing else does.
   */
  function search(dict, q, limit) {
    limit = limit || 30;
    if (!dict) return [];
    var k = norm(String(q || '').trim()).replace(/\s+/g, ' ');
    if (!k) return [];
    if (!dict.keys) {
      dict.keys = dict.rows.map(function (r) { return norm(r[0]); });
      dict.alts = dict.rows.map(function (r) { return (r[5] || []).map(norm); });
      dict.vis = dict.rows.map(function (r) { return norm(r[4].join(' | ')); });
      dict.means = dict.rows.map(function (r) {
        return norm(r[4].join(';')).split(/\s*[;\/]\s*/);
      });
    }
    /* The web page's ranks, one step at a time, left to right:
       0 the headword itself       1 another name it answers to, exactly
       2 headword starts with it   3 another name starts with it
       4 a word inside the headword starts with it
       5 a word inside another name starts with it
       6 anywhere in the headword
       7-9 by Vietnamese meaning: exactly, at the start, anywhere. */
    var vi = looksVietnamese(q);
    var via = {}, how = {};
    var buckets = [[], [], [], [], [], [], [], [], [], []];
    for (var i = 0; i < dict.rows.length; i++) {
      var w = dict.keys[i], s = -1;
      if (!vi) {
        if (w === k) s = 0;
        else if (w.lastIndexOf(k, 0) === 0) s = 2;
        else if (w.indexOf(' ' + k) > -1 || w.indexOf('-' + k) > -1) s = 4;
        else if (w.indexOf(k) > -1) s = 6;
        var al = dict.alts[i];
        for (var x = 0; x < al.length; x++) {
          var t = al[x] === k ? 1 : al[x].lastIndexOf(k, 0) === 0 ? 3
            : al[x].indexOf(' ' + k) > -1 ? 5 : -1;
          if (t > -1 && (s < 0 || t < s)) { s = t; via[i] = dict.rows[i][5][x]; }
        }
        if (s > -1) how[i] = via[i] ? 'alt' : 'head';
      }
      if (s < 0 && k.length > 1 && dict.vis[i].indexOf(k) > -1) {
        var ms = dict.means[i], best = 9;
        for (var m = 0; m < ms.length; m++) {
          var bare = ms[m].replace(/\([^)]*\)/g, ' ').replace(/[.\s]+/g, ' ').trim();
          if (bare === k) { best = 7; break; }
          if (bare.lastIndexOf(k, 0) === 0 || bare.split(/\s*,\s*/).indexOf(k) > -1) best = Math.min(best, 8);
        }
        s = best;
        how[i] = 'mean';
      }
      if (s > -1) buckets[s].push(i);
    }
    /* A form of a word ("carried") reaches its headword when nothing is
       spelt exactly that way. */
    var lemma = -1;
    if (!vi && !buckets[0].length) {
      lemma = one(dict, k);
      if (lemma > -1) { buckets[0].push(lemma); how[lemma] = 'head'; }
    }
    /* a→z within a rank, so "look at" comes before "lookout"; among words
       found by meaning, the one with fewest meanings first: "felicity"
       before "bed". */
    var az = function (a, b) { return dict.keys[a] < dict.keys[b] ? -1 : dict.keys[a] > dict.keys[b] ? 1 : 0; };
    var few = function (a, b) { return dict.means[a].length - dict.means[b].length || az(a, b); };
    for (var r = 1; r <= 6; r++) buckets[r].sort(az);
    for (r = 7; r <= 9; r++) buckets[r].sort(few);
    var out = [], seen = {};
    for (var b = 0; b < buckets.length && out.length < limit; b++) {
      for (var j = 0; j < buckets[b].length && out.length < limit; j++) {
        var n = buckets[b][j];
        if (seen[n]) continue;
        seen[n] = true;
        var e = entryOf(dict.rows[n], n);
        e.exact = b === 0;
        e.how = how[n];
        if (how[n] === 'alt') e.via = via[n];
        out.push(e);
      }
    }
    return out;
  }

  return {
    DATA_URL: DATA_URL, SITE_URL: SITE_URL,
    norm: norm, looksVietnamese: looksVietnamese, slim: slim, definitions: definitions, index: index,
    lemmas: lemmas, lookup: lookup, search: search, readGoogle: readGoogle, pieces: pieces
  };
})();

if (typeof module !== 'undefined') module.exports = EngrowDict;
