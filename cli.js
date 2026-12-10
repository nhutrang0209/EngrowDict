#!/usr/bin/env node
/* EngrowDict in a terminal.

     engrow                      the shelf, the passages and the dictionary
     engrow <word>               look one word up and exit
     engrow --sync               what ↻ does on the page: the sheet is read and
                                 published, and the new copy kept here
     engrow --sheet <Web App link> <key> [<Google Sheet link>]
                                 once: reach the sheet (its books, and Sync)

   `engrow` is this file, put on the PATH by `npm link` in the repo; `node
   cli.js` is the same thing. Reads what this repo already holds —
   docs/books/ and docs/data.json — and whatever a Sync brought down since,
   kept in ~/.engrowdict-data.json. Whichever of the two is newer is read, so
   neither `git pull` nor Sync has to be the one that is done. No dependencies.

   On the first screen, s syncs.

   Keys, everywhere: ↑ ↓ (or j k) move, Enter opens, q or Esc goes back,
   / looks a word up. In the reader: Space / PgDn and b / PgUp turn the page,
   n and p change chapter, g and G jump to the start and the end. Where you
   stopped in each chapter is kept in ~/.engrowdict-cli.json. */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');

const ROOT = __dirname;
const DOCS = path.join(ROOT, 'docs');
const PLACE_FILE = path.join(os.homedir(), '.engrowdict-cli.json');
/* The sheet's Web App link and key, and the books read out of it, so a book
   opened once opens again with no network. */
const CONF_FILE = path.join(os.homedir(), '.engrowdict-sheet.json');
const BOOK_CACHE = path.join(os.homedir(), '.engrowdict-books');
/* What the last Sync brought down: the notebook and the passages. */
const DATA_CACHE = path.join(os.homedir(), '.engrowdict-data.json');
const REPO = 'nhutrang0209/EngrowDict';

/* ---- the data ------------------------------------------------------------ */

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { return fallback; }
}

/* The repo's copy or the one Sync kept, whichever the sheet wrote later. */
function newer(a, b) {
  if (!a || !a.entries) return b;
  if (!b || !b.entries) return a;
  return String(a.at || '') > String(b.at || '') ? a : b;
}

let DATA = null;
function data() {
  if (!DATA) {
    DATA = newer(readJson(DATA_CACHE, null), readJson(path.join(DOCS, 'data.json'), null))
      || { entries: [], readings: [] };
  }
  return DATA;
}

/* The site's shelf and the sheet's, one shelf. A book in both is the
   sheet's: that is the copy the reader put there last. */
function shelf() {
  const site = readJson(path.join(DOCS, 'books', 'index.json'), []);
  const sheet = (readJson(CONF_FILE, {}).shelf || []).map(b => Object.assign({ fromSheet: true }, b));
  const seen = {};
  return sheet.concat(site).filter(b => !seen[b.slug] && (seen[b.slug] = true));
}

function bookText(slug) {
  return readJson(path.join(BOOK_CACHE, slug + '.json'), null)
    || readJson(path.join(DOCS, 'books', slug + '.json'), null);
}

/* ---- the sheet ------------------------------------------------------------ */

function sheetConf() { return readJson(CONF_FILE, {}); }

function callSheet(payload) {
  const c = sheetConf();
  if (!c.webApp || !c.key) return Promise.reject(new Error('no Web App link — run: engrow --sheet <link> <key>'));
  return fetch(c.webApp, {
    method: 'POST', redirect: 'follow',
    body: JSON.stringify(Object.assign({ key: c.key, sheet: c.sheetUrl || '' }, payload)),
  }).then(r => r.json()).then(res => {
    if (!res || !res.ok) throw new Error((res && res.error) || 'the sheet said no');
    return res;
  });
}

function saveConf(c) {
  try { fs.writeFileSync(CONF_FILE, JSON.stringify(c)); } catch (err) { /* read-only home */ }
}

/* Asked when the program starts, in the background: the shelf on screen is
   the one kept from last time until the answer comes. */
function refreshSheetShelf() {
  return callSheet({ action: 'bookshelf' }).then(res => {
    const c = sheetConf();
    c.shelf = res.books || [];
    saveConf(c);
    return c.shelf;
  });
}

/* ---- the questions on a passage ------------------------------------------

   Read with the page's own code, taken out of app.js, so a set is numbered
   here exactly as it is on the page — question 27 is question 27 on both —
   and an answer given in one is in the right box in the other. */
const QUIZ_PARTS = ['norm', 'TFNG', 'YNNG', 'SHORTHAND', 'QKINDS', 'NUMWORD', 'FIG_RE', 'BLANK_RE',
  'TAIL_RE', 'firstBox', 'boxesIn', 'wantsIn', 'qShape', 'letterAt', 'bankItem', 'ansOf',
  'blockOf', 'parseQuiz', 'quizMarks'];
let WEBQ = null;
function webQuiz() {
  if (WEBQ) return WEBQ;
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8').split(/\r?\n/);
  const grab = name => {
    const re = new RegExp('^  (function ' + name + '[(]|var ' + name + ' = )');
    const i = src.findIndex(l => re.test(l));
    if (i < 0) throw new Error('app.js has no ' + name);
    if (/;\s*(\/\/.*)?$/.test(src[i]) && !/[{[]\s*$/.test(src[i])) return src[i];
    let j = i + 1;
    while (j < src.length && !/^  [}\]];?\s*$/.test(src[j])) j++;
    return src.slice(i, j + 1).join('\n');
  };
  const box = {};
  vm.runInNewContext(QUIZ_PARTS.map(grab).join('\n')
    + '\nthis.Q = { parseQuiz: parseQuiz, quizMarks: quizMarks, norm: norm, ansOf: ansOf, SHORTHAND: SHORTHAND };', box);
  WEBQ = box.Q;
  return WEBQ;
}

/* The answers, kept the way the page keeps them: by passage title, with the
   time each set was last changed, so the newer of two copies wins. */
const ANS_FILE = path.join(os.homedir(), '.engrowdict-answers.json');
function ansStore() {
  const j = readJson(ANS_FILE, {});
  return { a: j.a || {}, at: j.at || {} };
}
function saveAns(st) {
  try { fs.writeFileSync(ANS_FILE, JSON.stringify(st)); } catch (err) { /* this run only */ }
}
const quizKeyOf = r => 't:' + webQuiz().norm(r.title);
function answerOf(r, n) { return (ansStore().a[quizKeyOf(r)] || {})[n] || ''; }
function keepAnswer(r, n, v) {
  const st = ansStore(), key = quizKeyOf(r);
  const mine = st.a[key] || (st.a[key] = {});
  if (v) mine[n] = v; else delete mine[n];
  if (!Object.keys(mine).length) delete st.a[key];
  st.at[key] = Date.now();
  saveAns(st);
}
/* What the sheet holds that is newer than what is here. */
function takeAnswers(there) {
  const st = ansStore();
  let got = 0;
  Object.keys(there || {}).forEach(title => {
    const key = 't:' + webQuiz().norm(title), one = there[title] || {};
    const when = Number(one.at) || 0;
    if (when <= (st.at[key] || 0)) return;
    const a = one.a && typeof one.a === 'object' ? one.a : {};
    if (Object.keys(a).length) st.a[key] = a; else delete st.a[key];
    st.at[key] = when;
    got++;
  });
  if (got) saveAns(st);
  return got;
}
/* This passage's answers, up to the sheet: what ⇡ does on the page. */
function sendAnswers(r) {
  const st = ansStore(), key = quizKeyOf(r);
  if (!st.at[key]) return Promise.resolve({ none: true });
  return callSheet({ action: 'answers', passage: r.title, answers: st.a[key] || {}, at: st.at[key] });
}

/* The questions, as lines of text a pane wide. Every blank is a box with its
   number, [7 ____] or [7 answer]; `on` is the one chosen. Returns the lines,
   and which line each question is on. */
function quizLines(set, r, width, on) {
  const out = [], where = {};
  const SP = '\u0002';                        // a space inside a box, so wrap keeps it whole
  /* TRUE / FALSE / NOT GIVEN, and YES / NO / NOT GIVEN, have no list of
     options under them the way a letter question does: an empty box says
     what goes in it, so the kind of question shows at a glance. */
  const ng = sl => !!sl && (sl.pick || []).includes('NOT GIVEN');
  const blank = sl => (ng(sl) ? (sl.pick.includes('YES') ? 'Y/N/NG' : 'T/F/NG') : '____');
  const boxOf = sl => '[' + sl.n + SP + (answerOf(r, sl.n) || blank(sl)).replace(/\s/g, SP) + ']';
  const partsText = parts => (parts || []).map(x => (typeof x === 'string' ? x : boxOf(x))).join('');
  const paint1 = line => line.replace(/\[(\d+)\u0002([^\]]*)\]/g, (m0, n, v) => {
    const t = '[' + n + ' ' + v.replace(/\u0002/g, ' ') + ']';
    const done = !/^(____|T\/F\/NG|Y\/N\/NG)$/.test(v);
    return Number(n) === on ? C.inverse(t) : done ? C.green(t) : C.yellow(t);
  });
  const put = (text, indent, style) => {
    const lead = ' '.repeat(indent || 0);
    wrap(text, Math.max(10, width - lead.length)).forEach(l => {
      const nums = [...l.matchAll(/\[(\d+)\u0002/g)].map(m => Number(m[1]));
      nums.forEach(n => { if (!(n in where)) where[n] = out.length; });
      out.push(lead + (style ? style(paint1(l)) : paint1(l)));
    });
  };
  set.tasks.forEach((t, ti) => {
    if (ti) out.push('');
    const first = t.slots[0] && t.slots[0].n, last = t.slots.length && t.slots[t.slots.length - 1].n;
    out.push(C.bold('Questions ' + (first === last ? first : first + '–' + last)));
    if (t.tell) put(t.tell, 0, C.dim);
    const kinds = t.slots.filter(ng);
    if (kinds.length) {
      const yn = kinds[0].pick.includes('YES');
      put(yn ? 'Answer YES, NO or NOT GIVEN — keys y n g, or ← →'
        : 'Answer TRUE, FALSE or NOT GIVEN — keys t f n, or ← →', 0, C.cyan);
    }
    if (t.bank.length) {
      if (t.bank.every(b => !b.text)) put('Choose from: ' + t.bank.map(b => b.letter).join(' '), 0, C.cyan);
      else t.bank.forEach(b => put(b.letter + '  ' + b.text, 2, C.cyan));
    }
    out.push('');
    t.rows.forEach(row => {
      if (row.kind === 'h') put(row.parts.join(''), 0, C.bold);
      else if (row.kind === 'img') put('[a figure — open this set on the page to see it' + (row.cap ? ': ' + row.cap : '') + ']', 0, C.dim);
      else if (row.kind === 'tr') put(row.cells.map(partsText).join('  │  '), 0);
      else if (row.kind === 'q') {
        put((row.slot ? boxOf(row.slot) + ' ' : '') + partsText(row.parts), 0);
        (row.opts || []).forEach((o, i) => put(String.fromCharCode(65 + i) + '. ' + o, 5, C.dim));
      } else if (row.kind === 'many') {
        if (row.parts && row.parts.join('').trim()) put(row.parts.join(''), 0);
        (row.opts || []).forEach((o, i) => put(String.fromCharCode(65 + i) + '. ' + o, 3, C.dim));
        put(row.slots.map(boxOf).join(' '), 0);
      } else {
        put((row.kind === 'li' ? '• ' : '') + partsText(row.parts), row.kind === 'li' ? 1 : 0);
      }
    });
  });
  return { lines: out, where };
}

/* What a typed answer means, given what the question chooses from: a letter
   from its set, or T / F / NG for TRUE / FALSE / NOT GIVEN. Null if it is
   none of them. */
function pickValue(slot, typed) {
  const v = String(typed || '').trim();
  if (!v || !slot.pick || !slot.pick.length) return v;
  const up = v.toUpperCase();
  const hit = slot.pick.find(o => o.toUpperCase() === up)
    || slot.pick.find(o => o === webQuiz().SHORTHAND[up]);
  return hit || null;
}

/* ---- Sync, as ↻ on the page does it ----------------------------------------

   The sheet reads itself and publishes data.json to GitHub; the new copy is
   then fetched from GitHub — the raw file first, which is there as soon as
   the commit is, and the site second — until it carries the stamp the sheet
   said it wrote. A sheet with no repo set up sends the data back itself. */
const SYNC_WAITS = [3000, 4000, 5000, 8000, 10000, 15000, 15000, 20000];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function publishedCopy(stamp, want, say) {
  const urls = [
    'https://raw.githubusercontent.com/' + REPO + '/main/docs/data.json',
    'https://' + REPO.split('/')[0].toLowerCase() + '.github.io/' + REPO.split('/')[1] + '/data.json',
  ];
  for (let t = 0; t <= SYNC_WAITS.length; t++) {
    for (const u of urls) {
      try {
        const r = await fetch(u + '?ts=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) continue;
        const got = await r.json();
        if (stamp ? got.at === stamp : got.entries && got.entries.length === want) return got;
      } catch (err) { /* the other one, or the next round */ }
    }
    if (t === SYNC_WAITS.length) break;
    say('Published. Waiting for GitHub to serve the new copy…');
    await sleep(SYNC_WAITS[t]);
  }
  throw new Error('the sheet published, but GitHub is still serving the old copy — try again in a minute');
}

async function syncAll(say) {
  say('Reading the sheet… (it takes the sheet a while)');
  const res = await callSheet({ action: 'sync' });
  let fresh, how;
  if (res.published) {
    fresh = await publishedCopy(res.at, res.entries, say);
    how = 'published';
  } else if (res.data && res.data.entries) {
    fresh = res.data;
    fresh.at = fresh.at || new Date().toISOString();
    how = 'read straight from the sheet' + (res.error ? ' (' + res.error + ')' : '');
  } else {
    throw new Error(res.error || 'the sheet sent nothing back');
  }
  try { fs.writeFileSync(DATA_CACHE, JSON.stringify(fresh)); } catch (err) { /* kept for this run only */ }
  DATA = fresh;
  say('Asking the sheet for its books and the answers…');
  const books = await refreshSheetShelf().catch(() => null);
  let there = null;
  const answers = await callSheet({ action: 'getanswers' })
    .then(res => { there = res.answers || {}; return takeAnswers(there); }, () => 0);
  /* And the other way: answers given here that the sheet has an older copy
     of, or none, go up, so Sync is both directions as it is on the page. */
  let sent = 0;
  if (there) {
    const st = ansStore(), theirs = {};
    Object.keys(there).forEach(t => { theirs['t:' + webQuiz().norm(t)] = Number((there[t] || {}).at) || 0; });
    const mine = (fresh.readings || []).filter(r => r && r.title && (st.at[quizKeyOf(r)] || 0) > (theirs[quizKeyOf(r)] || 0));
    if (mine.length) say('Sending the answers given here…');
    for (const r of mine) {
      const res = await sendAnswers(r).catch(() => null);
      if (res && !res.none && !res.stale && !res.error) sent++;
    }
  }
  return fresh.entries.length.toLocaleString('en-US') + ' entries, '
    + (fresh.readings || []).length + ' passages ' + how
    + (books ? ' · ' + books.length + ' book(s) in the sheet' : '')
    + (answers ? ' · answers to ' + answers + ' passage(s) brought down' : '')
    + (sent ? ' · answers to ' + sent + ' passage(s) sent up' : '');
}

function fetchSheetBook(slug) {
  return callSheet({ action: 'getbook', slug }).then(res => {
    try {
      fs.mkdirSync(BOOK_CACHE, { recursive: true });
      fs.writeFileSync(path.join(BOOK_CACHE, slug + '.json'), JSON.stringify(res.book));
    } catch (err) { /* it is read from the sheet again next time */ }
    return res.book;
  });
}

/* Vietnamese without its marks, so `mui dat` finds what `mùi đất` does. */
function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').trim();
}

/* A book read out of a PDF arrives a printed line at a time: "a single man
   in" / "possession of a good fortune". A line that does not end a sentence,
   followed by one that starts in lower case, is the same paragraph. */
function joinLines(paras) {
  const out = [];
  for (const raw of paras) {
    const t = String(typeof raw === 'string' ? raw : raw.text || '').trim();
    if (!t) continue;
    const prev = out[out.length - 1];
    if (prev && !/[.!?:;"”’)\]]$/.test(prev) && /^[a-z(,;]/.test(t)) {
      out[out.length - 1] = prev + ' ' + t;
    } else {
      out.push(t);
    }
  }
  return out;
}

/* ---- looking a word up ---------------------------------------------------- */

function lookup(q, limit) {
  const want = norm(q);
  if (!want) return [];
  const entries = data().entries;
  const exact = [], starts = [], inside = [];
  for (const e of entries) {
    const w = norm(e.word);
    if (w === want) exact.push(e);
    else if (w.startsWith(want)) starts.push(e);
    else if (want.length > 2 && e.senses && e.senses.some(s => norm(s.vi).includes(want))) inside.push(e);
  }
  starts.sort((a, b) => a.word.length - b.word.length);
  // a meaning that is the whole of what was typed beats one that merely holds it
  const viRank = e => Math.min(...e.senses.map(s => {
    const v = norm(s.vi);
    return v === want ? 0 : v.startsWith(want) ? 1 : v.includes(want) ? 2 + v.length / 1000 : 9;
  }));
  inside.sort((a, b) => viRank(a) - viRank(b));
  return exact.concat(starts, inside).slice(0, limit || 8);
}

function entryLines(e, width) {
  const lines = [];
  let head = C.bold(e.word);
  if (e.pos) head += ' ' + C.dim(e.pos + '.');
  if (e.ipa) head += ' ' + C.cyan(e.ipa);
  lines.push(head);
  (e.senses || []).forEach((s, i) => {
    const n = e.senses.length > 1 ? (i + 1) + '. ' : '';
    if (s.vi) {
      wrap(s.vi, width - 2 - n.length).forEach((l, k) =>
        lines.push('  ' + (k ? ' '.repeat(n.length) : n) + C.green(l)));
    }
    if (s.def) wrap(s.def, width - 4).forEach(l => lines.push('    ' + C.dim(l)));
    (s.eg || []).slice(0, 2).forEach(x => wrap('“' + x + '”', width - 4).forEach(l => lines.push('    ' + C.italic(l))));
  });
  return lines;
}

/* ---- the screen ----------------------------------------------------------- */

const tty = process.stdout.isTTY;
const esc = code => s => (tty ? '\x1b[' + code + 'm' + s + '\x1b[0m' : s);
const C = {
  bold: esc('1'), dim: esc('2'), italic: esc('3'), inverse: esc('7'),
  cyan: esc('36'), green: esc('32'), yellow: esc('33'), red: esc('31'),
};

/* Asked of the console each time rather than remembered: a window resized
   while nothing was being typed did not always say so, and the page went on
   being drawn at the old width, its ends cut off. */
function size() {
  try {
    if (process.stdout.getWindowSize) {
      const [c, r] = process.stdout.getWindowSize();
      if (c > 0 && r > 0) return { cols: c, rows: r };
    }
  } catch (err) { /* not a console */ }
  return { cols: process.stdout.columns || 80, rows: process.stdout.rows || 24 };
}

/* Word wrap to a width. Words longer than the line are cut, not lost. */
function wrap(text, width) {
  const out = [];
  let line = '';
  for (let word of String(text).split(/\s+/)) {
    if (!word) continue;
    while (word.length > width) {
      if (line) { out.push(line); line = ''; }
      out.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ' ' + word;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

/* Both edges straight, the way a printed page is: the spaces a line is short
   by go between its words, from the left. Not the last line of a paragraph,
   and not a line so short that its words would stand a field apart. */
function justify(line, width) {
  const words = line.split(' ');
  const gaps = words.length - 1;
  const extra = width - line.length;
  if (gaps < 1 || extra <= 0 || extra > gaps * 3) return line;
  const each = Math.floor(extra / gaps), more = extra % gaps;
  return words.map((w, i) => (i < gaps ? w + ' '.repeat(1 + each + (i < more ? 1 : 0)) : w)).join('');
}

const plain = t => String(t).replace(/\x1b\[[0-9;]*m/g, '');

/* The word under a column of a line: letters, and an apostrophe or hyphen
   inside one. */
function wordAt(line, col) {
  const t = plain(line);
  const isW = c => /[A-Za-zÀ-ỹ'’-]/.test(c || '');
  if (!isW(t[col])) return '';
  let a = col, b = col;
  while (a > 0 && isW(t[a - 1])) a--;
  while (b < t.length - 1 && isW(t[b + 1])) b++;
  return t.slice(a, b + 1).replace(/^['’-]+|['’-]+$/g, '');
}

/* What a word in running text might be in the notebook: "lived" is "live",
   "parties" is "party", "hobbits'" is "hobbit". */
function baseForms(w) {
  const x = w.toLowerCase().replace(/’/g, "'").replace(/'s$/, '');
  const out = [x];
  const add = f => { if (f.length > 1 && out.indexOf(f) < 0) out.push(f); };
  if (/ies$/.test(x)) add(x.slice(0, -3) + 'y');
  if (/ied$/.test(x)) add(x.slice(0, -3) + 'y');
  if (/es$/.test(x)) add(x.slice(0, -2));
  if (/s$/.test(x)) add(x.slice(0, -1));
  if (/ed$/.test(x)) { add(x.slice(0, -2)); add(x.slice(0, -1)); }
  if (/ing$/.test(x)) { add(x.slice(0, -3)); add(x.slice(0, -3) + 'e'); }
  if (/(.)\1(ed|ing)$/.test(x)) add(x.replace(/(.)\1(ed|ing)$/, '$1'));
  if (/ly$/.test(x)) add(x.slice(0, -2));
  if (/er$|est$/.test(x)) add(x.replace(/(er|est)$/, ''));
  return out;
}

/* The sentence around the n-th word of a paragraph. */
function sentenceAround(para, n) {
  const words = String(para).split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  n = Math.max(0, Math.min(n, words.length - 1));
  const ends = w => /[.!?…]["”’)\]]*$/.test(w);
  let a = n, b = n;
  while (a > 0 && !ends(words[a - 1])) a--;
  while (b < words.length - 1 && !ends(words[b])) b++;
  return words.slice(a, b + 1).join(' ');
}

function notebookFor(word) {
  const seen = new Set(), out = [];
  for (const f of baseForms(word)) {
    for (const e of lookup(f, 8)) {
      if (norm(e.word) === norm(f) && !seen.has(e)) { seen.add(e); out.push(e); }
    }
  }
  return out.slice(0, 3);
}

/* Google Translate, the free endpoint the page uses: the word's Vietnamese,
   and for a single word the dictionary's other readings by part of speech. */
function googleVi(text) {
  const u = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&dt=bd&q='
    + encodeURIComponent(text);
  return fetch(u).then(r => r.json()).then(j => ({
    vi: (j[0] || []).map(x => x[0]).join(''),
    more: (j[1] || []).map(b => b[0] + ': ' + (b[1] || []).slice(0, 5).join(', ')),
  }));
}

/* The card under the page for a word: the notebook first, Google beside it.
   `redraw` is called when Google answers. */
function wordCard(word, width, typed, redraw) {
  /* More than one word is a phrase or a sentence: the notebook is asked for
     it whole (an idiom, a phrasal verb), and otherwise it is shown as it
     reads, with Google's Vietnamese under it. */
  const long = /\s/.test(word.trim());
  const hits = long ? lookup(word, 8).filter(e => norm(e.word) === norm(word)).slice(0, 2)
    : typed ? lookup(word, 3) : notebookFor(word);
  const card = { word, lines: [] };
  const build = g => {
    const out = [];
    if (hits.length) hits.forEach(e => entryLines(e, width).forEach(l => out.push(l)));
    else if (long) wrap(word, width - 2).forEach(l => out.push('  ' + C.dim(l)));
    else out.push(C.bold(word) + C.dim('  — not in the notebook'));
    if (g === undefined) out.push(C.dim('  Google: …'));
    else if (g) {
      wrap(g.vi, width - 10).forEach((l, i) => out.push((i ? '          ' : C.dim('  Google: ')) + C.yellow(l)));
      g.more.forEach(m => wrap(m, width - 4).forEach(l => out.push('    ' + C.dim(l))));
    }
    out.push(C.dim(long || typed ? 'Esc, Enter or a click elsewhere closes this'
      : 't: the whole sentence · Esc, Enter or a click elsewhere closes this'));
    card.lines = out.slice(0, Math.max(4, Math.floor(size().rows / 2)));
  };
  build(undefined);
  googleVi(word).then(g => { build(g); redraw(card); }, () => { build(null); redraw(card); });
  return card;
}

function paint(lines, status) {
  const { rows } = size();
  const body = lines.slice(0, rows - 1);
  while (body.length < rows - 1) body.push('');
  process.stdout.write('\x1b[H\x1b[2J' + body.join('\n') + '\n' + C.inverse(' ' + status + ' '));
}

/* ---- keys ----------------------------------------------------------------- */

let onKey = null;
let onMouse = null;          // while a line is typed: a click, for the screen to place
function keyName(buf) {
  const s = buf.toString('utf8');
  const map = {
    '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left',
    '\x1b[5~': 'pgup', '\x1b[6~': 'pgdn', '\x1b[H': 'home', '\x1b[F': 'end',
    '\x1b[1~': 'home', '\x1b[4~': 'end', '\r': 'enter', '\n': 'enter',
    '\x1b': 'esc', '\x7f': 'backspace', '\b': 'backspace', '\x03': 'ctrl-c', ' ': 'space',
  };
  return map[s] || s;
}

/* A line typed at the foot of the screen: the word to look up. */
function ask(prompt, done, start, opts) {
  opts = opts || {};
  let typed = start || '';
  const draw = () => {
    const row = opts.row ? opts.row() : size().rows;
    process.stdout.write('\x1b[' + row + ';1H\x1b[2K' + C.yellow(prompt) + typed
      + (opts.hint && !typed ? C.dim(opts.hint) : '') + '\x1b[?25h'
      + '\x1b[' + row + ';' + (plain(prompt).length + typed.length + 1) + 'H');
  };
  /* Each letter typed, the screen is told, so it can show what the letters
     so far would find, the way the page's search box does. */
  const changed = () => { if (opts.live) opts.live(typed); draw(); };
  changed();
  let over = false;
  const end = v => { over = true; onKey = null; onMouse = null; process.stdout.write('\x1b[?25l'); done(v); };
  // the keys that have names are not letters to type
  const named = ['up', 'down', 'left', 'right', 'pgup', 'pgdn', 'home', 'end', 'ctrl-c'];
  /* The screen may take a key first (the arrows through what it suggests)
     and a click, and end the typing with a word of its own. */
  if (opts.click) onMouse = (x, y) => opts.click(x, y, end);
  onKey = k => {
    if (opts.keys && opts.keys(k, end, typed)) { if (!over) draw(); return; }
    if (k === 'enter') return end(typed.trim());
    if (k === 'esc') return end('');
    if (k === 'backspace') typed = typed.slice(0, -1);
    else if (k === 'space') typed += ' ';
    else if (named.includes(k)) return;
    else if (k.length >= 1 && !k.startsWith('\x1b') && k >= ' ') typed += k;
    changed();
  };
}

/* What the search box shows under it while a word is being typed: one line
   an entry, the word and its first Vietnamese. */
function suggestions(q, width, n, pick, hits) {
  return (hits || lookup(q, n || 6)).map((e, i) => {
    const vi = (e.senses || []).map(x => x.vi).filter(Boolean).slice(0, 2).join('; ');
    const head = C.bold(e.word) + (e.pos ? ' ' + C.dim(e.pos + '.') : '');
    const room = Math.max(0, width - plain(head).length - 4);
    const line = head + '  ' + C.green(vi.length > room ? vi.slice(0, Math.max(0, room - 1)) + '…' : vi);
    return i === pick ? C.cyan('› ') + C.inverse(plain(line)) : '  ' + line;
  });
}

/* ---- the places the reader goes ------------------------------------------- */

const stack = [];
function go(screen) { stack.push(screen); screen.draw(); }
function back() {
  stack.pop();
  if (!stack.length) quit();
  else stack[stack.length - 1].draw();
}
function top() { return stack[stack.length - 1]; }

/* A list to pick from: the shelf, a book's contents, the passages. */
function listScreen(title, items, open) {
  let at = 0, first = 0;
  const s = {
    click(x, y) {
      const k = first + (y - 3);            // the title, a blank line, then the rows
      if (y >= 3 && k < items.length) { at = k; s.draw(); open(items[at], at); }
    },
    draw() {
      const { cols, rows } = size();
      const room = rows - 4;
      if (at < first) first = at;
      if (at >= first + room) first = at - room + 1;
      const lines = [C.bold(title), ''];
      items.slice(first, first + room).forEach((it, i) => {
        const k = first + i;
        const label = (String(k + 1).padStart(3) + '  ' + it.label).slice(0, cols - 2);
        const note = it.note ? C.dim('  ' + it.note) : '';
        lines.push(k === at ? C.inverse(label) + note : label + note);
      });
      paint(lines, '↑↓ move · Enter open · / look up · q back');
    },
    key(k) {
      if (k === 'up' || k === 'k') at = Math.max(0, at - 1);
      else if (k === 'down' || k === 'j') at = Math.min(items.length - 1, at + 1);
      else if (k === 'pgdn' || k === 'space') at = Math.min(items.length - 1, at + size().rows - 5);
      else if (k === 'pgup') at = Math.max(0, at - size().rows + 5);
      else if (k === 'enter' && items[at]) { open(items[at], at); return; }
      else if (/^[1-9]$/.test(k)) {
        // a number goes to that row; a second digit right after makes it two
        const n = Number(k) - 1;
        if (n < items.length) at = n;
      }
      s.draw();
    },
  };
  return s;
}

function readPlaces() { return readJson(PLACE_FILE, {}); }
function keepPlace(id, line) {
  const all = readPlaces();
  all[id] = line;
  try { fs.writeFileSync(PLACE_FILE, JSON.stringify(all)); } catch (err) { /* read-only home */ }
}

/* The reader's own marks on what they read, as the page keeps them: one mark
   a passage or chapter, where you stopped, {p, at}; and highlights, as many as
   it deserves, {p, from, to}. A paragraph and characters into it, so they stay
   on the same words at any width. */
const MARK_FILE = path.join(os.homedir(), '.engrowdict-marks.json');
function readMarks() {
  const m = readJson(MARK_FILE, {});
  return { mark: m.mark || {}, hl: m.hl || {} };
}
function writeMarks(m) {
  try { fs.writeFileSync(MARK_FILE, JSON.stringify(m)); } catch (err) { /* read-only home */ }
}
function markOf(id) { return readMarks().mark[id] || null; }
function keepMark(id, at) {
  const m = readMarks();
  if (at) m.mark[id] = at; else delete m.mark[id];
  writeMarks(m);
}
function hilitesOf(id) { return readMarks().hl[id] || []; }
/* Sorted, and anything that touches or overlaps made one, so a stretch
   highlighted twice is one highlight and the word after one grows it. */
function packRanges(list) {
  const out = [];
  list.slice().sort((a, b) => a.p - b.p || a.from - b.from).forEach(r => {
    const last = out[out.length - 1];
    if (last && last.p === r.p && r.from <= last.to + 1) last.to = Math.max(last.to, r.to);
    else out.push({ p: r.p, from: r.from, to: r.to });
  });
  return out;
}
function keepHilites(id, list) {
  const m = readMarks();
  if (list.length) m.hl[id] = packRanges(list); else delete m.hl[id];
  writeMarks(m);
}

/* A chapter or a passage, a screen at a time. */
function readerScreen(doc) {
  // doc: { id, title, meta, paras, prev(), next() }
  let lines = [], at = 0, width = 0, popup = null;
  /* The questions: beside the passage in a window wide enough for both, in
     its place in one that is not, Tab going from one to the other. */
  let quiz = null;                // { set, on, top, focus, msg }
  const split = () => !!quiz && size().cols >= 110;
  const showText = () => !quiz || split() || quiz.focus === 'text';
  /* How much of the window the passage takes when the questions are beside
     it: [ and ] move the divider, and so does dragging it; kept for next time. */
  const ratio = () => Math.min(0.8, Math.max(0.25, Number(readPlaces()['@split']) || 0.55));
  const setRatio = v => keepPlace('@split', Math.round(Math.min(0.8, Math.max(0.25, v)) * 100) / 100);
  const textCols = () => (split() ? Math.floor(size().cols * ratio()) - 2 : size().cols);
  function layout() {
    const cols = textCols();
    /* The whole window by default; w narrows it to a column a line of which
       the eye can follow back, and the choice is kept for next time. */
    width = split() ? Math.max(20, cols - 2)
      : readPlaces()['@narrow'] ? Math.min(cols - 4, 88) : Math.max(20, cols - 4);
    lines = ['', C.bold(doc.title), C.dim(doc.meta), ''];
    from = [null, null, null, null];
    doc.paras.forEach((p, k) => {
      const ls = wrap(p, width);
      let before = 0;                       // words of the paragraph on the lines above
      ls.forEach((l, i) => {
        lines.push(i < ls.length - 1 ? justify(l, width) : l);
        from.push({ p: k, before });
        before += l.split(' ').filter(Boolean).length;
      });
      lines.push('');
      from.push(null);
    });
  }
  let from = [];                            // for each line: its paragraph, and the words before it
  let card = null, shownPad = 0, shownRoom = 0, clicked = null, sel = null;
  const spot = (x, y) => ({ r: at + Math.max(0, Math.min(y - 1, shownRoom - 1)), c: Math.max(0, x - 1 - shownPad) });
  const order = (a, b) => (a.r < b.r || (a.r === b.r && a.c <= b.c) ? [a, b] : [b, a]);
  /* The text between two places on the page, the way it reads: the spaces a
     justified line was spread with closed up again. */
  const between = (a, b) => {
    const [p, q] = order(a, b);
    const out = [];
    for (let r = p.r; r <= q.r; r++) {
      const t = plain(lines[r] || '');
      out.push(t.slice(r === p.r ? p.c : 0, r === q.r ? q.c + 1 : t.length));
    }
    return out.join(' ').replace(/\s+/g, ' ').trim();
  };
  /* ---- the mark and the highlights: a place on the screen as a paragraph and
     a character of it, and back. The words of a line are the paragraph's words
     from `before` on, whatever spaces justifying put between them. */
  let hls = hilitesOf(doc.id), mark = markOf(doc.id), note = '';
  let lastSpot = null, dragged = null;      // what the open card was opened on
  const paraWords = [];
  const wordsOfPara = p => paraWords[p] || (paraWords[p] = [...String(doc.paras[p]).matchAll(/\S+/g)]
    .map(m => ({ s: m.index, e: m.index + m[0].length })));
  const tokens = r => [...plain(lines[r] || '').matchAll(/\S+/g)].map(m => ({ a: m.index, b: m.index + m[0].length }));
  const charAt = (r, c) => {
    const f = from[r];
    if (!f) return null;
    const ts = tokens(r);
    if (!ts.length) return null;
    let k = ts.findIndex(t => c >= t.a && c < t.b);
    if (k < 0) { k = ts.filter(t => t.a <= c).length - 1; if (k < 0) k = 0; else c = ts[k].b - 1; }
    const w = wordsOfPara(f.p)[f.before + k];
    if (!w) return null;
    return { p: f.p, ch: w.s + Math.min(Math.max(0, c - ts[k].a), w.e - w.s - 1) };
  };
  /* Two places on the screen as the highlights they make, one a paragraph. */
  const rangesBetween = (a, b) => {
    const [p, q] = order(a, b);
    const by = {};
    for (let r = p.r; r <= q.r; r++) {
      if (!from[r]) continue;
      const len = plain(lines[r]).length;
      const x = charAt(r, r === p.r ? p.c : 0), y = charAt(r, r === q.r ? q.c : len - 1);
      if (!x || !y) continue;
      const g = by[x.p] || (by[x.p] = { p: x.p, from: x.ch, to: y.ch + 1 });
      g.from = Math.min(g.from, x.ch); g.to = Math.max(g.to, y.ch + 1);
    }
    return Object.values(by).filter(g => g.to > g.from);
  };
  const hlAt = pt => pt && hls.find(h => h.p === pt.p && pt.ch >= h.from && pt.ch < h.to);
  const saveHls = () => { hls = packRanges(hls); keepHilites(doc.id, hls); };
  /* H on a word: a highlight there comes off, whole; otherwise the word, or the
     stretch chosen, goes on. */
  const highlight = (a, b, word) => {
    const was = word ? hlAt(charAt(a.r, a.c)) : null;
    if (was) { hls = hls.filter(h => h !== was); note = 'Highlight taken off.'; }
    else {
      const add = rangesBetween(a, b);
      if (!add.length) return;
      hls = hls.concat(add);
      note = 'Highlighted. H on it again takes it off.';
    }
    saveHls();
  };
  const wordSpan = (r, c) => {
    const t = tokens(r).find(t => c >= t.a && c < t.b);
    return t ? [{ r, c: t.a }, { r, c: t.b - 1 }] : [{ r, c }, { r, c }];
  };
  /* For drawing: which columns of a line are washed, and where the mark sits. */
  const washOf = r => {
    const f = from[r];
    const cols = new Set();
    if (!f) return cols;
    const mine = hls.filter(h => h.p === f.p);
    if (!mine.length) return cols;
    const ws = wordsOfPara(f.p), ts = tokens(r);
    const lit = ch => mine.some(h => ch >= h.from && ch < h.to);
    ts.forEach((t, k) => {
      const w = ws[f.before + k];
      if (!w) return;
      for (let c = t.a; c < t.b; c++) if (lit(w.s + c - t.a)) cols.add(c);
      const nt = ts[k + 1], nw = ws[f.before + k + 1];
      if (nt && nw && lit(w.e) && lit(nw.s - 1)) for (let c = t.b; c < nt.a; c++) cols.add(c);
    });
    return cols;
  };
  const markOn = r => {
    const f = from[r];
    if (!mark || !f || f.p !== mark.p) return null;
    const ws = wordsOfPara(f.p);
    const ts = tokens(r);
    const k = ts.findIndex((t, i) => { const w = ws[f.before + i]; return w && mark.at >= w.s && mark.at < w.e + 1; });
    return k < 0 ? null : ts[k];
  };
  const markRow = () => {
    if (!mark) return -1;
    for (let r = 0; r < lines.length; r++) if (markOn(r)) return r;
    return -1;
  };
  /* m: the mark where you stopped, at the word chosen or the top of the
     screen; m on the mark takes it off. */
  const placeMark = () => {
    let r, c;
    if (cur) { r = cur.r; c = (curWord() || { a: cur.c }).a; }
    else { r = textRows().find(x => x >= at); c = 0; if (r === undefined) return; }
    const pt = charAt(r, c);
    if (!pt) return;
    const t = markOn(r);
    if (t && c >= t.a && c < t.b) { mark = null; keepMark(doc.id, null); note = 'Mark taken off.'; return; }
    mark = { p: pt.p, at: pt.ch };
    keepMark(doc.id, mark);
    note = 'Marked: you read to here. \' comes back to it, m on it takes it off.';
  };
  const ESC = codes => s => (tty ? '\x1b[' + codes + 'm' + s + '\x1b[0m' : s);
  const WASH = ESC('30;43'), UNDER = ESC('4;36');
  const open = (word, typed) => {
    card = wordCard(word, width, typed, c => { if (card === c && top() === s) s.draw(); });
    popup = card.lines;
    s.draw();
  };
  /* A word chosen from the keyboard, for terminals that keep the mouse to
     themselves. Enter puts it on the first word on screen; the arrows move it
     a word or a line; Enter again looks the word up; t translates its
     sentence; v holds one end so the arrows choose a stretch to translate. */
  let cur = null, anchor = null;
  const wordsOn = r => (from[r] ? [...plain(lines[r] || '').matchAll(/[A-Za-zÀ-ỹ0-9'’-]+/g)]
    .map(m => ({ a: m.index, b: m.index + m[0].length - 1 })) : []);
  const textRows = () => from.map((f, i) => (f ? i : -1)).filter(i => i > -1);
  const startCursor = () => {
    const rows = textRows().filter(r => r >= at);
    if (!rows.length) return;
    const w = wordsOn(rows[0])[0];
    cur = { r: rows[0], c: w ? w.a : 0 };
    anchor = null;
  };
  const curWord = () => wordsOn(cur.r).find(w => cur.c >= w.a && cur.c <= w.b) || wordsOn(cur.r)[0];
  const moveCursor = k => {
    const ws = wordsOn(cur.r), i = ws.findIndex(w => cur.c >= w.a && cur.c <= w.b);
    const rows = textRows(), ri = rows.indexOf(cur.r);
    if (k === 'right' || k === 'l') {
      if (i < ws.length - 1) cur.c = ws[i + 1].a;
      else if (ri < rows.length - 1) { cur.r = rows[ri + 1]; cur.c = (wordsOn(cur.r)[0] || { a: 0 }).a; }
    } else if (k === 'left' || k === 'h') {
      if (i > 0) cur.c = ws[i - 1].a;
      else if (ri > 0) { cur.r = rows[ri - 1]; const l = wordsOn(cur.r); cur.c = (l[l.length - 1] || { a: 0 }).a; }
    } else if (k === 'down' || k === 'j' || k === 'up' || k === 'k') {
      const to = rows[ri + (k === 'down' || k === 'j' ? 1 : -1)];
      if (to === undefined) return;
      // the word nearest the same column on the next line
      const l = wordsOn(to);
      const near = l.reduce((best, w) => (Math.abs(w.a - cur.c) < Math.abs(best.a - cur.c) ? w : best), l[0] || { a: 0 });
      cur.r = to; cur.c = near.a;
    }
    // keep it on the screen
    if (cur.r < at) at = cur.r;
    if (cur.r >= at + shownRoom) at = cur.r - shownRoom + 1;
  };
  const cursorEnd = () => { const w = curWord(); return { r: cur.r, c: w ? w.b : cur.c }; };
  const lookAtCursor = () => {
    if (anchor) {
      const text = between(anchor, cursorEnd());
      anchor = null;
      clicked = null;
      if (text) open(text, false);
      return;
    }
    const w = curWord();
    if (!w) return;
    const word = plain(lines[cur.r]).slice(w.a, w.b + 1).replace(/^['’-]+|['’-]+$/g, '');
    const n = plain(lines[cur.r]).slice(0, w.a + 1).split(' ').filter(Boolean).length - 1;
    clicked = { p: from[cur.r].p, n: from[cur.r].before + n };
    open(word, false);
  };
  const r0 = doc.reading;
  let searching = false, popupAt = 0;
  /* The answers given since the page opened, or since they last went up:
     > sends them, and putting the questions away sends them too, so they
     reach the sheet without anyone having to remember. */
  let sentAt = r0 ? (ansStore().at[quizKeyOf(r0)] || 0) : 0, sentNote = '';
  const unsent = () => !!r0 && (ansStore().at[quizKeyOf(r0)] || 0) > sentAt;
  const sendQuietly = () => {
    if (!unsent()) return;
    const at0 = ansStore().at[quizKeyOf(r0)] || 0;
    sendAnswers(r0).then(res => {
      if (res && !res.none && !res.stale) { sentAt = at0; note = 'Answers sent to the sheet.'; sentNote = 'sent ✓'; }
      else if (res && res.stale) note = 'The sheet has newer answers from another device — Sync (s on the first screen) brings them down.';
    }, err => { note = 'Answers not sent: ' + err.message + ' — > tries again, Sync sends them too.'; })
      .then(() => { if (top() === s) s.draw(); });
  };
  const search = () => {
    searching = true;
    card = null;
    /* What the letters so far find, and the one the arrows are on: Enter
       opens that one, or, with none chosen, what was typed. */
    let hits = [], pick = -1, typedNow = '';
    const show = () => {
      const w = Math.min(size().cols - 4, 100);
      popup = typedNow ? suggestions(typedNow, w, 6, pick, hits) : null;
      if (typedNow && !hits.length) popup = [C.dim('  nothing in the notebook starts with “' + typedNow + '” — Enter asks Google')];
      s.draw();
    };
    ask(' / ', q => {
      searching = false;
      popup = null;
      if (q) open(q, true);
      else s.draw();
    }, '', {
      row: () => size().rows - 1,
      hint: 'type a word, English or Vietnamese · ↑↓ or a click chooses · Enter shows it · Esc goes back',
      live: q => { typedNow = q; hits = q ? lookup(q, 6) : []; pick = -1; show(); },
      keys: (k, end) => {
        if (!hits.length) return false;
        if (k === 'down' || k === '\t') pick = (pick + 1) % hits.length;
        else if (k === 'up') pick = pick <= 0 ? hits.length - 1 : pick - 1;
        else if (k === 'enter' && pick > -1) { end(hits[pick].word); return true; }
        else return false;
        show();
        return true;
      },
      click: (x, y, end) => {
        const i = y - popupAt;
        if (i >= 0 && i < hits.length) end(hits[i].word);
      },
    });
  };
  const openQuiz = () => {
    if (!r0 || !r0.quiz) return false;
    let set;
    try { set = webQuiz().parseQuiz(r0.quiz, webQuiz().quizMarks(r0)); }
    catch (err) { quiz = null; popup = [C.red('The questions could not be read: ' + err.message)]; return true; }
    if (!set.slots.length) return false;
    const st = ansStore().a[quizKeyOf(r0)] || {};
    const firstOpen = set.slots.find(x => !st[x.n]) || set.slots[0];
    quiz = { set, on: firstOpen.n, top: 0, focus: 'quiz', msg: '' };
    return true;
  };
  const slotOf = n => quiz.set.slots.find(x => x.n === n);
  /* What answers the question the keys are on, said in the status line. */
  const howToAnswer = sl => {
    const p = (sl && sl.pick) || [];
    if (p.includes('NOT GIVEN')) return (p.includes('YES') ? 'y YES · n NO · g NOT GIVEN' : 't TRUE · f FALSE · n NOT GIVEN') + ' · ← → change';
    if (p.length) return 'a letter (' + p[0] + '–' + p[p.length - 1] + ') or ← → answers';
    return 'type the answer: a letter starts it, or Enter';
  };
  const answerQ = (sl, typed) => {
    const v = pickValue(sl, typed);
    if (v === null) { quiz.msg = C.red('  ' + sl.n + ': choose from ' + sl.pick.join(' / ')); return false; }
    keepAnswer(r0, sl.n, v);
    quiz.msg = '';
    return true;
  };
  const nextQ = d => {
    const ns = quiz.set.slots.map(x => x.n), i = ns.indexOf(quiz.on);
    quiz.on = ns[Math.max(0, Math.min(ns.length - 1, i + d))];
  };
  const typeQ = start => {
    const sl = slotOf(quiz.on);
    const hint = sl.pick && sl.pick.length
      ? ' (' + (sl.pick.length > 3 && sl.pick.every(o => o.length === 1)
        ? sl.pick[0] + '–' + sl.pick[sl.pick.length - 1] : sl.pick.join(' / ')) + ')' : '';
    ask(sl.n + hint + ': ', v => {
      if (v !== '' && answerQ(sl, v)) nextQ(1);
      s.draw();
    }, start === undefined ? answerOf(r0, sl.n) : start);
  };
  /* Keys while the questions have the focus. A letter is an answer where the
     question chooses from letters — t, f and n for TRUE, FALSE, NOT GIVEN
     too — and starts one being typed where it does not. */
  const quizKeyDown = k => {
    if (quiz.pick && qPickKey(k)) return;
    if (k === '*') { startQPick(); s.draw(); return; }
    if (k === '?') { const r = quiz.where && quiz.where[quiz.on]; const text = r !== undefined && qBlockText(r); if (text) open(text, false); return; }
    if (k === '[' || k === ']') { setRatio(ratio() + (k === ']' ? 0.05 : -0.05)); s.draw(); return; }
    const sl = slotOf(quiz.on);
    if (k === 'down' || k === 'j' && !(sl.pick || []).includes('J')) nextQ(1);
    else if (k === 'up' || k === 'k' && !(sl.pick || []).includes('K')) nextQ(-1);
    else if (k === 'pgdn' || k === 'space') nextQ(5);
    else if (k === 'pgup') nextQ(-5);
    else if ((k === 'left' || k === 'right') && sl.pick && sl.pick.length) {
      /* ← → walk the choices, and past the last one the box is empty again:
         TRUE, FALSE, NOT GIVEN, nothing; or A, B, C, D, nothing. */
      const ring = sl.pick.concat(['']);
      const i = ring.indexOf(answerOf(r0, sl.n) || '');
      keepAnswer(r0, sl.n, ring[(i + (k === 'right' ? 1 : ring.length - 1)) % ring.length]);
    }
    else if (k === 'enter') { typeQ(); return; }
    else if (k === '/') { search(); return; }
    else if (k === 'backspace' || k === '\x1b[3~') keepAnswer(r0, sl.n, '');
    else if (k === '>') {
      quiz.msg = C.dim('  sending the answers to the sheet…');
      s.draw();
      const at0 = ansStore().at[quizKeyOf(r0)] || 0;
      sendAnswers(r0).then(res => {
        if (!res.none && !res.stale) { sentAt = at0; sentNote = 'sent ✓'; }
        const m = res.none ? C.dim('  no answers here to send yet')
          : res.stale ? C.yellow('  the sheet has newer answers from another device — Sync (s on the first screen) brings them down')
          : C.green('  answers sent to the sheet');
        if (quiz) quiz.msg = m; else note = plain(m).trim();
      }, err => {
        const m = C.red('  not sent: ' + (/unknown request/i.test(err.message)
          ? 'the sheet\'s Apps Script is older than this — update it' : err.message));
        if (quiz) quiz.msg = m; else note = plain(m).trim();
      }).then(() => { if (top() === s) s.draw(); });
      return;
    } else if (k.length === 1 && /[A-Za-z0-9]/.test(k)) {
      if (sl.pick && sl.pick.length) {
        /* TRUE / FALSE / NOT GIVEN on one key each: t f n, or y n g where
           the choice is YES / NO / NOT GIVEN and n is taken by NO. */
        let v = k;
        if (sl.pick.includes('NOT GIVEN')) {
          v = { t: 'TRUE', f: 'FALSE', y: 'YES', g: 'NOT GIVEN',
                n: sl.pick.includes('NO') ? 'NO' : 'NOT GIVEN' }[k.toLowerCase()] || k;
        }
        if (answerQ(sl, v)) nextQ(1);
      } else { typeQ(k); return; }
    }
    s.draw();
  };
  /* ---- choosing words in the questions, as in the passage: * puts a cursor
     on the question the keys are on, the arrows move it a word or a line,
     Enter looks the word up, t translates the question it stands in, v holds
     one end so the arrows choose a stretch. ? translates the question at once.
     Neither is a letter, since a letter starts an answer being typed. */
  const boxSpans = t => [...t.matchAll(/\[\d+ [^\]]*\]/g)].map(m => ({ a: m.index, b: m.index + m[0].length }));
  const qWords = r => {
    const t = plain((quiz.ql || [])[r] || ''), boxes = boxSpans(t);
    return [...t.matchAll(/[A-Za-zÀ-ỹ0-9'’-]+/g)].map(m => ({ a: m.index, b: m.index + m[0].length - 1 }))
      .filter(w => !boxes.some(x => w.a >= x.a && w.a < x.b));
  };
  const qRows = () => (quiz.ql || []).map((_, i) => i).filter(i => qWords(i).length);
  const qWordAt = () => qWords(quiz.pick.r).find(w => quiz.pick.c >= w.a && quiz.pick.c <= w.b) || qWords(quiz.pick.r)[0];
  const startQPick = () => {
    if (!quiz.ql) return;
    const r = qRows().find(i => i >= (quiz.where[quiz.on] || 0));
    if (r === undefined) return;
    quiz.pick = { r, c: (qWords(r)[0] || { a: 0 }).a, anchor: null };
  };
  const moveQPick = k => {
    const pk = quiz.pick, ws = qWords(pk.r), i = ws.findIndex(w => pk.c >= w.a && pk.c <= w.b);
    const rows = qRows(), ri = rows.indexOf(pk.r);
    if (k === 'right' || k === 'l') {
      if (i < ws.length - 1) pk.c = ws[i + 1].a;
      else if (ri < rows.length - 1) { pk.r = rows[ri + 1]; pk.c = qWords(pk.r)[0].a; }
    } else if (k === 'left' || k === 'h') {
      if (i > 0) pk.c = ws[i - 1].a;
      else if (ri > 0) { pk.r = rows[ri - 1]; const l = qWords(pk.r); pk.c = l[l.length - 1].a; }
    } else {
      const to = rows[ri + (k === 'down' || k === 'j' ? 1 : -1)];
      if (to === undefined) return;
      const l = qWords(to);
      pk.r = to; pk.c = l.reduce((b, w) => (Math.abs(w.a - pk.c) < Math.abs(b.a - pk.c) ? w : b), l[0]).a;
    }
    // the question the cursor is in is the one the keys answer
    const n = Object.keys(quiz.where).map(Number).filter(x => quiz.where[x] <= pk.r).sort((a, b) => quiz.where[b] - quiz.where[a])[0];
    if (n) quiz.on = n;
  };
  /* The question a line belongs to, whole: from the line its box is on to the
     line before the next box or the next empty line, the boxes taken out. */
  const qBlockText = r => {
    const ql = quiz.ql.map(plain);
    const starts = i => /^\s*\[\d+ /.test(ql[i]) || /^\s*[A-Z]\. /.test(ql[i]);
    let a = r, b = r;
    while (a > 0 && !starts(a) && ql[a - 1].trim()) a--;
    // a question takes its A B C options with it; an option is only itself
    const box = i => /^\s*\[\d+ /.test(ql[i]);
    const stop = box(a) ? box : starts;
    while (b < ql.length - 1 && ql[b + 1].trim() && !stop(b + 1)) b++;
    return ql.slice(a, b + 1).join(' ').replace(/\[\d+ [^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  const qBetween = (p, q) => {
    if (p.r > q.r || (p.r === q.r && p.c > q.c)) [p, q] = [q, p];
    const out = [];
    for (let r = p.r; r <= q.r; r++) {
      const t = plain(quiz.ql[r] || '');
      out.push(t.slice(r === p.r ? p.c : 0, r === q.r ? q.c + 1 : t.length));
    }
    return out.join(' ').replace(/\[\d+ [^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  const qPickKey = k => {
    const pk = quiz.pick;
    if (['left', 'right', 'up', 'down', 'h', 'j', 'k', 'l'].includes(k)) { popup = null; card = null; moveQPick(k); s.draw(); return true; }
    if (k === 'v') { pk.anchor = pk.anchor ? null : { r: pk.r, c: (qWordAt() || { a: pk.c }).a }; s.draw(); return true; }
    if (k === 'enter') {
      if (pk.anchor) { const w = qWordAt(); const text = qBetween(pk.anchor, { r: pk.r, c: w ? w.b : pk.c }); pk.anchor = null; if (text) open(text, false); return true; }
      const w = qWordAt();
      if (w) open(plain(quiz.ql[pk.r]).slice(w.a, w.b + 1).replace(/^['’-]+|['’-]+$/g, ''), false);
      return true;
    }
    if (k === 't') { const text = qBlockText(pk.r); if (text) open(text, false); return true; }
    return false;
  };
  const quizView = (w, room) => {
    const { lines: ql, where } = quizLines(quiz.set, r0, w, quiz.focus === 'quiz' && !quiz.pick ? quiz.on : -1);
    quiz.ql = ql; quiz.where = where;
    if (quiz.pick && quiz.pick.r >= ql.length) quiz.pick = null;
    const line = quiz.pick ? quiz.pick.r : where[quiz.on] || 0;
    if (line < quiz.top + 1) quiz.top = Math.max(0, line - 2);
    if (line > quiz.top + room - 3) quiz.top = line - room + 4;
    quiz.top = Math.max(0, Math.min(quiz.top, Math.max(0, ql.length - room)));
    quiz.lineAt = y => {                    // the question a row of the pane shows
      const i = quiz.top + y;
      return Object.keys(where).map(Number).filter(n => where[n] === i)[0];
    };
    const done = quiz.set.slots.filter(x => answerOf(r0, x.n)).length;
    const head = C.bold(r0.title) + C.dim('  ' + done + ' of ' + quiz.set.slots.length + ' answered  ')
      + (unsent() ? C.yellow('> sends to the sheet (closing does too)') : sentNote ? C.green(sentNote) : C.dim('> sends to the sheet'));
    const lit = quiz.pick && (() => {
      const pk = quiz.pick, w = qWordAt() || { a: pk.c, b: pk.c };
      let p = pk.anchor || { r: pk.r, c: w.a }, q = { r: pk.r, c: w.b };
      if (p.r > q.r || (p.r === q.r && p.c > q.c)) { const t = { r: q.r, c: (qWords(q.r).find(x => q.c >= x.a && q.c <= x.b) || { a: q.c }).a }; q = { r: p.r, c: (qWords(p.r).find(x => p.c >= x.a && p.c <= x.b) || { b: p.c }).b }; p = t; }
      return { p, q };
    })();
    const shown = ql.slice(quiz.top, quiz.top + room - 1).map((l, i) => {
      const r = quiz.top + i;
      if (!lit || r < lit.p.r || r > lit.q.r) return l;
      const t = plain(l), a = r === lit.p.r ? lit.p.c : 0, b = r === lit.q.r ? lit.q.c + 1 : t.length;
      return t.slice(0, a) + C.inverse(t.slice(a, b)) + t.slice(b);
    });
    return [head].concat(shown);
  };
  const s = {
    ownsSlash: true,
    search: () => search(),
    closeCard() {
      if (popup) { popup = null; card = null; lastSpot = null; dragged = null; s.draw(); return true; }
      if (cur) { cur = null; anchor = null; s.draw(); return true; }
      if (quiz && quiz.pick) { quiz.pick = null; s.draw(); return true; }
      // Esc puts the questions away before it leaves the passage, whichever
      // side has the keys; the passage stays where it was
      if (quiz) { quiz = null; sendQuietly(); s.draw(); return true; }
      return false;
    },
    click(x, y) {
      if (quiz && (split() ? x > textCols() : !showText()) && y - 1 < shownRoom) {
        const n = quiz.lineAt && quiz.lineAt(y - 2);
        quiz.focus = 'quiz';
        quiz.pick = null;
        // a word of a question, not its box: looked up, as a word of the passage is
        const r = quiz.top + y - 2, col = x - 1 - (quiz.left || 0);
        const t = plain((quiz.ql || [])[r] || '');
        const inBox = boxSpans(t).some(b => col >= b.a && col < b.b);
        const word = !inBox && y >= 2 ? wordAt(t, col) : '';
        if (word) {
          const q = Object.keys(quiz.where).map(Number).filter(m => quiz.where[m] <= r).sort((a, b) => quiz.where[b] - quiz.where[a])[0];
          if (q) quiz.on = q;
          open(word, false);
          return;
        }
        if (n) { quiz.on = n; s.draw(); const sl = slotOf(n); if (!(sl.pick && sl.pick.length)) typeQ(); }
        else s.draw();
        return;
      }
      if (quiz && split()) quiz.focus = 'text';
      const r = y - 1;
      const col = x - 1 - shownPad;
      const word = r < shownRoom ? wordAt(lines[at + r] || '', col) : '';
      clicked = null;
      lastSpot = null; dragged = null;
      if (word) {
        lastSpot = { r: at + r, c: col };
        const f = from[at + r];
        if (f) {
          // which word of the line it is, counting the ones before the column
          const n = plain(lines[at + r]).slice(0, col + 1).split(' ').filter(Boolean).length - 1;
          clicked = { p: f.p, n: f.before + n };
        }
        open(word, false);
      } else if (popup) s.closeCard();
    },
    /* Pressed, dragged, let go: a stretch of the page, shown in reverse while
       it is chosen and translated when the button comes up. A press let go
       where it was pressed is a click. */
    press(x, y) {
      if (y - 1 >= shownRoom) return;           // on the card: nothing to choose there
      // on the divider: dragged, it moves
      if (quiz && split() && Math.abs(x - (textCols() + 2)) <= 1) { sel = { divider: true }; return; }
      if (quiz && (split() ? x > textCols() : !showText())) return;   // the questions: a click
      const a = spot(x, y);
      sel = { a, b: a, moved: false };
    },
    drag(x, y) {
      if (!sel) return;
      if (sel.divider) { setRatio((x + 1) / size().cols); s.draw(); return; }
      const b = spot(x, y);
      if (b.r !== sel.b.r || b.c !== sel.b.c) { sel.b = b; sel.moved = true; s.draw(); }
    },
    release(x, y) {
      if (!sel) { if (y - 1 >= shownRoom && popup) return; return s.click(x, y); }
      const was = sel;
      sel = null;
      if (was.divider) { s.draw(); return; }
      if (!was.moved) return s.click(x, y);
      const text = between(was.a, was.b);
      clicked = null;
      lastSpot = null;
      dragged = text ? order(was.a, was.b) : null;
      if (text) open(text, false); else s.draw();
    },
    draw() {
      layout();
      if (card) popup = card.lines;
      const { rows, cols } = size();
      // the last row but one is the search box, the way the page has one over everything
      const room = rows - 2 - (popup ? popup.length + 1 : 0) - (quiz && quiz.msg ? 1 : 0);
      at = Math.max(0, Math.min(at, Math.max(0, lines.length - room)));
      const pad = ' '.repeat(split() ? 1 : Math.max(0, Math.floor((cols - width) / 2)));
      shownPad = pad.length;
      shownRoom = room;
      const lit = sel && sel.moved ? sel
        : cur ? (anchor ? { a: anchor, b: cursorEnd() }
          : (w => ({ a: { r: cur.r, c: w ? w.a : cur.c }, b: { r: cur.r, c: w ? w.b : cur.c } }))(curWord()))
        : null;
      const litP = lit && order(lit.a, lit.b);
      let view = lines.slice(at, at + room).map((l, i) => {
        const r = at + i;
        const wash = washOf(r), mk = markOn(r);
        let a = -1, b = -1;
        if (litP && r >= litP[0].r && r <= litP[1].r) {
          a = r === litP[0].r ? litP[0].c : 0;
          b = r === litP[1].r ? litP[1].c + 1 : Infinity;
        }
        const margin = mk ? pad.slice(0, -1) + C.cyan('▸') : pad;
        if (a < 0 && !wash.size && !mk) return pad + l;
        // the line again, a run at a time: chosen, washed, marked, or plain
        const t = plain(l);
        let out = '', run = '', was = null;
        const style = c => (c >= a && c < b ? 'i' : '') + (wash.has(c) ? 'h' : '') + (mk && c >= mk.a && c < mk.b ? 'm' : '');
        const flush = () => {
          if (!run) return;
          out += !was ? run : was.includes('i') ? C.inverse(run) : was.includes('h') ? WASH(run) : UNDER(run);
          run = '';
        };
        for (let c = 0; c < t.length; c++) {
          const st = style(c);
          if (st !== was) { flush(); was = st; }
          run += t[c];
        }
        flush();
        return margin + out;
      });
      if (quiz) {
        const tc = textCols();
        const qw = split() ? cols - tc - 3 : Math.min(cols - 4, 100);
        const qv = quizView(qw, room);
        if (split()) {
          quiz.left = tc + 3;
          const bar = quiz.focus === 'quiz' ? C.cyan('│') : C.dim('│');
          view = Array.from({ length: room }, (_, i) => {
            const left = view[i] || '';
            const gap = Math.max(0, tc - plain(left).length);
            return left + ' '.repeat(gap) + ' ' + bar + ' ' + (qv[i] || '');
          });
        } else if (quiz.focus === 'quiz') {
          const qpad = ' '.repeat(Math.max(0, Math.floor((cols - qw) / 2)));
          quiz.left = qpad.length;
          view = qv.map(l => qpad + l);
        }
        if (quiz.msg) { while (view.length < room) view.push(''); view.push(quiz.msg); }
      }
      if (popup) {
        while (view.length < room) view.push('');
        view.push(C.dim('─'.repeat(Math.min(cols, width + pad.length * 2))));
        popupAt = view.length + 1;              // the screen row of the card's first line
        popup.forEach(l => view.push(pad + l));
      }
      while (view.length < rows - 2) view.push('');
      view.push(C.inverse(C.dim(' / ')) + C.dim('  Look up a word, English or Vietnamese — press /'));
      const pct = lines.length > room ? Math.round(100 * Math.min(1, (at + room) / lines.length)) : 100;
      paint(view, note ? note : quiz && quiz.focus === 'quiz'
        ? (quiz.pick
          ? (quiz.pick.anchor ? 'choosing a stretch · arrows extend it · Enter translates it · v lets go · Esc stops'
            : 'a word of the questions · ← → word · ↑ ↓ line · Enter looks it up · t the whole question · v choose a stretch · Esc stops')
          : 'question ' + quiz.on + ' · ' + howToAnswer(slotOf(quiz.on)) + ' · ? translate it · * pick a word · ↑↓ move · Bksp clear · > send to sheet'
            + (split() ? ' · [ ] divider' : '') + ' · Tab passage · Esc closes the questions')
        : cur ? (anchor ? 'choosing a stretch · arrows extend it · Enter translates it · H highlights it · v lets go · Esc stops'
          : 'a word · ← → word · ↑ ↓ line · Enter looks it up · t its sentence · H highlight · m mark here · v choose a stretch · Esc stops')
        : (popup && (dragged || lastSpot) ? 'H highlights it · ' : '')
          + pct + '% · / look up · Enter pick a word on the page · Space/b page · n/p chapter · m mark · \' to the mark · '
          + (quiz ? 'Tab questions · a or Esc closes them · ' : r0 && r0.quiz ? 'a questions · ' : '') + 'w width · q back');
      note = '';
      keepPlace(doc.id, at);
    },
    key(k) {
      const room = size().rows - 2;
      if (cur && (!quiz || quiz.focus === 'text')) {
        if (['left', 'right', 'up', 'down', 'h', 'j', 'k', 'l'].includes(k)) {
          popup = null; card = null; moveCursor(k); s.draw(); return;
        }
        if (k === 'enter') { lookAtCursor(); return; }
        if (k === 'H') {
          if (anchor) { highlight(anchor, cursorEnd()); anchor = null; }
          else { const [a, b] = wordSpan(cur.r, (curWord() || { a: cur.c }).a); highlight(a, b, true); }
          popup = null; card = null; s.draw(); return;
        }
        if (k === 'm') { placeMark(); s.draw(); return; }
        if (k === 'v') { anchor = anchor ? null : { r: cur.r, c: (curWord() || { a: cur.c }).a }; s.draw(); return; }
        if (k === 't' && !anchor) {
          lookAtCursor();
          const sentence = clicked && sentenceAround(doc.paras[clicked.p], clicked.n);
          clicked = null;
          if (sentence) open(sentence, false);
          return;
        }
      }
      if (!cur && k === 'enter' && !popup && (!quiz || quiz.focus === 'text')) { startCursor(); s.draw(); return; }
      if (popup && k === 'enter') { s.closeCard(); return; }
      if (k === '\t' && quiz) { quiz.focus = quiz.focus === 'quiz' ? 'text' : 'quiz'; s.draw(); return; }
      // the questions take their keys, a card open over them too while words are being picked
      if (quiz && quiz.focus === 'quiz' && (!popup || (quiz.pick && k !== 'enter'))) return quizKeyDown(k);
      // a opens the questions and, from the passage, a again puts them away
      if (k === 'a') { if (quiz) { quiz = null; sendQuietly(); s.draw(); } else if (openQuiz()) s.draw(); return; }
      if (k === 'H' && (!quiz || quiz.focus === 'text')) {
        // the stretch dragged over, or the word clicked, that the card is open on
        if (popup && dragged) highlight(dragged[0], dragged[1]);
        else if (popup && lastSpot) { const [a, b] = wordSpan(lastSpot.r, lastSpot.c); highlight(a, b, true); }
        else note = 'Choose something first: Enter picks a word (v and the arrows a stretch), then H highlights it.';
        if (popup && (dragged || lastSpot)) { popup = null; card = null; lastSpot = null; dragged = null; }
        s.draw(); return;
      }
      if (k === 'm' && !popup && (!quiz || quiz.focus === 'text')) { placeMark(); s.draw(); return; }
      if (k === "'" && (!quiz || quiz.focus === 'text')) {
        const r = markRow();
        if (r < 0) note = 'No mark here yet: m leaves one at the top of the screen, or at the word picked.';
        else at = Math.max(0, r - 2);
        s.draw(); return;
      }
      if (popup && k === 't' && clicked) {
        const sentence = sentenceAround(doc.paras[clicked.p], clicked.n);
        clicked = null;
        if (sentence) open(sentence, false);
        return;
      }
      if ((k === '[' || k === ']') && quiz && split()) { setRatio(ratio() + (k === ']' ? 0.05 : -0.05)); s.draw(); return; }
      if (k === 'w') {
        // the same place in the text, at the other width
        const f = from[at] || from[at + 1];
        keepPlace('@narrow', readPlaces()['@narrow'] ? 0 : 1);
        layout();
        if (f) { const i = from.findIndex(g => g && g.p === f.p); if (i > -1) at = i; }
      }
      else if (k === 'down' || k === 'j') at++;
      else if (k === 'up' || k === 'k') at--;
      else if (k === 'space' || k === 'pgdn' || k === 'right') at += room - 2;
      else if (k === 'b' || k === 'pgup' || k === 'left') at -= room - 2;
      else if (k === 'g' || k === 'home') at = 0;
      else if (k === 'G' || k === 'end') at = lines.length;
      else if (k === 'n' && doc.next) { const d = doc.next(); if (d) { stack.pop(); go(readerScreen(d)); return; } }
      else if (k === 'p' && doc.prev) { const d = doc.prev(); if (d) { stack.pop(); go(readerScreen(d)); return; } }
      else if (k === '/') { s.search(); return; }
      s.draw();
    },
  };
  at = readPlaces()[doc.id] || 0;
  return s;
}

/* The dictionary on its own: type, see what it holds. */
function dictScreen() {
  let shown = [C.dim('Type a word, English or Vietnamese.')];
  const s = {
    ownsSlash: true,
    draw() {
      paint([C.bold('Look a word up'), ''].concat(shown), '/ or Enter to type · q back');
      if (!s.asked) { s.asked = true; s.key('/'); }
    },
    key(k) {
      if (k === '/' || k === 'enter') {
        ask('look up: ', q => {
          if (q) {
            const hits = lookup(q, 6);
            const w = Math.min(size().cols - 4, 88);
            shown = hits.length ? [].concat(...hits.map(e => entryLines(e, w).concat(['']))) :
              [C.dim('Nothing in the notebook for “' + q + '”.')];
          }
          s.draw();
        });
      }
    },
  };
  return s;
}

function chapterDoc(book, full, i) {
  const c = full.chapters[i];
  return {
    id: 'b:' + book.slug + '#' + c.n,
    title: c.title,
    meta: 'Chapter ' + c.n + ' of ' + book.title,
    paras: joinLines(c.paras),
    prev: () => (i > 0 ? chapterDoc(book, full, i - 1) : null),
    next: () => (i < full.chapters.length - 1 ? chapterDoc(book, full, i + 1) : null),
  };
}

function passageDoc(list, i) {
  const r = list[i];
  return {
    id: 'r:' + r.title,
    title: r.title,
    meta: 'Passage ' + (r.index || i + 1) + (r.quiz ? ' · a for the questions' : ''),
    reading: r,
    paras: (r.paras || []).map(p => (p.mark ? p.mark + '  ' : '') + (p.text || p)),
    prev: () => (i > 0 ? passageDoc(list, i - 1) : null),
    next: () => (i < list.length - 1 ? passageDoc(list, i + 1) : null),
  };
}

function home() {
  const books = shelf();
  const readings = data().readings || [];
  const items = [
    { label: 'Books', note: books.length + ' on the shelf', open: () => go(listScreen('Books',
      shelf().map(b => ({ label: b.title,
        note: (b.author || '') + ' · ' + b.chapters.length + ' chapters' + (b.fromSheet ? ' · sheet' : ''), b })),
      it => {
        const show = full => go(listScreen(it.b.title, full.chapters.map(c => ({
          label: c.title, note: c.paras ? c.paras.join(' ').split(/\s+/).length + ' words' : '' })),
          (_, i) => go(readerScreen(chapterDoc(it.b, full, i)))));
        const have = bookText(it.b.slug);
        if (have) return show(have);
        if (!it.b.fromSheet) return;
        paint(['', '  Opening ' + it.b.title + ' from the sheet…'], 'a few seconds');
        fetchSheetBook(it.b.slug).then(show, err => {
          paint(['', '  Could not open it: ' + err.message], 'q back');
        });
      })) },
    { label: 'Passages', note: readings.length + ' to read', open: () => go(listScreen('Passages',
      readings.map(r => ({ label: r.title, note: r.quiz ? 'questions' : '' })),
      (_, i) => go(readerScreen(passageDoc(readings, i))))) },
    { label: 'Dictionary', note: data().entries.length.toLocaleString('en-US') + ' entries',
      open: () => go(dictScreen()) },
    { label: 'Sync', note: sheetConf().webApp ? 'as ↻ on the page (s)' : 'not connected — engrow --sheet <link> <key>',
      open: () => syncScreen() },
  ];
  const s = listScreen('EngrowDict', items, it => it.open());
  s.isHome = true;
  return s;
}

/* Sync from the first screen: progress at the foot, the menu redrawn with
   the new counts when it is done. Keys wait until then. */
let syncing = false;
function syncScreen() {
  if (syncing) return;
  syncing = true;
  const say = text => paint(['', '  ' + C.cyan('↻ ') + text], 'syncing — please wait');
  const finish = line => {
    syncing = false;
    stack[0] = home();
    stack.length = 1;
    stack[0].draw();
    const { rows } = size();
    process.stdout.write('\x1b[' + (rows - 1) + ';1H\x1b[2K' + line);
  };
  syncAll(say).then(
    said => finish(C.green('  ✓ Synced: ' + said)),
    err => finish(C.red('  ✗ Not synced: ' + err.message)));
}

/* ---- starting and stopping ------------------------------------------------- */

function quit() {
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.stdout.write('\x1b[?1002l\x1b[?1000l\x1b[?1006l');    // the mouse back to the terminal
  process.stdout.write('\x1b[?25h\x1b[?1049l');      // the cursor and the old screen back
  process.exit(0);
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--sheet') {
    if (!args[1] || !args[2]) {
      console.log('engrow --sheet <Web App link> <key> [<Google Sheet link>]\n'
        + 'The three are in the page\'s Settings ⚙. They are kept in ' + CONF_FILE + '.');
      return;
    }
    saveConf(Object.assign(sheetConf(), { webApp: args[1], key: args[2], sheetUrl: args[3] || '' }));
    refreshSheetShelf().then(list => {
      console.log('Connected. ' + list.length + ' book(s) in the sheet: '
        + list.map(b => b.title).join(', '));
    }, err => console.log('Saved, but the sheet did not answer: ' + err.message));
    return;
  }
  if (args[0] === '--sync' || args[0] === '-s') {
    syncAll(text => console.log(text)).then(
      said => console.log('Synced: ' + said),
      err => { console.log('Not synced: ' + err.message); process.exitCode = 1; });
    return;
  }
  const word = args.join(' ');
  if (word) {
    const hits = lookup(word, 5);
    const w = Math.min(size().cols - 2, 88);
    if (!hits.length) console.log('Nothing in the notebook for “' + word + '”.');
    hits.forEach(e => console.log(entryLines(e, w).join('\n') + '\n'));
    return;
  }
  if (!process.stdin.isTTY) {
    console.error('Run this in a terminal, or give it a word: engrow petrichor');
    process.exit(1);
  }
  process.stdout.write('\x1b[?1049h\x1b[?25l');      // a screen of its own, no cursor
  /* Clicks and the wheel come here: a click on a word looks it up. Selecting
     text to copy is then Shift + drag, in Windows Terminal and VS Code alike. */
  process.stdout.write('\x1b[?1000h\x1b[?1002h\x1b[?1006h');
  process.stdin.setRawMode(true);
  process.stdin.on('data', buf => {
    const mice = [...buf.toString('utf8').matchAll(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/g)];
    if (mice.length) {
      if (syncing) return;
      if (onKey) {
        // typing: the wheel walks what is suggested, a click takes one
        for (const m of mice) {
          const b = Number(m[1]);
          if (b === 64 || b === 65) onKey(b === 64 ? 'up' : 'down');
          else if (b === 0 && m[4] === 'M' && onMouse) onMouse(Number(m[2]), Number(m[3]));
        }
        return;
      }
      for (const m of mice) {
        const b = Number(m[1]), x = Number(m[2]), y = Number(m[3]);
        if (b === 64 || b === 65) {                      // the wheel: three lines a notch
          for (let i = 0; i < 3; i++) top().key(b === 64 ? 'up' : 'down');
        } else if (top().press) {
          // a screen that chooses text: the press, the drag and the letting go
          if (b === 0 && m[4] === 'M') top().press(x, y);
          else if (b === 32 && m[4] === 'M') top().drag(x, y);
          else if (b === 0 && m[4] === 'm') top().release(x, y);
        } else if (b === 0 && m[4] === 'M' && top().click) {
          top().click(x, y);
        }
      }
      return;
    }
    const k = keyName(buf);
    if (k === 'ctrl-c') return quit();
    if (syncing) return;
    if (onKey) return onKey(k);
    if (k === 's' && top().isHome) return syncScreen();
    if (k === 'q' || k === 'esc') {
      // Esc first closes a word card over the page, then leaves the page
      if (top().closeCard && top().closeCard()) return;
      return back();
    }
    // the reader and the dictionary take / themselves; from a list it opens the dictionary
    if (k === '/' && !top().ownsSlash) { go(dictScreen()); return; }
    top().key(k);
  });
  process.stdout.on('resize', () => top() && top().draw());
  go(home());
  // the sheet's shelf, brought up to date while the reader picks
  if (sheetConf().webApp) refreshSheetShelf().catch(() => { /* the kept one stands */ });
}

if (require.main === module) main();
module.exports = { typeKey: k => onKey && onKey(k), clickWhileTyping: (x, y) => onMouse && onMouse(x, y), readerScreen, passageDoc, webQuiz, quizLines, pickValue, takeAnswers, answerOf, sendAnswers,
  keepAnswer, norm, wrap, justify, wordAt, baseForms, notebookFor, sentenceAround, joinLines, lookup, shelf,
  bookText, chapterDoc, fetchSheetBook };
