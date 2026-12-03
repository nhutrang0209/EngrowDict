/* Books kept in the reader's own sheet.

   The site is public, so a book read for oneself does not belong on it. The
   sheet is the reader's own and every device of theirs already reaches it,
   so a book can be kept there instead: a tab of its own, a row a chapter.
   This runs the real Apps Script against a fake workbook, and two browsers
   against that script — the laptop the book was added on, and a phone that
   has never seen it. */
const vm = require('vm');
const { read, boot, ok, done, wait, click, unlockedStore,
        appsScriptSandbox } = require('./helpers');

const shell = read('docs/index.html');
const KEY = 'a-secret-key';
const WEB_APP = 'https://script.google.com/macros/s/test/exec';

const LONG = 'word '.repeat(12000).trim();         // 60k characters: more than a cell holds
const BOOK = {
  slug: 'a-private-book',
  title: 'A Private Book',
  author: 'Somebody',
  chapters: [
    { n: 1, title: 'ONE', paras: ['=This opens like a formula.', 'And then goes on.'] },
    { n: 2, title: '1999', paras: [LONG, 'The end of it.'] },
  ],
};

const grids = JSON.parse(read('test/grids.json'));
const sandbox = appsScriptSandbox(grids, { SOTRATU_KEY: KEY });
vm.createContext(sandbox);
vm.runInContext(read('sheet-sync.gs') + '\nthis.__doPost = doPost;', sandbox);
const call = p => JSON.parse(sandbox.__doPost({ postData: { contents:
  JSON.stringify(Object.assign({ key: KEY }, p)) } }));

let posts = [];
function stub(url, init) {
  if (init && init.method === 'POST') {
    const body = JSON.parse(init.body);
    posts.push(body.action);
    const said = body.action === 'sync'
      ? JSON.stringify({ ok: true, published: false, data: null, error: 'not under test' })
      : sandbox.__doPost({ postData: { contents: init.body } });
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(said)) });
  }
  if (String(url).includes('books/')) return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(read('docs/data.json'))) });
}

const device = seed => boot({
  html: shell, full: true, idb: true, idbSeed: seed,
  store: unlockedStore({ webApp: WEB_APP, key: KEY, sheetUrl: '' }),
  url: 'https://nhutrang0209.github.io/EngrowDict/',
  fetchStub: stub,
});

const toastOf = g => { const t = g.doc.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; };
const titles = g => [...g.doc.querySelectorAll('.hit .hw')].map(n => n.textContent);

async function openBook(g) {
  click(g.window, g.doc.getElementById('tab-books'));
  await wait(60);
  const hit = [...g.doc.querySelectorAll('.hit')].find(h => /A Private Book/.test(h.textContent));
  if (hit) click(g.window, hit);
  await wait(80);
  return !!hit;
}

(async () => {
  /* --- the laptop the book was added on ------------------------------------ */
  const laptop = device([BOOK]);
  await wait(1000);
  ok('the book is on the laptop', await openBook(laptop), titles(laptop).join(' | '));
  const save = laptop.doc.getElementById('book-to-sheet');
  ok('  and its contents offer to save it to the sheet',
     !!save && save.textContent === 'Save to the sheet', save && save.textContent);
  posts = [];
  click(laptop.window, save);
  await wait(200);
  const shelf = call({ action: 'bookshelf' }).books;
  ok('Save to the sheet puts it there', shelf.length === 1 && shelf[0].title === 'A Private Book',
     JSON.stringify(shelf.map(b => b.title)));
  ok('  every chapter, by name', shelf[0] && shelf[0].chapters.map(c => c.title).join(',') === 'ONE,1999',
     shelf[0] && shelf[0].chapters.map(c => c.title).join(','));
  ok('  and says so', /is in the sheet/.test(toastOf(laptop)), toastOf(laptop));
  ok('  and nothing goes to GitHub', posts.every(a => a === 'putbook'), posts.join(', '));
  ok('the button now offers to replace it, beside one to take it out',
     laptop.doc.getElementById('book-to-sheet')?.textContent === 'Replace in the sheet'
     && !!laptop.doc.getElementById('book-off-sheet'));

  const back = call({ action: 'getbook', slug: 'a-private-book' }).book;
  ok('a chapter longer than a cell comes back whole, and in order',
     back.chapters[1].paras[0] === LONG && back.chapters[1].paras[1] === 'The end of it.',
     back.chapters[1].paras.map(p => p.length).join(','));
  ok('  a paragraph that opens with "=" is kept as words, not taken for a formula',
     back.chapters[0].paras[0] === '=This opens like a formula.', back.chapters[0].paras[0]);
  ok('  and a chapter called 1999 is still called that', back.chapters[1].title === '1999');

  /* --- the phone, which has never seen it ---------------------------------- */
  const phone = device();
  await wait(1000);
  ok('a phone that has not synced does not have it yet', !(await openBook(phone)),
     titles(phone).join(' | ') || 'empty shelf');
  click(phone.window, phone.doc.getElementById('sync-sheet'));
  await wait(300);
  ok('↻ brings the sheet\'s shelf down', await openBook(phone), titles(phone).join(' | '));
  ok('  saying how many books the sheet holds', /1 book in the sheet/.test(toastOf(phone)), toastOf(phone));
  ok('  its contents say where it is kept, and nothing offers to remove it from a device it is not on',
     !!phone.doc.getElementById('book-off-sheet')
     && ![...phone.doc.querySelectorAll('.entry-nav button')].some(b => /this device/.test(b.textContent)));
  posts = [];
  click(phone.window, phone.doc.querySelector('.toc-row'));
  await wait(200);
  ok('opening a chapter fetches the book from the sheet',
     posts.indexOf('getbook') > -1
     && phone.doc.querySelector('.read h1')?.textContent === 'ONE',
     posts.join(', ') + ' · ' + phone.doc.querySelector('.read h1')?.textContent);

  /* The shelf was kept, and so was the book once it had been read. */
  const later = boot({
    html: shell, full: true, idb: true, store: phone.store,
    url: 'https://nhutrang0209.github.io/EngrowDict/', fetchStub: stub,
  });
  await wait(1000);
  ok('the next visit has the shelf without asking the sheet', await openBook(later),
     titles(later).join(' | '));

  /* --- taking it out --------------------------------------------------------- */
  laptop.window.confirm = () => true;
  click(laptop.window, laptop.doc.getElementById('book-off-sheet'));
  await wait(150);
  ok('Remove from the sheet takes it out', call({ action: 'bookshelf' }).books.length === 0);
  ok('  and the laptop keeps its own copy', await openBook(laptop)
     && laptop.doc.getElementById('book-to-sheet')?.textContent === 'Save to the sheet');

  done();
})();
