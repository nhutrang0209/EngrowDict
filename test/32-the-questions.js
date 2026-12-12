/* The questions set on a passage.

   A paper asks a dozen things about one passage in four different ways, and
   underneath all four there are only two: a list of questions with the answer
   at the end of each, and a body of notes with the answers blanked out of it.
   Every kind is one of those two with a different set to choose from — which
   is why the parser below has two shapes in it and not seven.

   They live in a cell of the sheet the way a passage does, keyed on the
   passage's title, and the page is what reads the shape out of the text. */
const vm = require('vm');
const { read, boot, ok, done, wait, click, unlockedStore,
        appsScriptSandbox } = require('./helpers');

const shell = read('docs/index.html');
const base = JSON.parse(read('docs/data.json'));

const QUIZ = [
  '# Questions 1-3',
  '! Do the following statements agree with the information given?',
  '? tfng',
  "The majority of England's geoglyphs are in one particular region. = F",
  'Horse-shaped geoglyphs outnumber those shaped like any other creature. = NG',
  'A recent re-dating revealed the assumed age was incorrect. = TRUE',
  '',
  '# Questions 4-5',
  '! Complete the notes below. Choose ONE WORD ONLY from the passage.',
  '? notes',
  '# The Uffington White Horse',
  '- close to an ancient trackway called the ___{Ridgeway}',
  '- earliest mention is found in ___{documents} dating from the 1070s',
  '',
  '# Question 6',
  '! Complete the summary using the list of words, A-D, below.',
  '? summary',
  '* A solution',
  '* B partnership',
  '* C destruction',
  '* D nutrition',
  'Only a small proportion are responsible for ___{C}.',
  '',
  '# Question 7',
  '! Choose the correct letter.',
  '? choice',
  'What does the writer say about geoglyphs? = B',
  '- They are usually found on hillsides.',
  '- They were never meant to be permanent.',
  '- They are easiest to see from nearby.',
].join('\n');

/* The first passage carries a set; the second deliberately does not, which is
   half of what the Questions tab is for saying. */
function dataWith(quiz) {
  const d = JSON.parse(JSON.stringify(base));
  // the sheet's own sets, now that it has some, are not the ones under test
  d.readings.forEach(r => { delete r.quiz; });
  if (quiz) d.readings[0].quiz = quiz;
  return d;
}

const mk = (quiz, store, extra) => boot(Object.assign({
  html: shell, full: true, store: store || unlockedStore(),
  url: 'https://nhutrang0209.github.io/EngrowDict/',
  fetchStub: () => Promise.resolve({
    ok: true, status: 200, json: () => Promise.resolve(dataWith(quiz)),
  }),
}, extra || {}));

/* A translation already made and put away, so the Vietnamese column can be
   opened here without a sheet to ask for one. Kept shut, so it opens when the
   test asks and not before. */
function withTranslation(store) {
  const r = base.readings[0];
  const stamp = r.paras.length + ':'
    + r.paras.map(p => p.text).join('').length;
  store['engrowdict:aitr:v1'] = JSON.stringify({
    r0: { stamp, at: Date.now(), by: 'a test', shut: true,
          paras: r.paras.map(() => 'Tiếng Việt.') },
  });
  return store;
}

const tabQ = g => g.doc.getElementById('tab-questions');
const hits = g => [...g.doc.querySelectorAll('.hit .hw')].map(n => n.textContent);
/* The pane beside the passage, not the preview in the form: both draw the
   same questions with the same renderer, and a count that took in both would
   quietly double once the form was open. */
const tasks = g => [...g.doc.querySelectorAll('#quiz-pane .task')];
const rows = g => [...g.doc.querySelectorAll('#quiz-pane .qrow')];
const nums = g => [...g.doc.querySelectorAll('#quiz-pane .qnum, #quiz-pane .gap-n')]
  .map(n => n.textContent.replace('.', ''));

(async () => {
  /* --- the tab ------------------------------------------------------------ */
  const a = mk(QUIZ);
  await wait(900);
  ok('the Questions tab is a place of its own, beside the passages',
     !!tabQ(a) && !tabQ(a).hidden, tabQ(a) ? 'there' : 'missing');

  click(a.window, tabQ(a));
  await wait(60);
  ok('  listing the passages that carry questions, and only those',
     hits(a).length === 1 && hits(a)[0] === base.readings[0].title,
     hits(a).join(' | '));
  ok('  counted as sets rather than as passages',
     /\bset\b/.test(a.doc.getElementById('count').textContent),
     a.doc.getElementById('count').textContent);

  click(a.window, a.doc.querySelector('.hit'));
  await wait(80);
  ok('picking one opens the passage with the questions already beside it',
     !!a.doc.querySelector('.readsplit .read .prose')
     && !!a.doc.querySelector('.readsplit #quiz-pane'),
     a.doc.querySelector('.readsplit') ? 'split' : 'one column');

  /* --- what a set is made of ---------------------------------------------- */
  ok('each task is its own block', tasks(a).length === 4, String(tasks(a).length));
  ok('  carrying the line that says what it is for',
     tasks(a)[0].querySelector('.tell').textContent
       === 'Do the following statements agree with the information given?',
     (tasks(a)[0].querySelector('.tell') || {}).textContent);

  /* --- the numbers run straight through, and nobody writes them ----------- */
  ok('the questions are numbered 1 to 7 across four different kinds',
     nums(a).join(' ') === '1 2 3 4 5 6 7', nums(a).join(' '));
  ok('  and no number is written anywhere in what was typed',
     !/\(\d\)/.test(QUIZ) && !/^\d+\./m.test(QUIZ), 'none written');

  /* --- true, false, not given ---------------------------------------------- */
  const first = rows(a)[0];
  ok('a statement is answered with the three words a paper offers',
     [...first.querySelectorAll('.opt')].map(b => b.textContent).join('/')
       === 'TRUE/FALSE/NOT GIVEN',
     [...first.querySelectorAll('.opt')].map(b => b.textContent).join('/'));

  /* --- notes, with the words taken out ------------------------------------- */
  const notes = tasks(a)[1];
  ok('note completion is the notes themselves, with the blanks in them',
     notes.querySelectorAll('.gap').length === 2
     && notes.querySelectorAll('.gap-in').length === 2,
     notes.querySelectorAll('.gap').length + ' blanks');
  ok('  each with its number beside it, where it is reported',
     [...notes.querySelectorAll('.gap-n')].map(n => n.textContent).join(' ') === '4 5',
     [...notes.querySelectorAll('.gap-n')].map(n => n.textContent).join(' '));

  /* --- a summary with a box of words --------------------------------------- */
  const sum = tasks(a)[2];
  ok('a list of words becomes the box a paper prints above the summary',
     sum.querySelectorAll('.bank-item').length === 4
     && sum.querySelector('.bank-l').textContent === 'A',
     sum.querySelectorAll('.bank-item').length + ' words');
  ok('  and the blank under it picks a letter rather than taking a word',
     !!sum.querySelector('.gap-pick') && !sum.querySelector('.gap-in'),
     sum.querySelector('.gap-pick') ? 'a letter' : 'typed');

  /* --- multiple choice ------------------------------------------------------ */
  const mc = tasks(a)[3];
  ok('a question with answers under it is a multiple choice, lettered as written',
     [...mc.querySelectorAll('.opt-l')].map(n => n.textContent).join('') === 'ABC',
     [...mc.querySelectorAll('.opt-l')].map(n => n.textContent).join(''));

  /* --- what the reader puts down ------------------------------------------- */
  const store = unlockedStore();
  const b = mk(QUIZ, store);
  await wait(900);
  click(b.window, tabQ(b));
  await wait(40);
  click(b.window, b.doc.querySelector('.hit'));
  await wait(80);
  const opt = b.doc.querySelectorAll('#quiz-pane .qrow .opt')[1];   // FALSE on question 1
  click(b.window, opt);
  await wait(30);
  ok('an answer is marked where it was pressed',
     opt.getAttribute('aria-pressed') === 'true', opt.getAttribute('aria-pressed'));
  ok('  and kept under the passage it answers',
     Object.values(JSON.parse(store['engrowdict:ans:v1'] || '{}'))[0]
     && Object.values(JSON.parse(store['engrowdict:ans:v1']))[0]['1'] === 'FALSE',
     store['engrowdict:ans:v1']);

  const c = mk(QUIZ, store);
  await wait(900);
  click(c.window, tabQ(c));
  await wait(40);
  click(c.window, c.doc.querySelector('.hit'));
  await wait(80);
  ok('a later visit finds the answers where they were left',
     c.doc.querySelectorAll('#quiz-pane .opt[aria-pressed="true"]').length === 1,
     String(c.doc.querySelectorAll('#quiz-pane .opt[aria-pressed="true"]').length));

  click(c.window, c.doc.querySelector('#quiz-pane .opt[aria-pressed="true"]'));
  await wait(30);
  ok('  and pressing the one already chosen takes it back off',
     !Object.values(JSON.parse(c.store['engrowdict:ans:v1'] || '{}'))[0],
     c.store['engrowdict:ans:v1']);

  /* --- three columns, and what happens when there is no room for them ------ */
  const wide = mk(QUIZ, withTranslation(unlockedStore()), { width: 1500 });
  await wait(900);
  click(wide.window, tabQ(wide));
  await wait(40);
  click(wide.window, wide.doc.querySelector('.hit'));
  await wait(80);
  click(wide.window, wide.doc.getElementById('passage-ai'));
  await wait(80);
  ok('on a wide window the passage, the Vietnamese and the questions stand in three',
     wide.doc.querySelector('.readsplit').dataset.panes === '2'
     && !!wide.doc.getElementById('ai-pane')
     && !!wide.doc.getElementById('quiz-pane'),
     wide.doc.querySelector('.readsplit').dataset.panes + ' panes beside it');
  ok('  each with a rule of its own to drag',
     !!wide.doc.getElementById('ai-split') && !!wide.doc.getElementById('quiz-split'),
     'two rules');

  const tight = mk(QUIZ, withTranslation(unlockedStore()), { width: 1000 });
  await wait(900);
  click(tight.window, tabQ(tight));
  await wait(40);
  click(tight.window, tight.doc.querySelector('.hit'));
  await wait(80);
  click(tight.window, tight.doc.getElementById('passage-ai'));
  await wait(80);
  ok('with no room for three they share one column and take turns in it',
     tight.doc.querySelector('.readsplit').dataset.panes === '1'
     && tight.doc.querySelectorAll('.pane-tab').length === 2,
     tight.doc.querySelectorAll('.pane-tab').length + ' names on the one column');
  ok('  the strip saying which it is showing being the thing that changes it',
     tight.doc.getElementById('pane-tab-quiz').getAttribute('aria-pressed') === 'true',
     'questions showing');
  click(tight.window, tight.doc.getElementById('pane-tab-ai'));
  await wait(60);
  ok('  so the Vietnamese is one press away, not a column away',
     !!tight.doc.getElementById('ai-pane') && !tight.doc.getElementById('quiz-pane'),
     'the other one');

  /* --- a passage with none of them ----------------------------------------- */
  const none = mk(null, {});
  await wait(900);
  ok('a copy where no passage carries questions and none may be written '
     + 'does not offer the place at all',
     !tabQ(none) || tabQ(none).hidden, 'not offered');

  /* --- writing a set ------------------------------------------------------

     The passage editor hides its marks and shows the prose, because there the
     marks are scaffolding. Here they are the thing — `? tfng` is what makes
     the next six lines questions — so the box shows them and the buttons put
     in the ones nobody should have to remember. */
  const wStore = unlockedStore();
  const w = mk(null, wStore);
  await wait(900);
  click(w.window, tabQ(w));
  await wait(50);
  ok('a copy that may write them offers the place even with none written yet',
     !!tabQ(w) && !tabQ(w).hidden, 'offered');
  ok('  and offers to add some rather than to add a word',
     w.doc.getElementById('add-word').textContent === '+ Add questions',
     w.doc.getElementById('add-word').textContent);

  click(w.window, w.doc.getElementById('add-word'));
  await wait(40);
  const dlg = w.doc.getElementById('quiz-dlg');
  ok('the form opens on which passage they are on', !!dlg && dlg.open
     && w.doc.querySelectorAll('#quiz-for option').length === base.readings.length,
     w.doc.querySelectorAll('#quiz-for option').length + ' passages offered');
  ok('  and the box shows the marks rather than hiding them',
     w.doc.getElementById('quiz-body').tagName === 'TEXTAREA',
     w.doc.getElementById('quiz-body').tagName);

  const bits = [...w.doc.querySelectorAll('.quizbar .markbtn')];
  ok('  with a button for each shape, so none has to be remembered',
     bits.length >= 8 && bits.some(b => /True . False/.test(b.textContent)),
     bits.map(b => b.textContent).join(', '));

  /* A set nobody can answer is not a set, and the sheet is the wrong place to
     find that out. */
  w.doc.getElementById('quiz-body').value = 'Just some prose, with nothing to do.';
  click(w.window, w.doc.getElementById('quiz-save'));
  await wait(40);
  ok('saving something with nothing answerable in it says so and writes nothing',
     dlg.open && /cannot be answered|needs a \?/.test(w.doc.getElementById('quiz-msg').textContent),
     w.doc.getElementById('quiz-msg').textContent);

  w.doc.getElementById('quiz-for').value = 'r0';
  w.doc.getElementById('quiz-body').value = QUIZ;
  click(w.window, w.doc.getElementById('quiz-save'));
  await wait(80);
  ok('saving a real one closes the form', !dlg.open, 'closed');
  ok('  and opens it beside the passage it was written for',
     !!w.doc.querySelector('#quiz-pane .task'),
     w.doc.querySelectorAll('#quiz-pane .task').length + ' tasks');
  ok('  kept on this device under the passage it is on',
     JSON.parse(wStore['engrowdict:quizzes:v1'] || '{}')[base.readings[0].title] === QUIZ,
     Object.keys(JSON.parse(wStore['engrowdict:quizzes:v1'] || '{}')).join(', '));

  const back = mk(null, wStore);
  await wait(900);
  click(back.window, tabQ(back));
  await wait(60);
  ok('a later visit finds it there, over whatever data.json came down with',
     hits(back).length === 1 && hits(back)[0] === base.readings[0].title,
     hits(back).join(' | '));

  /* --- and taking one off --------------------------------------------------- */
  click(back.window, back.doc.querySelector('.hit'));
  await wait(80);
  click(back.window, back.doc.getElementById('quiz-edit'));
  await wait(40);
  ok('the pencil over the questions opens them to be put right',
     back.doc.getElementById('quiz-dlg').open
     && back.doc.getElementById('quiz-body').value === QUIZ,
     back.doc.getElementById('quiz-head').textContent);
  back.window.confirm = () => true;
  click(back.window, back.doc.getElementById('quiz-drop'));
  await wait(80);
  ok('  and Remove takes them off the passage and out of the store',
     !JSON.parse(wStore['engrowdict:quizzes:v1'] || '{}')[base.readings[0].title]
     && !back.doc.getElementById('quiz-pane'),
     wStore['engrowdict:quizzes:v1']);

  /* --- and in the sheet ----------------------------------------------------

     The half of this that only ever runs in Google's own runtime: the tab the
     sets live in, made if it is not there, keyed on the passage's title, and
     carried back out onto the passages the page is built from. */
  const grids = JSON.parse(read('test/grids.json'));
  const sandbox = appsScriptSandbox(grids, { SOTRATU_KEY: 'a-secret-key' });
  vm.createContext(sandbox);
  vm.runInContext(read('sheet-sync.gs')
    + '\nthis.__doPost = doPost; this.__buildData = buildData;', sandbox);
  const call = payload => JSON.parse(
    sandbox.__doPost({ postData: { contents: JSON.stringify(payload) } }));
  const PASS = grids['Reading Passage'][1][1];       // the first passage's title

  ok('a sheet written before there were any questions has no tab for them',
     !grids['Reading Questions'], 'none');

  const put = call({ key: 'a-secret-key', action: 'questions',
                     passage: PASS, body: QUIZ });
  ok('writing the first set makes the tab rather than asking for one by hand',
     put.ok === true, JSON.stringify(put));

  ok('  one row to a set: the passage it is on, and the whole of it beside',
     sandbox.__buildData().readings[0].quiz === QUIZ,
     String(sandbox.__buildData().readings[0].quiz || '').slice(0, 30));
  ok('  and the passages with none carry none',
     sandbox.__buildData().readings.filter(r => r.quiz).length === 1,
     sandbox.__buildData().readings.filter(r => r.quiz).length + ' with questions');

  const again = call({ key: 'a-secret-key', action: 'questions',
                       passage: PASS, body: '? tfng\nOne statement. = T' });
  ok('writing a second set for the same passage puts the first right, not a second row',
     again.ok && sandbox.__buildData().readings.filter(r => r.quiz).length === 1
     && /One statement/.test(sandbox.__buildData().readings[0].quiz),
     sandbox.__buildData().readings[0].quiz);

  const nope = call({ key: 'a-secret-key', action: 'questions',
                      passage: 'A passage nobody wrote', body: QUIZ });
  ok('questions for a passage that is not there are refused, not filed',
     nope.ok === false && /no passage/.test(nope.error || ''), JSON.stringify(nope));

  /* The key is the title, so the one thing that can break the link is a
     rename — which is why the rename carries them. */
  call({ key: 'a-secret-key', action: 'editpassage',
         was: { title: PASS },
         entry: { title: 'A Different Name', paras: ['Some words.', 'Some more.'] } });
  ok('a passage renamed keeps the questions set on it',
     sandbox.__buildData().readings.filter(r => r.quiz).length === 1
     && sandbox.__buildData().readings[0].title === 'A Different Name',
     sandbox.__buildData().readings[0].title);

  const off = call({ key: 'a-secret-key', action: 'questions',
                     passage: 'A Different Name', body: '' });
  ok('and an empty body is how a set is taken off again',
     off.ok && sandbox.__buildData().readings.filter(r => r.quiz).length === 0,
     JSON.stringify(off));

  /* --- a set that does not open at one -------------------------------------

     A reading test numbers 1 to 40 across three passages, so the questions on
     the third one open at 27. The ? line says so once and the rest follow on,
     through the other tasks and the other kinds — because the alternative is
     writing forty numbers by hand and keeping them in step with every edit. */
  const LATE = [
    '! Choose the correct letter, A, B, C or D.',
    '? choice 27',
    "What is the writer's main point in the opening paragraph? = C",
    '- A. Wisdom seems to be a quality found only in humans.',
    '- B. A commonly held belief about wisdom could be mistaken.',
    '- C. Notions of wisdom may vary according to the society we live in.',
    '- D. Much about the true nature of wisdom remains unknown.',
    'What does the researcher suggest about wise decisions? = A',
    '- It differs considerably between individuals.',
    '- Previous studies into it relied on flawed evidence.',
    '',
    '! Complete the notes below.',
    '? notes',
    '- the degree of wisdom shown by an ___{individual}',
  ].join('\n');

  const late = mk(LATE);
  await wait(900);
  click(late.window, tabQ(late));
  await wait(50);
  click(late.window, late.doc.querySelector('.hit'));
  await wait(80);
  ok('a set told where to start opens there, and carries on into the next task',
     nums(late).join(' ') === '27 28 29', nums(late).join(' '));

  ok('  an option pasted off a paper with its own letter is not lettered twice',
     [...late.doc.querySelectorAll('#quiz-pane .opt')].slice(0, 1)
       .map(b => b.textContent).join('') === 'AWisdom seems to be a quality found only in humans.',
     [...late.doc.querySelectorAll('#quiz-pane .opt')][0].textContent);

  ok('  and a question whose options were written without letters gets them all the same',
     [...late.doc.querySelectorAll('#quiz-pane .qrow')][1]
       .querySelectorAll('.opt-l').length === 2,
     [...[...late.doc.querySelectorAll('#quiz-pane .qrow')][1].querySelectorAll('.opt-l')]
       .map(n => n.textContent).join(''));

  ok('the buttons in the form are words, not the reading mark they borrowed',
     /\.markbtn\.mb-w::before \{ content: none/.test(read('app.css')),
     'no dot on them');

  /* --- a paste, tidied ------------------------------------------------------

     Copied off a page that already set the questions out, what comes across
     is that page's setting-out: the number on a line of its own, the options
     under it on theirs, TRUE FALSE NOT GIVEN printed as three lines because
     they were three buttons, a (31) where a box was, and the site's own
     "! Report" caught in the middle. All of it regular, so none of it has to
     be retyped — and none of it guessed at either. */
  const PASTE = [
    'Choose the correct letter, A, B, C or D.',
    '',
    '27.',
    "What is the writer's main point in the opening paragraph?",
    '',
    'A. Wisdom seems to be a quality found only in humans.',
    '',
    'B. A commonly held belief about wisdom could be mistaken.',
    '28.',
    'What does the researcher suggest about wise decisions?',
    'A. It differs considerably between individuals.',
    'B. Previous studies into it relied on flawed evidence.',
    '',
    '!',
    'Report',
    'Complete the summary using the list of words, A-J, below.',
    '',
    'Key features of wise reasoning',
    'Write the correct letter (A–J) in the boxes below.',
    '',
    'A. opinions',
    'B. confidence',
    'It is important to possess a certain amount of ',
    '(29)',
    'A-J',
    ' about the limits of our own knowledge.',
    '',
    '!',
    'Report',
    'Do the following statements agree with the information given in the Reading Passage?',
    '',
    '30.',
    'Students were free to select which viewpoint they would adopt.',
    '',
    'TRUE',
    'FALSE',
    'NOT GIVEN',
    '31.',
    'The couples knew what the research was investigating.',
    '',
    'TRUE',
    'FALSE',
    'NOT GIVEN',
  ].join('\n');

  const t = mk(null, unlockedStore());
  await wait(900);
  click(t.window, tabQ(t));
  await wait(50);
  click(t.window, t.doc.getElementById('add-word'));
  await wait(40);
  const tbox = t.doc.getElementById('quiz-body');
  const tmsg = () => t.doc.getElementById('quiz-msg').textContent;

  click(t.window, t.doc.getElementById('quiz-tidy'));
  await wait(30);
  ok('tidying an empty box asks for something to tidy',
     /Paste the questions/.test(tmsg()), tmsg());

  tbox.value = PASTE;
  click(t.window, t.doc.getElementById('quiz-tidy'));
  await wait(40);
  const said = tbox.value;

  ok('a paste comes back as marks, with the first number read off it',
     /^! Choose the correct letter/m.test(said) && /^\? choice 27$/m.test(said),
     said.split('\n').slice(0, 2).join(' / '));
  ok('  and the number is written once, not onto every task',
     (said.match(/^\? \w+ \d+$/gm) || []).length === 1
     && /^\? summary$/m.test(said) && /^\? tfng$/m.test(said),
     (said.match(/^\?.*$/gm) || []).join(' | '));
  ok('  the options keeping the letters the page gave them',
     /^- A\. Wisdom seems/m.test(said), (said.match(/^- .*/m) || [])[0]);
  ok('  the box of words read as a box and not as four more options',
     /^\* A\. opinions$/m.test(said) && /^# Key features/m.test(said),
     (said.match(/^\* .*/gm) || []).join(' | '));
  ok('  a sentence broken around its box put back together, box and all',
     /amount of ___\{\} about the limits of our own knowledge\./.test(said),
     (said.match(/It is important.*/) || [])[0]);
  ok('  and the three words that were three buttons left out of the statements',
     !/^(TRUE|FALSE|NOT GIVEN)$/m.test(said) && !/^(!|Report)$/m.test(said),
     'no leftovers');

  ok('it says how many it found and how many still want an answer',
     /5 questions read/.test(tmsg()) && /5 still want an answer/.test(tmsg()),
     tmsg());

  click(t.window, t.doc.getElementById('quiz-tidy'));
  await wait(30);
  ok('  and tidying what is already tidy says so rather than mangling it',
     tbox.value === said && /already written in marks/.test(tmsg()), tmsg());

  /* The answers are the one thing a paste cannot carry: the page was showing
     its questions, not its answers. So they are typed in, and then it saves. */
  tbox.value = said.replace('opening paragraph? = ', 'opening paragraph? = C');
  t.doc.getElementById('quiz-for').value = 'r0';
  const saved = tbox.value;
  click(t.window, t.doc.getElementById('quiz-save'));
  await wait(80);
  ok('what comes out of it saves, and numbers itself from where the page did',
     nums(t).slice(0, 3).join(' ') === '27 28 29', nums(t).join(' '));
  ok('  with the answer that was typed in standing against its question',
     JSON.parse(t.store['engrowdict:quizzes:v1'])[base.readings[0].title]
       .includes('opening paragraph? = C'), 'C');

  /* --- and what it will look like, while it is being written --------------

     The marks are written to be read by the page, not by a person. A form
     that showed only the marks asked its writer to hold the rendering in
     their head and check it there — and the question a writer has is always
     whether this is right yet. */
  const prev = () => t.doc.getElementById('quiz-preview');
  const ptally = () => t.doc.getElementById('quiz-tally').textContent;
  const typeQ = v => {
    t.doc.getElementById('quiz-body').value = v;
    t.doc.getElementById('quiz-body').dispatchEvent(new t.window.Event('input'));
  };

  click(t.window, t.doc.getElementById('quiz-edit'));
  await wait(40);
  ok('the form has the box on one side and what it comes out as on the other',
     !!prev() && prev().parentNode.parentNode.classList.contains('quiz-split'),
     prev() ? prev().parentNode.parentNode.className : 'no preview');
  ok('  showing what is already written the moment it opens',
     prev().querySelectorAll('.task').length === 3,
     prev().querySelectorAll('.task').length + ' tasks');
  ok('  and counting them, with the numbers they will carry',
     /5 questions/.test(ptally()) && /27–31/.test(ptally()), ptally());

  typeQ('? tfng 12\nOne statement. = T\nAnother. = F');
  await wait(300);
  ok('it follows the typing rather than waiting to be asked',
     prev().querySelectorAll('.qrow').length === 2
     && [...prev().querySelectorAll('.qnum')].map(n => n.textContent).join(' ')
        === '12. 13.',
     [...prev().querySelectorAll('.qnum')].map(n => n.textContent).join(' '));
  ok('  and says when nothing is owing, as well as when something is',
     /2 questions/.test(ptally()) && !/unanswered/.test(ptally()), ptally());

  typeQ('? tfng\nOne statement.');
  await wait(300);
  ok('  an answer not yet written is counted, not hidden',
     /1 unanswered/.test(ptally()), ptally());

  typeQ('');
  await wait(300);
  ok('an empty box says what the space is for rather than standing blank',
     /appears here/.test(prev().textContent) && ptally() === '',
     prev().textContent.trim().slice(0, 40));

  /* Nothing put into the preview is an answer to anything: it is a writer
     looking at their own work, and it has no business in what a reader has
     put down. */
  typeQ('? tfng\nOne statement. = T');
  await wait(300);
  const before = JSON.stringify(t.store['engrowdict:ans:v1'] || null);
  click(t.window, prev().querySelector('.opt'));
  await wait(40);
  ok('pressing an answer in the preview answers nothing for anybody',
     JSON.stringify(t.store['engrowdict:ans:v1'] || null) === before,
     String(t.store['engrowdict:ans:v1']));

  /* --- dropping a paste in, and doing nothing else ------------------------

     The tidying is what a paste is for, so the paste does it. Asking for a
     button afterwards means knowing there is one — and what sits in the box
     until it is pressed is a page of prose with nothing answerable in it,
     which draws in the preview as exactly that, and is exactly as useless. */
  const pasteInto = (g, text) => {
    const box = g.doc.getElementById('quiz-body');
    box.value = text;                       // the browser's own part of it
    box.dispatchEvent(new g.window.Event('paste'));
  };

  const d2 = mk(null, unlockedStore());
  await wait(900);
  click(d2.window, tabQ(d2));
  await wait(50);
  click(d2.window, d2.doc.getElementById('add-word'));
  await wait(40);

  pasteInto(d2, PASTE);
  await wait(60);
  ok('a paste reads itself, without a button being found first',
     /^\? choice 27$/m.test(d2.doc.getElementById('quiz-body').value),
     d2.doc.getElementById('quiz-body').value.split('\n')[1]);
  ok('  and the preview is questions, with something to press on each',
     d2.doc.querySelectorAll('#quiz-preview .opt').length > 0
     && d2.doc.querySelectorAll('#quiz-preview .qnum')[0].textContent === '27.',
     d2.doc.querySelectorAll('#quiz-preview .opt').length + ' to choose from');
  ok('  saying what it read and what is still owing',
     /5 questions read/.test(d2.doc.getElementById('quiz-msg').textContent),
     d2.doc.getElementById('quiz-msg').textContent);

  /* Something already in marks is not a paste to be read, and a paste with
     nothing in it that looks like a question is left where it was put. */
  pasteInto(d2, '? tfng 5\nA statement. = T');
  await wait(60);
  ok('a paste already in marks is left exactly as it was pasted',
     d2.doc.getElementById('quiz-body').value === '? tfng 5\nA statement. = T',
     d2.doc.getElementById('quiz-body').value);

  pasteInto(d2, 'Just a paragraph of prose, with nothing to answer.');
  await wait(300);          // nothing to read, so the preview is the slow one
  ok('and a paste that is not questions at all is left alone too',
     d2.doc.getElementById('quiz-body').value
       === 'Just a paragraph of prose, with nothing to answer.',
     d2.doc.getElementById('quiz-body').value);
  ok('  with the preview saying what it is rather than drawing it as prose',
     /still looks like a paste/.test(d2.doc.getElementById('quiz-preview').textContent)
     && !!d2.doc.getElementById('prev-tidy'),
     d2.doc.getElementById('quiz-preview').textContent.trim().slice(0, 34));

  click(d2.window, d2.doc.getElementById('prev-tidy'));
  await wait(40);
  ok('  and the button to do something about it standing in the preview itself',
     /Nothing in that looked like questions/
       .test(d2.doc.getElementById('quiz-msg').textContent),
     d2.doc.getElementById('quiz-msg').textContent);

  /* --- when the sheet will not take them ----------------------------------

     The script in a sheet is a copy taken by hand, so it is older than the
     page whenever the page has learnt something new — and the refusal it
     sends back for a word it does not know is the one thing a reader cannot
     decode on their own. "Could not reach the sheet" was printed over a
     sheet that had been reached perfectly well and had answered. */
  const CFG = {
    sheetUrl: 'https://docs.google.com/spreadsheets/d/ABC/edit',
    webApp: 'https://script.google.com/macros/s/XYZ/exec',
    key: 'a-secret-key',
  };
  function sheetSays(reply) {
    const store = unlockedStore(CFG);
    const g = mk(null, store);
    g.window.fetch = () => Promise.resolve({
      ok: true, status: 200, json: () => Promise.resolve(reply),
    });
    return g;
  }

  const old88 = sheetSays({ ok: false, error: 'Unknown request' });
  await wait(900);
  click(old88.window, tabQ(old88));
  await wait(50);
  click(old88.window, old88.doc.getElementById('add-word'));
  await wait(40);
  old88.doc.getElementById('quiz-for').value = 'r0';
  old88.doc.getElementById('quiz-body').value = '? tfng 27\nA statement. = T';
  click(old88.window, old88.doc.getElementById('quiz-save'));
  await wait(120);

  const why = old88.doc.getElementById('banner').textContent;
  ok('a sheet whose script is older than the page is told so in those words',
     /older than this page/.test(why) && /sheet-sync\.gs/.test(why), why.slice(0, 90));
  ok('  and not told it could not be reached, which it plainly could',
     !/could not reach/i.test(why), why.slice(0, 60));
  ok('  while the questions are kept here rather than typed out again',
     JSON.parse(old88.store['engrowdict:quizzes:v1'] || '{}')[base.readings[0].title]
       === '? tfng 27\nA statement. = T'
     && !!old88.doc.querySelector('#quiz-pane .qrow'),
     old88.store['engrowdict:quizzes:v1']);
  ok('  and the form is shut, because the writing is done either way',
     !old88.doc.getElementById('quiz-dlg').open, 'shut');

  const down = sheetSays(null);          // nothing came back at all
  await wait(900);
  click(down.window, tabQ(down));
  await wait(50);
  click(down.window, down.doc.getElementById('add-word'));
  await wait(40);
  down.doc.getElementById('quiz-for').value = 'r0';
  down.doc.getElementById('quiz-body').value = '? tfng\nA statement. = T';
  click(down.window, down.doc.getElementById('quiz-save'));
  await wait(120);
  ok('a sheet that answers nothing at all is the one that could not be reached',
     /could not reach the sheet/i.test(down.doc.getElementById('banner').textContent),
     down.doc.getElementById('banner').textContent.slice(0, 60));

  const dark = mk(null, unlockedStore(CFG));
  await wait(900);
  dark.window.fetch = () => Promise.reject(new Error('Failed to fetch'));
  click(dark.window, tabQ(dark));
  await wait(50);
  click(dark.window, dark.doc.getElementById('add-word'));
  await wait(40);
  dark.doc.getElementById('quiz-for').value = 'r0';
  dark.doc.getElementById('quiz-body').value = '? tfng\nA statement. = T';
  click(dark.window, dark.doc.getElementById('quiz-save'));
  await wait(120);
  ok('  as is a sheet there is no network to reach, and the set survives both',
     /could not reach the sheet/i.test(dark.doc.getElementById('banner').textContent)
     && !!JSON.parse(dark.store['engrowdict:quizzes:v1'] || '{}')[base.readings[0].title],
     dark.doc.getElementById('banner').textContent.slice(0, 50));

  /* --- where the card opens ------------------------------------------------

     It was listening to the paragraphs, so a title got nothing and a
     question got nothing — and the questions are where the unfamiliar
     English is thickest, line for line.

     What the card offers over and above the word still depends on where the
     selection is: there is no place to keep in a title and nothing to
     highlight in a question, so the dot and the highlighter are not offered
     in either. They find the paragraphs, and neither is in them. */
  function selectAll(g, node) {
    const r = g.doc.createRange();
    r.selectNodeContents(node);
    g.window.getSelection().removeAllRanges();
    g.window.getSelection().addRange(r);
    node.dispatchEvent(new g.window.Event('mouseup', { bubbles: true }));
  }

  const look = mk('? tfng 7\nA statement about wisdom. = T');
  await wait(900);
  click(look.window, tabQ(look));
  await wait(50);
  click(look.window, look.doc.querySelector('.hit'));
  await wait(90);

  selectAll(look, look.doc.querySelector('.detail .read h1'));
  await wait(90);
  const card = () => look.doc.getElementById('lookup');
  ok('selecting a word in the title opens the card on it',
     !!card() && !card().hidden
     && card().querySelector('.picked').textContent.indexOf(
          look.doc.querySelector('.detail .read h1').textContent) > -1,
     card() ? 'open' : 'nothing');
  ok('  without the dot or the highlighter, there being no place in a title',
     !look.doc.getElementById('mark-here')
     && !look.doc.getElementById('highlight-this'),
     'neither offered');

  selectAll(look, look.doc.querySelector('#quiz-pane .qtext'));
  await wait(90);
  ok('and selecting one in a question opens it there too',
     !!card() && !card().hidden
     && /A statement about wisdom/.test(card().querySelector('.picked').textContent),
     card() && !card().hidden ? 'open' : 'nothing');
  ok('  and the same two are not offered over a question either',
     !look.doc.getElementById('mark-here')
     && !look.doc.getElementById('highlight-this'),
     'neither offered');

  /* Pressing an answer leaves no selection, so the card keeps out of the
     way of the thing the column is for. A press is a mouseup and then a
     click, in that order, with nothing selected by the time either lands —
     and it is the mouseup the card listens to. */
  const press = (g, node) => {
    g.window.getSelection().removeAllRanges();
    node.dispatchEvent(new g.window.Event('mouseup', { bubbles: true }));
    click(g.window, node);
  };
  press(look, look.doc.querySelector('#quiz-pane .opt'));
  await wait(80);
  ok('  while answering one leaves the card out of it',
     card().hidden && look.doc.querySelector('#quiz-pane .opt')
       .getAttribute('aria-pressed') === 'true',
     'answered, card shut');

  /* --- the diagram a set is about -----------------------------------------

     A figure is one line: the file or the address of it, and whatever goes
     under it after a bar. A name with no scheme in front of it is one of
     ours, and is looked for in this browser first and beside the page
     second — a set written here has its figures here before it has them
     anywhere, and one that came down from the sheet has them beside the page
     and never here. Looked for in that order, both work without the mark
     having to say which kind it is. */
  const FIGQ = [
    '! Label the diagram below.',
    '? notes',
    '@ https://example.org/aqueduct.png | The aqueduct, as surveyed',
    '- the channel runs under the ___{hill}',
    '- the two teams met at the ___{centre}',
  ].join('\n');

  const fig = mk(FIGQ);
  await wait(900);
  click(fig.window, tabQ(fig));
  await wait(50);
  click(fig.window, fig.doc.querySelector('.hit'));
  await wait(100);

  const figure = fig.doc.querySelector('#quiz-pane .qfig');
  ok('a figure is drawn where it was written, above the questions it labels',
     !!figure && figure.parentNode.classList.contains('qbody')
     && figure.parentNode.firstElementChild === figure
     && /qline/.test(figure.nextElementSibling.className),
     figure ? 'first, with the questions under it' : 'no figure');
  ok('  with what was written after the bar under it',
     figure.querySelector('figcaption').textContent === 'The aqueduct, as surveyed',
     (figure.querySelector('figcaption') || {}).textContent);
  ok('  and an address anybody can fetch used as it stands',
     figure.querySelector('img').getAttribute('src') === 'https://example.org/aqueduct.png',
     figure.querySelector('img').getAttribute('src'));
  ok('  while the questions under it are still questions',
     fig.doc.querySelectorAll('#quiz-pane .gap').length === 2,
     fig.doc.querySelectorAll('#quiz-pane .gap').length + ' blanks');

  /* A name is ours, and where ours live is not the writer's business. */
  const named = mk('? notes\n@ 90p1-a7f3c2.png\n- the channel runs under the ___{hill}');
  await wait(900);
  click(named.window, tabQ(named));
  await wait(50);
  click(named.window, named.doc.querySelector('.hit'));
  await wait(150);
  ok('a bare name is looked for beside the page, in the sheet\u2019s own folder',
     named.doc.querySelector('#quiz-pane .qfig img').getAttribute('src')
       === 'img/90p1-a7f3c2.png',
     named.doc.querySelector('#quiz-pane .qfig img').getAttribute('src'));

  ok('the figures a set carries are the names in it, not the addresses',
     /function figsIn/.test(read('app.js'))
     && /\^@\\s\+\(\\S\+\)/.test(read('app.js')),
     'read off the marks');
  ok('  and they go to the sheet before the cell that mentions them does',
     read('app.js').indexOf('sendFigs(figs')
       < read('app.js').indexOf('action: "questions", passage: got.r.title'),
     'figures first');
  ok('  by a route that does not encode the bytes a second time',
     /function ghPutB64\(repo, token, branch, path, b64, sha, message\)/
       .test(read('sheet-sync.gs'))
     && /content: b64,/.test(read('sheet-sync.gs')),
     'already base64, left alone');
  ok('  into a name nothing can climb out of',
     /indexOf\('\.\.'\) > -1/.test(read('sheet-sync.gs'))
     && /\[\^A-Za-z0-9\._-\]/.test(read('sheet-sync.gs')),
     'the name is scrubbed');

  /* The shelf is in the same database, and a migration that took a shelf out
     to put a folder in would be a migration nobody forgives. */
  const js = read('app.js');
  ok('the store for them is added beside the books, not instead of them',
     /createObjectStore\("images"/.test(js) && /createObjectStore\("books"/.test(js)
     && /var DB_V = 2;/.test(js),
     'both stores, version two');

  /* --- a page that words its instruction its own way ----------------------

     "Do the following statements agree with the information given in the
     Reading Passage?" and "Do the statements below agree with the information
     provided in the Reading Passage?" are the same instruction. A recogniser
     tied to the first read the second as a question, left the task unopened,
     and then had nothing to tell it the three words under each statement were
     buttons — so they were read as part of the statement.

     The words are the surer sign. A page may word its instruction any way at
     all; a statement to be judged is always followed by TRUE, FALSE and NOT
     GIVEN, because those were the three things to press. */
  const OTHERWORDS = [
    'Do the statements below agree with the information provided in the Reading Passage?',
    '',
    '7.',
    'The first claim is one the passage supports.',
    '',
    'TRUE',
    'FALSE',
    'NOT GIVEN',
    '8.',
    'The second claim is one the passage says nothing about.',
    '',
    'TRUE',
    'FALSE',
    'NOT GIVEN',
    '',
    'Answer the questions below, using NO MORE THAN TWO WORDS for each answer.',
    '',
    '9.',
    'What was found at the site?',
  ].join('\n');

  const other = mk(null, unlockedStore());
  await wait(900);
  click(other.window, tabQ(other));
  await wait(50);
  click(other.window, other.doc.getElementById('add-word'));
  await wait(40);
  other.doc.getElementById('quiz-body').value = OTHERWORDS;
  click(other.window, other.doc.getElementById('quiz-tidy'));
  await wait(60);
  const got = other.doc.getElementById('quiz-body').value;

  ok('an instruction worded another way is still an instruction',
     /^! Do the statements below agree/m.test(got),
     got.split('\n')[0]);
  ok('  and the three words under each statement say what the task is',
     /^\? tfng 7$/m.test(got), (got.match(/^\?.*$/gm) || []).join(' | '));
  ok('  so they are left out of the statements rather than read as part of them',
     !/TRUE|FALSE|NOT GIVEN/.test(got)
     && /^The first claim is one the passage supports\. = $/m.test(got),
     (got.match(/^The first.*$/m) || [])[0]);
  ok('  and the task after it is read as its own, numbered on from there',
     /^\? short$/m.test(got) && /^What was found at the site\? =/m.test(got),
     (got.match(/^\?.*$/gm) || []).join(' | '));

  /* Where a page prints the three on the end of the statement instead of
     under it, they are still not part of what is being judged. */
  other.doc.getElementById('quiz-body').value =
    'Some statement about the passage. TRUE FALSE NOT GIVEN\n'
    + 'Another statement about it. TRUE FALSE NOT GIVEN';
  click(other.window, other.doc.getElementById('quiz-tidy'));
  await wait(60);
  const inline = other.doc.getElementById('quiz-body').value;
  ok('the same three printed on the end of a statement are taken off it too',
     /^\? tfng$/m.test(inline)
     && /^Some statement about the passage\. = $/m.test(inline),
     inline.replace(/\n/g, ' | '));

  /* --- matching headings -------------------------------------------------

     A list of headings is numbered i to viii, which is three characters
     where a box of words is one, and it arrives as a single line: the page
     set the list out as a block and the clipboard took the block as a
     paragraph. So the instruction, the word that introduces the list, and
     all eight headings come across run together, and the whole thing read as
     one enormous question with nothing to answer it. */
  const HEADS = [
    'The Reading Passage has six sections, A-F. Choose the correct heading '
      + 'for each section from the list of headings below. Headings '
      + 'i. The first one here ii. The second one here iii. The third one here '
      + 'iv. The fourth one here v. The fifth one here vi. The sixth one here',
    '',
    '27.',
    'Section A --',
    '28.',
    'Section B --',
  ].join('\n');

  const heads = mk(null, unlockedStore());
  await wait(900);
  click(heads.window, tabQ(heads));
  await wait(50);
  click(heads.window, heads.doc.getElementById('add-word'));
  await wait(40);
  heads.doc.getElementById('quiz-body').value = HEADS;
  click(heads.window, heads.doc.getElementById('quiz-tidy'));
  await wait(80);
  const hgot = heads.doc.getElementById('quiz-body').value;

  ok('a list of headings run together with its instruction comes apart again',
     /^\? match 27$/m.test(hgot)
     && (hgot.match(/^\* /gm) || []).length === 6,
     (hgot.match(/^\* .*/gm) || []).length + ' headings');
  ok('  the instruction keeping the words that are the instruction',
     /^! The Reading Passage has six sections, A-F\./m.test(hgot)
     && !/^!.*The first one here/m.test(hgot)
     && !/^!.*\bHeadings\s*$/m.test(hgot),
     (hgot.match(/^!.*/m) || [])[0].slice(-40));
  ok('  and each heading keeping the numeral it was written with',
     /^\* i\. The first one here$/m.test(hgot)
     && /^\* vi\. The sixth one here$/m.test(hgot),
     (hgot.match(/^\* .*/gm) || []).slice(0, 2).join(' | '));
  ok('  with the box the page left for the answer taken off the question',
     /^Section A = $/m.test(hgot) && !/--/.test(hgot),
     (hgot.match(/^Section A.*/m) || [])[0]);

  ok('the numerals are what the sections are answered with, as written',
     [...heads.doc.querySelectorAll('#quiz-preview .bank-l')]
       .map(n => n.textContent).join(',') === 'i,ii,iii,iv,v,vi',
     [...heads.doc.querySelectorAll('#quiz-preview .bank-l')]
       .map(n => n.textContent).join(','));
  /* Six of them is past the four a row of buttons can carry, so a section
     is answered from a list — which is what the paper does too. */
  ok('  and i is i rather than I, a numeral being not quite a letter',
     [...heads.doc.querySelectorAll('#quiz-preview .opts select')[0].options]
       .map(o => o.value).filter(Boolean).join(',') === 'i,ii,iii,iv,v,vi',
     [...heads.doc.querySelectorAll('#quiz-preview .opts select')[0].options]
       .map(o => o.value).join(','));

  /* Two numerals in a sentence are two numerals in a sentence. */
  heads.doc.getElementById('quiz-body').value =
    '? tfng\nThe i. and ii. in this sentence are not a list of headings. = T';
  click(heads.window, heads.doc.getElementById('quiz-tidy'));
  await wait(40);
  ok('two numerals in a line are not a list, and nothing is broken over them',
     /already written in marks/.test(heads.doc.getElementById('quiz-msg').textContent),
     heads.doc.getElementById('quiz-msg').textContent.slice(0, 40));

  /* --- a heading list set out one to a line ------------------------------

     The same list, copied off a page that set each heading on its own line
     rather than running them together. Only the one-character numerals — i
     and v — were read as labels, because the thing that read a label could
     read one character; the other six fell through, and six sections came
     out with two headings to choose between. */
  const DOWN = [
    'Choose the correct heading for each section from the list below.',
    '',
    'Headings',
    'i. The first heading goes here',
    'ii. The second heading goes here',
    'iii. The third heading goes here',
    'iv. The fourth heading goes here',
    'v. The fifth heading goes here',
    'vi. The sixth heading goes here',
    '',
    '27.',
    'Section A --',
    '28.',
    'Section B --',
  ].join('\n');

  const listed = mk(null, unlockedStore());
  await wait(900);
  click(listed.window, tabQ(listed));
  await wait(50);
  click(listed.window, listed.doc.getElementById('add-word'));
  await wait(40);
  listed.doc.getElementById('quiz-body').value = DOWN;
  click(listed.window, listed.doc.getElementById('quiz-tidy'));
  await wait(80);
  const dgot = listed.doc.getElementById('quiz-body').value;

  ok('a heading to a line is read as a heading, numeral and all',
     (dgot.match(/^\* /gm) || []).length === 6
     && /^\* vi\. The sixth heading goes here$/m.test(dgot),
     (dgot.match(/^\* .*/gm) || []).length + ' read');
  ok('  and the word that introduces the list is not one of the questions',
     !/^Headings/m.test(dgot) && /^Section A = $/m.test(dgot),
     (dgot.match(/^Section A.*/m) || [])[0] || 'missing');
  ok('  so the sections are numbered from where the page numbered them',
     nums(listed).length === 0 && /27–28/.test(listed.doc.getElementById('quiz-tally').textContent),
     listed.doc.getElementById('quiz-tally').textContent);

  /* --- eight of them is a list to choose from, not a wall of buttons ------

     Three words to judge a statement by are three buttons and read as three
     buttons. Eight headings against six sections are forty-eight, and a
     paper does not print them that way either: it prints the list once,
     above, and leaves a box to write the number in. */
  ok('past four bare labels the answer is chosen from a list',
     listed.doc.querySelectorAll('#quiz-preview .opts select').length === 2
     && listed.doc.querySelectorAll('#quiz-preview .opt').length === 0,
     listed.doc.querySelectorAll('#quiz-preview .opts select').length + ' lists, '
       + listed.doc.querySelectorAll('#quiz-preview .opt').length + ' buttons');
  ok('  carrying every heading there is, as written',
     [...listed.doc.querySelector('#quiz-preview .opts select').options]
       .map(o => o.value).filter(Boolean).join(',') === 'i,ii,iii,iv,v,vi',
     [...listed.doc.querySelector('#quiz-preview .opts select').options]
       .map(o => o.value).filter(Boolean).join(','));

  listed.doc.getElementById('quiz-body').value =
    '? tfng\nA statement to judge. = T\n\n? choice\nA question? = A\n'
    + '- The first answer\n- The second answer';
  listed.doc.getElementById('quiz-body')
    .dispatchEvent(new listed.window.Event('input'));
  await wait(300);
  ok('  while three words, and answers that carry their own, stay buttons',
     listed.doc.querySelectorAll('#quiz-preview .opts select').length === 0
     && listed.doc.querySelectorAll('#quiz-preview .opt').length === 5,
     listed.doc.querySelectorAll('#quiz-preview .opt').length + ' buttons');

  /* --- a set an older build left in a mess -------------------------------

     A set written before any of this knew a numeral could be a label
     carries the whole list of headings glued to the end of a question, and
     the dashes a page drew its answer boxes with left in the words. Tidy
     refused to look at it, because it was already in marks — and said there
     was nothing to put right, over a set the reader could see was wrong.

     Re-reading the whole thing is not on offer: the answers in it were typed
     by hand. So only what is unmistakably wrong is put right, and every
     other line is left exactly as it stands. */
  const STUCK = [
    '? short 27',
    'The Reading Passage has six sections, A-F. Choose the correct heading '
      + 'for each from the list below. Headings i. The first one here '
      + 'ii. The second one here iii. The third one here iv. The fourth one '
      + 'here v. The fifth one here vi. The sixth one here = ',
    'Section A -- = ',
    'Section B -- = ',
    '',
    '! Choose the correct letter.',
    '? choice',
    'What is the purpose of Section A? = B',
    '- A. offering a solution',
    '- B. defending a viewpoint',
  ].join('\n');

  const stuck = mk(null, unlockedStore());
  await wait(900);
  click(stuck.window, tabQ(stuck));
  await wait(50);
  click(stuck.window, stuck.doc.getElementById('add-word'));
  await wait(40);
  stuck.doc.getElementById('quiz-body').value = STUCK;
  click(stuck.window, stuck.doc.getElementById('quiz-tidy'));
  await wait(80);
  const sgot = stuck.doc.getElementById('quiz-body').value;

  ok('a set already in marks is looked at before it is said to be fine',
     /put right/.test(stuck.doc.getElementById('quiz-msg').textContent),
     stuck.doc.getElementById('quiz-msg').textContent);
  ok('  the list of headings glued to a question is set out as a list',
     (sgot.match(/^\* /gm) || []).length === 6 && /^\? match 27$/m.test(sgot),
     (sgot.match(/^\?.*/gm) || []).join(' | '));
  ok('  with the words in front of it kept as the instruction they are',
     /^! The Reading Passage has six sections/m.test(sgot)
     && !/^!.*The first one here/m.test(sgot),
     (sgot.match(/^!.*/m) || [])[0].slice(0, 46));
  ok('  and the box a page drew taken out of the words',
     /^Section A = $/m.test(sgot) && !/--/.test(sgot),
     (sgot.match(/^Section A.*/m) || [])[0]);

  /* The point of doing only this much. */
  ok('everything else is left exactly as it stands, answers and all',
     /^What is the purpose of Section A\? = B$/m.test(sgot)
     && /^- A\. offering a solution$/m.test(sgot)
     && /^! Choose the correct letter\.$/m.test(sgot),
     (sgot.match(/^What is.*/m) || [])[0]);
  ok('  so the answer that was typed is still the answer',
     /3 questions/.test(stuck.doc.getElementById('quiz-tally').textContent)
     && /2 unanswered/.test(stuck.doc.getElementById('quiz-tally').textContent),
     stuck.doc.getElementById('quiz-tally').textContent);

  click(stuck.window, stuck.doc.getElementById('quiz-tidy'));
  await wait(60);
  ok('and a set with nothing wrong in it is told so, rather than read again',
     /nothing in it needs putting right/
       .test(stuck.doc.getElementById('quiz-msg').textContent)
     && stuck.doc.getElementById('quiz-body').value === sgot,
     stuck.doc.getElementById('quiz-msg').textContent.slice(0, 46));

  /* --- the same mess, broken differently ---------------------------------

     The list does not always arrive glued into one line. Something — an
     older build, or a reader trying to help it along — breaks it up, and
     then it is eight questions nobody can answer instead of one. It is the
     same list either way: three lines in a row each numbered, in order, is
     a list of headings and not three questions. */
  const APART = [
    '? short 27',
    'The Reading Passage has six sections, A-F. Choose the correct heading '
      + 'for each from the list below. Headings = ',
    'i. The first one here = ',
    'ii. The second one here = ',
    'iii. The third one here = ',
    'iv. The fourth one here = ',
    'Section A -- = ',
    'Section B -- = ',
    '',
    '! Choose the correct letter.',
    '? choice',
    'What is the purpose of Section A? = B',
    '- A. offering a solution',
    '- B. defending a viewpoint',
  ].join('\n');

  const apart = mk(null, unlockedStore());
  await wait(900);
  click(apart.window, tabQ(apart));
  await wait(50);
  click(apart.window, apart.doc.getElementById('add-word'));
  await wait(40);
  apart.doc.getElementById('quiz-body').value = APART;
  click(apart.window, apart.doc.getElementById('quiz-tidy'));
  await wait(80);
  const agot = apart.doc.getElementById('quiz-body').value;

  ok('a heading to a line, each read as a question, is still one list',
     (agot.match(/^\* /gm) || []).length === 4 && /^\? match 27$/m.test(agot),
     (agot.match(/^\* .*/gm) || []).length + ' gathered');
  ok('  and the line they stood under was their instruction all along',
     /^! The Reading Passage has six sections/m.test(agot)
     && !/\bHeadings\b/.test(agot),
     (agot.match(/^!.*/m) || [])[0].slice(0, 44));
  ok('  leaving the sections as the only questions there were',
     /^Section A = $/m.test(agot) && !/^i\. /m.test(agot),
     apart.doc.getElementById('quiz-tally').textContent);
  ok('  with everything past them untouched, answers and all',
     /^What is the purpose of Section A\? = B$/m.test(agot)
     && /^- A\. offering a solution$/m.test(agot),
     (agot.match(/^What is.*/m) || [])[0]);

  /* Two numbered lines in a row are two numbered lines in a row. */
  apart.doc.getElementById('quiz-body').value =
    '? short\ni. Only one of these = \nii. And a second = ';
  click(apart.window, apart.doc.getElementById('quiz-tidy'));
  await wait(60);
  ok('two of them in a row are not a list, and are left as the questions they are',
     /nothing in it needs putting right/
       .test(apart.doc.getElementById('quiz-msg').textContent),
     apart.doc.getElementById('quiz-msg').textContent.slice(0, 44));

  /* --- matching a paragraph to a statement --------------------------------

     Answered with a letter and nothing else: the set is A to K, and there is
     no word against any of them, because the words are the paragraphs. The
     row of letters was read as a question of its own, and the questions
     under it had nothing to be answered with. */
  const PARAS = [
    'The Reading Passage has seven paragraphs A-K. Which paragraph contains '
      + 'the following information? Write the correct letter A-K.',
    '',
    'Options',
    'A B C D E F G H I J K',
    '',
    '1.',
    'A statement about the first thing',
    '--',
    '2.',
    'A statement about the second thing',
    '--',
    '',
    'Complete the following summary of the paragraphs of Reading Passage. '
      + 'Using NO MORE THAN TWO WORDS for each answer.',
    '',
    '6.',
    'The one who did it first is called',
    '...',
    '. He went on from there.',
  ].join('\n');

  const para = mk(null, unlockedStore());
  await wait(900);
  click(para.window, tabQ(para));
  await wait(50);
  click(para.window, para.doc.getElementById('add-word'));
  await wait(40);
  para.doc.getElementById('quiz-body').value = PARAS;
  click(para.window, para.doc.getElementById('quiz-tidy'));
  await wait(90);
  const pgot = para.doc.getElementById('quiz-body').value;

  ok('a row of letters is the answer set, not a question of its own',
     (pgot.match(/^\* [A-K]$/gm) || []).length === 11 && /^\? match$/m.test(pgot),
     (pgot.match(/^\* [A-K]$/gm) || []).length + ' letters');
  ok('  and the word over the row is not one either',
     !/^Options/m.test(pgot) && !/^A B C/m.test(pgot),
     (pgot.match(/^[A-Z].*/m) || [])[0] || 'none left');
  ok('  leaving the statements as the questions, answered from that set',
     (pgot.match(/^A statement about.* = $/gm) || []).length === 2,
     (pgot.match(/^A statement.*/gm) || []).length + ' statements');
  ok('  drawn as counters rather than a table with one column empty',
     !!para.doc.querySelector('#quiz-preview .bank.chips')
     && para.doc.querySelectorAll('#quiz-preview .bank-t').length === 0,
     para.doc.querySelector('#quiz-preview .bank.chips') ? 'counters' : 'a table');
  ok('  and eleven of them is a list to choose from',
     para.doc.querySelectorAll('#quiz-preview .opts select').length === 2,
     para.doc.querySelectorAll('#quiz-preview .opts select').length + ' lists');

  /* The instruction after it has words of its own inside the phrase. */
  ok('"Complete the following summary" is the same instruction as without it',
     /^\? summary$/m.test(pgot)
     && /^! Complete the following summary/m.test(pgot),
     (pgot.match(/^\?.*/gm) || []).join(' | '));
  ok('  and the box left waiting by the task before it does not leak in',
     !/^___\{\} The one who did it first/m.test(pgot),
     (pgot.match(/^The one who.*/m) || [])[0] || 'missing');
  ok('  while half a sentence with the box in the middle is not a title',
     /^The one who did it first is called ___\{\}\. He went on from there\.$/m
       .test(pgot) && !/^# /m.test(pgot),
     (pgot.match(/^The one who.*/m) || [])[0] || 'missing');

  /* --- and the same set, already in marks and already wrong ---------------

     The row of letters was taught to the pass that reads a paste, and not to
     the one that puts right what is already in marks — so a set written
     before it still carried the row as its first question, and pressing
     Tidy on it changed nothing. */
  const ROWSTUCK = [
    '! The Reading Passage has seven paragraphs A-K. Which paragraph contains '
      + 'the following information?',
    '? match',
    'Options A B C D E F G H I J K = ',
    'A statement about the first thing = ',
    'A statement about the second thing = ',
    '',
    '! Choose the correct letters. Please choose THREE that were studied.',
    '? choice',
    'Select 3 answers (0/3 selected) = ',
    '- A. The first option',
    '- B. The second option',
  ].join('\n');

  const rowset = mk(null, unlockedStore());
  await wait(900);
  click(rowset.window, tabQ(rowset));
  await wait(50);
  click(rowset.window, rowset.doc.getElementById('add-word'));
  await wait(40);
  rowset.doc.getElementById('quiz-body').value = ROWSTUCK;
  click(rowset.window, rowset.doc.getElementById('quiz-tidy'));
  await wait(90);
  const rgot = rowset.doc.getElementById('quiz-body').value;

  ok('a row of letters already in marks is put right as well as a pasted one',
     (rgot.match(/^\* [A-K]$/gm) || []).length === 11
     && !/^Options/m.test(rgot),
     (rgot.match(/^\* [A-K]$/gm) || []).length + ' letters');
  ok('  and the line a page prints to count its answers goes with it',
     !/Select 3 answers/.test(rgot)
     && /^- A\. The first option$/m.test(rgot),
     rgot.indexOf('Select') > -1 ? 'still there' : 'gone');
  ok('  leaving the statements as the only questions in that task',
     (rgot.match(/^A statement about.* = $/gm) || []).length === 2,
     (rgot.match(/^A statement.*/gm) || []).length + ' statements');

  /* Answers with no question over them belong to the instruction. Read as
     questions, the first of them became the stem and the rest its options. */
  ok('answers with no question over them get one with no words, not a stem',
     rowset.doc.querySelectorAll('#quiz-preview .opt').length === 2,
     rowset.doc.querySelectorAll('#quiz-preview .opt').length + ' answers');

  /* --- how it is laid out -------------------------------------------------

     A letter is a short answer, and a paper puts the box for it in the
     margin — so a column of them reads straight down. Under the question it
     would be a column of boxes nobody can scan. */
  ok('a question answered with one letter keeps the list on its own line',
     rowset.doc.querySelectorAll('#quiz-preview .qrow.aside').length === 2
     && rowset.doc.querySelector('#quiz-preview .qrow.aside .opts select')
          .parentNode.parentNode.classList.contains('aside'),
     rowset.doc.querySelectorAll('#quiz-preview .qrow.aside').length + ' in the margin');
  ok('  and the box of letters says what it is, as a paper prints over it',
     rowset.doc.querySelector('#quiz-preview .bank.chips .bank-lab').textContent
       === 'Options',
     (rowset.doc.querySelector('#quiz-preview .bank-lab') || {}).textContent);

  /* --- a summary numbered item by item ------------------------------------

     Two sentences with a gap in each, not one paragraph with two in it. Run
     together, the second gap landed in the middle of the first sentence's
     words — and the last box of all, having nothing after it to stand in
     front of, was lost altogether. That is a question a reader can see on
     the page and cannot answer.

     Which is the whole of the difference between the two places a box can
     be. In a summary it stands in the sentence, between the words either
     side of it. In a set of notes it stands in front of the thing it labels,
     because that is how a diagram is labelled. Same three dots. */
  const SUMS = [
    'Complete the following summary of the paragraphs of Reading Passage. '
      + 'Using NO MORE THAN TWO WORDS for each answer.',
    '',
    '6.',
    'The one who studied them first is called',
    '...',
    '. He sorted them into two groups.',
    '7.',
    'The work was used in medicine as early as the year of',
    '...',
  ].join('\n');

  const sums = mk(null, unlockedStore());
  await wait(900);
  click(sums.window, tabQ(sums));
  await wait(50);
  click(sums.window, sums.doc.getElementById('add-word'));
  await wait(40);
  sums.doc.getElementById('quiz-body').value = SUMS;
  click(sums.window, sums.doc.getElementById('quiz-tidy'));
  await wait(90);
  const ugot = sums.doc.getElementById('quiz-body').value;

  ok('a numbered item is an item, in a body as much as in a list',
     /^The one who studied them first is called ___\{\}\. He sorted them into two groups\.$/m
       .test(ugot)
     && /^The work was used in medicine as early as the year of ___\{\}$/m.test(ugot),
     (ugot.match(/^The .*/gm) || []).length + ' sentences');
  ok('  the gap standing in the sentence, between the words either side of it',
     /called ___\{\}\. He sorted/.test(ugot), 'in the middle');
  ok('  and the last of all kept, having nothing after it to stand before',
     /year of ___\{\}$/m.test(ugot), 'kept');
  ok('  so both are questions, numbered from where the page numbered them',
     /2 questions/.test(sums.doc.getElementById('quiz-tally').textContent)
     && /6–7/.test(sums.doc.getElementById('quiz-tally').textContent),
     sums.doc.getElementById('quiz-tally').textContent);
  ok('  and read as two lines rather than one run together',
     sums.doc.querySelectorAll('#quiz-preview .qline').length === 2,
     sums.doc.querySelectorAll('#quiz-preview .qline').length + ' lines');

  /* --- counting the boxes the instruction asks for -------------------------

     A paper writes down how many answers it wants — "in boxes 6-7 on your
     answer sheet" — and that is a count nobody has to be trusted for. Held
     against the number of places this page found to put an answer in, it
     catches the thing that has gone wrong most often here and been hardest
     to see: a gap lost somewhere in the reading, leaving a question printed
     with nothing to answer it and a sentence that stops halfway. */
  const SHORT = [
    '! Complete the summary. Write your answers in boxes 6-7 on your answer sheet.',
    '? summary 6',
    'The one who studied them first is called ___{}. He sorted them. The work '
      + 'was used in medicine as early as the year of',
  ].join('\n');

  const boxed = mk(null, unlockedStore());
  await wait(900);
  click(boxed.window, tabQ(boxed));
  await wait(50);
  click(boxed.window, boxed.doc.getElementById('add-word'));
  await wait(40);
  const typeOff = v => {
    boxed.doc.getElementById('quiz-body').value = v;
    boxed.doc.getElementById('quiz-body').dispatchEvent(new boxed.window.Event('input'));
  };

  typeOff(SHORT);
  await wait(320);
  const warn = () => boxed.doc.querySelector('#quiz-preview .task-off');
  ok('a task short of a box is said to be short of one',
     !!warn() && /asks for 2 answers/.test(warn().textContent)
     && /one place was found/.test(warn().textContent),
     warn() ? warn().textContent : 'said nothing');
  ok('  under the instruction it disagrees with, where it means something',
     warn().previousElementSibling.classList.contains('tell'),
     warn().previousElementSibling.className);

  typeOff(SHORT + ' ___{}');
  await wait(320);
  ok('and once the boxes and the instruction agree, it says nothing at all',
     !warn(), warn() ? warn().textContent : 'quiet');

  typeOff('! Complete the summary.\n? summary\nA sentence with ___{} in it.');
  await wait(320);
  ok('  as it does where the instruction never said a number',
     !warn(), warn() ? warn().textContent : 'quiet');

  /* The dead end at the end of a repair. */
  click(boxed.window, boxed.doc.getElementById('quiz-tidy'));
  await wait(60);
  ok('a set with nothing to put right is told what to do if it still reads wrongly',
     /paste the original again/
       .test(boxed.doc.getElementById('quiz-msg').textContent),
     boxed.doc.getElementById('quiz-msg').textContent.slice(-58));

  /* --- three answers to one instruction -----------------------------------

     "Please choose THREE research fields" is three answers written into
     three boxes, 8 to 10, and the order they go in is nobody's business. A
     paper sets them out as one list of six with three to be taken from it,
     and that is one question only if you are counting instructions rather
     than answers — which is what was being counted, so six options came out
     as one question and the instruction's own total disagreed with it. */
  const THREE = [
    '! Choose the correct letters. Write your answers in boxes 8-10 on your '
      + 'answer sheet. Please choose THREE fields that were studied.',
    '? choice 8',
    '- A. The first field',
    '- B. The second field',
    '- C. The third field',
    '- D. The fourth field',
    '- E. The fifth field',
    '- F. The sixth field',
  ].join('\n');

  const trio = mk(THREE, unlockedStore());
  await wait(900);
  click(trio.window, tabQ(trio));
  await wait(50);
  click(trio.window, trio.doc.querySelector('.hit'));
  await wait(100);

  const seat = '#quiz-pane ';
  const count = () => trio.doc.querySelector(seat + '.many-count').textContent;
  const opts = () => [...trio.doc.querySelectorAll(seat + '.opt')];
  const downs = () => [...trio.doc.querySelectorAll(seat + '.opt[aria-pressed="true"]')]
    .map(b => b.dataset.v).join(',');

  /* The block says which boxes it fills, because nothing inside it has a
     line of its own to say it on — which is how a paper heads one. */
  ok('three answers to one instruction are three questions, not one',
     trio.doc.querySelector(seat + '.task-head').textContent === 'Questions 8 – 10'
     && opts().length === 6,
     trio.doc.querySelector(seat + '.task-head').textContent + ' over '
       + opts().length + ' to choose from');
  ok('  set out as a column of things to tick, not a row of chips',
     !!trio.doc.querySelector(seat + '.opts.stack')
     && trio.doc.querySelectorAll(seat + '.opt.box .tick').length === 6,
     trio.doc.querySelectorAll(seat + '.tick').length + ' to tick');
  ok('  with the count under the instruction that asked for them',
     trio.doc.querySelector(seat + '.many-count').previousElementSibling
       .classList.contains('tell'),
     trio.doc.querySelector(seat + '.many-count').previousElementSibling.className);
  ok('  so the instruction\u2019s own count has nothing to disagree with',
     !trio.doc.querySelector(seat + '.task-off'),
     (trio.doc.querySelector(seat + '.task-off') || {}).textContent || 'agreed');
  ok('  and it says how many are still to choose',
     count() === '0 of 3 chosen', count());

  click(trio.window, opts()[1]);
  click(trio.window, opts()[3]);
  await wait(30);
  ok('pressing them puts them down, in no particular box',
     count() === '2 of 3 chosen' && downs() === 'B,D', count() + ' · ' + downs());

  click(trio.window, opts()[5]);
  await wait(30);
  ok('  and the last one fills it', count() === '3 of 3 chosen'
     && downs() === 'B,D,F', count() + ' · ' + downs());

  click(trio.window, opts()[0]);
  await wait(30);
  ok('  a fourth does nothing, there being nowhere left to put it',
     count() === '3 of 3 chosen' && downs() === 'B,D,F', count() + ' · ' + downs());

  click(trio.window, opts()[3]);
  await wait(30);
  ok('  and pressing one that is down takes it revisit off',
     count() === '2 of 3 chosen' && downs() === 'B,F', count() + ' · ' + downs());

  ok('what was chosen is kept a box at a time, the way every other answer is',
     Object.keys(Object.values(JSON.parse(trio.store['engrowdict:ans:v1']))[0]).sort().join(',')
       === '10,8',
     trio.store['engrowdict:ans:v1']);

  const revisit = mk(THREE, trio.store);
  await wait(900);
  click(revisit.window, tabQ(revisit));
  await wait(50);
  click(revisit.window, revisit.doc.querySelector('.hit'));
  await wait(100);
  ok('  and a later visit finds them where they were put',
     revisit.doc.querySelector(seat + '.many-count').textContent === '2 of 3 chosen',
     revisit.doc.querySelector(seat + '.many-count').textContent);

  /* --- each task starts where its own instruction says --------------------

     Counting forward makes every task depend on every task in front of it
     being perfect. One gap lost out of a summary moved the three questions
     after it to 7-9, sitting under an instruction that said 8-10 — one
     fault showing up as two, the second in a place that had nothing to do
     with it.

     A paper says which boxes each task fills. That is where its numbering
     starts, said by the paper rather than worked out by counting. */
  const SHIFTED = [
    '! Complete the summary. Write your answers in boxes 6-7 on your answer sheet.',
    '? summary 6',
    'A sentence with ___{} in it, and a second that lost its gap.',
    '',
    '! Choose the correct letters. Write your answers in boxes 8-10 on your '
      + 'answer sheet. Please choose THREE fields.',
    '? choice',
    '- A. The first field',
    '- B. The second field',
    '- C. The third field',
    '',
    '! Do the statements agree with the information given? Write your answers '
      + 'in boxes 11-12 on your answer sheet.',
    '? tfng',
    'A statement. = T',
    'Another statement. = F',
  ].join('\n');

  const held = mk(null, unlockedStore());
  await wait(900);
  click(held.window, tabQ(held));
  await wait(50);
  click(held.window, held.doc.getElementById('add-word'));
  await wait(40);
  held.doc.getElementById('quiz-body').value = SHIFTED;
  held.doc.getElementById('quiz-body')
    .dispatchEvent(new held.window.Event('input'));
  await wait(340);
  /* Margins where a question has one, and the block's own heading where it
     has not: several answers to one instruction are numbered once, above. */
  const seen = () => [...held.doc.querySelectorAll(
    '#quiz-preview .task-head, #quiz-preview .qnum, #quiz-preview .gap-n')]
    .map(n => n.textContent.replace('Questions ', '').replace(/\s/g, '')
      .replace('.', '')).join(' ');

  ok('a task short of an answer does not move the tasks after it',
     seen() === '6 8–10 11 12', seen());
  ok('  and the one that is short is the only one said to be',
     held.doc.querySelectorAll('#quiz-preview .task-off').length === 1
     && /asks for 2 answers/.test(
          held.doc.querySelector('#quiz-preview .task-off').textContent),
     held.doc.querySelectorAll('#quiz-preview .task-off').length + ' said');

  /* A number written on the ? line is somebody saying it on purpose. */
  held.doc.getElementById('quiz-body').value =
    '! Do the statements agree? Write your answers in boxes 11-12.\n'
    + '? tfng 30\nA statement. = T';
  held.doc.getElementById('quiz-body')
    .dispatchEvent(new held.window.Event('input'));
  await wait(340);
  ok('  while a number written against the task itself still wins',
     seen() === '30', seen());

  /* --- putting back a gap the instruction says is owing -------------------

     The one thing in all of this that could not be mended, and the reason it
     could not was that nobody had asked the paper. The instruction says the
     answers go in boxes 6-7; the task has one place to put one; the last
     line stops at "the year of", which is not a sentence. One is owing and
     it went missing at the end.

     Putting it there is a guess about where, and a small one. Guessing wrong
     leaves a box a few words from where it belongs, which a reader can see
     and move. Not guessing leaves a question printed with nothing that can
     answer it, which a reader can see and do nothing about. */
  const LOST = [
    '! Complete the following summary. Write your answers in boxes 6-7 on '
      + 'your answer sheet.',
    '? summary 6',
    'The one who studied them first is called ___{}. He sorted them. The work '
      + 'was used in medicine as early as the year of',
    '',
    '! Choose the correct letters. Write your answers in boxes 8-10 on your '
      + 'answer sheet. Please choose THREE fields.',
    '? choice',
    '- A. The first field',
    '- B. The second field',
  ].join('\n');

  const owing = mk(null, unlockedStore());
  await wait(900);
  click(owing.window, tabQ(owing));
  await wait(50);
  click(owing.window, owing.doc.getElementById('add-word'));
  await wait(40);
  owing.doc.getElementById('quiz-body').value = LOST;
  click(owing.window, owing.doc.getElementById('quiz-tidy'));
  await wait(120);
  const wgot = owing.doc.getElementById('quiz-body').value;

  ok('a gap the instruction says is owing is put back at the end it went from',
     /year of ___\{\}$/m.test(wgot),
     (wgot.match(/^The one who.*/m) || [])[0].slice(-34));
  ok('  and nothing else is touched',
     (wgot.match(/___\{\}/g) || []).length === 2
     && /^- A\. The first field$/m.test(wgot),
     (wgot.match(/___\{\}/g) || []).length + ' gaps');
  ok('  so the question that could not be answered can be',
     /5 questions/.test(owing.doc.getElementById('quiz-tally').textContent)
     && /6–10/.test(owing.doc.getElementById('quiz-tally').textContent),
     owing.doc.getElementById('quiz-tally').textContent);
  ok('  and the instruction has nothing left to disagree with',
     !owing.doc.querySelector('#quiz-preview .task-off'),
     (owing.doc.querySelector('#quiz-preview .task-off') || {}).textContent || 'agreed');

  /* A sentence that finished is a sentence that finished, however many boxes
     the instruction names. Two owing is not one owing either. */
  owing.doc.getElementById('quiz-body').value =
    '! Complete the summary. Write your answers in boxes 6-7.\n? summary 6\n'
    + 'A sentence with ___{} in it that ends properly.';
  click(owing.window, owing.doc.getElementById('quiz-tidy'));
  await wait(90);
  ok('a sentence that finished is left alone, whatever the instruction asks for',
     (owing.doc.getElementById('quiz-body').value.match(/___\{\}/g) || []).length === 1
     && !!owing.doc.querySelector('#quiz-preview .task-off'),
     'said, not guessed at');

  /* --- where one task ends and the next begins ----------------------------

     A paper puts two matching tasks one under the other: headings for the
     paragraphs in boxes 27-32, then years against events in boxes 33-38.
     Nothing between them says stop — the page's own Report link and the word
     Options is all that stands there — so the second task's list of events
     piled onto the first task's list of headings and its six questions
     carried on the first task's numbering. Twelve questions under one
     instruction that asked for six.

     Two things say where the break is, and the paper said them both. The
     wording: matching a year with an event is a matching task, though it
     never says heading or paragraph. And failing that, the boxes: a line
     naming 33-38 under an instruction that named 27-32 is not part of it. */
  const TWO = [
    'Reading Passage has seven paragraphs A \u2013 G. From the list of headings '
      + 'below choose the most suitable headings for paragraphs B \u2013 G. Write '
      + 'the appropriate number (i \u2013 xi) in boxes 27-28 on your answer sheet.',
    '',
    'Headings',
    '',
    'i. The Invention of the Aluminium Can',
    'ii. Technological Breakthroughs',
    'iii. Canning and the Beer Industry',
    'iv. The Invention',
    'v. Canning and War',
    'vi. Further Manufacturing Advances',
    '27.',
    'Paragraph B',
    '',
    '--',
    '28.',
    'Paragraph C',
    '',
    '--',
    '',
    '!',
    'Report',
    'The first list (questions 33-34) is a list of dates of events in Reading '
      + 'Passage. The second list (A - G) is a list of the events. $MATCH'
      + 'Write your answers in boxes 33-34 on your answer sheet.',
    '',
    'Options',
    '',
    'A. Mass production techniques revolutionized the canning process.',
    'B. Tinned food was tested by military authorities.',
    'C. Today\'s canning material was first introduced.',
    '33.',
    '1922',
    '',
    '--',
    '34.',
    '1812',
    '',
    '--',
  ].join('\n');

  async function pasted(g, text) {
    g.doc.getElementById('quiz-body').value = text;
    click(g.window, g.doc.getElementById('quiz-tidy'));
    await wait(140);
    return g.doc.getElementById('quiz-body').value;
  }

  const two = mk(null, unlockedStore());
  await wait(900);
  click(two.window, tabQ(two));
  await wait(50);
  click(two.window, two.doc.getElementById('add-word'));
  await wait(40);

  const byWord = await pasted(two, TWO.replace('$MATCH',
    'Match the year with the correct event in the history of the can. '));
  const tellsOf = t => [...t.querySelectorAll('.task')]
    .map(n => ((n.querySelector('.tell') || {}).textContent || '').slice(0, 24));

  ok('a second instruction starts a second task, however it worded itself',
     (byWord.match(/^! /gm) || []).length === 2
     && /\n! The first list/.test(byWord),
     (byWord.match(/^! /gm) || []).length + ' instructions');
  ok('  so the list it brought belongs to it and not to the task above',
     /^\* A\. Mass production/m.test(byWord)
     && byWord.indexOf('* A. Mass') > byWord.indexOf('! The first list'),
     'under its own instruction');
  const prevTasks = () => [...two.doc.querySelectorAll('#quiz-preview .task')];
  ok('  which the preview draws as two tasks, not one',
     prevTasks().length === 2, tellsOf(two.doc.getElementById('quiz-preview')).join(' / '));
  ok('  each offering what its own instruction offered',
     /Technological Breakthroughs/.test(prevTasks()[0].textContent)
     && !/Mass production/.test(prevTasks()[0].textContent)
     && /Mass production/.test(prevTasks()[1].textContent)
     && !/Technological Breakthroughs/.test(prevTasks()[1].textContent),
     'headings here, events there');
  ok('  and neither of them is left disagreeing with its own instruction',
     !two.doc.querySelector('#quiz-preview .task-off'),
     (two.doc.querySelector('#quiz-preview .task-off') || {}).textContent || 'agreed');
  ok('  numbered 27 up and then 33 up, as the two instructions asked',
     [...two.doc.querySelectorAll('#quiz-preview .qnum')]
       .map(n => n.textContent.replace('.', '')).join(',') === '27,28,33,34',
     [...two.doc.querySelectorAll('#quiz-preview .qnum')]
       .map(n => n.textContent.replace('.', '')).join(','));

  /* And with the words that said what kind of task it is taken out of it,
     leaving nothing but the boxes to go on. */
  const byBoxes = await pasted(two, TWO.replace('$MATCH', ''));
  ok('a line naming boxes the open task did not name is a new instruction',
     (byBoxes.match(/^! /gm) || []).length === 2
     && /^\* A\. Mass production/m.test(byBoxes),
     (byBoxes.match(/^! /gm) || []).length + ' instructions');
  ok('  and the same two tasks come out of it',
     two.doc.querySelectorAll('#quiz-preview .task').length === 2
     && !two.doc.querySelector('#quiz-preview .task-off'),
     'split on what the paper said about its own boxes');

  /* A line repeating the boxes the open task already named is that task
     still talking, and splitting on it would halve every set in the box. */
  const overAgain = await pasted(two, [
    'Do the following statements agree with the information given?',
    'In boxes 27-28 on your answer sheet the answers to questions 27-28 go.',
    '27.',
    'The first claim.',
    'TRUE',
    'FALSE',
    'NOT GIVEN',
  ].join('\n'));
  ok('an instruction saying its own boxes over again does not start a task',
     (overAgain.match(/^! /gm) || []).length === 1, overAgain.split('\n')[0].slice(0, 40));

  /* And a set already saved with the two run together, which is what the
     build before the one that could tell them apart wrote into the sheet.
     Pasting the original again would do it, but the original is not what is
     in the box — the marks are, and the marks still say enough.

     The box of words says it: a box is one run of labels, so a label that
     starts a run again under a box that already has one is a second box, and
     a second box belongs to a second task. The second task's instruction is
     stuck to the end of the first task's last question, and the questions
     above that one — six lines all reading Paragraph and a letter — say
     where the question stops and the instruction starts. */
  const GLUED = [
    '! Reading Passage has seven paragraphs A \u2013 G. From the list of '
      + 'headings below choose the most suitable headings. Write the '
      + 'appropriate number (i \u2013 xi) in boxes 27-29 on your answer sheet.',
    '? match 27',
    '* i. The Invention of the Aluminium Can',
    '* ii. Technological Breakthroughs',
    '* iii. Canning and the Beer Industry',
    'Paragraph B = ',
    'Paragraph C = ',
    '* A. Mass production techniques revolutionized the canning process.',
    '* B. Tinned food was tested by military authorities.',
    '* C. Today\'s canning material was first introduced.',
    'Paragraph D The first list (questions 33-34) is a list of dates of events '
      + 'in Reading Passage. Write your answers in boxes 33-34 on your answer '
      + 'sheet. = ',
    '1922 = ',
    '1812 = ',
  ].join('\n');

  const unglued = await pasted(two, GLUED);

  ok('a set saved with two tasks run together is told apart from its marks',
     (unglued.match(/^! /gm) || []).length === 2
     && /^! The first list/m.test(unglued),
     (unglued.match(/^! /gm) || []).length + ' instructions');
  ok('  the question the instruction was stuck to keeps its own words',
     /^Paragraph D = $/m.test(unglued) && !/Paragraph D The first/.test(unglued),
     (unglued.match(/^Paragraph D.*/m) || [])[0]);
  ok('  and the second box of words goes with the second task',
     unglued.indexOf('* A. Mass production') > unglued.indexOf('! The first list')
     && unglued.indexOf('* iii. Canning') < unglued.indexOf('! The first list'),
     'each box over its own questions');
  ok('  which leaves two tasks numbered as their instructions asked',
     [...two.doc.querySelectorAll('#quiz-preview .qnum')]
       .map(n => n.textContent.replace('.', '')).join(',') === '27,28,29,33,34',
     [...two.doc.querySelectorAll('#quiz-preview .qnum')]
       .map(n => n.textContent.replace('.', '')).join(','));
  ok('  and neither of them disagreeing with its own instruction',
     !two.doc.querySelector('#quiz-preview .task-off'),
     (two.doc.querySelector('#quiz-preview .task-off') || {}).textContent || 'agreed');

  /* A box of words lettered A to K has an I in the middle of it, and i is
     the first numeral a list of headings is numbered with. What makes a
     label the start of something is not its spelling. */
  const runOn = await pasted(two, [
    '! Which paragraph contains the following information?',
    '? match',
    '* G', '* H', '* I', '* J', '* K',
    'A statement about the first thing = ',
  ].join('\n'));
  ok('the I in a box lettered to K is not the start of a second box',
     (runOn.match(/^\? /gm) || []).length === 1, runOn.replace(/\n/g, ' / ').slice(0, 60));

  /* --- and without being asked ---------------------------------------------

     The button was always there and always worked. What it could not do was
     be pressed by somebody who did not know there was anything to press it
     for: a set saved by an older build opened beside a preview drawn from
     it, the preview said question 19 is "Options A B C D E F G H", and the
     page knew better and said nothing until asked.

     So it is done as the form opens. Nothing is written by it — the box is a
     draft until Save is pressed — and what was changed is said out loud. */
  const SAVED = [
    '! Which paragraph contains the following information? Write the correct '
      + 'letter A-H, in boxes 19-20 on your answer sheet.',
    '? match 19',
    'Options A B C D E F G H = ',
    'the difficulty identifying the actual meaning of facial expressions = ',
    'the importance of culture on facial expressions is initially described = ',
  ].join('\n');

  const older = mk(SAVED, unlockedStore());
  await wait(900);
  click(older.window, tabQ(older));
  await wait(50);
  click(older.window, older.doc.querySelector('.hit'));
  await wait(80);
  click(older.window, older.doc.getElementById('quiz-edit'));
  await wait(90);
  const opened = older.doc.getElementById('quiz-body').value;

  ok('a set an older build could not wholly read is put right as it opens',
     (opened.match(/^\* [A-H]$/gm) || []).length === 8
     && !/^Options/m.test(opened),
     (opened.match(/^\* [A-H]$/gm) || []).length + ' letters');
  ok('  and the form says what it did, because it did it unasked',
     /put right as this opened/.test(older.doc.getElementById('quiz-msg').textContent),
     older.doc.getElementById('quiz-msg').textContent.slice(0, 48));
  ok('  which leaves the preview drawing the questions, not the box of words',
     [...older.doc.querySelectorAll('#quiz-preview .qrow')]
       .every(n => !/Options/.test(n.textContent)),
     [...older.doc.querySelectorAll('#quiz-preview .qrow')].length + ' questions');
  ok('  numbered from where its instruction says, with none over',
     [...older.doc.querySelectorAll('#quiz-preview .qnum')]
       .map(n => n.textContent.replace('.', '')).join(',') === '19,20'
     && !older.doc.querySelector('#quiz-preview .task-off'),
     [...older.doc.querySelectorAll('#quiz-preview .qnum')]
       .map(n => n.textContent.replace('.', '')).join(','));

  /* Nothing is saved by opening it. Shut again without pressing Save and the
     set is still the one that was saved. */
  click(older.window, older.doc.getElementById('quiz-cancel')
    || older.doc.querySelector('#quiz-dlg .btn'));
  await wait(60);
  click(older.window, older.doc.getElementById('quiz-edit'));
  await wait(90);
  ok('  and opening it twice is the same as opening it once',
     older.doc.getElementById('quiz-body').value === opened,
     'the same both times');

  /* A set with nothing to put right opens quietly, which is every set
     written since. */
  const fine = mk(QUIZ, unlockedStore());
  await wait(900);
  click(fine.window, tabQ(fine));
  await wait(50);
  click(fine.window, fine.doc.querySelector('.hit'));
  await wait(80);
  click(fine.window, fine.doc.getElementById('quiz-edit'));
  await wait(90);
  ok('a set with nothing wrong with it opens as it was saved, and silently',
     fine.doc.getElementById('quiz-body').value === QUIZ
     && !/put right/.test(fine.doc.getElementById('quiz-msg').textContent),
     fine.doc.getElementById('quiz-msg').textContent || 'nothing said');

  /* --- a table ---------------------------------------------------------

     A paper sets out a table: a column of labels down the side, and against
     each of them the things to be completed. Read as a set of notes it came
     out as a stack of headings with the labels stranded among them, and
     every box in it was counted twice.

     Twice, because a page prints a box as a number and then as the space to
     write in — "(17)" on one line and "..." on the next — and both of them
     were read as a place for an answer. A summary of three gaps became six,
     and the three questions after it moved three along. */
  const TABLE = [
    'Complete the table. Choose NO MORE THAN THREE WORDS from the passage '
      + 'for each answer.',
    '',
    'Cave Diving Protocols',
    'Protocol\tDetail',
    '1st',
    'have sufficient training and experience',
    'Progression not permitted unless there is',
    '(17)',
    '...',
    '2nd',
    '(18)',
    '...',
    'must be followed.',
    'must have sufficient',
    '(19)',
    '...',
    '3rd',
    'must use a',
    '(20)',
    '...',
    '',
    'Complete the summary. Choose NO MORE THAN THREE WORDS from the passage '
      + 'for each answer.',
    '',
    'After she',
    '(21)',
    '...',
    'from her diving companion, Agnes Milowka died, yet there are',
    '(22)',
    '...',
    'which prove it is acceptably safe.',
  ].join('\n');

  const tbl = mk(null, unlockedStore());
  await wait(900);
  click(tbl.window, tabQ(tbl));
  await wait(50);
  click(tbl.window, tbl.doc.getElementById('add-word'));
  await wait(40);
  tbl.doc.getElementById('quiz-body').value = TABLE;
  click(tbl.window, tbl.doc.getElementById('quiz-tidy'));
  await wait(160);
  const tgot = tbl.doc.getElementById('quiz-body').value;
  const grid = () => tbl.doc.querySelector('#quiz-preview table.qtable');
  const cells = tr => [...tr.children].map(
    c => c.textContent.replace(/\s+/g, ' ').trim());

  ok('"Complete the table" is a table, and not a set of notes with a title',
     /^\? table 17$/m.test(tgot) && !!grid(),
     (tgot.match(/^\? \w+.*/m) || [])[0]);
  ok('  the box a page printed twice is one box',
     (tgot.match(/___\{\}/g) || []).length === 6,
     (tgot.match(/___\{\}/g) || []).length + ' boxes for 6 questions');
  ok('  so what follows it is numbered from where its own instruction says',
     /^6 questions/.test(tbl.doc.getElementById('quiz-tally').textContent)
     && /17–22/.test(tbl.doc.getElementById('quiz-tally').textContent),
     tbl.doc.getElementById('quiz-tally').textContent);
  ok('  the tab between two things on a line is where its columns divide',
     cells(grid().querySelectorAll('thead tr')[0]).join(' / ') === 'Protocol / Detail',
     cells(grid().querySelectorAll('thead tr')[0]).join(' / '));
  ok('  the name over the table is the title, and the rest of it is not',
     (tgot.match(/^# /gm) || []).length === 1
     && /^# Cave Diving Protocols$/m.test(tgot),
     (tgot.match(/^# .*/gm) || []).join(' / '));
  ok('  a label stands against every row it labels, drawn once down the side',
     grid().querySelector('tbody td.qt-lab').rowSpan === 2,
     'rowspan ' + grid().querySelector('tbody td.qt-lab').rowSpan);
  ok('  a box at the end of a line stays at the end of that line',
     /^\|  \| Progression not permitted unless there is ___\{\}$/m.test(tgot),
     (tgot.match(/^\|  \| Progression.*/m) || [])[0]);
  ok('  and one under a label it cannot belong to goes to the words instead',
     /^\| 2nd \| ___\{\} must be followed\.$/m.test(tgot),
     (tgot.match(/^\| 2nd.*/m) || [])[0]);
  ok('  which leaves the questions numbered down the table, in reading order',
     [...grid().querySelectorAll('tbody .gap-n')]
       .map(n => n.textContent.trim()).join(',') === '17,18,19,20',
     [...grid().querySelectorAll('tbody .gap-n')]
       .map(n => n.textContent.trim()).join(','));

  /* The summary under it, where the doubling showed up as a sentence with
     two boxes wherever the paper had one. */
  const summ = [...tbl.doc.querySelectorAll('#quiz-preview .task')][1];
  ok('a line that runs on into a numbered box is not a title over it',
     !summ.querySelector('.qhead')
     && /^After she ___\{\} from her diving companion/m.test(tgot),
     (tgot.match(/^After she.*/m) || [])[0].slice(0, 44));
  ok('  leaving the summary asking once for each box the paper drew',
     [...summ.querySelectorAll('.gap-n')].map(n => n.textContent.trim())
       .join(',') === '21,22',
     [...summ.querySelectorAll('.gap-n')].map(n => n.textContent.trim()).join(','));

  /* And the same table, already saved by the build that could not read it.

     Nearly all of it is still legible in what that build wrote. Two blanks
     with no words between them were one blank. A blank alone on a line was
     the end of the line above it — unless that line names a row, which takes
     no answer, and then it was the beginning of the line below, where a copy
     of it is already standing. A heading is the thing over a block, so the
     rest of the block is the block.

     One thing is not legible and is not guessed at: the tab that divided the
     column names. It was collapsed before anything was saved, so the row of
     names stays the single line it was reduced to, and that much wants the
     original pasting again. */
  const WASTABLE = [
    '! Complete the table. Choose NO MORE THAN THREE WORDS from the passage '
      + 'for each answer.',
    '? notes',
    '# Cave Diving Protocols',
    '# Protocol Detail',
    '# 1st',
    '# have sufficient training and experience',
    '# Progression not permitted unless there is',
    '___{}',
    '- ___{} 2nd',
    '___{}',
    '- ___{} must be followed.',
    '- must have sufficient',
    '___{}',
    '- ___{} 3rd',
    '- must use a',
    '___{}',
    '',
    '! Complete the summary. Choose NO MORE THAN THREE WORDS from the '
      + 'passage for each answer.',
    '? summary',
    '# After she',
    '___{} ___{} from her diving companion, Agnes Milowka died, yet there '
      + 'are ___{} ___{} which prove it is acceptably safe.',
  ].join('\n');

  const mended = await pasted(tbl, WASTABLE);

  ok('a table saved as notes is read back as a table',
     /^\? table$/m.test(mended)
     && !!tbl.doc.querySelector('#quiz-preview table.qtable'),
     (mended.match(/^\? \w+.*/m) || [])[0]);
  ok('  with its labels down the side and what they label beside them',
     /^\| 1st \| have sufficient training and experience$/m.test(mended)
     && /^\|  \| Progression not permitted unless there is ___\{\}$/m.test(mended),
     (mended.match(/^\|  \| Progression.*/m) || [])[0]);
  ok('  the box a label cannot take going to the words under it instead',
     /^\| 2nd \| ___\{\} must be followed\.$/m.test(mended),
     (mended.match(/^\| 2nd.*/m) || [])[0]);
  ok('  and the stack of headings read back as the block it was',
     (mended.match(/^# /gm) || []).length === 1,
     (mended.match(/^# .*/gm) || []).join(' / '));
  ok('  which asks once for each box the paper drew, not twice',
     /^6 questions/.test(tbl.doc.getElementById('quiz-tally').textContent),
     tbl.doc.getElementById('quiz-tally').textContent);
  ok('  and the summary under it likewise, with no title over half of it',
     /^After she ___\{\} from her diving companion/m.test(mended)
     && (mended.match(/___\{\}/g) || []).length === 6,
     (mended.match(/^After she.*/m) || [])[0].slice(0, 40));

  /* A heading standing before the next task's instruction belongs to that
     task, and is not part of the block above it. */
  const twoBlocks = await pasted(tbl, [
    '! Complete the notes below.',
    '? notes',
    '# The Uffington White Horse',
    '- close to an ancient trackway called the ___{}',
    '',
    '# Questions 8-9',
    '! Do the following statements agree with the information given?',
    '? tfng',
    'A statement to judge. = ',
  ].join('\n'));
  ok('a heading over the next instruction is left to the task it heads',
     /^# Questions 8-9$/m.test(twoBlocks)
     && /^# The Uffington White Horse$/m.test(twoBlocks),
     (twoBlocks.match(/^# .*/gm) || []).join(' / '));

  /* --- sentences, and two letters to one question --------------------------

     Marks arrive three ways: the button, the form opening on a saved set,
     and a paste. The first two read what they are given; the third did not,
     so a set pasted in from somewhere else was drawn in the preview exactly
     as the build that wrote it had left it.

     What it had left: a sentence to complete is numbered before it and has
     its box after it, and the box the paste broke onto its own line was put
     in front of the line below instead of on the end of the line above. So
     every sentence carried the box of the one before it, and the last box
     of all had nothing to be put in front of and was dropped.

     And "Choose TWO letters, A-E" over a question is two answers to that
     question. It was getting one. */
  const SPORT = [
    '! Which paragraph includes each of the following? Write the correct '
      + 'letter, A-F, in boxes 14-15 on your answer sheet.',
    '? match 14',
    'A B C D E F = ',
    'mention of two chemical substances that affect performance = ',
    'examples of methods used to reduce the impact of stress = ',
    '',
    '! Complete the sentences below. Choose ONE WORD ONLY for each answer.',
    '? notes',
    '- Stress places many demands on an athlete, including the potential '
      + 'risk of',
    '- ___{} Cortisol can lead tennis players to hit fewer successful',
    '- ___{} Psychologists can reframe responses as a positive emotion '
      + 'such as',
    '- ___{} is one example of a technique that can lessen stress responses.',
    '',
    '! Choose TWO letters, A-E.',
    '? choice',
    'Which TWO facts about the withdrawal are mentioned in the text? = ',
    '- A. the point in the tournament at which she withdrew',
    '- B. the physical signs of her stress during the tournament',
    '- C. steps she had taken to control her stress levels',
  ].join('\n');

  const sport = mk(null, unlockedStore());
  await wait(900);
  click(sport.window, tabQ(sport));
  await wait(50);
  click(sport.window, sport.doc.getElementById('add-word'));
  await wait(40);
  const sbox = sport.doc.getElementById('quiz-body');
  sbox.value = SPORT;
  sbox.dispatchEvent(new sport.window.Event('paste', { bubbles: true }));
  await wait(220);
  const sgot2 = sbox.value;
  const sTasks = () => [...sport.doc.querySelectorAll('#quiz-preview .task')];

  ok('marks pasted in are read the way the button and the form read them',
     /put right/.test(sport.doc.getElementById('quiz-msg').textContent),
     sport.doc.getElementById('quiz-msg').textContent.slice(0, 40));
  ok('  so a row of letters pasted in is the box they are chosen from',
     (sgot2.match(/^\* [A-F]$/gm) || []).length === 6
     && !/^A B C/m.test(sgot2),
     (sgot2.match(/^\* [A-F]$/gm) || []).length + ' letters');

  ok('a sentence keeps the box that was printed after it, not before it',
     /risk of ___\{\}$/m.test(sgot2)
     && /fewer successful ___\{\}$/m.test(sgot2),
     (sgot2.match(/^- Stress.*/m) || [])[0].slice(-24));
  ok('  and the one that began in the middle of a sentence keeps its own',
     /^- ___\{\} is one example of a technique/m.test(sgot2),
     (sgot2.match(/^- ___\{\} is one.*/m) || [])[0] || 'lost');
  ok('  which is four boxes for four sentences, none of them dropped',
     (sgot2.match(/___\{\}/g) || []).length === 4,
     (sgot2.match(/___\{\}/g) || []).length + ' boxes');
  ok('"Complete the sentences" is sentences, which are questions',
     /^\? sentence$/m.test(sgot2),
     (sgot2.match(/^\? \w+$/gm) || []).join(' / '));
  ok('  so each carries its number in the margin, as a paper prints it',
     [...sTasks()[1].querySelectorAll('.qrow .qnum')]
       .map(n => n.textContent.replace('.', '')).join(',') === '16,17,18,19',
     [...sTasks()[1].querySelectorAll('.qrow .qnum')]
       .map(n => n.textContent.replace('.', '')).join(','));
  ok('  and says it once, not again inside the box beside it',
     !sTasks()[1].querySelector('.qrow .gap-n'),
     (sTasks()[1].querySelector('.qrow .gap-n') || {}).textContent || 'once');

  ok('"Choose TWO letters" over a question is two answers to it',
     /^Questions 20 – 21$/.test(
       (sTasks()[2].querySelector('.task-head') || {}).textContent || ''),
     (sTasks()[2].querySelector('.task-head') || {}).textContent);
  ok('  with the question standing over the list, and the list ticked',
     /Which TWO facts/.test(
       (sTasks()[2].querySelector('.many-stem') || {}).textContent || '')
     && sTasks()[2].querySelectorAll('.opts.stack .opt .tick').length === 3,
     sTasks()[2].querySelectorAll('.opts.stack .opt').length + ' to tick');
  ok('  and how many are still owing said under the instruction',
     /0 of 2 chosen/.test(
       (sTasks()[2].querySelector('.many-count') || {}).textContent || ''),
     (sTasks()[2].querySelector('.many-count') || {}).textContent);

  /* A note that is a note keeps its bullet and its number at the gap: a
     block with gaps in it is read as a block, which is what notes are. */
  const kept = mk(QUIZ, unlockedStore());
  await wait(900);
  click(kept.window, tabQ(kept));
  await wait(50);
  click(kept.window, kept.doc.querySelector('.hit'));
  await wait(120);
  ok('note completion is still a block of notes, numbered at its gaps',
     !!kept.doc.querySelector('#quiz-pane .qline.bullet')
     && !!kept.doc.querySelector('#quiz-pane .qline .gap-n'),
     'bulleted, and numbered where the gaps are');

  /* --- the page, not just the words off it ---------------------------------

     Every reading in the importer is an attempt to work out, from plain
     text, something the page knew and the plain text threw away: which lines
     were one row, which were headings, where a box stood and what number it
     had. Copying a web page flattens all of that into characters, and the
     flattening loses a different thing on every paper — which is why each
     new kind of task arrived with a new way of coming out wrong.

     It need not be worked out. A copy from a browser carries the page as
     well as the words: the clipboard holds text/html beside text/plain, and
     the html still has the rows, the cells, the headings and the boxes.

     The notes below are the case the words alone cannot settle. "* occurs in
     (12) ... England" is one row of a table; so is "* its caterpillars are
     confined to a narrow range of (10) ...", and the line after that one is
     a heading. Flattened, those two are the same shape — a line ending in a
     box, then a line starting with a capital — and no rule about the words
     tells them apart. The row does. */
  const PAGE = [
    '<p>Complete the notes below. Write ONE WORD ONLY for each answer.</p>',
    '<table><tbody>',
    '<tr><td>The Small Blue butterfly</td></tr>',
    '<tr><td>* forms sizeable<span>(7)</span> <span>...</span></td></tr>',
    '<tr><td>* breeds more than once annually</td></tr>',
    '<tr><td>The High Brown Fritillary butterfly</td></tr>',
    '<tr><td>* is regarded as more<span>(8)</span> <span>...</span>',
    'than other species</td></tr>',
    '<tr><td>* its caterpillars keep to a narrow range of<span>(9)</span>',
    ' <span>...</span></td></tr>',
    '<tr><td>The White Admiral butterfly</td></tr>',
    '<tr><td>* occurs in<span>(10)</span> <span>...</span>',
    'England</td></tr>',
    '</tbody></table>',
  ].join('\n');

  /* What a textarea is given, which is all the old reading ever saw. */
  const FLAT = [
    'Complete the notes below. Write ONE WORD ONLY for each answer.',
    'The Small Blue butterfly',
    '* forms sizeable', '(7)', '...',
    '* breeds more than once annually',
    'The High Brown Fritillary butterfly',
    '* is regarded as more', '(8)', '...', 'than other species',
    '* its caterpillars keep to a narrow range of', '(9)', '...',
    'The White Admiral butterfly',
    '* occurs in', '(10)', '...', 'England',
  ].join('\n');

  function pastePage(g, text, html) {
    const box = g.doc.getElementById('quiz-body');
    box.value = text;
    const ev = new g.window.Event('paste', { bubbles: true });
    ev.clipboardData = {
      types: html ? ['text/html', 'text/plain'] : ['text/plain'],
      items: [], files: [],
      getData: t => (t === 'text/html' ? (html || '') : text),
    };
    box.dispatchEvent(ev);
    return box;
  }

  const page = mk(null, unlockedStore());
  await wait(900);
  click(page.window, tabQ(page));
  await wait(50);
  click(page.window, page.doc.getElementById('add-word'));
  await wait(40);
  pastePage(page, FLAT, PAGE);
  await wait(400);
  const pageGot = page.doc.getElementById('quiz-body').value;

  ok('a paste off a browser is read as the page, not as the words alone',
     /^\? notes 7$/m.test(pageGot),
     (pageGot.match(/^\? \w+.*/m) || [])[0]);
  ok('  so a row that ran onto a second line is still one row',
     /^- \* is regarded as more ___\{\} than other species$/m.test(pageGot),
     (pageGot.match(/^- \* is regarded.*/m) || [])[0]);
  ok('  and a word the row ended on stays in the row it ended',
     /^- \* occurs in ___\{\} England$/m.test(pageGot),
     (pageGot.match(/^- \* occurs in.*/m) || [])[0]);
  ok('  while a heading in a row of its own is a heading',
     (pageGot.match(/^# /gm) || []).length === 3
     && /^# The White Admiral butterfly$/m.test(pageGot),
     (pageGot.match(/^# .*/gm) || []).join(' / '));
  ok('  with the number and the box it was drawn beside counted once',
     (pageGot.match(/___\{\}/g) || []).length === 4
     && /^4 questions · 7–10/.test(
       page.doc.getElementById('quiz-tally').textContent),
     page.doc.getElementById('quiz-tally').textContent);

  /* And the words alone still read as well as words alone can: the rows that
     ran on cannot be put back, because nothing in the text says they ran on,
     but nothing else is lost. */
  const flat = mk(null, unlockedStore());
  await wait(900);
  click(flat.window, tabQ(flat));
  await wait(50);
  click(flat.window, flat.doc.getElementById('add-word'));
  await wait(40);
  pastePage(flat, FLAT, '');
  await wait(400);
  const fgot = flat.doc.getElementById('quiz-body').value;

  ok('a paste with no page behind it is still read for everything else',
     /^\? notes 7$/m.test(fgot)
     && (fgot.match(/___\{\}/g) || []).length === 4,
     (fgot.match(/___\{\}/g) || []).length + ' boxes');
  ok('  the headings among the bulleted notes among them',
     /^# The High Brown Fritillary butterfly$/m.test(fgot),
     (fgot.match(/^# .*/gm) || []).join(' / '));
  ok('  and the box still counted once, not once for its number and once '
     + 'for the space beside it',
     !/___\{\}\s+___\{\}/.test(fgot), 'once each');

  /* One mark to a line. A paper prints its notes against its own mark and
     the paste brings the mark along, so the line arrived carrying a "*" —
     and was then drawn as a list item, which puts a mark in the margin, with
     a dot written in front of that. Three marks saying the same thing, two
     of them ours and neither of them on the paper. */
  const MARKED = [
    '! Complete the notes below. Write ONE WORD ONLY for each answer.',
    '? notes 7',
    '# The Small Blue butterfly',
    '- * forms sizeable ___{}',
    '- * breeds more than once annually',
    '',
    '! Complete the notes below. Write ONE WORD ONLY for each answer.',
    '? notes',
    '# The Uffington White Horse',
    '- close to an ancient trackway called the ___{}',
  ].join('\n');

  const bul = mk(MARKED, unlockedStore());
  await wait(900);
  click(bul.window, tabQ(bul));
  await wait(50);
  click(bul.window, bul.doc.querySelector('.hit'));
  await wait(120);
  const lines = () => [...bul.doc.querySelectorAll('#quiz-pane .qline')];

  const ownLines = lines().filter(n => /own/.test(n.className));
  const bulLines = lines().filter(n => /bullet/.test(n.className));
  ok('a line that came with the page’s own mark is not given another',
     ownLines.length === 2 && bulLines.length === 1,
     lines().map(n => n.className).join(' / '));
  ok('  and one that came without keeps the one this page draws',
     bulLines.length === 1 && /ancient trackway/.test(bulLines[0].textContent),
     (bulLines[0] || {}).textContent || 'none');
  ok('  with nothing drawn out in the margin by the list item itself',
     /\.qline \{ list-style: none/.test(read('app.css')),
     'list-style off');

  /* --- labelling a diagram ------------------------------------------------

     The one task where the answer comes before the words: a box, then what
     the box is labelling. A page draws that box and writes something faint
     inside to show it is a box — three dots — and copying the page copies
     the dots, because the dots are the only part of a box that is text.

     Read as words they became part of the label; and the label itself, being
     short and carrying no full stop, was then read as a title over a set of
     notes, which ate every line and left nothing anybody could answer. */
  const LABELS = [
    'Label the diagrams below using ONE WORD ONLY for each answer.',
    '',
    '1.',
    '...',
    'Markers set out over a hillside to keep the tunnel on its route',
    '2.',
    '...',
    'Waterway that receives the flow from the outlet',
  ].join('\n');

  const lab = mk(null, unlockedStore());
  await wait(900);
  click(lab.window, tabQ(lab));
  await wait(50);
  click(lab.window, lab.doc.getElementById('add-word'));
  await wait(40);
  lab.doc.getElementById('quiz-body').value = LABELS;
  click(lab.window, lab.doc.getElementById('quiz-tidy'));
  await wait(80);
  const lgot = lab.doc.getElementById('quiz-body').value;

  ok('"Label the diagrams below" is an instruction, not question one',
     /^! Label the diagrams below/m.test(lgot) && /^\? notes$/m.test(lgot),
     lgot.split('\n').slice(0, 2).join(' / '));
  ok('  the box a page drew is read as the box it was, not as three dots',
     !/\.\.\./.test(lgot)
     && /^- ___\{\} Markers set out over a hillside/m.test(lgot),
     (lgot.match(/^- .*/m) || [])[0]);
  ok('  standing in front of what it labels, which is where the page had it',
     (lgot.match(/^- ___\{\} /gm) || []).length === 2,
     (lgot.match(/^- ___\{\} .*/gm) || []).length + ' labelled');
  ok('  and a short label is not read as a title over the rest of them',
     !/^# /m.test(lgot), lgot.replace(/\n/g, ' | ').slice(0, 60));

  ok('each label is a question, numbered from where the page numbered it',
     lab.doc.querySelectorAll('#quiz-preview .gap').length === 2
     && [...lab.doc.querySelectorAll('#quiz-preview .gap-n')]
          .map(n => n.textContent).join(',') === '1,2',
     [...lab.doc.querySelectorAll('#quiz-preview .gap-n')]
       .map(n => n.textContent).join(','));
  ok('  with the box in front of the words, as the paper has it',
     /^1\s+Markers set out/.test(
       lab.doc.querySelector('#quiz-preview .qline').textContent.trim()),
     lab.doc.querySelector('#quiz-preview .qline').textContent.trim().slice(0, 40));

  /* A title over a set of notes is still a title where no box precedes it. */
  lab.doc.getElementById('quiz-body').value =
    'Complete the notes below.\nThe Uffington White Horse\n'
    + 'close to a trackway called the ...\nRidgeway';
  click(lab.window, lab.doc.getElementById('quiz-tidy'));
  await wait(60);
  ok('a short line with no box in front of it is still a title',
     /^# The Uffington White Horse$/m.test(lab.doc.getElementById('quiz-body').value),
     lab.doc.getElementById('quiz-body').value.replace(/\n/g, ' | ').slice(0, 70));

  /* --- asked before anything is typed, not found out by a failed save -----

     The script in a sheet is a copy taken by hand and deployed by hand, so it
     is older than the page whenever the page has learnt something new. The
     page cannot tell from here; it can only ask for the new thing and be
     refused, and that refusal used to arrive after fourteen questions had
     been typed. */
  function pings(reply) {
    const g = mk(null, unlockedStore(CFG));
    g.window.fetch = (url, init) => {
      const body = JSON.parse((init && init.body) || '{}');
      return Promise.resolve({
        ok: true, status: 200,
        json: () => Promise.resolve(body.action === 'ping' ? reply : { ok: true }),
      });
    };
    return g;
  }

  const stale = pings({ ok: true, pong: true, script: 'x', ai: '' });
  await wait(900);
  click(stale.window, tabQ(stale));
  await wait(50);
  click(stale.window, stale.doc.getElementById('add-word'));
  await wait(120);
  ok('a script that did not say it can file questions is said so, as the form opens',
     /may be older than the page/.test(stale.doc.getElementById('quiz-msg').textContent),
     stale.doc.getElementById('quiz-msg').textContent.slice(0, 60));
  /* A missing field is weak evidence — a script one line older than the field
     can still file questions perfectly well — and weak evidence does not get
     to stop the save. It need not: a save that fails says why and keeps the
     work here regardless. */
  ok('  but the tick stays on, because saying so might be wrong',
     stale.doc.getElementById('quiz-to-sheet').checked === true, 'still ticked');

  const fresh = pings({ ok: true, pong: true, script: 'x', can: ['questions'], ai: '' });
  await wait(900);
  click(fresh.window, tabQ(fresh));
  await wait(50);
  click(fresh.window, fresh.doc.getElementById('add-word'));
  await wait(120);
  ok('a script that can file them says nothing and leaves the tick alone',
     fresh.doc.getElementById('quiz-msg').textContent === ''
     && fresh.doc.getElementById('quiz-to-sheet').checked === true,
     fresh.doc.getElementById('quiz-msg').textContent || 'silent');

  ok('and the script answers the ping with what it knows how to be asked',
     /can: \['questions', 'figures'(, '\w+')*\]/.test(read('sheet-sync.gs')),
     'the ping carries it');

  /* --- the band between a phone and a laptop ------------------------------

     A window dragged narrower used to put the questions under the passage,
     and under eight hundred words of passage is not somewhere a reader
     answering question 27 about the opening paragraph can reach. From the
     chair it read as the questions having gone.

     jsdom does no layout, so what is checked is the grid the stylesheet asks
     for and the attribute the page hangs it on — which is the whole of the
     mechanism either way. */
  const band = mk(QUIZ, unlockedStore(), { width: 880 });
  await wait(900);
  click(band.window, tabQ(band));
  await wait(50);
  click(band.window, band.doc.querySelector('.hit'));
  await wait(80);
  ok('the split says which pane is standing in it, not only how many',
     band.doc.querySelector('.readsplit').dataset.pane === 'quiz',
     band.doc.querySelector('.readsplit').dataset.pane);

  const css = read('app.css');
  /* There is more than one block at each width — the forms have one of their
     own — so it is the one that lays the split out that is wanted. */
  const block = what => {
    const open = '@media (max-width: ' + what + 'px) {';
    for (let at = css.indexOf(open); at > -1; at = css.indexOf(open, at + 1)) {
      const body = css.slice(at, css.indexOf('\n}\n', at));
      if (body.indexOf('.readsplit') > -1) return body;
    }
    return '';
  };
  ok('between a phone and a laptop the translation stacks and the questions do not',
     /:not\(\[data-pane~="quiz"\]\) \{ grid-template-columns: minmax\(0, 1fr\)/
       .test(block(900))
     && !/^\s*\.readsplit \{ grid-template-columns: minmax\(0, 1fr\)/m.test(block(900)),
     'the questions keep their column');
  ok('  and on a phone they stack too, there being no column to give them',
     /\[data-pane="quiz"\] \{ grid-template-columns: minmax\(0, 1fr\)/.test(block(760)),
     'stacked on a phone');
  /* Answering is not reading one thing after another: it is looking at
     question 31, then at the paragraph it is about, and back. Scrolled
     together, getting down to question 36 took the opening paragraph off the
     screen — and half the questions are about the opening paragraph. */
  const quizRule = (() => {
    // the rule itself, not one of the ones nested in a media query
    const at = css.indexOf('\n.quizpane {');
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
  })();
  ok('the questions stand where they are and scroll inside themselves',
     /position: sticky/.test(quizRule) && /max-height:/.test(quizRule),
     quizRule.replace(/\s+/g, ' ').slice(0, 70));
  ok('  so the passage is not dragged along by them',
     /\.quizpane > \.quiz \{[^}]*overflow-y: auto/.test(css),
     'its own scroller');
  ok('  and does not take over when they reach their end',
     /\.quizpane > \.quiz \{[^}]*overscroll-behavior: contain/.test(css),
     'the wheel stays where it was put');
  ok('  except stacked on a phone, where the column is the page',
     /\[data-pane~="quiz"\] \.quizpane \{[^}]*position: static/.test(block(760)),
     'the page scrolls instead');

  ok('  with the column never taking more than half the window it stands in',
     /\[data-pane="quiz"\][\s\S]{0,120}min\(var\(--q-w[^)]*\), 46vw\)/.test(css),
     'clamped');

  /* --- a word looked up while answering ------------------------------------
     The questions open beside a passage, a word in it looked up and opened
     in the dictionary, and ← Back: the questions are still beside it, as the
     Vietnamese is. A word is not another passage. */
  const kept2 = mk(QUIZ);
  await wait(900);
  click(kept2.window, kept2.doc.getElementById('tab-passages'));
  await wait(40);
  click(kept2.window, kept2.doc.querySelectorAll('.hit')[0]);
  await wait(40);
  click(kept2.window, kept2.doc.getElementById('passage-quiz'));
  await wait(40);
  const hadPane = !!kept2.doc.getElementById('quiz-pane');
  const lq = kept2.doc.getElementById('lk-q');
  lq.value = 'zenith';
  lq.dispatchEvent(new kept2.window.Event('input'));
  await wait(20);
  click(kept2.window, kept2.doc.querySelector('.pd-hit'));
  click(kept2.window, kept2.doc.querySelector('.pd-entry .btn'));
  await wait(40);
  const inDict = kept2.doc.querySelector('.headword') && kept2.doc.querySelector('.headword').textContent;
  click(kept2.window, kept2.doc.getElementById('back-to-reading'));
  await wait(40);
  ok('the questions open beside a passage are still there after a word is opened in the dictionary and ← Back taken',
     hadPane && inDict === 'zenith' && !!kept2.doc.getElementById('quiz-pane'),
     'before ' + hadPane + ' · dictionary ' + inDict + ' · after ' + !!kept2.doc.getElementById('quiz-pane'));
  click(kept2.window, kept2.doc.querySelectorAll('.hit')[1]);
  await wait(40);
  ok('  but another passage opens without them',
     !kept2.doc.getElementById('quiz-pane'), 'pane ' + !!kept2.doc.getElementById('quiz-pane'));

  /* --- every answer cleared, after asking ---------------------------------- */
  const wipe = mk(QUIZ);
  await wait(900);
  click(wipe.window, tabQ(wipe));
  await wait(40);
  click(wipe.window, wipe.doc.querySelector('.hit'));
  await wait(60);
  click(wipe.window, wipe.doc.querySelectorAll('#quiz-pane .qrow .opt')[1]);
  await wait(20);
  click(wipe.window, wipe.doc.querySelectorAll('#quiz-pane .qrow')[1].querySelectorAll('.opt')[0]);
  await wait(20);
  const answered = () => wipe.doc.querySelectorAll('#quiz-pane .opt[aria-pressed="true"]').length;
  const before2 = answered();
  let asked2 = '';
  wipe.window.confirm = q => { asked2 = q; return false; };
  click(wipe.window, wipe.doc.getElementById('quiz-clear'));
  await wait(20);
  ok('⌫ over the questions asks before it clears anything',
     /Clear all 2 answers/.test(asked2) && answered() === 2, asked2);
  wipe.window.confirm = () => true;
  click(wipe.window, wipe.doc.getElementById('quiz-clear'));
  await wait(40);
  ok('  and, told yes, clears every answer', before2 === 2 && answered() === 0
     && !JSON.parse(wipe.store['engrowdict:ans:v1'] || '{}')['t:' + base.readings[0].title.toLowerCase().replace(/\s+/g, ' ').trim()],
     before2 + ' → ' + answered());

  done(wipe.errs.concat(kept2.errs, a.errs, b.errs, c.errs, wide.errs, tight.errs, none.errs,
                     w.errs, back.errs, late.errs, t.errs, d2.errs,
                     old88.errs, down.errs, dark.errs, stale.errs, fresh.errs,
                     band.errs, other.errs, fig.errs, named.errs, heads.errs,
                     lab.errs, listed.errs, unglued.errs, apart.errs, look.errs,
                     para.errs, rowset.errs, sums.errs, boxed.errs, trio.errs, revisit.errs, held.errs, owing.errs, two.errs, older.errs, fine.errs, tbl.errs, sport.errs, kept.errs, page.errs, flat.errs, bul.errs));
})();
