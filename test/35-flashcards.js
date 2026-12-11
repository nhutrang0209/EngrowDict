/* Flashcards: words matched to their meanings.

   A handful of words down one side and what they mean down the other,
   shuffled; a word and then its meaning puts the pair away, a wrong one is a
   miss. One meaning a word, cut down to the first thing it says. */
const { read, boot, ok, done, wait, click } = require('./helpers');

const shell = read('docs/index.html');
const data = JSON.parse(read('docs/data.json'));
const mk = (store) => boot({
  html: shell, full: true, store: store || {}, width: 1440,
  url: 'https://nhutrang0209.github.io/EngrowDict/',
  dataFile: 'docs/data.json',
});

(async () => {
  const store = {};
  const a = mk(store);
  await wait(900);
  const { doc, window: w } = a;
  const tab = doc.getElementById('tab-flashcards');
  ok('Flashcards is a place on the rail', !!tab && !tab.hidden, tab ? 'there' : 'missing');
  click(w, tab);
  await wait(40);
  const words = () => [...doc.querySelectorAll('#match-board .match-col:first-child .mcard')];
  const means = () => [...doc.querySelectorAll('#match-board .match-col:last-child .mcard')];
  ok('  six words, and six meanings beside them', words().length === 6 && means().length === 6,
     words().length + ' / ' + means().length);
  ok('  with no list of entries beside it', doc.body.dataset.solo === 'on');

  // which meaning is which word's, from the notebook itself
  const byWord = {};
  data.entries.forEach(e => { byWord[e.word] = e; });
  const wordOf = b => b.querySelector('.mtext').textContent;
  const meanOf = b => b.querySelector('.mtext').textContent;
  const short = vi => String(vi || '').replace(/\([^)]*\)?/g, ' ').replace(/\[[^\]]*\]?/g, ' ')
    .split(/[;,\/]|\s[-–—]\s/)[0].replace(/\s+/g, ' ').trim();
  ok('each meaning is short: one of the word\'s senses, cut at its first comma',
     means().every(m => !/[,;(]/.test(meanOf(m))), means().map(meanOf).join(' | '));
  ok('  and every word has its meaning on the other side',
     words().every(b => {
       const e = byWord[wordOf(b)];
       return e && e.senses.some(s => means().some(m => meanOf(m) === short(s.vi).slice(0, 43) || meanOf(m).replace('…', '') === short(s.vi).slice(0, meanOf(m).length - 1)));
     }), words().map(wordOf).join(', '));

  // the right pair: a word, then the meaning that is one of its senses
  const pairFor = b => {
    const e = byWord[wordOf(b)];
    return means().find(m => !m.disabled && e.senses.some(s => {
      const t = short(s.vi);
      return meanOf(m) === t || (meanOf(m).endsWith('…') && t.startsWith(meanOf(m).slice(0, -1)));
    }));
  };
  const wrongFor = b => means().find(m => !m.disabled && m !== pairFor(b));
  const first = words()[0];
  click(w, first);
  ok('a word chosen is held, lit', first.classList.contains('on') || doc.getElementById('mw0').classList.contains('on'));
  click(w, wrongFor(doc.getElementById('mw0')));
  await wait(10);
  ok('  a wrong meaning is a miss, counted', /1 miss/.test(doc.getElementById('match-score').textContent)
     && !!doc.querySelector('.mcard.bad'), doc.getElementById('match-score').textContent);
  click(w, doc.getElementById('mw0'));
  click(w, pairFor(doc.getElementById('mw0')));
  ok('  the right one puts the pair away', doc.getElementById('mw0').disabled
     && /1 of 6 matched/.test(doc.getElementById('match-score').textContent),
     doc.getElementById('match-score').textContent);

  // the rest, from the keyboard: a number for the word, a letter for its meaning
  for (let i = 1; i < 6; i++) {
    const m = pairFor(doc.getElementById('mw' + i));
    const letter = String.fromCharCode(97 + Number(m.id.slice(2)));
    doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: String(i + 1), bubbles: true }));
    doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: letter, bubbles: true }));
  }
  const end = doc.getElementById('match-score').textContent;
  ok('numbers and letters match them from the keyboard, and the end says how it went',
     /All matched, with 1 miss/.test(end) && !!doc.getElementById('match-next'), end);
  const before = words().map(wordOf).join(',');
  click(w, doc.getElementById('match-next'));
  await wait(10);
  ok('  Next round deals a fresh hand', words().length === 6 && words().every(b => !b.disabled)
     && /0 of 6 matched/.test(doc.getElementById('match-score').textContent),
     before + ' → ' + words().map(wordOf).join(','));

  const n = doc.getElementById('match-n');
  n.value = '8';
  n.dispatchEvent(new w.Event('change'));
  await wait(10);
  ok('how many pairs is a choice, and kept', words().length === 8
     && JSON.parse(store['engrowdict:match:v1']).n === 8, String(words().length));

  done(a.errs);
})();
