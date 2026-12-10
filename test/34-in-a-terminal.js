/* EngrowDict in a terminal: cli.js.

   The screens need a real terminal to be driven, so what is checked here is
   what they stand on — the shelf read from docs/books, a chapter put back
   together from the lines a PDF cut it into, the page wrapped to a width, and
   the notebook looked up the way the page looks it up. And the one-shot form,
   `node cli.js <word>`, which runs without a terminal at all. */
const { execFileSync } = require('child_process');
const path = require('path');
const { ok, done } = require('./helpers');
/* A home of its own, before cli.js reads where its files are: the real one
   holds whatever the person running the tests keeps in their own sheet. */
const fs0 = require('fs'), os0 = require('os');
const scratchHome = fs0.mkdtempSync(path.join(os0.tmpdir(), 'engrowdict-home-'));
process.env.HOME = process.env.USERPROFILE = scratchHome;
const cli = require('../cli.js');

const books = cli.shelf();
ok('the shelf is read from docs/books', books.length > 0 && !!books[0].title,
   books.map(b => b.title).join(', '));

const full = cli.bookText(books[0].slug);
ok('  and a book from its own file', !!full && full.chapters.length === books[0].chapters.length,
   full ? full.chapters.length + ' chapters' : 'missing');

ok('lines a PDF cut mid-sentence are one paragraph again',
   cli.joinLines(['a single man in', 'possession of a fortune.', 'However little'])
     .join('|') === 'a single man in possession of a fortune.|However little');
ok('  but a line that ends a sentence is not run into the next',
   cli.joinLines(['He left.', 'she stayed.']).length === 2);
ok('  nor one followed by a capital',
   cli.joinLines(['Reading Jane’s Letters', 'Chapter 34']).length === 2);

/* The page: both edges straight, and a word under the mouse picked out. */
const j = cli.justify('a very comfortable tunnel without smoke, with panelled walls', 66);
ok('a line is spread to the full width', j.length === 66 && j.startsWith('a  very'), JSON.stringify(j));
ok('  but a line of two words is not pulled apart', cli.justify('the end', 66) === 'the end');
ok('the word under a column is picked out whole',
   cli.wordAt("  the hobbit's round door", 7) === "hobbit's" && cli.wordAt('fond of visitors—the', 16) === '' && cli.wordAt('fond of visitors—the', 18) === 'the');
ok('  and found under the form the notebook keeps it in',
   cli.baseForms('parties').includes('party') && cli.baseForms('lived').includes('live')
   && cli.baseForms('panelled').includes('panel'));

ok('the sentence a word stands in, for t',
   cli.sentenceAround('In a hole there lived a hobbit. Not a nasty, wet hole. It was comfort.', 7)
     === 'Not a nasty, wet hole.');

/* A stretch of the page dragged over is the text the card translates, with
   the spaces justification put in closed up again. */
{
  const write = process.stdout.write, cols = process.stdout.columns, rows = process.stdout.rows;
  const realFetch = global.fetch;
  let out = '', seen = '';
  process.stdout.write = t => { out = t; seen += t; return true; };
  process.stdout.columns = 80; process.stdout.rows = 30;
  global.fetch = () => new Promise(() => {});
  const page = cli.readerScreen({ id: 'test:drag', title: 'T', meta: 'm', prev: () => null, next: () => null,
    paras: ['In a hole in the ground there lived a hobbit. Not a nasty, dirty, wet hole, filled with the '
      + 'ends of worms and an oozy smell, nor yet a dry, bare, sandy hole.'] });
  page.draw();
  const lines = out.split('\n');
  const y = lines.findIndex(r => /In\s+a\s+hole/.test(r)) + 1, x = lines[y - 1].search(/hole/) + 1;
  page.press(x, y); page.drag(x + 30, y); page.drag(x + 10, y + 1); page.release(x + 10, y + 1);
  const dragged = out;
  page.press(x + 1, y); page.release(x + 1, y); page.key('t');
  const sentence = out;
  /* The search box under the page, as the page has one: suggestions while
     typing, English or Vietnamese, and the whole entry on Enter. */
  page.closeCard(); page.closeCard();
  page.draw();
  const bar = out;
  page.key('/');
  seen = '';
  for (const ch of 'seren') cli.typeKey(ch);
  const typing = seen;
  cli.typeKey('enter');
  const looked = out;
  page.key('/');
  seen = '';
  for (const ch of 'binh yen') cli.typeKey(ch);
  const viTyping = seen;
  cli.typeKey('esc');
  // the arrows walk the suggestions and Enter opens the one chosen
  const bare = t => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
  page.key('/');
  for (const ch of 'seren') cli.typeKey(ch);
  page.draw();                     // the frame as it stands, the box's line drawn over it after
  const listed = bare(out).split('\n').map(l => l.trim()).filter(l => /^seren\S*\s+(n|v|adj|adv)\./.test(l))
    .map(l => l.split(' ')[0]);
  cli.typeKey('down'); cli.typeKey('down');
  page.draw();
  const walked = out;
  cli.typeKey('enter');
  const chosen = bare(out);
  // a click on a suggestion opens it
  page.closeCard();
  page.key('/');
  for (const ch of 'seren') cli.typeKey(ch);
  page.draw();
  const at = bare(out).split('\n').findIndex(l => /^\s+serendipity/.test(l)) + 1;
  cli.clickWhileTyping(5, at);
  const clickedOne = out;
  // a space is a space, the arrows are not letters
  page.closeCard();
  page.key('/');
  seen = '';
  for (const ch of 'binh') cli.typeKey(ch);
  cli.typeKey('space'); cli.typeKey('left');
  for (const ch of 'yen') cli.typeKey(ch);
  const spaced = bare(seen);
  cli.typeKey('esc');
  page.closeCard(); page.closeCard();
  const kb = cli.readerScreen({ id: 'test:keys', title: 'T', meta: 'm', prev: () => null, next: () => null,
    paras: ['In a hole in the ground there lived a hobbit. Not a nasty, dirty, wet hole, filled with the '
      + 'ends of worms and an oozy smell, nor yet a dry, bare, sandy hole.'] });
  kb.draw();
  kb.key('enter'); kb.key('right'); kb.key('right'); kb.key('enter');
  const picked = out;
  kb.key('down'); kb.key('v'); kb.key('right'); kb.key('right'); kb.key('enter');
  const stretch = out;
  /* The reader's own marks: H highlights the word picked (or the stretch
     chosen), H on it again takes it off, m leaves the mark, ' comes back to
     it. Kept as characters of the paragraph, so they outlast the width. */
  const para = 'In a hole in the ground there lived a hobbit. Not a nasty, dirty, wet hole, filled with the '
    + 'ends of worms and an oozy smell, nor yet a dry, bare, sandy hole.';
  const marksFile = path.join(scratchHome, '.engrowdict-marks.json');
  const kept = () => JSON.parse(fs0.readFileSync(marksFile, 'utf8'));
  const hl = cli.readerScreen({ id: 'test:hl', title: 'T', meta: 'm', prev: () => null, next: () => null, paras: [para] });
  hl.draw();
  hl.key('enter'); hl.key('right'); hl.key('right'); hl.key('H');
  const oneWord = kept().hl['test:hl'];
  hl.key('H');
  const offAgain = kept().hl['test:hl'];
  hl.key('v'); hl.key('right'); hl.key('right'); hl.key('H');
  const aStretch = kept().hl['test:hl'];
  hl.key('m');
  const marked = kept().mark['test:hl'];
  hl.key('esc');
  for (let i = 0; i < 30; i++) hl.key('down');
  hl.key("'");
  const backAt = out;
  hl.key('w');                                   // the other width: the same words
  const hl2 = cli.readerScreen({ id: 'test:hl', title: 'T', meta: 'm', prev: () => null, next: () => null, paras: [para] });
  hl2.draw();
  const reopened = out;
  hl.key('w');
  process.stdout.write = write; process.stdout.columns = cols; process.stdout.rows = rows;
  const span = r => r && r[0] && para.slice(r[0].from, r[0].to);
  ok('H highlights the word picked, kept as characters of its paragraph', span(oneWord) === 'hole', JSON.stringify(oneWord));
  ok('  and H on it again takes it off', offAgain === undefined, JSON.stringify(offAgain));
  ok('  v and the arrows, then H, highlight a stretch', span(aStretch) === 'hole in the', JSON.stringify(aStretch));
  ok('m leaves the mark at the word picked', marked && para.slice(marked.at).startsWith('the ground'), JSON.stringify(marked));
  ok("  ' comes back to it, ▸ beside its line", /▸ *In a hole/.test(backAt) || /▸/.test(backAt), backAt.split('\n').slice(0, 6).join(' / '));
  ok('  and both are there when the page is opened again', /▸/.test(reopened));
  global.fetch = realFetch;
  ok('without a mouse: Enter picks a word, the arrows move it, Enter looks it up',
     /\n  hole  — not in the notebook/.test(picked), picked.split('\n').slice(-4).join(' / '));
  ok('  v holds one end, and Enter translates the stretch chosen',
     /\n\s+with the ends\n/.test(stretch), stretch.split('\n').slice(-4).join(' / '));
  ok('a search box sits under the page while reading', /Look up a word, English or Vietnamese — press \//.test(bar));
  ok('  / and a few letters show what they would find', /serendipity n\.\s+sự tình cờ may mắn/.test(typing));
  ok('  Enter shows the whole entry', /the fact of finding interesting or valuable things by chance/.test(looked));
  ok('  and Vietnamese finds the English', /serene adj\./.test(viTyping));
  ok('  ↓ chooses a suggestion, shown marked', new RegExp('› (\\x1b\\[7m)?' + listed[1]).test(walked) && listed.length >= 2, listed.join(','));
  ok('  Enter opens the one chosen', listed[1] && chosen.split('─').pop().includes(listed[1]), listed[1]);
  ok('  a click on a suggestion opens it', at > 0 && /the fact of finding interesting or valuable things by chance/.test(clickedOne), 'row ' + at);
  ok('  the space bar types a space, the arrows type nothing', /binh yen/.test(spaced) && !/binhleft|binh ?space/.test(spaced));
  ok('dragging over a stretch of the page puts that stretch on the card',
     /hole in the ground there lived a hobbit\. Not a nasty, dirty, wet hole,\s+filled with the/.test(dragged));
  ok('  and t on a clicked word puts its whole sentence there',
     /\n\s+In a hole in the ground there lived a hobbit\.\n/.test(sentence));
}

/* The questions on a passage, read by the page's own code so they are
   numbered as the page numbers them, and answered from the keyboard. */
{
  const write = process.stdout.write, cols = process.stdout.columns, rows = process.stdout.rows;
  let out = '', seen = '';
  const later = [], ok2 = (...a) => later.push(a);
  process.stdout.write = t => { out = t; seen += t; return true; };
  process.stdout.columns = 150; process.stdout.rows = 34;
  const reading = { title: 'A Test Passage', index: '1',
    paras: [{ text: 'Some words to read.' }],
    quiz: ['! Choose the correct letter, A, B or C.', '? choice 5',
           'What is it about?', '- one thing', '- another', '- a third',
           '', '! Do the following statements agree with the information given?', '? tfng',
           'It is about one thing. = ', 'It is short. = ', 'It is long. = ',
           '', '? summary', 'The passage is ___{} and ___{}.'].join('\n') };
  const set = cli.webQuiz().parseQuiz(reading.quiz, []);
  ok2('a set is numbered the way the page numbers it',
     set.slots.map(x => x.n).join(',') === '5,6,7,8,9,10', set.slots.map(x => x.n).join(','));
  const page = cli.readerScreen(cli.passageDoc([reading], 0));
  page.draw();
  ok2('  a passage with questions says so', /a for the questions/.test(out));
  page.key('a');
  ok2('  a opens them beside the passage', /│ .*A Test Passage\s+0 of 6 answered/.test(out)
     && /\[5 ____\] What is it about\?/.test(out), out.split('\n').slice(0, 6).join(' / '));
  ok2('  a TRUE / FALSE / NOT GIVEN question says so: in its empty box, and over the task',
     /\[6 T\/F\/NG\] It is about one thing/.test(out) && /Answer TRUE, FALSE or NOT GIVEN — keys t f n/.test(out),
     (out.match(/.*\[6 .*/) || [''])[0].trim());
  page.key('down');
  ok2('  and the status line, on one, says which keys answer it', /question 6 · t TRUE · f FALSE · n NOT GIVEN/.test(out),
     out.split('\n').pop().trim().slice(0, 80));
  const walk = [];
  for (const k of ['right', 'right', 'right', 'right', 'left']) { page.key(k); walk.push(cli.answerOf(reading, 6) || '·'); }
  ok2('  ← → walk the choices, and past the last the box is empty again',
     walk.join('|') === 'TRUE|FALSE|NOT GIVEN|·|NOT GIVEN', walk.join('|'));
  page.key('backspace');
  page.key('up');
  /* Words of the questions, translated as words of the passage are: ? the
     whole question, * a cursor over them, and [ ] the divider. */
  const realFetch2 = global.fetch;
  global.fetch = () => Promise.resolve({ json: () => [[['(vi)', 'x']]] });
  page.key('?');
  const wholeQ = out;
  page.closeCard();
  page.key('*'); page.key('right'); page.key('right');
  const pickedQ = out;
  page.key('enter');
  const wordQ = out;
  page.closeCard(); page.closeCard();
  const before = JSON.parse(fs0.readFileSync(path.join(scratchHome, '.engrowdict-cli.json'), 'utf8'))['@split'];
  page.key(']');
  const after = JSON.parse(fs0.readFileSync(path.join(scratchHome, '.engrowdict-cli.json'), 'utf8'))['@split'];
  page.key('[');
  global.fetch = realFetch2;
  ok2('  ? translates the question the keys are on, whole', /─[\s\S]*What is it about\? A\. one thing B\. another C\. a third/.test(wholeQ),
     wholeQ.split('─').pop().trim().slice(0, 60));
  ok2('  * puts a cursor on its words, the arrows move it, Enter looks the word up',
     /a word of the questions/.test(pickedQ) && /^\s*it\s/.test(wordQ.split('─').pop().split('\n')[1] || ''),
     wordQ.split('─').pop().trim().slice(0, 60));
  ok2('  ] widens the passage beside the questions, and is kept', (before || 0.55) < after, before + ' → ' + after);
  page.key('b'); page.key('t'); page.key('n'); page.key('f');
  const kept = cli.answerOf(reading, 5) + '|' + cli.answerOf(reading, 6) + '|'
    + cli.answerOf(reading, 7) + '|' + cli.answerOf(reading, 8);
  ok2('  a letter answers, and t n f are TRUE, NOT GIVEN, FALSE', kept === 'B|TRUE|NOT GIVEN|FALSE', kept);
  ok2('  the answers show in their boxes', /\[5 B\]/.test(out) && /\[7 NOT GIVEN\]/.test(out));
  ok2('  and the head of the questions says how they reach the sheet',
     /4 of 6 answered\s+> sends to the sheet \(closing does too\)/.test(out), out.split('\n')[0]);
  page.key('	'); page.key('a');
  ok2('  a from the passage puts them away again', !/answered/.test(out));
  page.key('a'); page.key('	'); page.closeCard();
  ok2('  and so does Esc, from either side', !/answered/.test(out));
  page.key('a');                          // opens again on the first question not yet answered
  page.key('x');                          // a typed blank: the letter starts the answer
  ok2('  on a blank to be typed in, a letter starts the answer', /9: x/.test(out), out.slice(-20));
  process.stdout.write = write; process.stdout.columns = cols; process.stdout.rows = rows;
  later.forEach(a => ok(...a));
}

const doc = cli.chapterDoc(books[0], full, 1);
ok('a chapter knows its neighbours', !!doc.next() && !!doc.prev());
ok('  and the first has none before it', !cli.chapterDoc(books[0], full, 0).prev());

const lines = cli.wrap('one two three four five six seven', 10);
ok('the page wraps to its width', lines.every(l => l.length <= 10) && lines.join(' ')
   === 'one two three four five six seven', JSON.stringify(lines));
ok('  and a word longer than the line is cut rather than lost',
   cli.wrap('antidisestablishmentarianism', 10).join('') === 'antidisestablishmentarianism');

const hit = cli.lookup('aardvark')[0];
ok('a headword is found', hit && hit.word === 'aardvark', hit && hit.word);
const vi = cli.lookup('lon dat')[0];
ok('  and a Vietnamese meaning typed without its marks',
   !!vi && vi.senses.some(s => cli.norm(s.vi).includes('lon dat')), vi && vi.word);

const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), 'aardvark'],
  { encoding: 'utf8' });
ok('`node cli.js <word>` prints the entry and exits', /aardvark/.test(out) && /lợn đất/.test(out),
   out.split('\n')[0]);

/* --- the books in the sheet -------------------------------------------------
   The real Apps Script behind a local server, and cli.js run with a home of
   its own, the way it is run with a Web App link set. */
(async () => {
  const vm = require('vm');
  const http = require('http');
  const fs = require('fs');
  const os = require('os');
  const { read, appsScriptSandbox } = require('./helpers');
  const sandbox = appsScriptSandbox(JSON.parse(read('test/grids.json')), { SOTRATU_KEY: 'k' });
  vm.createContext(sandbox);
  vm.runInContext(read('sheet-sync.gs') + '\nthis.__doPost = doPost;', sandbox);
  sandbox.__doPost({ postData: { contents: JSON.stringify({ key: 'k', action: 'putbook', book: {
    slug: 'kept-private', title: 'Kept Private', author: 'Me',
    chapters: [{ n: 1, title: 'Only', paras: ['Read in a terminal.'] }] } }) } });
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(sandbox.__doPost({ postData: { contents: body } }));
    });
  }).listen(0);
  const port = server.address().port;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'engrowdict-cli-'));
  const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home });
  const run = args => new Promise(yes => {
    require('child_process').execFile(process.execPath,
      [path.join(__dirname, '..', 'cli.js')].concat(args), { env, encoding: 'utf8' },
      (err, out) => yes(out || ''));
  });

  const said = await run(['--sheet', 'http://127.0.0.1:' + port + '/exec', 'k']);
  ok('--sheet keeps the link and reads the sheet\'s shelf', /1 book\(s\) in the sheet: Kept Private/.test(said), said.trim());

  const conf = JSON.parse(fs.readFileSync(path.join(home, '.engrowdict-sheet.json'), 'utf8'));
  ok('  and the shelf is kept for the next run', conf.shelf.length === 1 && conf.shelf[0].slug === 'kept-private');

  const check = await new Promise(yes => require('child_process').execFile(process.execPath, ['-e',
    "const c=require(process.argv[1]);const b=c.shelf();" +
    "c.fetchSheetBook('kept-private').then(x=>{console.log(b[0].title+'|'+b[0].fromSheet+'|'+x.chapters[0].paras[0]+'|'+!!c.bookText('kept-private'))})",
    path.join(__dirname, '..', 'cli.js')], { env, encoding: 'utf8' }, (err, out) => yes((out || '') + (err ? err.message : ''))));
  ok('the sheet\'s book is on the terminal\'s shelf, opens, and is kept to open again offline',
     check.trim() === 'Kept Private|true|Read in a terminal.|true', check.trim());

  /* --sync: what ↻ does. This sheet has no GitHub repo set up, so it sends
     the notebook back itself, and that copy is the one read from then on. */
  const synced = await run(['--sync']);
  ok('--sync reads the sheet and says what came down',
     /Synced: [\d,]+ entries, \d+ passages read straight from the sheet.*1 book\(s\) in the sheet/.test(synced),
     synced.trim());
  const kept = JSON.parse(fs.readFileSync(path.join(home, '.engrowdict-data.json'), 'utf8'));
  ok('  and keeps the copy, stamped', kept.entries.length > 0 && !!kept.at);
  const counted = await new Promise(yes => require('child_process').execFile(process.execPath, ['-e',
    "console.log(require(process.argv[1]).lookup('" + kept.entries[0].word.replace(/'/g, '') + "').length > 0)",
    path.join(__dirname, '..', 'cli.js')], { env, encoding: 'utf8' }, (err, out) => yes((out || '').trim())));
  ok('  which the next run looks words up in', counted === 'true', counted);

  /* Answers: another device's come down with --sync, and this one's go up. */
  sandbox.__doPost({ postData: { contents: JSON.stringify({ key: 'k', action: 'answers',
    passage: 'A Test Passage', answers: { 5: 'C' }, at: Date.now() }) } });
  await run(['--sync']);
  const ans = JSON.parse(fs.readFileSync(path.join(home, '.engrowdict-answers.json'), 'utf8'));
  ok('--sync brings down the answers given on another device',
     ans.a['t:a test passage'] && ans.a['t:a test passage'][5] === 'C', JSON.stringify(ans.a));
  const sent = await new Promise(yes => require('child_process').execFile(process.execPath, ['-e',
    "const c=require(process.argv[1]);const r={title:'A Test Passage'};c.keepAnswer(r,6,'TRUE');" +
    "c.sendAnswers(r).then(x=>console.log(JSON.stringify(x)),e=>console.log('ERR '+e.message))",
    path.join(__dirname, '..', 'cli.js')], { env, encoding: 'utf8' }, (err, out) => yes((out || '').trim())));
  const there = sandbox.__doPost({ postData: { contents: JSON.stringify({ key: 'k', action: 'getanswers' }) } });
  ok('  and > sends this one\'s up', /"ok":true/.test(sent)
     && JSON.parse(there).answers['A Test Passage'].a[6] === 'TRUE', sent + ' ' + there);

  /* --sync goes both ways: an answer given here, to a passage in the
     notebook, goes up without > being pressed. */
  const title = (kept.readings || [])[0] && kept.readings[0].title;
  await new Promise(yes => require('child_process').execFile(process.execPath, ['-e',
    "require(process.argv[1]).keepAnswer({title:process.argv[2]},1,'B')",
    path.join(__dirname, '..', 'cli.js'), title || 'x'], { env, encoding: 'utf8' }, () => yes()));
  const both = await run(['--sync']);
  const after = JSON.parse(sandbox.__doPost({ postData: { contents: JSON.stringify({ key: 'k', action: 'getanswers' }) } })).answers;
  ok('--sync also sends up the answers given here', !!title && after[title] && after[title].a[1] === 'B'
     && /answers to 1 passage\(s\) sent up/.test(both), (title || 'no passage') + ' · ' + both.trim());

  server.close();
  done();
})();
