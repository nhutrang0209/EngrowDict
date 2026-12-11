/* The web -> sheet path, checked from both ends:

   A. In the browser: Settings holds the link, adding a word posts the right
      body, and nothing is sent while the passcode is still locked.
   B. In Apps Script: doPost inserts rows into the right tab in alphabetical
      order and in the sheet's own format — checked by reading the patched
      sheet back and seeing the new word come out whole.

   Google itself is never touched: SpreadsheetApp and fetch are both stand-ins.
   Deploying the Web App, and CORS, can only be checked on the real thing. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { read, boot, ok, done, wait, click, btn, addWord,
        unlockedStore, BACKUP_KEY, appsScriptSandbox } = require('./helpers');

const shell = read('docs/index.html');
const CFG = {
  sheetUrl: 'https://docs.google.com/spreadsheets/d/ABC/edit',
  webApp: 'https://script.google.com/macros/s/XYZ/exec',
  key: 'a-secret-key',
};

function page(store, posts, reply) {
  const g = boot({
    html: shell, full: true, store,
    url: 'https://nhutrang0209.github.io/EngrowDict/',
    dataFile: 'docs/data.json',
  });
  const realFetch = g.window.fetch;
  g.window.fetch = (url, opts) => {
    if (opts && opts.method === 'POST') {
      posts.push({ url, body: JSON.parse(opts.body), headers: opts.headers });
      return Promise.resolve({ ok: true, json: () => Promise.resolve(reply()) });
    }
    return realFetch(url, opts);
  };
  return g;
}

(async () => {
  /* ------------------------------------------------ A. in the browser */
  const posts0 = [];
  const a = page(unlockedStore(), posts0,
    () => ({ ok: true, pong: true, script: 'SCRIPT-ID-1', ai: '', aiModel: '' }));
  await wait(900);
  const { doc, window: w } = a;

  ok('unlocked but unconfigured: no Open sheet button', doc.getElementById('open-sheet').hidden);
  ok('unlocked but unconfigured: no Write to sheet button', doc.getElementById('push-sheet').hidden);
  click(w, doc.getElementById('add-word'));
  ok('the add form hides the write-to-sheet tick', doc.getElementById('to-sheet-row').hidden);
  doc.getElementById('form-dlg').close();

  // fill in Settings through the Edit buttons
  const setDlg = doc.getElementById('set-dlg');
  click(w, doc.getElementById('settings-btn'));
  for (const [id, value] of [['sheet', CFG.sheetUrl], ['webapp', CFG.webApp], ['key', CFG.key]]) {
    const row = doc.getElementById('row-' + id);
    click(w, row.querySelector('.edit-btn'));
    row.querySelector('input').value = value;
  }
  click(w, btn(doc, '#set-dlg .dlg-foot .btn', 'Test connection'));
  await wait(60);
  ok('Test connection sends a ping',
     posts0.length === 1 && posts0[0].body.action === 'ping',
     JSON.stringify(posts0[0] && posts0[0].body));
  ok('the ping carries the key', posts0[0].body.key === CFG.key);
  ok('it reports success', doc.getElementById('set-msg').textContent.includes('Connected'),
     doc.getElementById('set-msg').textContent);
  ok('  and, with no key in the sheet, says the Vietnamese column is Google Translate',
     /No key for the Vietnamese column is set/.test(doc.getElementById('set-msg').textContent) &&
     /EngrowDict menu/.test(doc.getElementById('set-msg').textContent),
     doc.getElementById('set-msg').textContent);
  ok('  and names the script it means, since a sheet may hold a copy of it',
     /SCRIPT-ID-1/.test(doc.getElementById('set-msg').textContent) &&
     /SOTRATU_AI_KEY/.test(doc.getElementById('set-msg').textContent),
     doc.getElementById('set-msg').textContent);

  /* A sheet that has one says which service, and which model. */
  const postsAi = [];
  const withAi = page(unlockedStore({ webApp: CFG.webApp, key: CFG.key, sheetUrl: CFG.sheetUrl }),
    postsAi, () => ({ ok: true, pong: true, ai: 'Gemini', aiModel: 'gemini-2.5-flash' }));
  await wait(900);
  click(withAi.window, withAi.doc.getElementById('settings-btn'));
  click(withAi.window, btn(withAi.doc, '#set-dlg .dlg-foot .btn', 'Test connection'));
  await wait(60);
  ok('a sheet with a key says so from the page, without a word being looked up',
     /Auto Fill asks Gemini for the Vietnamese \(gemini-2\.5-flash\)/
       .test(withAi.doc.getElementById('set-msg').textContent),
     withAi.doc.getElementById('set-msg').textContent);
  withAi.doc.getElementById('set-dlg').close();

  /* The key for the Vietnamese column goes to the script, not into this
     browser: typed here, sent, and never read back. */
  const posts2 = [];
  const sender = page(unlockedStore({ webApp: CFG.webApp, key: CFG.key, sheetUrl: CFG.sheetUrl }),
    posts2, () => ({ ok: true, ai: 'Gemini', aiModel: 'gemini-2.5-flash' }));
  await wait(900);
  click(sender.window, sender.doc.getElementById('settings-btn'));
  sender.doc.getElementById('ai-in').value = ' AQ.Ab8RN6NotARealKeyAtAll ';
  click(sender.window, sender.doc.getElementById('ai-send'));
  await wait(60);
  ok('Settings sends the AI key to the script that answers this link',
     posts2.length === 1 && posts2[0].body.action === 'setai' &&
     posts2[0].body.aiKey === 'AQ.Ab8RN6NotARealKeyAtAll',
     JSON.stringify(posts2[0] && posts2[0].body));
  ok('  the box is emptied and the answer says which service is answering',
     sender.doc.getElementById('ai-in').value === '' &&
     /Auto Fill asks Gemini \(gemini-2\.5-flash\)/
       .test(sender.doc.getElementById('set-msg').textContent),
     sender.doc.getElementById('set-msg').textContent);
  ok('  and the key is not kept in this browser',
     !JSON.stringify(sender.store).includes('AQ.Ab8RN6'),
     JSON.stringify(sender.store).slice(0, 80));
  ok('  the field never shows what the script holds',
     sender.doc.getElementById('ai-in').type === 'password');
  sender.doc.getElementById('set-dlg').close();

  click(w, btn(doc, '#set-dlg .dlg-foot .btn', 'Save'));
  await wait(60);
  setDlg.close();
  ok('the real config is not inside the published files',
     !shell.includes(CFG.key) && !shell.includes('/macros/s/XYZ/') &&
     !read('docs/data.json').includes(CFG.key),
     'only placeholder text in the inputs, no real link or key');
  ok('the Open sheet button appears', !doc.getElementById('open-sheet').hidden &&
     doc.getElementById('open-sheet').href === CFG.sheetUrl);

  click(w, doc.getElementById('add-word'));
  ok('the write-to-sheet tick appears, on by default',
     !doc.getElementById('to-sheet-row').hidden && doc.getElementById('to-sheet').checked);
  doc.getElementById('form-dlg').close();

  addWord(a, {
    word: 'susurrus',
    pos: 'n',
    ipa: '/suːˈsʌr.əs/',
    def: 'a soft murmuring or rustling sound',
    vi: 'tiếng xào xạc',
  });
  await wait(250);

  const add = posts0[posts0.length - 1];
  ok('adding a word posts to the Web App',
     add && add.body.action === 'add' && add.url === CFG.webApp);
  ok('the post carries the word, phonetics and meaning',
     add.body.entry.word === 'susurrus' && add.body.entry.ipa === '/suːˈsʌr.əs/' &&
     add.body.entry.senses[0].vi === 'tiếng xào xạc',
     JSON.stringify(add.body.entry).slice(0, 110));
  ok('no custom headers, so no CORS preflight', !add.headers);
  ok('the entry is badged as being in the sheet', !!doc.querySelector('.kind-sheet'),
     doc.querySelector('.kind-sheet')?.textContent);
  ok('nothing is left waiting', doc.getElementById('push-sheet').hidden);

  /* --- a word the notebook already holds -----------------------------------
     Eight pairs of duplicates were in the sheet before this was checked, each
     copy with its own Vietnamese, so neither is the wrong one to keep and both
     have to be read before either can go. Cheaper to not make the ninth. */
  const postsBefore = posts0.length;
  const dlg2 = addWord(a, { word: 'susurrus', vi: 'lại tiếng xào xạc' });
  await wait(250);
  ok('adding a word the notebook already holds is refused',
     posts0.length === postsBefore, posts0.length - postsBefore + ' posts sent');
  ok('  saying so, and where the new sense belongs instead',
     /already in the notebook/.test(a.doc.getElementById('form-msg').textContent) &&
     /Open it/.test(a.doc.getElementById('form-msg').textContent),
     a.doc.getElementById('form-msg').textContent);
  ok('  with the form still open, so the typing is not thrown away',
     dlg2.open && dlg2.querySelector('[name=word]').value === 'susurrus',
     dlg2.open ? 'open' : 'closed');
  ok('  and nothing kept on the device either',
     (a.store[BACKUP_KEY] || '').split('susurrus').length === 2,
     (a.store[BACKUP_KEY] || '').split('susurrus').length - 1 + ' copies');
  dlg2.close();

  /* The same word under another kind is a different entry: the notebook holds
     "cast" as a word and again as an idiom, and twenty-two more like it. */
  const postsKind = posts0.length;
  const dlg3 = addWord(a, { word: 'susurrus', type: 'idiom', vi: 'thành ngữ' });
  await wait(250);
  ok('the same word of another kind is still allowed through',
     posts0.length === postsKind + 1 &&
     posts0[posts0.length - 1].body.entry.type === 'idiom',
     posts0.length - postsKind + ' posts sent');

  // a locked visitor sends nothing at all
  const postsLocked = [];
  const locked = page({ 'engrowdict:settings:v1': JSON.stringify(
    Object.assign({ code: '229922', unlocked: false }, CFG)) }, postsLocked, () => ({ ok: true }));
  await wait(900);
  click(locked.window, locked.doc.getElementById('add-word'));
  ok('a locked visitor cannot even open the add form',
     !locked.doc.getElementById('form-dlg').open && postsLocked.length === 0);
  ok('  and no Write to sheet button is offered',
     locked.doc.getElementById('push-sheet').hidden);

  // the sheet refuses: keep the word and offer a retry
  const posts1 = [];
  const b = page(unlockedStore(CFG), posts1, () => ({ ok: false, error: 'Wrong key' }));
  await wait(900);
  addWord(b, { word: 'thole', vi: 'chịu đựng' });
  await wait(250);
  ok('a refused write still keeps the word locally',
     !!b.store[BACKUP_KEY] && b.store[BACKUP_KEY].includes('thole'));
  ok('the error is spelled out with a retry',
     b.doc.getElementById('banner').textContent.includes('Wrong key'),
     b.doc.getElementById('banner').textContent.slice(0, 74));
  ok('the top bar counts what is still waiting',
     !b.doc.getElementById('push-sheet').hidden &&
     b.doc.getElementById('push-sheet').textContent.includes('1 word'),
     b.doc.getElementById('push-sheet').textContent);

  /* ------------------------------------------------ B. in Apps Script */
  const grids = JSON.parse(fs.readFileSync(path.join(__dirname, 'grids.json'), 'utf8'));

  const props = { SOTRATU_KEY: CFG.key };
  const sandbox = appsScriptSandbox(grids, props);
  vm.createContext(sandbox);
  vm.runInContext(read('sheet-sync.gs') + '\nthis.__doPost = doPost; this.__buildData = buildData;', sandbox);

  const call = payload => JSON.parse(sandbox.__doPost({ postData: { contents: JSON.stringify(payload) } }));

  ok('doPost refuses a wrong key', call({ key: 'nope', action: 'ping' }).ok === false);
  const pong = call({ key: CFG.key, action: 'ping' });
  ok('doPost answers a ping with the right key', pong.ok === true);
  ok('  and names the script that answered, so a copy of it can be told apart',
     pong.script === 'script-id-under-test' && pong.ai === '', JSON.stringify(pong));

  /* setai is how the page puts a key in without anybody hunting for the right
     Apps Script project. */
  const set1 = call({ key: CFG.key, action: 'setai', aiKey: ' AQ.Ab8RN6ALongEnoughFakeKey ' });
  ok('setai puts the key in the script that answers, trimmed',
     set1.ok && set1.ai === 'Gemini' && set1.aiModel === 'gemini-3.5-flash' &&
     sandbox.props.SOTRATU_AI_KEY === 'AQ.Ab8RN6ALongEnoughFakeKey',
     JSON.stringify(set1));
  ok('  and the ping now says a key is set, still without sending it',
     JSON.stringify(call({ key: CFG.key, action: 'ping' })) ===
     JSON.stringify({ ok: true, pong: true, script: 'script-id-under-test',
                      can: ['questions', 'figures', 'answers', 'books', 'practice'],
                      ai: 'Gemini', aiModel: 'gemini-3.5-flash' }),
     JSON.stringify(call({ key: CFG.key, action: 'ping' })));
  ok('  a key with a space in it, or a short one, is refused',
     call({ key: CFG.key, action: 'setai', aiKey: 'my chatgpt password' }).ok === false &&
     call({ key: CFG.key, action: 'setai', aiKey: 'sk-tiny' }).ok === false &&
     sandbox.props.SOTRATU_AI_KEY === 'AQ.Ab8RN6ALongEnoughFakeKey');
  ok('  a named model is kept, and dropped again when none is named',
     call({ key: CFG.key, action: 'setai', aiKey: 'AQ.Ab8RN6ALongEnoughFakeKey',
            aiModel: 'gemini-3-flash-preview' }).aiModel === 'gemini-3-flash-preview' &&
     call({ key: CFG.key, action: 'setai', aiKey: 'AQ.Ab8RN6ALongEnoughFakeKey' })
       .aiModel === 'gemini-3.5-flash');
  ok('  and an empty key takes it back out',
     call({ key: CFG.key, action: 'setai', aiKey: '' }).ai === '' &&
     sandbox.props.SOTRATU_AI_KEY === undefined);
  ok('  none of which works without the sync key',
     call({ key: 'nope', action: 'setai', aiKey: 'AQ.Ab8RN6ALongEnoughFakeKey' }).ok === false &&
     sandbox.props.SOTRATU_AI_KEY === undefined);

  // Sample words must not already exist, or find() would pick up an old entry.
  const existing = new Set(sandbox.__buildData().entries.map(e => e.word));
  const samples = ['susurrus', 'thole', 'muddle sideways'];
  ok('the sample words are new to the sheet', samples.every(x => !existing.has(x)),
     samples.filter(x => existing.has(x)).join(', ') || 'all three are new');

  const before = sandbox.__buildData().entries.length;
  const res = call({ key: CFG.key, action: 'add', entry: add.body.entry });
  ok('inserted into the Vocabulary tab', res.ok && res.sheet === 'Vocabulary', JSON.stringify(res));

  const after = sandbox.__buildData().entries;
  ok('reading the sheet back shows exactly one more entry', after.length === before + 1,
     before + ' → ' + after.length);
  const got = after.find(e => e.word === 'susurrus');
  ok('the new word comes back whole',
     !!got && got.pos === 'n' && got.ipa === '/suːˈsʌr.əs/' &&
     got.senses[0].vi === 'tiếng xào xạc' &&
     got.senses[0].def === 'a soft murmuring or rustling sound',
     got ? got.word + ' (' + got.pos + ') ' + got.ipa + ' — ' + got.senses[0].vi : 'not found');

  const at = after.indexOf(got);
  ok('it landed in the right alphabetical place',
     after[at - 1].word.toLowerCase() < 'susurrus' && after[at + 1].word.toLowerCase() > 'susurrus',
     after[at - 1].word + '  <  susurrus  <  ' + after[at + 1].word);

  const multi = {
    type: 'word', word: 'thole', pos: 'v', ipa: '/θəʊl/', note: '',
    senses: [
      { def: 'to endure something without complaint', eg: ['she tholed the long winter'],
        vi: 'chịu đựng' },
      { def: 'a pin in the side of a boat that holds an oar', eg: [], vi: 'cọc chèo' },
    ],
  };
  ok('a multi-sense word inserts', call({ key: CFG.key, action: 'add', entry: multi }).ok);
  const q = sandbox.__buildData().entries.find(e => e.word === 'thole');
  ok('both senses and the example survive the round trip',
     !!q && q.senses.length === 2 && q.senses[0].eg[0] === 'she tholed the long winter' &&
     q.senses[1].vi === 'cọc chèo',
     q ? q.senses.length + ' senses, example: ' + q.senses[0].eg[0] : 'not found');

  ok('a phrasal verb inserts', call({ key: CFG.key, action: 'add', entry: {
    type: 'phrasal', word: 'muddle sideways', verb: 'muddle', particle: 'sideways',
    senses: [{ def: 'to manage without a plan', eg: [], vi: 'xoay xở cho qua' }],
  } }).ok);

  /* --- and the sheet is the one that finally says no -----------------------
     The page checks against the words it was published with, which is a
     device that has not synced today and another device that added something
     this morning. The tab itself is the only thing that knows. */
  const wasN = sandbox.__buildData().entries.length;
  const again = call({ key: CFG.key, action: 'add', entry: {
    type: 'word', word: 'susurrus', pos: 'n',
    senses: [{ def: 'another go at the same word', eg: [], vi: 'lại tiếng xào xạc' }],
  } });
  ok('a word already on the tab is refused', again.ok === false && again.duplicate === true,
     JSON.stringify(again));
  ok('  naming the tab and the row it is already on',
     /susurrus/.test(again.error) && /Vocabulary/.test(again.error) &&
     again.row > 1 && /row \d+/.test(again.error), again.error);
  ok('  and nothing is written', sandbox.__buildData().entries.length === wasN,
     wasN + ' → ' + sandbox.__buildData().entries.length);

  ok('a phrasal verb already on its tab is refused too',
     call({ key: CFG.key, action: 'add', entry: {
       type: 'phrasal', word: 'muddle sideways', verb: 'muddle', particle: 'sideways',
       senses: [{ def: 'again', eg: [], vi: 'lại' }],
     } }).duplicate === true);
  ok('  but the same verb with another particle is a different entry',
     call({ key: CFG.key, action: 'add', entry: {
       type: 'phrasal', word: 'muddle upwards', verb: 'muddle', particle: 'upwards',
       senses: [{ def: 'to manage upwards without a plan', eg: [], vi: 'xoay xở lên' }],
     } }).ok === true);
  ok('  and the same word on another tab is a different entry',
     call({ key: CFG.key, action: 'add', entry: {
       type: 'idiom', word: 'susurrus',
       senses: [{ def: 'not the same thing at all', eg: [], vi: 'thành ngữ' }],
     } }).ok === true);
  const pv = sandbox.__buildData().entries.find(e => e.word === 'muddle sideways');
  ok('the phrasal verb reads back correctly',
     !!pv && pv.verb === 'muddle' && pv.particle === 'sideways' &&
     pv.senses[0].vi === 'xoay xở cho qua', pv ? pv.word : 'not found');

  /* ------------------------- C. pointing the same script at another sheet */
  /* Changing the Google Sheet link in Settings is the whole move: the same
     deployment, the same key, a different workbook. */

  ok('every post names the workbook it means', add.body.sheet === CFG.sheetUrl,
     String(add.body.sheet));

  const BOOK2 = 'second-workbook-id-0123456789';
  const blank = {
    Vocabulary: [[' ', 'Meaning', '', '']],
    'Phrasal Verb': [[' ', '', 'Meaning', '']],
    Idioms: [[' ', 'Meaning', '', '']],
    Common: [[' ', 'Meaning', '', '']],
    Grammar: [[' ', '', 'Meaning', '']],
  };
  const props2 = { SOTRATU_KEY: CFG.key };
  const two = appsScriptSandbox(grids, props2, { [BOOK2]: blank });
  vm.createContext(two);
  vm.runInContext(read('sheet-sync.gs')
    + '\nthis.__doPost = doPost; this.__buildData = buildData;', two);
  const call2 = (payload) =>
    JSON.parse(two.__doPost({ postData: { contents: JSON.stringify(payload) } }));

  const link2 = 'https://docs.google.com/spreadsheets/d/' + BOOK2 + '/edit#gid=0';
  const attachedBefore = two.sheets.Vocabulary.grid.length;
  const r2 = call2({ key: CFG.key, sheet: link2, action: 'add', entry: {
    type: 'word', word: 'quoll', pos: 'n', ipa: '/kwɒl/', note: '',
    senses: [{ def: 'a small carnivorous marsupial', eg: [], vi: 'thú quoll' }],
  } });
  ok('a word goes to the workbook the link names', r2.ok && r2.sheet === 'Vocabulary',
     JSON.stringify(r2));
  ok('  and it really is in that workbook',
     two.books[BOOK2].Vocabulary.grid.some(r => String(r[0]).indexOf('quoll') === 0),
     JSON.stringify(two.books[BOOK2].Vocabulary.grid.slice(-1)));
  ok('  while the workbook the script is attached to is untouched',
     two.sheets.Vocabulary.grid.length === attachedBefore);
  ok('  and the link is remembered for a script with no sheet of its own',
     two.props.SOTRATU_BOOK === BOOK2, String(two.props.SOTRATU_BOOK));

  const synced = call2({ key: CFG.key, sheet: link2, action: 'sync' });
  ok('Sync reads the named workbook, not the attached one',
     synced.ok && synced.data && synced.data.entries.length === 1 &&
     synced.data.entries[0].word === 'quoll',
     synced.data ? synced.data.entries.length + ' entries' : JSON.stringify(synced));

  const bad = call2({ key: CFG.key, sheet: 'https://docs.google.com/spreadsheets/d/nope/edit',
                      action: 'ping' });
  ok('a link that cannot be opened is refused at the ping, not later',
     bad.ok === false && /cannot be opened/.test(bad.error), JSON.stringify(bad));

  const plain = call2({ key: CFG.key, action: 'add', entry: {
    type: 'word', word: 'zoetrope', pos: 'n', ipa: '', note: '',
    senses: [{ def: 'a spinning drum of pictures', eg: [], vi: 'trống quay hình' }],
  } });
  ok('a page too old to send a link still writes to the attached workbook',
     plain.ok && two.sheets.Vocabulary.grid.length > attachedBefore &&
     !two.books[BOOK2].Vocabulary.grid.some(r => String(r[0]).indexOf('zoetrope') === 0),
     JSON.stringify(plain));

  /* ------------------ D. the window that hands over the link and the key */
  /* The Web App link is too long to select by hand, so it comes with a Copy
     button. The window is built as HTML here and clicked in jsdom below. */
  props2.DEPLOYED_URL = 'https://script.google.com/macros/s/AKfycb-LONG-ID/exec';
  vm.runInContext('this.__showWriteLink = showWriteLink;', two);
  two.__showWriteLink();
  const dlg = two.shown.dialog;
  ok('the menu item opens a window rather than an alert',
     !!dlg && !two.shown.alert, dlg ? dlg.title : 'nothing shown');

  const { JSDOM } = require('jsdom');
  const win = new JSDOM(dlg.out.getContent(), { runScripts: 'dangerously' }).window;
  const fields = [...win.document.querySelectorAll('input')].map(i => i.value);
  ok('  it shows the link and the key in full',
     fields.length === 2 && fields[0] === props2.DEPLOYED_URL &&
     fields[1] === two.props.SOTRATU_KEY, fields.join(' | '));

  const copies = win.document.querySelectorAll('button.copy');
  ok('  each of them has its own Copy button', copies.length === 2 &&
     copies[0].getAttribute('data-for') === 'a' &&
     copies[1].getAttribute('data-for') === 'b');

  let copied = null;
  win.document.execCommand = () => { copied = win.document.getElementById('a').value; return true; };
  copies[0].click();
  ok('  pressing Copy takes the whole link',
     copied === props2.DEPLOYED_URL && copies[0].textContent === 'Copied',
     copies[0].textContent + ' -> ' + String(copied).slice(0, 30) + '…');

  // and before the first deployment there is no link to hand over, only the key
  const props3 = { SOTRATU_KEY: 'k' };
  const three = appsScriptSandbox(grids, props3);
  vm.createContext(three);
  vm.runInContext(read('sheet-sync.gs') + '\nthis.__showWriteLink = showWriteLink;', three);
  three.__showWriteLink();
  const early = new JSDOM(three.shown.dialog.out.getContent()).window.document;
  ok('  undeployed, it says how to deploy and still gives the key',
     early.querySelectorAll('input').length === 1 &&
     /Not deployed yet/.test(early.querySelector('p.lead').textContent),
     early.querySelector('p.lead').textContent.slice(0, 40));

  /* --------------- E. Fill from Cambridge: a draft, not a saved word */
  /* Cambridge is behind Cloudflare, so the script reads it through a rendering
     proxy. What the parser has to get right is that Cambridge's own markup
     goes in and the sheet's shape comes out. */
  const CAMB_EN =
    '<div class="pr dictionary" data-id="cald4">'
    + '<div class="entry-body__el clrd js-share-holder">'
    + '<div class="di-title">susurrus</div><span class="pos dpos">noun</span>'
    + '<span class="ipa dipa lpr-2">ˌsuːˈsʌr.əs</span>'
    + '<div class="def-block ddef_block ">'
    + '<div class="def ddef_d db">a soft, low <a class="query" href="#">noise</a> '
    + 'like someone whispering: </div>'
    + '<span class="eg deg">the susurrus of the leaves</span>'
    + '</div></div></div>'
    + '<div class="pr dictionary" data-id="cacd"><div class="entry-body__el">'
    + '<div class="def-block ddef_block "><div class="def ddef_d db">a whispering sound'
    + '</div></div></div></div>';
  const CAMB_VI =
    '<div class="pr dictionary" data-id="cald4"><div class="entry-body__el">'
    + '<div class="def-block ddef_block "><div class="def ddef_d db">a soft, low noise</div>'
    + '<span class="trans dtrans dtrans-se">tiếng xào xạc</span>'
    + '</div></div></div>';

  /* The two Cambridges are different books: the English-Vietnamese one carries
     fewer senses, in its own order. Lined up by position, a definition about
     wine that tastes cheap was given the gloss belonging to weather. */
  const senseBlock = (def, vi) =>
    '<div class="def-block ddef_block "><div class="def ddef_d db">' + def + '</div>'
    + (vi ? '<span class="trans dtrans dtrans-se">' + vi + '</span>' : '')
    + '</div>';
  /* Cambridge stacks an entry body per part of speech inside the one
     dictionary: rough is an adjective, a verb, a noun and an adverb. */
  const ROUGH_EN =
    '<div class="pr dictionary" data-id="cald4"><div class="entry-body__el">'
    + '<div class="di-title">rough</div><span class="pos dpos">adjective</span>'
    + '<span class="ipa dipa">rʌf</span>'
    + [ 'not smooth but uneven',
        'not exact or detailed',
        'used to describe an alcoholic drink, especially wine, that tastes cheap',
        'violent or not gentle',
        'difficult and unpleasant to deal with',
        'not yet finished or perfect',
        'sleeping outdoors, without a home' ].map(d => senseBlock(d, '')).join('')
    + '</div>'
    + '<div class="entry-body__el"><span class="pos dpos">verb</span>'
    + senseBlock('to live temporarily in basic and uncomfortable conditions', '')
    + '</div>'
    + '<div class="entry-body__el"><span class="pos dpos">noun</span>'
    + senseBlock('a first quick drawing of something', '')
    + '</div></div>';
  const ROUGH_VI =
    '<div class="pr dictionary" data-id="cald4"><div class="entry-body__el">'
    + senseBlock('violent, not gentle', 'dữ dội')
    + senseBlock('having an uneven surface, not smooth', 'nhám, ráp')
    + senseBlock('approximate, not exact or detailed', 'đại khái')
    + '</div></div>';

  two.net.calls = [];
  two.net.translation = () => '';        // nothing standing in for a real gloss
  two.net.reply = url => ({ code: 200, body: /english-vietnamese/.test(url) ? ROUGH_VI : ROUGH_EN });
  const rough = call2({ key: CFG.key, action: 'draft', word: 'rough' });
  ok('every part of speech on the page is read, not the first one only',
     rough.entry.senses.length === 9 && !rough.dropped,
     rough.entry.senses.length + ' senses');
  ok('  and they come back as one entry, the parts of speech listed on it',
     rough.entry.pos === 'adj, v, n' && rough.more === undefined,
     rough.entry.pos);
  ok('  the word keeps the phonetics of the first, and its own name',
     rough.entry.word === 'rough' && rough.entry.ipa === '/rʌf/',
     rough.entry.word + ' ' + rough.entry.ipa);
  ok('  the senses run in the order the page gives them',
     rough.entry.senses[7].def === 'to live temporarily in basic and uncomfortable conditions' &&
     rough.entry.senses[8].def === 'a first quick drawing of something',
     rough.entry.senses.slice(7).map(x => x.def.slice(0, 24)).join(' | '));
  ok('  each Vietnamese goes to the sense whose English it was written for',
     rough.entry.senses[0].vi === 'nhám, ráp' &&
     rough.entry.senses[1].vi === 'đại khái' &&
     rough.entry.senses[3].vi === 'dữ dội',
     rough.entry.senses.map(x => x.vi).join(' | '));
  ok('  and a sense the other book does not carry is left empty rather than wrong',
     rough.entry.senses[2].vi === '' && rough.entry.senses[4].vi === '',
     JSON.stringify(rough.entry.senses[2]));
  ok('  no Vietnamese is used twice over',
     new Set(rough.entry.senses.map(x => x.vi).filter(Boolean)).size === 3,
     rough.entry.senses.map(x => x.vi).join(' | '));

  /* With a model to ask, the smaller book is not opened at all: the model
     reads the English definitions and glosses every sense in one voice, and
     one page instead of two is half the wait. */
  const GLOSSES = ['gồ ghề / nhám', 'khái quát / sơ bộ', '(rượu) rẻ tiền, gắt',
                   'thô bạo / thô lỗ', 'khó khăn / gian khổ', 'phác thảo / nháp',
                   '(ngủ) ngoài trời', 'sống tạm bợ', 'bản phác'];
  two.props.SOTRATU_AI_KEY = 'AQ.Ab8RN6NotARealKeyAtAllNotEven';
  two.net.calls = [];
  two.net.reply = url => /generativelanguage/.test(url)
    ? { code: 200, body: JSON.stringify({ candidates: [{ content:
        { parts: [{ text: JSON.stringify(GLOSSES) }] } }] }) }
    : { code: 200, body: ROUGH_EN };
  const modelled = call2({ key: CFG.key, action: 'draft', word: 'rough' });
  ok('with a key set, only the English page is read — half the fetching',
     two.net.calls.filter(u => /cambridge/.test(u)).length === 1 &&
     !two.net.calls.some(u => /english-vietnamese/.test(u)),
     two.net.calls.filter(u => /cambridge/.test(u)).join(' , '));
  ok('  and every sense is glossed by the model, in one voice',
     modelled.glossed === 9 && modelled.translated === 0 &&
     modelled.by === 'Gemini' &&
     modelled.entry.senses.map(x => x.vi).join(' | ') === GLOSSES.join(' | '),
     modelled.by + ': ' + modelled.entry.senses.map(x => x.vi).join(' | '));
  ok('  including the ones the smaller book never carried',
     modelled.entry.senses[2].vi === '(rượu) rẻ tiền, gắt',
     modelled.entry.senses[2].vi);
  delete two.props.SOTRATU_AI_KEY;

  two.net.translation = t => '[vi] ' + t;

  two.net.calls = [];
  two.net.translated = [];
  two.net.reply = url => ({ code: 200, body: /english-vietnamese/.test(url) ? CAMB_VI : CAMB_EN });
  const draft = call2({ key: CFG.key, action: 'draft', word: 'Susurrus ' });
  ok('a draft comes back for the word asked about',
     draft.ok && draft.source === 'Cambridge' && draft.entry.word === 'susurrus',
     JSON.stringify(draft).slice(0, 90));
  ok('  it reads Cambridge, both the English and the Vietnamese page',
     two.net.calls.length === 2 &&
     /dictionary.cambridge.org\/dictionary\/english\/susurrus$/.test(two.net.calls[0]) &&
     /english-vietnamese\/susurrus$/.test(two.net.calls[1]), two.net.calls.join(' , '));
  ok('  the part of speech comes back the short way the sheet writes it',
     draft.entry.pos === 'n', draft.entry.pos);
  ok('  the phonetics come back inside slashes',
     draft.entry.ipa === '/ˌsuːˈsʌr.əs/', draft.entry.ipa);
  ok('  the definition is plain text, no tags and no trailing colon',
     draft.entry.senses[0].def === 'a soft, low noise like someone whispering',
     draft.entry.senses[0].def);
  ok('  the example and the Vietnamese ride along',
     draft.entry.senses[0].eg[0] === 'the susurrus of the leaves' &&
     draft.entry.senses[0].senses === undefined &&
     draft.entry.senses[0].vi === 'tiếng xào xạc',
     draft.entry.senses[0].vi);
  ok('  the other dictionaries stacked on the page are left alone',
     draft.entry.senses.length === 1, draft.entry.senses.length + ' senses');
  ok('  when Cambridge carries the Vietnamese, nothing is machine-translated',
     draft.translated === 0 && two.net.translated.length === 0);
  ok('  and nothing was written to any sheet',
     two.sheets.Vocabulary.grid.every(r => String(r[0]).indexOf('susurrus') !== 0));

  /* The form's two boxes, unticked: a definition and nothing else. */
  two.net.calls = [];
  two.net.translated = [];
  const bare = call2({ key: CFG.key, action: 'draft', word: 'susurrus',
                       eg: false, vi: false });
  ok('  asked for neither, the draft is the definition alone',
     bare.ok && bare.entry.senses[0].def === 'a soft, low noise like someone whispering' &&
     bare.entry.senses[0].eg.length === 0 && bare.entry.senses[0].vi === '',
     JSON.stringify(bare.entry.senses[0]));
  ok('    the Vietnamese page is not even read, and nothing is translated',
     two.net.calls.length === 1 && !/english-vietnamese/.test(two.net.calls[0]) &&
     two.net.translated.length === 0 && bare.translated === 0,
     two.net.calls.join(' , '));

  two.net.calls = [];
  const egOnly = call2({ key: CFG.key, action: 'draft', word: 'susurrus',
                         eg: true, vi: false });
  ok('  examples on their own come without the Vietnamese',
     egOnly.entry.senses[0].eg[0] === 'the susurrus of the leaves' &&
     egOnly.entry.senses[0].vi === '',
     JSON.stringify(egOnly.entry.senses[0]));

  const viOnly = call2({ key: CFG.key, action: 'draft', word: 'susurrus',
                         eg: false, vi: true });
  ok('  and the Vietnamese on its own comes without the examples',
     viOnly.entry.senses[0].vi === 'tiếng xào xạc' &&
     viOnly.entry.senses[0].eg.length === 0,
     JSON.stringify(viOnly.entry.senses[0]));

  const phrasal = CAMB_EN.replace('>noun<', '>phrasal verb<')
    .replace('>susurrus<', '>look after<');
  two.net.reply = url => ({ code: /english-vietnamese/.test(url) ? 404 : 200, body: phrasal });
  const pvDraft = call2({ key: CFG.key, action: 'draft', word: 'look after' });
  ok('a phrasal verb is split into its verb and its particle',
     pvDraft.ok && pvDraft.entry.type === 'phrasal' && pvDraft.entry.verb === 'look' &&
     pvDraft.entry.particle === 'after' && pvDraft.entry.ipa === '',
     JSON.stringify(pvDraft.entry).slice(0, 80));
  ok('  a word the Vietnamese dictionary does not carry is translated instead',
     pvDraft.entry.senses[0].vi === '[vi] a soft, low noise like someone whispering'
     && pvDraft.translated === 1,
     pvDraft.entry.senses[0].vi + ' / translated: ' + pvDraft.translated);
  ok('    the definition is what gets translated: the headword alone loses the sense',
     two.net.translated.length === 1 &&
     two.net.translated[0] === 'a soft, low noise like someone whispering',
     two.net.translated.join(' | '));

  // a translation that runs on is cut down to a gloss
  two.net.translation = () => 'trông nom ai đó hoặc cái gì '
    + 'đó, phụ trách ai đó hoặc cái gì '
    + 'đó trong một khoảng thời gian dài.';
  const longVi = call2({ key: CFG.key, action: 'draft', word: 'look after' });
  ok('    and a translation that runs on is cut back to a gloss',
     longVi.entry.senses[0].vi.length < 40 &&
     longVi.entry.senses[0].vi.indexOf(',') === -1,
     longVi.entry.senses[0].vi);
  two.net.translation = t => '[vi] ' + t;

  two.net.reply = () => ({ code: 404, body: '' });
  const missing = call2({ key: CFG.key, action: 'draft', word: 'zzzznotaword' });
  ok('a word Cambridge does not have is said so plainly',
     missing.ok === false && /no entry|answered 404/i.test(missing.error), missing.error);

  /* Cambridge has no entry for everything; Merriam-Webster catches the rest. */
  const MW_PAGE =
    '<h1 class="hword">zzz</h1><span class="parts-of-speech">noun</span>'
    + '<span class="dtText">: a thing of no <a href="#">account</a></span>'
    + '<span class="ex-sent t">a mere zzz of a man</span>'
    + '<span id="dictionary-entry-2"></span>'
    + '<span class="dtText">: the second entry, which is another word entirely</span>';
  const notInCambridge = url => /merriam-webster/.test(url)
    ? { code: 200, body: MW_PAGE } : { code: 404, body: '' };

  two.net.calls = [];
  two.net.reply = notInCambridge;
  const mw = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('a word Cambridge lacks falls through to Merriam-Webster',
     mw.ok && mw.source === 'Merriam-Webster' && mw.entry.pos === 'n' &&
     mw.entry.senses[0].def === 'a thing of no account',
     JSON.stringify(mw.entry).slice(0, 96));
  ok('  Cambridge is still asked first, both pages of it',
     /cambridge/.test(two.net.calls[0]) &&
     two.net.calls.filter(u => /merriam/.test(u)).length === 1,
     two.net.calls.length + ' calls');
  ok('  the example comes with it, and the second entry does not',
     mw.entry.senses[0].eg[0] === 'a mere zzz of a man' && mw.entry.senses.length === 1);
  ok('  Merriam-Webster prints no IPA, so that field is left empty',
     mw.entry.ipa === '');

  /* With a key, Claude writes the gloss instead of Google Translate. */
  two.props.SOTRATU_AI_KEY = 'sk-ant-not-a-real-key';
  two.net.payloads = [];
  two.net.translated = [];
  two.net.reply = url => /api\.anthropic\.com/.test(url)
    ? { code: 200, body: JSON.stringify({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: '["k\u1ebb v\u00f4 t\u00edch s\u1ef1"]' }] }) }
    : notInCambridge(url);
  const ai = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('with a key, the short Vietnamese is written by Claude',
     ai.entry.senses[0].vi === 'k\u1ebb v\u00f4 t\u00edch s\u1ef1' &&
     ai.glossed === 1 && ai.translated === 0 && two.net.translated.length === 0,
     ai.entry.senses[0].vi + ' / glossed ' + ai.glossed);
  const sentToClaude = two.net.payloads[two.net.payloads.length - 1];
  ok('  asked of Opus 5, at low effort, in one request for all the senses',
     sentToClaude.model === 'claude-opus-5' &&
     sentToClaude.output_config.effort === 'low' &&
     sentToClaude.messages.length === 1,
     sentToClaude.model + ' / ' + sentToClaude.output_config.effort);
  ok('  the definition is what it is asked about, and the house style is shown to it',
     /a thing of no account/.test(sentToClaude.messages[0].content) &&
     /y\u1ebfu \u0111i \/ gi\u1ea3m \u0111i/.test(sentToClaude.system) &&
     /One to five words/.test(sentToClaude.system));

  /* An OpenAI key is taken just as happily, and goes to OpenAI. */
  two.props.SOTRATU_AI_KEY = 'sk-proj-not-a-real-key';
  two.net.calls = [];
  two.net.payloads = [];
  two.net.reply = url => /api\.openai\.com/.test(url)
    ? { code: 200, body: JSON.stringify({
        choices: [{ message: { role: 'assistant',
          content: 'Here you go:\n["k\u1ebb v\u00f4 d\u1ee5ng"]' } }] }) }
    : notInCambridge(url);
  const oa = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('an OpenAI key is taken too, and asked in its own shape',
     oa.entry.senses[0].vi === 'k\u1ebb v\u00f4 d\u1ee5ng' && oa.glossed === 1 &&
     oa.by === 'OpenAI' &&
     two.net.calls.filter(u => /api\.openai\.com\/v1\/chat\/completions$/.test(u)).length === 1,
     oa.entry.senses[0].vi + ' / by ' + oa.by);
  const toOpenAI = two.net.payloads[two.net.payloads.length - 1];
  ok('  the same rules are given to it, as a system message',
     toOpenAI.messages.length === 2 && toOpenAI.messages[0].role === 'system' &&
     /One to five words/.test(toOpenAI.messages[0].content) &&
     /a thing of no account/.test(toOpenAI.messages[1].content),
     toOpenAI.model);
  ok('  and prose around the list does not throw the list away',
     oa.entry.senses[0].vi === 'k\u1ebb v\u00f4 d\u1ee5ng');

  /* A Gemini key is the free one, and speaks its own shape again. */
  two.props.SOTRATU_AI_KEY = 'AQ.Ab8RN6NotARealKeyAtAllNotEven';
  two.net.calls = [];
  two.net.payloads = [];
  two.net.reply = url => /generativelanguage\.googleapis\.com/.test(url)
    ? { code: 200, body: JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { role: 'model',
          parts: [{ text: '["kẻ ăn bám"]' }] } }] }) }
    : notInCambridge(url);
  const gem = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('a Google key is taken as well, whatever shape it is in, and asked at its own address',
     gem.entry.senses[0].vi === 'kẻ ăn bám' && gem.glossed === 1 &&
     gem.by === 'Gemini' && two.net.translated.length === 0 &&
     /models\/gemini-3\.5-flash:generateContent$/.test(two.net.calls[two.net.calls.length - 1]),
     gem.entry.senses[0].vi + ' / ' + two.net.calls[two.net.calls.length - 1]);
  const toGemini = two.net.payloads[two.net.payloads.length - 1];
  ok('  the house style goes in as the system instruction, the words as the turn',
     /One to five words/.test(toGemini.system_instruction.parts[0].text) &&
     /a thing of no account/.test(toGemini.contents[0].parts[0].text) &&
     toGemini.generationConfig.responseMimeType === 'application/json',
     JSON.stringify(toGemini.generationConfig));

  /* A name Google has retired answers 404 to everyone still asking for it, so
     the next name is tried rather than the gloss being lost. */
  two.net.calls = [];
  two.net.reply = url => /gemini-3\.5-flash/.test(url)
    ? { code: 404, body: '{"error":{"message":"no longer available to new users"}}' }
    : /gemini-flash-latest/.test(url)
      ? { code: 200, body: JSON.stringify({ candidates: [{ content:
          { parts: [{ text: '["ở phía đuôi tàu"]' }] } }] }) }
      : notInCambridge(url);
  const moved = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('a model Google has retired is followed by the next name, not by a lost gloss',
     moved.glossed === 1 && moved.entry.senses[0].vi === 'ở phía đuôi tàu' &&
     two.net.calls.filter(u => /generativelanguage/.test(u)).length === 2,
     two.net.calls.filter(u => /generativelanguage/.test(u)).join(' → '));

  /* A refused key is not worth a second name. */
  two.net.calls = [];
  two.net.reply = url => /generativelanguage/.test(url)
    ? { code: 400, body: '{"error":{"message":"API key not valid"}}' }
    : notInCambridge(url);
  const dud = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('  but a refused key stops at the first, and says what was answered',
     dud.glossed === 0 && dud.translated === 1 &&
     /400/.test(dud.warning) && /API key not valid/.test(dud.warning) &&
     two.net.calls.filter(u => /generativelanguage/.test(u)).length === 1,
     dud.warning);

  two.net.reply = url => /generativelanguage\.googleapis\.com/.test(url)
    ? { code: 200, body: JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { role: 'model',
          parts: [{ text: '["kẻ ăn bám"]' }] } }] }) }
    : notInCambridge(url);

  /* A word Gemini will not answer for is a warning, not a lost draft. */
  two.net.reply = url => /generativelanguage\.googleapis\.com/.test(url)
    ? { code: 200, body: JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }) }
    : notInCambridge(url);
  const shy = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('  a word it will not answer for falls back to Google Translate, and says why',
     shy.ok && shy.glossed === 0 && shy.translated === 1 &&
     /SAFETY/.test(shy.warning) && !!shy.entry.senses[0].vi, shy.warning);

  two.props.SOTRATU_AI_KEY = 'sk-proj-not-a-real-key';
  two.net.reply = url => /api\.openai\.com/.test(url)
    ? { code: 200, body: JSON.stringify({
        choices: [{ message: { role: 'assistant', content: '["x"]' } }] }) }
    : notInCambridge(url);
  two.props.SOTRATU_AI_MODEL = 'gpt-5-mini';
  const pinned = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('  a model named in the script properties is the one asked',
     two.net.payloads[two.net.payloads.length - 1].model === 'gpt-5-mini' && pinned.ok);
  delete two.props.SOTRATU_AI_MODEL;
  two.props.SOTRATU_AI_KEY = 'sk-ant-not-a-real-key';

  /* No key at all is worth saying: "machine-translated" alone reads as though
     a model had been asked and had answered like that. */
  delete two.props.SOTRATU_AI_KEY;
  delete two.props.SOTRATU_AI_MODEL;
  two.net.reply = url => notInCambridge(url);
  const nokey = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('with no key at all the draft says where the Vietnamese came from',
     nokey.ok && nokey.glossed === 0 && nokey.translated === 1 &&
     /No AI key is set/.test(nokey.warning) &&
     /Key for the Vietnamese column/.test(nokey.warning), nokey.warning);
  two.props.SOTRATU_AI_KEY = 'sk-ant-not-a-real-key';

  /* A key that does not work must not cost you the draft. */
  two.net.reply = url => /api\.anthropic\.com/.test(url)
    ? { code: 401, body: '{"error":{"message":"invalid x-api-key"}}' }
    : notInCambridge(url);
  const broke = call2({ key: CFG.key, action: 'draft', word: 'zzz' });
  ok('a key that does not work falls back to Google Translate, and says so',
     broke.ok && broke.glossed === 0 && broke.translated === 1 &&
     /401/.test(broke.warning) && !!broke.entry.senses[0].vi,
     broke.warning);
  delete two.props.SOTRATU_AI_KEY;

  /* --------------- G. putting the key in from the sheet's own menu */
  const three2 = appsScriptSandbox(grids, { SOTRATU_KEY: CFG.key });
  vm.createContext(three2);
  vm.runInContext(read('sheet-sync.gs') + '\nthis.__setAiKey = setAiKey;', three2);

  const answers = [];
  three2.SpreadsheetApp.getUi = () => ({
    prompt: () => {
      const a = answers.shift();
      return { getSelectedButton: () => a.button, getResponseText: () => a.text };
    },
    alert: function () { three2.shown.alert = [].slice.call(arguments); },
    Button: { OK: 'OK', CANCEL: 'CANCEL' },
    ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL' },
  });

  answers.push({ button: 'OK', text: ' sk-proj-abc123def456ghi789 ' }, { button: 'OK', text: '' });
  three2.__setAiKey();
  ok('the menu item saves the key, trimmed, without a model',
     three2.props.SOTRATU_AI_KEY === 'sk-proj-abc123def456ghi789' &&
     three2.props.SOTRATU_AI_MODEL === undefined &&
     /OpenAI/.test(three2.shown.alert[1]), three2.shown.alert[1].slice(0, 60));

  answers.push({ button: 'OK', text: 'sk-ant-xyz123abc456def789ghi' },
               { button: 'OK', text: 'claude-sonnet-5' });
  three2.__setAiKey();
  ok('  a new key replaces the old one, and a named model is kept',
     three2.props.SOTRATU_AI_KEY === 'sk-ant-xyz123abc456def789ghi' &&
     three2.props.SOTRATU_AI_MODEL === 'claude-sonnet-5' &&
     /Claude/.test(three2.shown.alert[1]));

  /* Google's own keys began AIza and now begin AQ.; neither shape is tested
     for, so both are saved and both are called Gemini. */
  answers.push({ button: 'OK', text: 'AIzaFreeOneThatIsLongEnough' }, { button: 'OK', text: '' });
  three2.__setAiKey();
  ok('  a Google key is saved the same way, and named in what it says back',
     three2.props.SOTRATU_AI_KEY === 'AIzaFreeOneThatIsLongEnough' &&
     three2.props.SOTRATU_AI_MODEL === undefined &&
     /Gemini/.test(three2.shown.alert[1]), three2.shown.alert[1].slice(0, 60));

  answers.push({ button: 'OK', text: 'AQ.Ab8RN6LyThisIsTheNewerShape' }, { button: 'OK', text: '' });
  three2.__setAiKey();
  ok('  and so is one in the shape Google moved to, which no prefix test would pass',
     three2.props.SOTRATU_AI_KEY === 'AQ.Ab8RN6LyThisIsTheNewerShape' &&
     /Gemini/.test(three2.shown.alert[1]), three2.shown.alert[1].slice(0, 60));

  answers.push({ button: 'OK', text: 'my chatgpt password' });
  three2.__setAiKey();
  ok('  something with spaces in it is refused, and the old key left alone',
     three2.props.SOTRATU_AI_KEY === 'AQ.Ab8RN6LyThisIsTheNewerShape' &&
     /aistudio.google.com/.test(three2.shown.alert[1]),
     three2.shown.alert[1].slice(0, 60));

  answers.push({ button: 'OK', text: 'sk-short' });
  three2.__setAiKey();
  ok('  as is something far too short to be one',
     three2.props.SOTRATU_AI_KEY === 'AQ.Ab8RN6LyThisIsTheNewerShape' &&
     /one long unbroken string/.test(three2.shown.alert[1]),
     three2.shown.alert[1].slice(0, 60));

  answers.push({ button: 'OK', text: '' });
  three2.__setAiKey();
  ok('  and an empty answer takes the key back out',
     three2.props.SOTRATU_AI_KEY === undefined &&
     three2.props.SOTRATU_AI_MODEL === undefined &&
     /machine-translated/.test(three2.shown.alert[1]));

  /* ------------------- F. the Fill button, from the browser's side */
  const postsFill = [];
  const DRAFT = {
    ok: true, source: 'Cambridge',
    entry: { type: 'word', word: 'susurrus', verb: '', particle: '', pos: 'n',
             ipa: '/suːˈsʌr.əs/', note: '',
             senses: [{ def: 'a soft murmuring sound', eg: ['the susurrus of the leaves'],
                        vi: 'tiếng xào xạc' }] },
  };
  const f = page(unlockedStore(CFG), postsFill, () => {
    const last = postsFill[postsFill.length - 1];
    return last && last.body.action === 'draft' ? DRAFT : { ok: true };
  });
  await wait(900);
  click(f.window, f.doc.getElementById('add-word'));
  const fdlg = f.doc.getElementById('form-dlg');
  fdlg.querySelector('[name=word]').value = 'susurrus';
  ok('the button says Auto Fill, and stands with the word rather than in the foot',
     f.doc.getElementById('form-fill').textContent === 'Auto Fill' &&
     f.doc.querySelector('.grid-word .fill-box #form-fill') !== null,
     f.doc.getElementById('form-fill').textContent);
  ok('  the Vietnamese box starts ticked and the examples box does not',
     f.doc.getElementById('fill-eg').checked === false &&
     f.doc.getElementById('fill-vi').checked === true);
  click(f.window, f.doc.getElementById('form-fill'));
  ok('  pressing it puts the form on the rail rather than holding it open',
     fdlg.open === false &&
     /susurrus/.test(f.doc.getElementById('card-list').textContent),
     f.doc.getElementById('card-list').textContent);
  await wait(300);
  ok('  and the word that came back says so in green',
     f.doc.getElementById('toast').className === 'toast good' &&
     /susurrus came back/.test(f.doc.getElementById('toast').textContent),
     f.doc.getElementById('toast').textContent);

  /* the draft itself is read by taking the card back off the rail */
  click(f.window, f.doc.querySelector('#card-list .card-open'));
  await wait(60);
  ok('  which opens the form with the draft in it, and the line green',
     fdlg.open && /good/.test(f.doc.getElementById('form-msg').className),
     f.doc.getElementById('form-msg').className);

  ok('Fill asks the sheet for a draft of the word typed in',
     postsFill.length === 1 && postsFill[0].body.action === 'draft' &&
     postsFill[0].body.word === 'susurrus', JSON.stringify(postsFill[0] && postsFill[0].body));
  /* The examples are asked for either way — Cambridge has already parsed them
     and a sense can want one later — while the Vietnamese, which is a model
     request, is asked for only when the box says so. */
  ok('  and asks for the examples whatever the box says, the Vietnamese only when it says so',
     postsFill[0].body.eg === true && postsFill[0].body.vi === true,
     JSON.stringify(postsFill[0].body));
  ok('  the head fields come back filled in',
     fdlg.querySelector('[name=pos]').value === 'n' &&
     fdlg.querySelector('[name=ipa]').value === DRAFT.entry.ipa,
     fdlg.querySelector('[name=pos]').value + ' ' + fdlg.querySelector('[name=ipa]').value);
  ok('  unticked, the definition arrives on its own, with no example under it',
     f.doc.querySelector('#sense-list [name=def]').value === 'a soft murmuring sound',
     JSON.stringify(f.doc.querySelector('#sense-list [name=def]').value));
  ok('  and the Vietnamese comes with it, being what the notebook is for',
     f.doc.querySelector('#sense-list [name=vi]').value === 'tiếng xào xạc',
     JSON.stringify(f.doc.querySelector('#sense-list [name=vi]').value));

  /* One press of the button beside Remove puts them in, without the lookup
     happening again. */
  const egBtn = () => f.doc.querySelector('#sense-list .sense-eg');
  ok('  unticked, the sense offers its examples rather than carrying them',
     !!egBtn() && !egBtn().hidden && egBtn().textContent === '+ example',
     egBtn() ? egBtn().textContent : 'no button');
  const asked = postsFill.length;
  click(f.window, egBtn());
  ok('  pressing it puts the example under the definition, and asks nobody',
     f.doc.querySelector('#sense-list [name=def]').value ===
       'a soft murmuring sound\n- the susurrus of the leaves' &&
     postsFill.length === asked,
     JSON.stringify(f.doc.querySelector('#sense-list [name=def]').value));
  ok('    and goes away once there is nothing left to put in',
     egBtn().hidden, 'hidden: ' + egBtn().hidden);

  // ticked, the same draft brings the examples along as well
  f.doc.getElementById('fill-eg').checked = true;
  click(f.window, f.doc.getElementById('form-fill'));
  await wait(300);
  click(f.window, f.doc.querySelector('#card-list .card-open'));
  await wait(60);
  ok('  ticking the examples box brings them in without pressing anything',
     postsFill[1].body.eg === true && postsFill[1].body.vi === true,
     JSON.stringify(postsFill[1].body));
  ok('  the example then sits under its definition, the way the sheet writes it',
     f.doc.querySelector('#sense-list [name=def]').value ===
       'a soft murmuring sound\n- the susurrus of the leaves',
     JSON.stringify(f.doc.querySelector('#sense-list [name=def]').value));
  ok('  and the Vietnamese comes with it',
     f.doc.querySelector('#sense-list [name=vi]').value === 'tiếng xào xạc');
  ok('  nothing is saved yet: the form is still open and no word was sent',
     fdlg.open && !postsFill.some(x => x.body.action === 'add'));
  ok('  it says where the words came from',
     /Cambridge/.test(f.doc.getElementById('form-msg').textContent),
     f.doc.getElementById('form-msg').textContent);

  // nothing found: the same line goes red
  const postsMiss = [];
  const miss = page(unlockedStore(CFG), postsMiss,
    () => ({ ok: false, error: 'No entry for "qqq" in Cambridge or Merriam-Webster.' }));
  await wait(900);
  click(miss.window, miss.doc.getElementById('add-word'));
  miss.doc.querySelector('#form-dlg [name=word]').value = 'qqq';
  click(miss.window, miss.doc.getElementById('form-fill'));
  await wait(300);
  click(miss.window, miss.doc.querySelector('#card-list .card-open'));
  await wait(60);
  const missMsg = miss.doc.getElementById('form-msg');
  ok('  a word neither dictionary has turns the line red',
     missMsg.className === 'dlg-msg' && /No entry for/.test(missMsg.textContent),
     missMsg.className + ' — ' + missMsg.textContent);

  click(f.window, f.doc.getElementById('form-save'));
  await wait(300);
  const sent = postsFill.filter(x => x.body.action === 'add').pop();
  ok('  pressing Save word is what finally sends it',
     !!sent && sent.body.entry.word === 'susurrus' && sent.body.entry.pos === 'n' &&
     sent.body.entry.senses[0].vi === 'tiếng xào xạc',
     sent ? JSON.stringify(sent.body.entry).slice(0, 80) : 'nothing sent');

  done(a.errs.concat(b.errs, locked.errs, f.errs, miss.errs));
})();
