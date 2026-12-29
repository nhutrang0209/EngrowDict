// The Chrome extension: the notebook cut down, looked up, and Google's answer read.
const fs = require('fs');
const path = require('path');
const D = require('../extension/dict.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('PASS  ' + name + (extra ? '  -> ' + extra : '')); }
  else { fail++; console.log('FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'data.json'), 'utf8'));
const rows = D.slim(data);
const dict = D.index(rows);

ok('the notebook is cut down to word, kind, part of speech, IPA and Vietnamese',
   rows.length > 10000 && rows.every(r => (r.length === 5 || (r.length === 6 && r[5].length)) && Array.isArray(r[4]) && r[4].length));
const size = JSON.stringify(rows).length;
ok('  small enough to keep in the browser', size < 3e6, Math.round(size / 1024) + ' KB');
ok('  no English definitions in it', !JSON.stringify(rows).includes('lives underground and eats insects'));

const ard = D.lookup(dict, 'aardvark');
ok('a word in the notebook: its entry', ard.entry && ard.entry.word === 'aardvark' && /lợn đất/.test(ard.entry.vi[0])
   && ard.entry.ipa, JSON.stringify(ard.entry));
const taken = D.lookup(dict, 'Aback,');
ok('  case and punctuation do not matter', taken.entry && taken.entry.word === 'aback');
const someWord = rows.find(r => r[1] === 'word' && /^[a-z]+$/.test(r[0]) && r[0].length > 5 && !/[sy]$/.test(r[0]))[0];
const plural = D.lookup(dict, someWord + 's');
ok('  a form of it finds the headword', plural.entry && plural.entry.word === someWord, someWord + 's');
const phrasal = rows.find(r => r[1] === 'phrasal')[0];
ok('  a phrasal verb selected whole', D.lookup(dict, phrasal).entry.word === phrasal, phrasal);

const s = D.lookup(dict, 'They wanted to ' + phrasal + ' it, but the aardvark left.');
ok('a sentence: no entry, but the notebook words inside it',
   !s.entry && s.found.some(e => e.word === phrasal) && s.found.some(e => e.word === 'aardvark'),
   s.found.map(e => e.word).join(', '));
ok('nothing in the notebook: nothing found', !D.lookup(dict, 'zzqx').entry);
ok('Vietnamese is not looked up in the English notebook',
   !D.lookup(dict, 'bàn').entry && D.looksVietnamese('Hello there') === false && D.looksVietnamese('Chào bạn'));

const sa = D.search(dict, 'aard');
ok('lookup box: a start of a word lists the headwords that begin with it',
   sa.length && sa[0].word.startsWith('aard') && !sa[0].exact, sa.map(e => e.word).join(', '));
const se = D.search(dict, 'Aardvark');
ok('  the word itself comes first, marked exact', se[0].word === 'aardvark' && se[0].exact);
const sf = D.search(dict, someWord + 's');
ok('  a form of a word reaches its headword', sf[0].word === someWord && sf[0].exact, sf[0] && sf[0].word);
const sv = D.search(dict, 'lợn đất');
ok('  Vietnamese finds the word by its meaning', sv.some(e => e.word === 'aardvark'), sv.map(e => e.word).join(', '));
const sn = D.search(dict, 'lon dat');
ok('  and without the marks too', sn.some(e => e.word === 'aardvark'));
ok('  nothing typed, nothing listed; at most 30', D.search(dict, '  ').length === 0 && D.search(dict, 'a').length === 30);

const sl = D.search(dict, 'look');
ok('  another name an entry answers to brings it up, and says which',
   sl.some(e => e.via && /look/.test(e.via)) && sl[0].word === 'look at', sl.map(e => e.word + (e.via ? ' (' + e.via + ')' : '')).join(', '));
ok('  the other names are names, never a definition', rows.every(r => !r[5] || r[5].every(n => n.split(' ').length <= 4)));

const s1 = D.search(dict, 'e');
ok('  one letter: the headwords that begin with it come first, a to z',
   s1.every(e => e.word.toLowerCase().startsWith('e') && e.how === 'head')
   && s1.map(e => e.word.toLowerCase()).join('|') === s1.map(e => e.word.toLowerCase()).sort().join('|'),
   s1.slice(0, 5).map(e => e.word).join(', '));

const defs = D.definitions(data);
const la = D.search(dict, 'look at')[0];
ok('definitions, when turned on: one list per row, in step with the rows',
   defs.length === rows.length && defs[la.id].length >= 1 && defs[la.id].every(s => s.length === 2),
   JSON.stringify(defs[la.id][0]));
ok('  a card links to its word on the web page', la.link === D.SITE_URL + '#w=look%20at&t=' + la.type, la.link);

const g = D.readGoogle([[['Xin chào, ', 'Hello, ', null], ['bạn khỏe không?', 'how are you?']], null, 'en']);
ok('Google: the sentences joined, and the language it came from', g.text === 'Xin chào, bạn khỏe không?' && g.from === 'en');
const g2 = D.readGoogle([[['chạy', 'run']], [['động từ', ['chạy', 'vận hành', 'điều hành']], ['danh từ', ['cuộc chạy']]], 'en']);
ok('  a single word: its other meanings by part of speech',
   g2.alts.length === 2 && g2.alts[0].pos === 'động từ' && g2.alts[0].terms[1] === 'vận hành');
let threw = false; try { D.readGoogle([]); } catch (e) { threw = true; }
ok('  an empty answer is an error', threw);

const long = ('This is a sentence. ').repeat(200);
const parts = D.pieces(long);
ok('a long selection goes in pieces cut at sentences', parts.length > 1 && parts.every(p => p.length <= 1200)
   && parts.join('') === long, parts.length + ' pieces');

const man = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'extension', 'manifest.json'), 'utf8'));
ok('manifest: version 3, the files it names are there', man.manifest_version === 3
   && [man.background.service_worker, ...man.content_scripts[0].js, man.action.default_popup, ...Object.values(man.icons)]
     .every(f => fs.existsSync(path.join(__dirname, '..', 'extension', f))));
ok('  asks only the sites it uses', man.host_permissions.length === 3
   && man.host_permissions.every(h => /github\.io|googleapis|mymemory/.test(h)));

console.log('(' + pass + ' pass, ' + fail + ' fail)');
process.exitCode = fail ? 1 : 0;
