/* The answers to a passage's questions, on every device.

   They were kept in the browser they were typed in, so a set half answered on
   the laptop was a blank set on the phone. Now they go to the sheet — a tab of
   their own, one row a passage — and come back down wherever the questions
   are opened. This runs the real Apps Script against a fake workbook and two
   browsers against that script, the way two devices share one sheet. */
const vm = require('vm');
const { read, boot, ok, done, wait, click, unlockedStore,
        appsScriptSandbox } = require('./helpers');

const shell = read('docs/index.html');
const base = JSON.parse(read('docs/data.json'));

const QUIZ = [
  '# Questions 1-2',
  '! Do the following statements agree with the information given?',
  '? tfng',
  'The first statement. = F',
  'The second statement. = TRUE',
].join('\n');

const WEB_APP = 'https://script.google.com/macros/s/test/exec';
const KEY = 'a-secret-key';

const grids = JSON.parse(read('test/grids.json'));
const sandbox = appsScriptSandbox(grids, { SOTRATU_KEY: KEY });
vm.createContext(sandbox);
vm.runInContext(read('sheet-sync.gs') + '\nthis.__doPost = doPost;', sandbox);

let posts = [];
const held = () => JSON.parse(sandbox.__doPost({ postData: { contents: JSON.stringify({
  key: KEY, action: 'getanswers' }) } })).answers || {};
function sheetFetch(old) {
  return (url, init) => {
    if (init && init.method === 'POST') {
      const body = JSON.parse(init.body);
      posts.push(body.action);
      const said = old && /answers/.test(body.action)
        ? JSON.stringify({ ok: false, error: 'Unknown request' })
        : sandbox.__doPost({ postData: { contents: init.body } });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(said)) });
    }
    const d = JSON.parse(JSON.stringify(base));
    d.readings.forEach(r => { delete r.quiz; });
    d.readings[0].quiz = QUIZ;
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(d) });
  };
}

const device = old => boot({
  html: shell, full: true,
  store: unlockedStore({ webApp: WEB_APP, key: KEY, sheetUrl: '' }),
  url: 'https://nhutrang0209.github.io/EngrowDict/',
  fetchStub: sheetFetch(old),
});

async function openQuestions(g) {
  click(g.window, g.doc.getElementById('tab-questions'));
  await wait(40);
  click(g.window, g.doc.querySelector('.hit'));
  await wait(150);
}

const pressed = g => [...g.doc.querySelectorAll('#quiz-pane .qrow')]
  .map(row => (row.querySelector('.opt[aria-pressed="true"]') || {}).textContent || '-');

(async () => {
  const title = base.readings[0].title;

  /* --- the laptop ---------------------------------------------------------- */
  const laptop = device();
  await wait(900);
  await openQuestions(laptop);
  ok('the questions are open on the laptop', !!laptop.doc.getElementById('quiz-pane'));
  const falseOpt = [...laptop.doc.querySelectorAll('#quiz-pane .qrow')[0]
    .querySelectorAll('.opt')].find(b => b.textContent === 'FALSE');
  click(laptop.window, falseOpt);
  await wait(1600);
  const row = held()[title];
  ok('an answer goes to the sheet once the typing stops',
     !!row && row.a['1'] === 'FALSE', JSON.stringify(row));
  ok('  with the time it was given, every digit of it',
     !!row && row.at > 1e12, row && String(row.at));

  /* --- the phone, which has never seen this passage -------------------------- */
  const phone = device();
  await wait(900);
  await openQuestions(phone);
  ok('another device opening the questions finds the answer there',
     pressed(phone)[0] === 'FALSE', pressed(phone).join(' | '));

  const trueOpt = [...phone.doc.querySelectorAll('#quiz-pane .qrow')[1]
    .querySelectorAll('.opt')].find(b => b.textContent === 'TRUE');
  click(phone.window, trueOpt);
  await wait(1600);

  const again = device();
  await wait(900);
  await openQuestions(again);
  ok('  and what the phone added comes back to the next one too',
     pressed(again).join(',') === 'FALSE,TRUE', pressed(again).join(' | '));

  /* --- the older write loses ----------------------------------------------- */
  const stale = JSON.parse(sandbox.__doPost({ postData: { contents: JSON.stringify({
    key: KEY, action: 'answers', passage: title, answers: {}, at: 1000 }) } }));
  ok('a write older than the one the sheet holds is not allowed to undo it',
     stale.stale === true
     && held()[title].a['2'] === 'TRUE',
     JSON.stringify(stale));

  /* --- a script older than the page ---------------------------------------- */
  const behind = device(true);
  await wait(900);
  await openQuestions(behind);
  await wait(60);
  const said = behind.doc.querySelector('.toast');
  ok('a script that does not know the request is said once, and the page goes on',
     !!behind.doc.getElementById('quiz-pane')
     && /Apps Script/.test((said || {}).textContent || ''),
     (said || {}).textContent || 'no toast');

  const ping = JSON.parse(sandbox.__doPost({ postData: { contents: JSON.stringify({
    key: KEY, action: 'ping' }) } }));
  ok('the ping says the script can carry answers',
     (ping.can || []).indexOf('answers') > -1, JSON.stringify(ping.can));

  done();
})();
