/* Practice: everyday situations, sentences to translate one way or the
   other, each answer marked by the sheet's AI, the misses kept to go over
   again, and what has been done carried between devices in the sheet. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { read, boot, ok, done, wait, click, unlockedStore,
        appsScriptSandbox } = require('./helpers');

const shell = read('docs/index.html');
const CFG = {
  sheetUrl: 'https://docs.google.com/spreadsheets/d/ABC/edit',
  webApp: 'https://script.google.com/macros/s/XYZ/exec',
  key: 'a-secret-key',
};

function page(store, posts, reply) {
  const g = boot({
    html: shell, full: true, store, width: 1440,
    url: 'https://nhutrang0209.github.io/EngrowDict/',
    dataFile: 'docs/data.json',
  });
  const realFetch = g.window.fetch;
  g.window.fetch = (url, opts) => {
    if (opts && opts.method === 'POST') {
      const body = JSON.parse(opts.body);
      posts.push(body);
      return Promise.resolve({ ok: true, json: () => Promise.resolve(reply(body)) });
    }
    return realFetch(url, opts);
  };
  return g;
}

const ITEMS = [
  { dir: 'vi2en', src: 'Chào anh, rất vui được gặp anh.', ref: 'Hi, nice to meet you.', uses: [] },
  { dir: 'en2vi', src: 'How have you been?', ref: 'Dạo này bạn thế nào?', uses: [] },
];

(async () => {
  /* --- the script side --------------------------------------------------- */
  const grids = JSON.parse(read('test/grids.json'));
  const sb = appsScriptSandbox(grids, { SOTRATU_KEY: CFG.key, SOTRATU_AI_KEY: 'AIzaSomethingLongEnough' });
  vm.createContext(sb);
  vm.runInContext(read('sheet-sync.gs') + '\nthis.__doPost = doPost;', sb);
  const post = body => JSON.parse(sb.__doPost({ postData: { contents: JSON.stringify(Object.assign({ key: CFG.key }, body)) } }));
  let said = '';
  const asked = [];
  sb.net.reply = (url, opts) => {
    asked.push(JSON.parse(opts.payload));
    return { code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: said }] } }] }) };
  };

  ok('the script says it can do practice', post({ action: 'ping' }).can.indexOf('practice') > -1);
  said = JSON.stringify({ items: ITEMS });
  const drill = post({ action: 'drill', lesson: { title: 'Greetings', goal: 'saying hello', level: 'A2' },
                       n: 2, dir: 'mix', words: ['acquire', 'delighted'] });
  ok('drill: the model writes sentences for the lesson', drill.ok && drill.items.length === 2
     && drill.items[0].dir === 'vi2en' && drill.items[1].ref === 'Dạo này bạn thế nào?', JSON.stringify(drill).slice(0, 120));
  const shapes = [
    ['a bare list', JSON.stringify(ITEMS)],
    ['in a code fence', '```json\n' + JSON.stringify({ items: ITEMS }) + '\n```'],
    ['under another name', JSON.stringify({ sentences: ITEMS })],
    ['other field names', JSON.stringify({ items: [
      { direction: 'Vietnamese to English', sentence: ITEMS[0].src, translation: ITEMS[0].ref },
      { direction: 'en2vi', en: ITEMS[1].src, vi: ITEMS[1].ref }] })],
  ];
  for (const [what, text] of shapes) {
    said = text;
    const d = post({ action: 'drill', lesson: { title: 'Greetings', level: 'A2' }, n: 2, dir: 'mix' });
    ok('  read when the model answers ' + what, d.ok && d.items.length === 2 && d.items[0].src === ITEMS[0].src
       && d.items[1].dir === 'en2vi' && d.items[1].ref === ITEMS[1].ref, JSON.stringify(d).slice(0, 160));
  }
  said = 'Sorry, I cannot help with that.';
  const blank = post({ action: 'drill', lesson: { title: 'Greetings', level: 'A2' }, n: 2 });
  ok('  nothing readable: it says what the model did say', !blank.ok && /Sorry, I cannot help/.test(blank.error), blank.error);
  said = JSON.stringify({ items: ITEMS });
  post({ action: 'drill', lesson: { title: 'Greetings', goal: 'saying hello', level: 'A2' }, n: 2, dir: 'mix', words: ['acquire', 'delighted'] });
  const ask1 = JSON.stringify(asked[asked.length - 1]);
  ok('  told the lesson, its level, which way, and the words to work in',
     /Greetings/.test(ask1) && /A2/.test(ask1) && /half/.test(ask1) && /acquire, delighted/.test(ask1));

  said = 'Here you are: ' + JSON.stringify({ score: 7.6, verdict: 'Gần đúng', fixed: 'Hi, nice to meet you.',
    better: ['Great to meet you.'], notes: ['Thiếu "to".'] });
  const g = post({ action: 'grade', dir: 'vi2en', src: ITEMS[0].src, ref: ITEMS[0].ref, answer: 'Hi, nice meet you.' });
  ok('grade: a score out of ten, what put right, better ways and why', g.ok && g.score === 8
     && g.fixed === 'Hi, nice to meet you.' && g.better[0] === 'Great to meet you.' && g.notes.length === 1, JSON.stringify(g));
  const ask2 = JSON.stringify(asked[asked.length - 1]);
  ok('  the model is shown the sentence, the reference and the answer',
     /nice meet you/.test(ask2) && /Vietnamese to English/.test(ask2) && /Reference: Hi, nice to meet you/.test(ask2));

  delete sb.props.SOTRATU_AI_KEY;
  const none = post({ action: 'grade', dir: 'vi2en', src: 'x', answer: 'y' });
  ok('  with no AI key it says how to set one', !none.ok && /AI key/.test(none.error), none.error);

  ok('progress: nothing kept yet', post({ action: 'getpractice' }).progress === null);
  post({ action: 'practice', progress: { lessons: { greet: { best: 80 } }, review: [] }, at: 2000 });
  const back = post({ action: 'getpractice' });
  ok('  kept in a tab of its own, and read back with its time', back.progress.lessons.greet.best === 80 && back.at === 2000
     && !!sb.sheets['Practice Progress'], JSON.stringify(back));
  ok('  an older copy does not overwrite a newer one',
     post({ action: 'practice', progress: { lessons: {} }, at: 1000 }).stale === true
     && post({ action: 'getpractice' }).progress.lessons.greet.best === 80);

  /* --- the page ----------------------------------------------------------- */
  const posts = [];
  let grade = () => ({ ok: true, score: 9, verdict: 'Tốt', fixed: '', better: ['Lovely to meet you.'], notes: [] });
  const a = page(unlockedStore(CFG), posts, body => {
    if (body.action === 'drill') return { ok: true, items: ITEMS, by: 'Gemini' };
    if (body.action === 'grade') return grade(body);
    if (body.action === 'getpractice') return { ok: true, progress: null, at: 0 };
    return { ok: true };
  });
  await wait(900);
  const { doc, window: w } = a;
  const tab = doc.getElementById('tab-practice');
  ok('Practice is a place on the rail', !!tab && !tab.hidden);
  click(w, tab);
  await wait(40);
  ok('  a course of lessons in units, easy to harder',
     doc.querySelectorAll('.prac-unit').length === 5 && doc.querySelectorAll('.prac-lesson').length === 25,
     doc.querySelectorAll('.prac-lesson').length + ' lessons');
  ok('  every one not tried yet', /Not tried yet/.test(doc.getElementById('lesson-greet').textContent));

  click(w, doc.getElementById('lesson-greet'));
  await wait(40);
  const drillPost = posts.find(p => p.action === 'drill');
  ok('a lesson asks the sheet for its sentences, with words from the notebook',
     !!drillPost && drillPost.lesson.title === 'Greetings and introductions' && drillPost.words.length > 0,
     JSON.stringify(drillPost && drillPost.words));
  ok('  and shows the first, which way it goes', /Vietnamese → English/i.test(doc.querySelector('.prac-dir').textContent)
     && doc.getElementById('prac-src').textContent === ITEMS[0].src);

  const ta = doc.getElementById('prac-in');
  ta.value = 'Hi, nice to meet you.';
  click(w, doc.getElementById('prac-check'));
  await wait(40);
  const gp = posts.find(p => p.action === 'grade');
  ok('Check sends the answer to be marked', !!gp && gp.answer === 'Hi, nice to meet you.' && gp.ref === ITEMS[0].ref);
  ok('  and shows the mark, the model answer and another way to say it',
     /9\/10/.test(doc.getElementById('prac-mark').textContent)
     && /Hi, nice to meet you\./.test(doc.getElementById('prac-mark').textContent)
     && /Lovely to meet you/.test(doc.getElementById('prac-mark').textContent));

  grade = () => ({ ok: true, score: 3, verdict: 'Sai nghĩa', fixed: 'Dạo này bạn thế nào?', better: [], notes: ['"How have you been" là hỏi thăm.'] });
  click(w, doc.getElementById('prac-next'));
  await wait(20);
  doc.getElementById('prac-in').value = 'Bạn đã ở đâu?';
  click(w, doc.getElementById('prac-check'));
  await wait(40);
  ok('a wrong answer is put right, and why is said in Vietnamese',
     /3\/10/.test(doc.getElementById('prac-mark').textContent)
     && /Put right/.test(doc.getElementById('prac-mark').textContent)
     && /hỏi thăm/.test(doc.getElementById('prac-mark').textContent));
  click(w, doc.getElementById('prac-next'));
  await wait(40);
  ok('the end of the lesson says how it went', /60%/.test(doc.getElementById('prac-end').textContent),
     doc.getElementById('prac-end').textContent.slice(0, 80));
  const store = JSON.parse(a.store['engrowdict:practice:v1']);
  ok('  the lesson keeps its best', store.lessons.greet.best === 60 && store.lessons.greet.runs === 1);
  ok('  and the sentence got wrong is kept to go over again',
     store.review.length === 1 && store.review[0].src === ITEMS[1].src);
  ok('  all of it sent to the sheet', posts.some(p => p.action === 'practice' && p.progress.lessons.greet));

  click(w, doc.getElementById('prac-home'));
  await wait(20);
  ok('back on the lessons: the best shown, and one sentence to go over',
     /Best 60%/.test(doc.getElementById('lesson-greet').textContent)
     && /1\s*sentence to go over again/.test(doc.getElementById('prac-review').textContent));
  grade = () => ({ ok: true, score: 9, verdict: 'Đúng rồi', fixed: '', better: [], notes: [] });
  click(w, doc.getElementById('prac-review'));
  await wait(20);
  doc.getElementById('prac-in').value = 'Dạo này bạn thế nào?';
  click(w, doc.getElementById('prac-check'));
  await wait(40);
  ok('got right on going over it, it is let go',
     JSON.parse(a.store['engrowdict:practice:v1']).review.length === 0);

  done(a.errs);
})();
