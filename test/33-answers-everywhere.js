/* The answers to a passage's questions, on every device.

   They were kept in the browser they were typed in, so a set half answered on
   the laptop was a blank set on the phone. Now they go to the sheet — a tab of
   their own, one row a passage — when the ⇡ over the questions is pressed,
   and Sync on another device brings them down, Sync being the button that
   reads the sheet and nothing else. This runs the real Apps Script against a fake workbook and two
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
      // publishing the words is 09-sync-button.js's business, not this one's
      const said = body.action === 'sync'
        ? JSON.stringify({ ok: true, published: false, data: null, error: 'not under test' })
        : old && /answers/.test(body.action)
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

async function pressPush(g) {
  click(g.window, g.doc.getElementById('quiz-push'));
  await wait(150);
}

async function pressSync(g) {
  click(g.window, g.doc.getElementById('sync-sheet'));
  await wait(300);
}

const pressed = g => [...g.doc.querySelectorAll('#quiz-pane .qrow')]
  .map(row => (row.querySelector('.opt[aria-pressed="true"]') || {}).textContent || '-');
const toastOf = g => { const t = g.doc.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; };
const pick = (g, row, word) => [...g.doc.querySelectorAll('#quiz-pane .qrow')[row]
  .querySelectorAll('.opt')].find(b => b.textContent === word);

(async () => {
  const title = base.readings[0].title;

  /* --- the laptop ---------------------------------------------------------- */
  const laptop = device();
  await wait(900);
  await openQuestions(laptop);
  ok('the questions are open on the laptop', !!laptop.doc.getElementById('quiz-pane'));
  posts = [];
  click(laptop.window, pick(laptop, 0, 'FALSE'));
  await wait(1600);
  ok('answering sends nothing anywhere: the answers are the reader\'s until they say so',
     posts.length === 0 && !held()[title], posts.join(', ') || 'nothing sent');

  await pressSync(laptop);
  ok('Sync only reads: it does not send the answers up',
     !held()[title] && posts.indexOf('answers') < 0, posts.join(', '));

  ok('the questions carry a button to send them',
     !!laptop.doc.getElementById('quiz-push'));
  await pressPush(laptop);
  const row = held()[title];
  ok('  which sends the answers of this passage to the sheet',
     !!row && row.a['1'] === 'FALSE', JSON.stringify(row));
  ok('  with the time they were given, every digit of it',
     !!row && row.at > 1e12, row && String(row.at));
  ok('  and says so', /sent to the sheet/i.test(toastOf(laptop)), toastOf(laptop));

  /* --- the phone, which has never seen this passage -------------------------- */
  const phone = device();
  await wait(900);
  posts = [];
  await openQuestions(phone);
  ok('another device opening the questions asks the sheet for nothing',
     posts.length === 0 && pressed(phone)[0] === '-', posts.join(', ') || pressed(phone).join(' | '));
  await pressSync(phone);
  ok('  and its Sync brings the answer down, onto the questions already open',
     pressed(phone)[0] === 'FALSE', pressed(phone).join(' | '));
  ok('  saying so', /brought down/.test(toastOf(phone)), toastOf(phone));

  click(phone.window, pick(phone, 1, 'TRUE'));
  await wait(30);
  await pressPush(phone);

  const again = device();
  await wait(900);
  await pressSync(again);
  await openQuestions(again);
  ok('what the phone added reaches the next device too',
     pressed(again).join(',') === 'FALSE,TRUE', pressed(again).join(' | '));

  /* --- the older write loses ----------------------------------------------- */
  const stale = JSON.parse(sandbox.__doPost({ postData: { contents: JSON.stringify({
    key: KEY, action: 'answers', passage: title, answers: {}, at: 1000 }) } }));
  ok('a write older than the one the sheet holds is not allowed to undo it',
     stale.stale === true && held()[title].a['2'] === 'TRUE', JSON.stringify(stale));

  /* --- a script older than the page ---------------------------------------- */
  const behind = device(true);
  await wait(900);
  await openQuestions(behind);
  click(behind.window, pick(behind, 0, 'TRUE'));
  await pressPush(behind);
  ok('a script that does not know the request is said, and the answers stay here',
     /Apps Script/.test(toastOf(behind)) && pressed(behind)[0] === 'TRUE',
     toastOf(behind) || 'no toast');

  const ping = JSON.parse(sandbox.__doPost({ postData: { contents: JSON.stringify({
    key: KEY, action: 'ping' }) } }));
  ok('the ping says the script can carry answers',
     (ping.can || []).indexOf('answers') > -1, JSON.stringify(ping.can));

  done();
})();
