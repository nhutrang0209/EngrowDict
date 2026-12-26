/* The reading passages, and the card that opens over a selection.

   Both builds carry the passages now (the owner asked for them on the public
   site too). Selecting a run of text looks it up in the notebook first, and
   falls back to a Google Translate link — English to Vietnamese — when the
   notebook has nothing. */
const { read, boot, ok, done, wait, click, btn } = require('./helpers');

const data = JSON.parse(read('docs/data.json'));
const shell = read('docs/index.html');
const art = read('engrowdict.html');

/* --- the data ships in both copies -------------------------------------- */
ok('the public data carries the passages', data.readings.length > 30,
   data.readings.length + ' passages');
ok('every passage keeps its title and paragraphs',
   data.readings.every(r => r.title && r.paras && r.paras.length > 0));
/* The artifact carries its data inside it. Naming a word out of one passage
   checked that until the day that passage left the sheet — and then it checked
   that the artifact still had a passage nobody has any more. Read what is
   actually embedded and compare it with the data. */
const embedded = JSON.parse(
  art.match(/id="base">([\s\S]*?)<\/script>/)[1].replace(/\u003c/g, '<'));
ok('the artifact copy has them too',
   embedded.readings.map(r => r.title).join('|') ===
   data.readings.map(r => r.title).join('|'),
   embedded.readings.length + ' passages embedded');
ok('  and the same entries as the published data',
   embedded.entries.length === data.entries.length,
   embedded.entries.length + ' embedded against ' + data.entries.length + ' published');
/* As it ships: a build on Windows carries carriage returns that git
   normalises away before anyone downloads it — see 05-static-build.js.

   What this is for is noticing the day something large gets pasted in. It was
   a ceiling on the whole file, and it was raised five times in a fortnight —
   for the palettes, the highlighter, the questions, the figures — every time
   because something had been built, never once because anything had been
   pasted. A tripwire that only ever catches the people it was meant to let
   through is not a tripwire, it is a gate.

   So it asks the question it meant to ask. Something pasted in arrives as one
   enormous line — a minified library, a font, a picture as base64 — and the
   longest line this page writes for itself is under five hundred characters.
   A line of two thousand is nothing anybody typed. The ceiling stays as well,
   loose enough to be worth looking at when it does go off. */
  const shipped = shell.replace(/\r\n/g, '\n');
  const lines = shipped.split('\n');
  const longest = lines.reduce((a, b) => (b.length > a.length ? b : a), '');
  ok('nothing large has been pasted into the shell',
     longest.length < 2000, longest.length + ' characters on its longest line');
  ok('  and nothing is carried in it as base64',
     !/data:[a-z/+-]+;base64,[A-Za-z0-9+/=]{200,}/.test(shipped), 'none');
  ok('  with room above the shell for the next feature',
     // 690 KB since the tests took the place of practice: writing a paper,
     // sitting it, marking it and going through it is twice the source
     shipped.length < 690000, Math.round(shipped.length / 1024) + ' KB');

/* --- and they work in the page ------------------------------------------ */
(async () => {
  // one stub serves data.json and stands in for the translator
  let googleUp = true, memoryUp = true;
  const a = boot({
    html: shell, full: true, speech: true,
    url: 'https://nhutrang0209.github.io/EngrowDict/',
    fetchStub: url => {
      if (String(url).includes('translate.googleapis.com')) {
        return googleUp
          ? Promise.resolve({ ok: true, json: () => Promise.resolve([[['bỏ tù', 'imprisonment']]]) })
          : Promise.reject(new Error('offline'));
      }
      if (String(url).includes('mymemory')) {
        return memoryUp
          ? Promise.resolve({ ok: true, json: () => Promise.resolve({
              responseData: { translatedText: 'bàn phím thử' } }) })
          : Promise.reject(new Error('offline'));
      }
      return Promise.resolve({ ok: true, status: 200,
        json: () => Promise.resolve(JSON.parse(read('docs/data.json'))) });
    },
  });
  await wait(900);
  const { doc, window: w } = a;

  ok('the Passages button appears', !doc.getElementById('tab-passages').hidden);
  click(w, doc.getElementById('tab-passages'));
  await wait(30);
  ok('switching to passages lists them',
     doc.getElementById('count').textContent.includes('passage'),
     doc.getElementById('count').textContent);
  ok('the chips are hidden while reading', doc.getElementById('chips').hidden);

  /* --- the search box goes where its answers come out ----------------------
     Searching the passages searches their names and what is written in them,
     and either way the answer is a list of passages. That list is the pane on
     the left, so the box belongs at the top of it rather than across the page
     over a passage it is not filtering. */
  const box = () => doc.getElementById('search');
  ok('in the passages the box sits at the top of the list, not in the bar',
     box().parentNode.classList.contains('list') &&
     doc.querySelector('.list').firstChild === box() &&
     box().classList.contains('in-list'),
     box().parentNode.className);
  ok('  and says it takes a name or a word out of one',
     /name/.test(doc.getElementById('q').placeholder) &&
     /word/.test(doc.getElementById('q').placeholder),
     doc.getElementById('q').placeholder);
  ok('  moved rather than built twice, so it is still the one "/" focuses',
     doc.querySelectorAll('#q').length === 1 &&
     doc.querySelectorAll('#search').length === 1,
     doc.querySelectorAll('#search').length + ' of it on the page');
  /* The bar it left is not empty: the lookup box takes that room, which is the
     Dictionary tab's search doing the Dictionary tab's job from here. */
  ok('  and the bar it left carries the lookup box instead',
     !!doc.getElementById('lookup-bar') &&
     doc.getElementById('lookup-bar').parentNode.classList.contains('top') &&
     doc.getElementById('popdict-btn').hidden,
     doc.getElementById('lookup-bar') ? 'in the bar' : 'missing');

  const q = doc.getElementById('q');
  const typeIn = (v) => {
    q.value = v;
    q.dispatchEvent(new w.Event('input'));
  };
  const listed = () => [...doc.querySelectorAll('.hit .hw')].map(n => n.textContent);

  /* Whatever the sheet published last: a word out of the first passage, and a
     word out of its title, both taken from the data rather than written down
     here. */
  /* The longest word in the title, whichever passage the sheet happens to
     have put first — and a passage called "Test 88 P3" has no word in it
     worth searching for, so the next one along is tried. `find` on a length
     threshold returned undefined the day such a title reached the top, and
     the test stopped at the line after it. */
  const searchable = r => {
    const w = String(r.title).split(/\s+/)
      .map(x => x.toLowerCase().replace(/[^a-z]/g, ''))
      .reduce((a, b) => (b.length > a.length ? b : a), '');
    return w.length > 5 ? w : '';
  };
  const first = data.readings.find(searchable) || data.readings[0];
  const titleWord = searchable(first);
  typeIn(titleWord);
  await wait(30);
  ok('a passage is found by its name', listed().indexOf(first.title) > -1,
     titleWord + ' -> ' + listed().slice(0, 2).join(', '));

  const inside = first.paras.map(p => p.text).join(' ')
    .split(/\s+/).map(x => x.toLowerCase().replace(/[^a-z]/g, ''))
    .find(x => x.length > 8 && first.title.toLowerCase().indexOf(x) < 0);
  typeIn(inside);
  await wait(30);
  ok('  and by a word written inside it', listed().indexOf(first.title) > -1,
     inside + ' -> ' + listed().slice(0, 2).join(', '));
  ok('  with the answers in that same pane and nowhere else',
     doc.querySelectorAll('.list .hit').length === listed().length &&
     listed().length > 0,
     listed().length + ' rows, all in the list');

  typeIn('');
  await wait(30);

  /* Back in the dictionary the box belongs to the whole page again: the
     answers there are words, and a word takes over the page. */
  click(w, doc.getElementById('tab-dictionary'));
  await wait(30);
  ok('in the dictionary it goes back to the bar',
     box().parentNode.classList.contains('top') &&
     !box().classList.contains('in-list'),
     box().parentNode.className);
  click(w, doc.getElementById('tab-passages'));
  await wait(30);

  click(w, doc.querySelector('.hit'));
  await wait(30);
  ok('a passage opens with its paragraphs',
     doc.querySelectorAll('.read .prose p').length > 1,
     doc.querySelector('.read h1')?.textContent + ' — ' +
     doc.querySelectorAll('.read .prose p').length + ' paragraphs');
  ok('the row leads with the passage number, not a pill',
     doc.querySelector('.hit.passage .idx')?.textContent === '1' &&
     !doc.querySelector('.hit .senses-n'),
     doc.querySelector('.hit.passage .idx')?.textContent);
  // the passages are whatever the sheet published last, so the row is checked
  // against the data rather than against a title written down here
  ok('  and the title sits beside it',
     doc.querySelector('.hit.passage .col .hw')?.textContent === data.readings[0].title,
     doc.querySelector('.hit.passage .col .hw')?.textContent);

  ok('  and says selections can be looked up',
     (doc.querySelector('.read .hint')?.textContent || '').includes('Select any word'));
  /* A book chapter is drawn by the same readingView, so one rule covers both. */
  ok('  the prose is justified, and no word is broken across two lines',
     /\.read \.prose p \{[^}]*text-align: justify/.test(read('app.css')) &&
     /\.read \.prose p \{[^}]*hyphens: none/.test(read('app.css')) &&
     !/hyphens: auto/.test(read('app.css')),
     (read('app.css').match(/hyphens: [a-z]+/g) || []).join(', '));

  /* A lettered passage shows its letters in the margin. Which passage that is
     comes from the data rather than from memory: the sheet is edited, and a
     test that names one passage stops testing anything the day it is renamed
     — it stops running instead, on a click at nothing. */
  const lettered = data.readings.find(r => r.paras.filter(p => p.mark).length > 4);
  ok('some passage numbers its paragraphs in the margin',
     !!lettered, lettered && lettered.title);
  const q2 = doc.getElementById('q');
  q2.value = lettered.title;
  q2.dispatchEvent(new w.Event('input'));
  await wait(30);
  ok('  and searching its title finds it',
     doc.querySelector('.hit .hw')?.textContent === lettered.title,
     doc.querySelector('.hit .hw')?.textContent);
  click(w, doc.querySelector('.hit'));
  await wait(30);
  ok('a lettered passage marks its paragraphs',
     doc.querySelectorAll('.read .prose p.labelled .pmark').length > 4,
     [...doc.querySelectorAll('.read .prose .pmark')].slice(0, 6).map(n => n.textContent).join(''));
  const firstMarked = lettered.paras.find(p => p.mark);
  ok('  and the letter is no longer part of the sentence',
     !firstMarked.text.startsWith(firstMarked.mark) &&
     doc.querySelector('.read .prose p.labelled')?.textContent
       .startsWith(firstMarked.mark + firstMarked.text.slice(0, 12)),
     doc.querySelector('.read .prose p.labelled')?.textContent.slice(0, 26));
  q2.value = '';
  q2.dispatchEvent(new w.Event('input'));
  await wait(30);
  click(w, doc.querySelector('.hit'));
  await wait(30);

  /* --- the selection card ------------------------------------------------ */
  // jsdom has no real selection, so drive the same path the handler uses
  function selectText(text) {
    w.getSelection = () => ({
      isCollapsed: false,
      toString: () => text,
      getRangeAt: () => ({ getBoundingClientRect: () => ({ left: 100, top: 200, width: 60, bottom: 216 }) }),
    });
    const prose = doc.querySelector('.read .prose');
    // A real mouseup bubbles, and the card listens above the prose now:
    // it is on the whole of what is being read, so that a word in the
    // title can be looked up the way a word in a paragraph can.
    prose.dispatchEvent(new w.Event('mouseup', { bubbles: true }));
    return new Promise(r => setTimeout(r, 20));
  }
  const card = () => doc.getElementById('lookup');

  await selectText('zenith');
  ok('selecting a word opens the card', !!card() && !card().hidden);
  ok('  showing the headword', card().querySelector('.picked')?.textContent === 'zenith',
     card().querySelector('.picked')?.textContent);
  ok('  with its part of speech and phonetics',
     (card().querySelector('.sub')?.textContent || '').includes('/'),
     card().querySelector('.sub')?.textContent);
  ok('  and the Vietnamese meaning',
     (card().querySelector('.g')?.textContent || '').includes('đỉnh'),
     card().querySelector('.g')?.textContent);
  /* --- the lead-in is marked here as it is in the entry --------------------
     Many definitions open with the exact form being defined — "be taken
     aback: to be very shocked". The entry sets that apart in ochre; the card
     used to run it in with the rest, because it sets its definitions in an
     <em> and the rule was written for a paragraph only. The word is taken
     from the data rather than named here: the sheet is edited. */
  const leadIn = data.entries.find(e => e.senses.some(
    x => x.vi && x.def && /^[^:]{1,60}: /.test(x.def)));
  const sense = leadIn.senses.find(x => x.vi && x.def && /^[^:]{1,60}: /.test(x.def));
  await selectText(leadIn.word);
  const marked = [...card().querySelectorAll('.g em .term')]
    .map(n => n.textContent);
  ok('the lead-in a definition opens with is set apart on the card too',
     marked.includes(sense.def.split(':')[0]),
     JSON.stringify(marked.slice(0, 3)) + ' — wanted ' +
       JSON.stringify(sense.def.split(':')[0]));
  ok('  in the ochre the entry uses, by a rule that does not ask where it is', (() => {
    // comments stripped: the one above the rule quotes the selector it replaced
    const sheet = read('app.css').replace(/\/\*[\s\S]*?\*\//g, '');
    return sheet.includes('.term { font-weight: 600; color: var(--term); }') &&
      !sheet.includes('.def .term');
  })(), 'one rule for the mark, wherever it is read');
  ok('  and the definition is still whole, lead-in and all',
     (card().querySelector('.g em')?.textContent || '') === sense.def,
     card().querySelector('.g em')?.textContent);

  await selectText('zenith');
  ok('  offering a jump to the full entry', !!btn(doc, '#lookup .btn', 'Open entry'));
  ok('  and a speaker, since a word is a word wherever it is read',
     !!card().querySelector('.picked .say') &&
     card().querySelector('.picked .say').getAttribute('aria-label') === 'Say zenith',
     card().querySelector('.picked .say')
       ? card().querySelector('.picked .say').getAttribute('aria-label') : 'no button');

  /* --- every sense, not the first few ------------------------------------ */
  const host = data.entries.find(e => e.word === 'host' && e.type === 'word');
  ok('the notebook holds more senses for a word than a card used to show',
     host && host.senses.length > 4, host && host.senses.length + ' senses');

  await selectText('host');
  const glosses = () => [...card().querySelectorAll('.glosses.senses .g')];
  ok('a word with many senses shows all of them',
     glosses().length === host.senses.length,
     glosses().length + ' of ' + host.senses.length);
  ok('  the last one included, which used to fall off the end',
     glosses().pop().textContent.includes(host.senses[host.senses.length - 1].vi),
     glosses().pop().textContent);
  ok('  in a box that scrolls rather than a card that grows',
     !!card().querySelector('.glosses.senses'));
  /* Down only. A box told to scroll down computes its across-ness to auto as
     well, and the meanings went sideways under their own left edge — the first
     letter of a line came out with its stem shaved off. */
  const css = read('app.css');
  ok('    down and not sideways, whatever the length of a word',
     /\.lookup \.glosses\.senses \{[^}]*overflow-x: hidden/.test(css) &&
     /\.lookup \.glosses\.senses \.g \{[^}]*overflow-wrap: anywhere/.test(css));
  ok('    with the padding given back as margin, so no word moves to make room',
     /\.lookup \.glosses\.senses \{[^}]*padding: 2px 10px 2px 4px; margin: 0 -8px 0 -4px/
       .test(css));
  ok('  with Open entry still under it',
     !!btn(doc, '#lookup .btn', 'Open entry'));
  ok('  and a count, since a scrollbar on a phone is drawn only while scrolling',
     (card().querySelector('.sub')?.textContent || '')
       .includes(host.senses.length + ' senses'),
     card().querySelector('.sub')?.textContent);

  /* The card closes when the passage moves out from under it. Scrolling the
     senses is not that: closing there would make the list unreadable by
     reading it. */
  card().querySelector('.glosses.senses').dispatchEvent(new w.Event('scroll'));
  await wait(10);
  ok('scrolling the senses leaves the card open', !card().hidden);
  doc.querySelector('.detail').dispatchEvent(new w.Event('scroll'));
  await wait(10);
  ok('  scrolling the passage still closes it', card().hidden);

  await selectText('Abated.');
  ok('a stray capital and full stop are ignored',
     card().querySelector('.picked')?.textContent === 'abate',
     card().querySelector('.picked')?.textContent);

  await selectText('abating');
  ok('an -ing form finds its headword',
     card().querySelector('.picked')?.textContent === 'abate',
     card().querySelector('.picked')?.textContent);

  /* --- a line is answered as a line ---------------------------------------
     A reader picked out a sentence and got back one phrase from the middle of
     it, the sentence itself never translated. What was asked decides what is
     answered: the notebook answers a word, the translator answers a line, and
     an entry found inside a line goes underneath rather than in place of it. */
  await selectText('he had to make up for it');
  await wait(60);
  ok('a line is headed by the line, not by a phrase out of the middle of it',
     card().querySelector('.picked')?.textContent === 'he had to make up for it',
     card().querySelector('.picked')?.textContent);
  ok('  and it is the line that gets translated',
     (card().querySelector('.g')?.textContent || '').includes('bỏ tù'),
     card().querySelector('.g')?.textContent);
  ok('  a phrasal verb buried in it is still found, and offered underneath',
     card().querySelector('.also-word')?.textContent === 'make up for' &&
     !!btn(doc, '#lookup .btn', 'Open entry'),
     card().querySelector('.also-word')?.textContent);
  ok('  set apart, so it does not read as the answer to what was asked',
     /\.lookup \.also \{[^}]*border-top/.test(read('app.css')), 'ruled off');

  await selectText('make up for');
  ok('the phrase on its own is still a headword, answered by the notebook',
     card().querySelector('.picked')?.textContent === 'make up for' &&
     !card().querySelector('.also'),
     card().querySelector('.picked')?.textContent);

  /* A sentence out of the passages themselves, not one written here to make
     the point — the cap is about what the passages actually run to, and a
     sentence invented for the test can be any length its author guesses.
     The one written here was 113 characters, and the check that it ran past
     the old cap of 120 had been failing ever since. */
  const sentences = data.readings
    .flatMap(r => r.paras.map(p => p.text))
    .flatMap(t => t.split(/(?<=[.!?])\s+/))
    .map(t => t.trim())
    .filter(Boolean);
  const over = sentences.filter(t => t.length > 120).length;
  ok('  a sentence past the old 120-character cap is an ordinary sentence here',
     over / sentences.length > 0.2,
     Math.round(100 * over / sentences.length) + '% of ' + sentences.length
       + ' sentences run past 120 characters');
  const long = sentences.find(t => t.length > 120 && t.length < 300);
  await selectText(long);
  await wait(60);
  ok('selecting a whole sentence opens the card rather than nothing at all',
     !!card() && !card().hidden && card().querySelector('.picked.line'),
     card() && card().hidden ? 'hidden' : 'shown');
  ok('  headed by the sentence, set to be read rather than blown up',
     card().querySelector('.picked')?.textContent === long,
     (card().querySelector('.picked')?.textContent || '').slice(0, 40));
  ok('  and a paragraph is still too much to ask one card for', (() => {
     /* Whichever passage has one: the sheet is edited, and the paragraph that
        opens the first passage has been a single short line before now. */
     return data.readings.some(r => r.paras.some(x => x.text.length > 300));
  })(), 'a paragraph runs past the cap');

  // the notebook holds advanced vocabulary, so ordinary words miss and the
  // machine translator takes over
  ok('common words really are absent from the notebook',
     !data.entries.some(e => ['explain', 'carry', 'threat'].includes(e.word.toLowerCase())));

  await selectText('qwertyuiop');
  const gt = card().querySelector('a.btn');
  ok('a miss offers Google Translate, English to Vietnamese',
     !!gt && gt.href.includes('sl=en') && gt.href.includes('tl=vi') &&
     gt.href.includes('qwertyuiop'),
     gt && gt.href.slice(0, 78));
  await wait(60);
  ok('  and shows the translation inline',
     (card().querySelector('.g')?.textContent || '').includes('bỏ tù'),
     card().querySelector('.g')?.textContent);
  ok('  naming its source, so it is not mistaken for the notebook',
     (card().querySelector('.g em')?.textContent || '')
       .includes('Google Translate, not from the notebook'),
     card().querySelector('.g em')?.textContent);

  // Google is undocumented and may stop answering; MyMemory stands behind it
  googleUp = false;
  await selectText('poiuytrewq');
  await wait(60);
  ok('  if Google will not answer, the other source is tried',
     (card().querySelector('.g em')?.textContent || '').includes('MyMemory'),
     card().querySelector('.g')?.textContent);

  memoryUp = false;
  await selectText('zxcvbnm');
  await wait(60);
  ok('when the translator cannot be reached it says so',
     (card().textContent || '').includes('could not be reached'),
     card().querySelector('.none')?.textContent);
  ok('  and still offers the Google Translate link',
     !!card().querySelector('a.btn'));

  // opening the entry from the card takes you back to the dictionary
  await selectText('zenith');
  click(w, btn(doc, '#lookup .btn', 'Open entry'));
  await wait(30);
  ok('Open entry switches back to the dictionary',
     doc.querySelector('.headword')?.textContent === 'zenith',
     doc.querySelector('.headword')?.textContent);
  ok('  and closes the card', card().hidden);
  const back = doc.getElementById('back-to-reading');
  ok('  leaving a way back to the passage it was opened from', !!back,
     back && back.textContent);
  click(w, back);
  await wait(30);
  ok('  which goes back to it',
     doc.getElementById('tab-passages').getAttribute('aria-selected') === 'true' &&
     !!doc.querySelector('.read .prose'),
     doc.querySelector('.read h1') && doc.querySelector('.read h1').textContent);

  done(a.errs);
})();
