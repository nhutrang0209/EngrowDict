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
  say('Asking the sheet for its books…');
  const books = await refreshSheetShelf().catch(() => null);
  return fresh.entries.length.toLocaleString('en-US') + ' entries, '
    + (fresh.readings || []).length + ' passages ' + how
    + (books ? ' · ' + books.length + ' book(s) in the sheet' : '');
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

function size() {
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
    out.push(C.dim(long ? 'Esc, Enter or a click elsewhere closes this'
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
function ask(prompt, done) {
  let typed = '';
  const { rows } = size();
  const draw = () => process.stdout.write('\x1b[' + rows + ';1H\x1b[2K' + C.yellow(prompt) + typed);
  draw();
  onKey = k => {
    if (k === 'enter') { onKey = null; done(typed.trim()); return; }
    if (k === 'esc') { onKey = null; done(''); return; }
    if (k === 'backspace') typed = typed.slice(0, -1);
    else if (k.length >= 1 && !k.startsWith('\x1b') && k >= ' ') typed += k;
    draw();
  };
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

/* A chapter or a passage, a screen at a time. */
function readerScreen(doc) {
  // doc: { id, title, meta, paras, prev(), next() }
  let lines = [], at = 0, width = 0, popup = null;
  function layout() {
    const { cols } = size();
    /* The whole window by default; w narrows it to a column a line of which
       the eye can follow back, and the choice is kept for next time. */
    width = readPlaces()['@narrow'] ? Math.min(cols - 4, 88) : Math.max(20, cols - 4);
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
  const open = (word, typed) => {
    card = wordCard(word, width, typed, c => { if (card === c && top() === s) s.draw(); });
    popup = card.lines;
    s.draw();
  };
  const s = {
    ownsSlash: true,
    closeCard() { if (!popup) return false; popup = null; card = null; s.draw(); return true; },
    click(x, y) {
      const r = y - 1;
      const col = x - 1 - shownPad;
      const word = r < shownRoom ? wordAt(lines[at + r] || '', col) : '';
      clicked = null;
      if (word) {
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
      const a = spot(x, y);
      sel = { a, b: a, moved: false };
    },
    drag(x, y) {
      if (!sel) return;
      const b = spot(x, y);
      if (b.r !== sel.b.r || b.c !== sel.b.c) { sel.b = b; sel.moved = true; s.draw(); }
    },
    release(x, y) {
      if (!sel) { if (y - 1 >= shownRoom && popup) return; return s.click(x, y); }
      const was = sel;
      sel = null;
      if (!was.moved) return s.click(x, y);
      const text = between(was.a, was.b);
      clicked = null;
      if (text) open(text, false); else s.draw();
    },
    draw() {
      layout();
      if (card) popup = card.lines;
      const { rows, cols } = size();
      const room = rows - 1 - (popup ? popup.length + 1 : 0);
      at = Math.max(0, Math.min(at, Math.max(0, lines.length - room)));
      const pad = ' '.repeat(Math.max(0, Math.floor((cols - width) / 2)));
      shownPad = pad.length;
      shownRoom = room;
      const view = lines.slice(at, at + room).map((l, i) => {
        if (!sel || !sel.moved) return pad + l;
        const [p, q] = order(sel.a, sel.b);
        const r = at + i;
        if (r < p.r || r > q.r) return pad + l;
        const t = plain(l);
        const a = r === p.r ? p.c : 0, b = r === q.r ? q.c + 1 : t.length;
        return pad + t.slice(0, a) + C.inverse(t.slice(a, b)) + t.slice(b);
      });
      if (popup) {
        while (view.length < room) view.push('');
        view.push(C.dim('─'.repeat(Math.min(cols, width + pad.length * 2))));
        popup.forEach(l => view.push(pad + l));
      }
      const pct = lines.length > room ? Math.round(100 * Math.min(1, (at + room) / lines.length)) : 100;
      paint(view, pct + '% · click a word, drag over a sentence · Space/b page · n/p chapter · w width · / look up · q back');
      keepPlace(doc.id, at);
    },
    key(k) {
      const room = size().rows - 2;
      if (popup && k === 'enter') { s.closeCard(); return; }
      if (popup && k === 't' && clicked) {
        const sentence = sentenceAround(doc.paras[clicked.p], clicked.n);
        clicked = null;
        if (sentence) open(sentence, false);
        return;
      }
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
      else if (k === '/') {
        ask('look up: ', q => {
          if (q) open(q, true);
          else s.draw();
        });
        return;
      }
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
    meta: 'Passage ' + (r.index || i + 1),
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
      readings.map(r => ({ label: r.title })), (_, i) => go(readerScreen(passageDoc(readings, i))))) },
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
      if (syncing || onKey) return;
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
module.exports = { readerScreen, norm, wrap, justify, wordAt, baseForms, notebookFor, sentenceAround, joinLines, lookup, shelf,
  bookText, chapterDoc, fetchSheetBook };
