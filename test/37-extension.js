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
   rows.length > 10000 && rows.every(r => r.length === 5 && Array.isArray(r[4]) && r[4].length));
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
