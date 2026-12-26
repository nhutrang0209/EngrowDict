/* Test: the IELTS papers. A paper from the AI or from the reader, sat against
   the clock, marked by its key, gone through afterwards, and kept in two tabs
   of the sheet that the public site never sees. */
const vm = require('vm');
const { read, boot, ok, done, wait, click, type, unlockedStore,
        appsScriptSandbox } = require('./helpers');

const CFG = {
  sheetUrl: 'https://docs.google.com/spreadsheets/d/ABC/edit',
  webApp: 'https://script.google.com/macros/s/XYZ/exec',
  key: 'a-secret-key',
};
const shell = read('docs/index.html');

function page(store, posts, reply) {
  const g = boot({ html: shell, full: true, store, width: 1440,
    url: 'https://nhutrang0209.github.io/EngrowDict/', dataFile: 'docs/data.json' });
  const real = g.window.fetch;
  g.window.confirm = () => true;
  g.window.fetch = (url, opts) => {
    if (opts && opts.method === 'POST') {
      const body = JSON.parse(opts.body);
      posts.push(body);
      const r = reply(body);
      return r instanceof Error ? Promise.reject(r)
        : Promise.resolve({ ok: true, json: () => Promise.resolve(r) });
    }
    return real(url, opts);
  };
  return g;
}

/* A part as a model writes one, for whatever kinds it was asked for. */
const LETTERS = 'ABCDEFG';
function written(tasks, spoil) {
  const paragraphs = [...LETTERS].map(l => 'Paragraph text about salt' + l.toLowerCase()
    + ' and copper' + l.toLowerCase() + ', which traders carried far.');
  const q = (o, i) => Object.assign({ quote: 'which traders carried far', why: 'Vì sao ' + i }, o);
  return { title: 'Salt roads', paragraphs, tasks: tasks.map(([type, n]) => {
    const k = [...Array(n).keys()];
    if (type === 'tfng' || type === 'ynng') return { type, questions: k.map(i => q({ q: 'Statement ' + i,
      answer: spoil && i === 0 ? 'MAYBE' : type === 'tfng' ? ['TRUE', 'FALSE', 'NG'][i % 3] : ['YES', 'NO', 'NOT GIVEN'][i % 3] }, i)) };
    if (type === 'choice') return { type, questions: k.map(i => q({ q: 'Which ' + i + '?',
      options: ['right ' + i, 'wrong a', 'wrong b', 'wrong c'], answer: 'right ' + i }, i)) };
    if (type === 'headings') return { type, extra: ['Spare one', 'Spare two', 'Spare three'],
      questions: k.map(i => q({ q: 'Paragraph ' + LETTERS[i], answer: 'Heading for ' + LETTERS[i] }, i)) };
    if (type === 'info') return { type, questions: k.map(i => q({ q: 'a reference to ' + i, answer: LETTERS[i] }, i)) };
    if (type === 'features') return { type, bank: ['Rome', 'Carthage', 'Tyre'],
      questions: k.map(i => q({ q: 'They did ' + i, answer: ['Rome', 'Carthage', 'Tyre'][i % 3] }, i)) };
    return { type, title: 'Trade', text: k.map(i => 'Line ' + i + ' of 20 ___ went by.').join('\n'),
      questions: k.map(i => q({ answer: spoil && i === 0 ? 'uranium' : 'salt' + LETTERS[i].toLowerCase() }, i)) };
  }) };
}

(async () => {
  /* --- the script side --------------------------------------------------- */
  const sb = appsScriptSandbox({ Vocabulary: [['x']] }, { SOTRATU_KEY: CFG.key, SOTRATU_AI_KEY: 'AIzaSomethingLongEnough' });
  vm.createContext(sb);
  vm.runInContext(read('sheet-sync.gs') + '\nthis.__doPost = doPost;', sb);
  const post = body => JSON.parse(sb.__doPost({ postData: { contents: JSON.stringify(Object.assign({ key: CFG.key }, body)) } }));
  let said = '', asked = [];
  sb.net.reply = (url, opts) => {
    asked.push(JSON.parse(opts.payload));
    return { code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: said }] } }] }) };
  };
  said = '```json\n' + JSON.stringify(written([['tfng', 3]])) + '\n```';
  const made = post({ action: 'maketest', skill: 'reading', topic: 'salt', level: '7', tasks: [['tfng', 3], ['choice', 2]] });
  ok('the script has a passage written', made.ok && made.part.paragraphs.length === 7, JSON.stringify(made).slice(0, 90));
  const ask = JSON.stringify(asked[0]);
  ok('  told the subject, the level and each kind of question',
     /Subject: salt/.test(ask) && /band 7/.test(ask) && /\\"tfng\\", 3 questions/.test(ask) && /\\"choice\\", 2 questions/.test(ask));
  ok('  and left to think, which translating is not', !asked[0].generationConfig.thinkingConfig);
  said = 'Sorry, no.';
  ok('  what cannot be read is said', /Sorry, no/.test(post({ action: 'maketest', skill: 'reading', tasks: [['tfng', 3]] }).error));
  ok('  a kind it does not know is refused', !post({ action: 'maketest', skill: 'reading', tasks: [['constructor', 3]] }).ok);
  delete sb.props.SOTRATU_AI_KEY;
  ok('  with no key it says so', /No AI key/.test(post({ action: 'maketest', skill: 'reading', tasks: [['tfng', 3]] }).error));

  const paper = { id: 'p1', title: '2026', skill: 'reading', from: 'mine', minutes: 60, at: 1766700000000, count: 2,
    parts: [{ title: 'One', text: 'Alpha\nBeta', quiz: '- a list ___', key: '1 TRUE', why: '' },
            { title: 'Two', text: '=Gamma', quiz: '? tfng\nIt is.', key: '2 FALSE', why: '2. vì' }] };
  ok('a paper is kept, a row a passage', post({ action: 'puttest', test: paper }).ok && sb.sheets.Tests.grid.length === 3);
  ok('  and comes back as it went', JSON.stringify(post({ action: 'gettest', id: 'p1' }).test) === JSON.stringify(paper),
     JSON.stringify(post({ action: 'gettest', id: 'p1' }).test).slice(0, 200));
  post({ action: 'puttest', test: { ...paper, id: 'p2', title: 'Other' } });
  post({ action: 'puttest', test: { ...paper, parts: [paper.parts[0]] } });
  const shelf = post({ action: 'gettests' });
  ok('  changed, it takes the place of the old one and leaves the others',
     shelf.tests.length === 2 && shelf.tests.find(t => t.id === 'p1').passages === 1
     && shelf.tests.find(t => t.id === 'p2').passages === 2, JSON.stringify(shelf.tests));
  post({ action: 'deltest', id: 'p2' });
  ok('  deleted, only it goes', post({ action: 'gettests' }).tests.map(t => t.id).join() === 'p1');
  const long = post({ action: 'puttest', test: { ...paper, parts: [{ title: 'x', text: 'a'.repeat(50000), quiz: '', key: '', why: '' }] } });
  ok('  a passage no cell can hold is refused, and the old copy stands',
     !long.ok && post({ action: 'gettest', id: 'p1' }).ok, long.error);
  const run = { id: 'r1', paper: 'p1', title: '2026', skill: 'reading', at: 5, raw: 30, total: 40, band: 7, used: 9000, answers: { 1: 'TRUE' } };
  post({ action: 'testresult', run }); post({ action: 'testresult', run });
  ok('a result is kept once', JSON.stringify(post({ action: 'gettests' }).runs) === JSON.stringify([run]));

  /* --- the page: the place ------------------------------------------------ */
  const posts = [];
  let fail = 0, spoil = false, shelfNow = { ok: true, tests: [], runs: [] };
  const store = unlockedStore(CFG);
  const g = page(store, posts, b => {
    if (b.action === 'maketest') {
      if (fail-- > 0) return { ok: false, error: 'Gemini answered 503' };
      return { ok: true, part: written(b.tasks, spoil), by: 'Gemini' };
    }
    if (b.action === 'gettests') return shelfNow;
    return { ok: true };
  });
  await wait(900);
  const { doc, window: w } = g;
  const $ = id => doc.getElementById(id);
  ok('Practice is gone, and Test is in its place', !$('tab-practice') && $('tab-test') && !$('tab-test').hidden);
  click(w, $('tab-test'));
  await wait(40);
  ok('  with a tab for each paper and one for all four',
     [...doc.querySelectorAll('.test-tab')].map(t => t.textContent).join() === 'Listening,Reading,Writing,Speaking,Mock exam');
  click(w, $('test-mock'));
  ok('  the ones not made yet say so', /not here yet/.test(doc.querySelector('.test-soon').textContent));
  click(w, $('test-reading'));

  /* --- written by the AI -------------------------------------------------- */
  fail = 1;
  click(w, $('make-full'));
  await wait(60);
  ok('a failure is said, and the rest is kept', /503/.test(doc.querySelector('.test-warn').textContent) && $('make-again'));
  const before = posts.filter(p => p.action === 'maketest').length;
  click(w, $('make-again'));
  await wait(60);
  ok('  trying again asks only for what is missing', before === 3 && posts.filter(p => p.action === 'maketest').length === 4);
  const kept = () => JSON.parse(store['engrowdict:tests:v1']);
  const p = Object.values(kept().papers)[0];
  ok('a full test is three passages and forty questions', p.parts.length === 3 && p.count === 40 && p.minutes === 60, p.count);
  const keys = p.parts.map(x => x.key).join('\n').split('\n').map(l => +l.split(' ')[0]);
  ok('  numbered straight through, each with its answer', keys.join() === [...Array(40).keys()].map(i => i + 1).join());
  ok('  sent to the sheet', posts.some(b => b.action === 'puttest' && b.test.parts.length === 3));

  click(w, doc.querySelector('[data-paper] .btn:last-child'));
  await wait(40);
  ok('started: the passage, its questions, the clock and every number',
     $('sit') && doc.querySelectorAll('.sit-n').length === 40 && /^(60:00|59:5\d)$/.test($('sit-clock').textContent)
     && doc.querySelectorAll('.sit-text .prose > *').length === 7, $('sit-clock') && $('sit-clock').textContent);

  /* Every question answered from the key, through the controls themselves. */
  const key = {};
  p.parts.forEach(x => x.key.split('\n').forEach(l => { key[l.split(' ')[0]] = l.slice(l.indexOf(' ') + 1); }));
  const answer = (n, v) => {
    const c = doc.querySelector('.sit-qs [data-n="' + n + '"]');
    if (c.tagName === 'INPUT') type(w, c, v);
    else if (c.tagName === 'SELECT') { c.value = v; c.dispatchEvent(new w.Event('change')); }
    else click(w, [...c.querySelectorAll('.opt')].find(b => b.dataset.v === v));
  };
  for (let part = 0; part < 3; part++) {
    click(w, doc.querySelectorAll('.sit-pick')[part]);
    p.parts[part].key.split('\n').forEach(l => { const n = l.split(' ')[0]; if (n !== '40') answer(n, key[n]); });
  }
  ok('answers light up along the foot', doc.querySelectorAll('.sit-n.done').length === 39,
     doc.querySelectorAll('.sit-n.done').length);

  click(w, $('sit-leave'));
  ok('left, it waits', /Under way/.test(doc.querySelector('.test-on').textContent) && /39 answers/.test(doc.querySelector('.test-on').textContent));
  const again = page(Object.assign({}, store), [], () => ({ ok: true, tests: [], runs: [] }));
  await wait(900);
  click(again.window, again.doc.getElementById('tab-test'));
  await wait(30);
  ok('  after a reload too, and a sheet that lost the paper does not take it away',
     again.doc.getElementById('sit-resume') && !again.errs.length);
  click(again.window, again.doc.getElementById('sit-resume'));
  await wait(30);
  ok('  with the answers still in', again.doc.querySelectorAll('.sit-n.done').length === 39);
  click(w, $('sit-resume'));
  await wait(30);

  let asks = '';
  w.confirm = t => { asks = t; return true; };
  click(w, $('sit-end'));
  await wait(40);
  ok('handing in says what is empty', /1 question is still empty/.test(asks), asks);
  ok('  and is marked: 39 of 40 is band 9', /39 of 40/.test($('test-score').textContent)
     && doc.querySelector('.score-band').textContent === '9.0', doc.querySelector('.score-top').textContent);
  ok('  the result sent to the sheet', posts.some(b => b.action === 'testresult' && b.run.raw === 39));
  click(w, $('score-review'));
  ok('gone through: nothing can be changed', [...doc.querySelectorAll('.sit-qs button, .sit-qs input, .sit-qs select')].every(b => b.disabled));
  ok('  each marked, with why', doc.querySelectorAll('.sit-qs .ans .right').length > 10 && /Vì sao/.test(doc.querySelector('.why').textContent)
     && /“which traders carried far”/.test(doc.querySelector('.why').textContent));
  click(w, doc.querySelectorAll('.sit-pick')[2]);
  ok('  the wrong one shows the answer', doc.querySelector('.sit-qs .ans .wrong').textContent === '✗ ' + key[40],
     doc.querySelector('.sit-qs .ans .wrong').textContent);
  click(w, $('review-out'));
  ok('back on the list, with the result on it', /9\.0/.test(doc.querySelector('[data-run]').textContent));

  spoil = true;
  posts.length = 0;
  click(w, $('make-one'));
  await wait(60);
  const one = Object.values(kept().papers).sort((a, b) => b.at - a.at)[0];
  ok('an answer that cannot be right is left out', !/MAYBE|uranium$/m.test(one.parts[0].key) && one.count < 14 && one.count >= 9
     && !/Statement 0\n/.test(one.parts[0].quiz), one.count);
  ok('  and the number before a gap stays in the line', !/___/.test(one.parts[0].quiz) || /of 20 ___/.test(one.parts[0].quiz));
  shelfNow = { ok: true, tests: [{ id: 'far', title: 'From the phone', skill: 'reading', from: 'mine', minutes: 60, at: 9, count: 40, passages: 3 }], runs: [run] };
  click(w, $('tab-dictionary')); click(w, $('tab-test'));
  await wait(60);
  ok('what another device kept is here; what it deleted is not',
     doc.querySelector('[data-paper="far"]') && doc.querySelectorAll('[data-paper]').length === 1 && doc.querySelector('[data-run="r1"]'),
     doc.querySelectorAll('[data-paper]').length);

  /* --- the reader's own --------------------------------------------------- */
  const own = unlockedStore({}), h = page(own, [], () => new Error('no sheet'));
  await wait(900);
  const d2 = h.doc, w2 = h.window, $2 = id => d2.getElementById(id);
  click(w2, $2('tab-test'));
  ok('with no sheet the AI is not offered, and a test of your own is', !$2('make-full') && $2('test-own'));
  click(w2, $2('test-own'));
  type(w2, $2('tf-title'), 'My book, test 1');
  type(w2, $2('tf-p0'), 'An introduction.\nA\nA new road was built.\nB. The road fell down.\nC It was built again.');
  type(w2, $2('tf-q0'), '? tfng\nThe road is old.\nThe road is long.\n? choice\n! Choose TWO letters, A-D.\nWhich two happened?\n- one\n- two\n- three\n- four\n? short\nWho came?\nWhat was sold?');
  type(w2, $2('tf-p1'), 'Second passage.');
  type(w2, $2('tf-q1'), '? match\nIt fell.\n? ynng\nHe agrees.');
  type(w2, $2('tf-key'), '1 FALSE\n2. NG\n3-4 B, D (in either order)\n5 (the) taxi-driver / cabbie\n6) 10,000 bricks\n7 B');
  await wait(300);
  ok('the form counts the questions against the key, on through the passages',
     /8 questions found, numbered 1 to 8/.test($2('tf-say').textContent) && /No answer yet for 8\./.test($2('tf-say').textContent), $2('tf-say').textContent);
  click(w2, $2('tf-save'));
  await wait(20);
  const mine = Object.values(JSON.parse(own['engrowdict:tests:v1']).papers)[0];
  ok('saved here', mine.count === 8 && mine.from === 'mine');
  click(w2, d2.querySelector('[data-paper] .btn:last-child'));
  await wait(20);
  ok('lettered paragraphs are read as lettered, and "A new road" is not one',
     [...d2.querySelectorAll('.sit-text .pmark')].map(m => m.textContent).join('') === 'ABC'
     && /A new road was built/.test(d2.querySelectorAll('.sit-text .labelled')[0].textContent));
  const put = (n, v) => type(w2, d2.querySelector('.sit-qs input[data-n="' + n + '"]'), v);
  const press = (n, v) => click(w2, [...d2.querySelectorAll('.sit-qs [data-n~="' + n + '"] .opt')].find(b => b.dataset.v === v));
  press(1, 'FALSE'); press(2, 'NOT GIVEN'); press(3, 'D'); press(3, 'A');
  put(5, 'The Taxi Driver'); put(6, '10000 bricks.');
  /* and the clock runs out on it */
  const s = JSON.parse(own['engrowdict:sit:v1']);
  ok('the answers are kept as they are given', s.answers[5] === 'The Taxi Driver');
  const now = w2.Date.now;
  w2.Date.now = () => now() + 80000;
  await wait(1100);
  ok('the clock is measured, not counted', /^58:(3\d|40)$/.test($2('sit-clock').textContent), $2('sit-clock').textContent);
  w2.Date.now = () => now() + 9e6;
  await wait(1100);
  ok('  and a shut laptop does not use the whole hour', /^57:(0\d|10)$/.test($2('sit-clock').textContent), $2('sit-clock').textContent);
  click(w2, $2('sit-end'));
  ok('marked as a key is read: either order, either word, with or without "the"',
     /5 of 7 right/.test($2('test-score').textContent) && /1 question has no key/.test($2('test-score').textContent), d2.querySelector('.score-top').textContent);

  /* --- an older script, and a visitor --------------------------------------- */
  const old = page(unlockedStore(CFG), [], () => ({ ok: false, error: 'Unknown request' }));
  await wait(900);
  click(old.window, old.doc.getElementById('tab-test'));
  await wait(40);
  ok('an older script is said to be older', /older than the page/.test(old.doc.querySelector('.test-warn').textContent));
  const guest = page({}, [], () => ({ ok: false }));
  await wait(900);
  click(guest.window, guest.doc.getElementById('tab-test'));
  ok('a visitor may not add one', !guest.doc.getElementById('test-own') && !guest.doc.getElementById('make-full'));

  done(g.errs.concat(h.errs, old.errs, guest.errs));
  process.exit(0);
})();
