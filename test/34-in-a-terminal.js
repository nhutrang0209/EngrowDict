/* EngrowDict in a terminal: cli.js.

   The screens need a real terminal to be driven, so what is checked here is
   what they stand on — the shelf read from docs/books, a chapter put back
   together from the lines a PDF cut it into, the page wrapped to a width, and
   the notebook looked up the way the page looks it up. And the one-shot form,
   `node cli.js <word>`, which runs without a terminal at all. */
const { execFileSync } = require('child_process');
const path = require('path');
const { ok, done } = require('./helpers');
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

done();
