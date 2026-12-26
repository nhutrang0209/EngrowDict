# EngrowDict

An English–Vietnamese vocabulary notebook built from a personal Google Sheet:
**11,558 entries · 21,364 senses · 2,350 examples · 33 reading passages**.

Type English or Vietnamese — the search covers the word, its phonetics, the
English definition and the Vietnamese meaning, and Vietnamese without tone marks
works too (`mui dat` finds *petrichor*). No framework, no outside dependencies;
the 11k-entry list is virtualised, so only a few dozen rows are ever in the DOM.

| Key | Does |
| --- | --- |
| `/` | jump to the search box |
| `↑` `↓` | move through the list |
| `←` `→` | previous / next entry |
| `Esc` | clear the search box |

## Two builds, differing in where new words go

| | `docs/` (GitHub Pages) | `engrowdict.html` (claude.ai Artifact) |
| --- | --- | --- |
| Who can see it | anyone with the link | whoever you share it with |
| Lookup | all 11,558 entries | all 11,558 entries |
| 33 reading passages | included | included |
| Adding / removing words | yes, kept in the visitor's browser | yes, stored on the server |
| Data | `data.json`, fetched separately | embedded in the file |

The artifact republishes itself whenever a word is added or removed, so new
words are still there when it is opened on another machine. The static build has
no server, so each visitor keeps their own — use **Back up .json** to hold on to
them.

## Layout

The list column can be dragged wider or narrower by its divider, nudged with the
arrow keys once the divider has focus, and folded away entirely with the chevron
on it. Folding takes the list and the letter rail with it and leaves whatever you
were reading in place. Both the width and the folded state are remembered per
browser.

A passage runs the full width of the column, capped at 1400px so the lines do not
run away on a very large screen. Dictionary entries keep a narrower measure.

## Flashcards

The **Flashcards** place on the rail is a matching game: words down one side,
their meanings down the other, shuffled. Click a word and then its meaning (or
the meaning first); a right pair is put away, a wrong one counts as a miss.
Each word gets one meaning, chosen at random from its senses and cut to the
first thing it says (brackets dropped, cut at the first comma or semicolon), so
"đạt được, giành được, mua được" plays as "đạt được". No two cards in a round
share a word or a meaning. 4, 6 or 8 pairs, from all words or only the ones
you added; the choice is remembered. Keys: `1`–`8` the words, `a`–`h` the
meanings, `Enter` the next round once all are matched.

## Test

The **Test** place is for IELTS papers: a tab each for Listening, Reading, Writing
and Speaking, and one for a mock exam of all four. **Reading** (Academic) is the
one that is built; the others say they are not here yet.

A paper comes from one of two places:

- **Written by the sheet's AI.** A full test is 3 passages, 40 questions and 60
  minutes; one passage is 13 or 14 questions and 20 minutes. Pick how hard, and a
  subject if you want one. The page gives out the letters and shuffles the choices
  itself, and leaves out a question whose answer cannot be right (a gap whose word
  is not in the passage, a letter that is not one of the choices), so a test can
  come out a question or two short. The key is still the AI's own work.
- **Your own**, out of a book. Paste each passage and its questions, or take one
  from Passages, then paste the key, one answer to a line: `1 TRUE`,
  `3 taxi / cab`, `5 (the) coast`, `21-22 B, D`. The form says which questions
  have no answer yet.

The passage and the questions stand side by side, with every number along the
foot. The clock stops when you leave and the answers stay. At nought the test
hands itself in. Afterwards: right answers, an estimated band, a count by passage
and by kind of question, and every question marked against the key. AI papers also
say why, in Vietnamese. Words can be looked up afterwards, not during.

Papers and results are kept in the sheet's **Tests** and **Test Results** tabs, and
in the browser. Neither tab is published by Sync, so a paper out of a book never
reaches the public site.

Writing and saving to the sheet need the sheet linked and unlocked, the Apps
Script deployed from the current `sheet-sync.gs`, and for the AI a key (Settings →
AI key; Gemini is free). Your own tests work without any of that, in one browser.

This took the place of Practice. The **Practice Progress** tab it kept in the sheet
is no longer read, and is left as it was.

## Reading passages

Both builds carry the 33 passages. Open **Passages** in the top bar, pick one,
and select any word or phrase in it: a card opens with what the notebook holds
on it — headword, part of speech, phonetics, the Vietnamese meanings — and a
button through to the full entry.

Every meaning, not the first few. *host* has eight and the card used to show
four, with nothing to say the rest were there. The card is the same size over
the passage whatever the word turns out to hold: the meanings scroll inside it
and the headword and **Open entry** keep their places. The line under the
headword counts them, because a scrollbar on a phone is drawn only while the
finger is moving, and a reader who cannot see the ninth meaning cannot know to
look for it.

**Look up** in the top bar (or the `d` key) floats a dictionary window over the
passage: type to look a word up — headwords only, ranked and marked the way the
Dictionary tab does it, so what starts with what you typed comes first — pick a
result to read its senses,
drag it out of the way, and open the full entry when you want it. Selecting text
while it is open feeds the selection straight into it rather than opening the
small card. It stays where you drag it, and closes when you leave the tab.

`↑` `↓` walk the results and `Enter` opens the one they are on — the same two
keys that walk the list on the Dictionary tab, marking the row the same way. On
an open word they turn to the word before or after it in the same results, so a
search can be read through without going back to the list between each. The
window keeps those keys to itself while it is open, so the passage behind stays
where it was.

The notebook is advanced vocabulary, so ordinary running words are often not in
it. When there is no entry, the card falls back to machine translation, English
to Vietnamese, and names the source it used so it is never mistaken for your own
material. Google's endpoint is tried first and MyMemory stands behind it; a link
out to Google Translate is always offered as well.

MyMemory was the only source at first and it was the wrong choice: it is a
translation memory rather than a translator, so a single word comes back as the
nearest segment some human once translated — *imprisonment* returned *sợ bỏ tù*,
the fear of it. Google's `translate_a/single` is undocumented and may stop
answering without notice, which is why the fallback and the link are kept. That fallback needs the open web, so it works on the
published site and not inside the claude.ai artifact.

The passages are the verbatim text of TED-Ed and BBC articles. They ship in the
public build at the owner's request; to take them back out, set `public` in
`build.py` to carry an empty `readings` list and the page drops its **Passages**
button on its own.

## The passcode

Adding words is behind a passcode, **229922** by default. Enter it under **⚙ →
Unlock**; once unlocked you can change it, and **Lock again** puts it back. The
unlocked state and the passcode live in that browser's `localStorage`, so every
new visitor starts locked with the default.

This guards the interface, not the data — anyone who reads the page source can
find the default passcode. What actually protects the sheet is that the sync
link and key below never ship inside the page.

## Publishing the sheet to the web with one button

`sheet-sync.gs` is an Apps Script attached to the sheet itself. It reads the
whole workbook, rebuilds `docs/data.json` and writes it straight into the repo
through the GitHub API — GitHub Pages redeploys within a minute, with no build
step on your machine.

**Set up once**

1. In the sheet: **Extensions → Apps Script**, clear the sample, paste all of
   `sheet-sync.gs` in, save.
2. Create a token at **github.com/settings/personal-access-tokens** →
   *Fine-grained*, pick this repo, permission **Contents: Read and write**.
3. Reload the sheet. An **EngrowDict** menu appears → **Set up GitHub repo**,
   then paste `owner/name` and the token.

**From then on:** edit the sheet → **EngrowDict → Publish to the web**. To look
before you leap, use **Preview the counts (no upload)**.

This only updates the GitHub Pages build. To bring the artifact up to date, run
`python parse_sheet.py && python build.py` and publish `engrowdict.html` again.

## Adding words on the web, straight into the sheet

The other direction goes through the same Apps Script, deployed as a Web App:
the page posts the new word up, and the script inserts it into the right tab, in
alphabetical order, in the format the sheet already uses — the head cell being
`word (pos)` then `/phonetics/` on the next line, one row per sense, with the
first cell left empty on the rows that follow.

**Set up once**

1. In Apps Script: **Deploy → New deployment → Web app**, "Who has access" set
   to **Anyone**, then Deploy.
2. Back in the sheet: **EngrowDict → Link for the web to write words** — it
   shows the Web App link and a key.
3. On the site press **⚙**, unlock with the passcode, press **Edit** beside each
   field, paste the sheet link, the Web App link and the key, then **Test
   connection** and **Save**.

**Moving to another workbook** is only the first of those three: paste the new
Google Sheet link into **⚙** and Save. Every request carries that link and the
script writes to the workbook it names, so the deployment, the key and the
GitHub token — all of which belong to the script project rather than to a sheet
— stay exactly as they are. The **EngrowDict** menu inside a sheet always means
the sheet it lives in, whatever the site happens to be pointed at. Opening a
workbook by link needs a wider permission than opening the one the script is
attached to, so Google asks to authorise the script once more the first time.

A word written back is styled to match the ones already in the sheet: the
headword bold, blue and hyperlinked to its Cambridge entry, the part of speech
and phonetics plain beneath it, column A merged across a multi-sense entry, a
dashed rule between senses and solid lines everywhere else. Styling is applied
after the values are written, so a formatting failure is reported rather than
allowed to lose the word.

From then on the add-word form carries a **Write straight into the sheet** tick,
on by default. Anything that has not made it into the sheet is badged *Not in
the sheet*, and the top bar grows a **Write N words to sheet** button.

### Fill from Cambridge

The add-word form has an **Auto Fill** button. Type the word, press it,
and the part of speech, the phonetics, the definitions, the examples and the
Vietnamese come back filled in — then you read them over and press **Save word**
yourself. Nothing is written until you do.

**It does not hold the form.** A lookup takes as long as Cambridge and the
model take, and writing a word into the sheet is somebody else's server: there
is nothing to watch in either. Pressing **Auto Fill** or **Save word** puts the
form on the rail down the right-hand side and gets on with it. The rail says
what each card is doing — *looking up…*, *in line*, *writing to the sheet…* —
and the line at the bottom of the screen says in green when something has
finished. Pressing a card brings the form back, fields, word and whatever
arrived while it was away. **Hide**, the ×, and Escape put a form down without
sending it anywhere, and **Add word** opens another over the top of one, which
goes to the rail by itself. Two lookups run at a
time and the rest wait in line, since each is its own request to the same Apps
Script. The rail says which is which: *looking up…*, *in line*, *ready*, *no
luck*, *draft*.

The form is shown without a backdrop for exactly that reason — the rail beside
it and the Add word button above it have to stay live while it is open. It is
dragged by its head like any other window and pulled about by its four edges
and four corners; two taps on the head put it back in the middle at the size it
started, and where it was left is where the next card off the rail opens. Given
a size of its own it becomes a column — head and foot keep what they need and
the senses take the rest, so a taller form shows more senses rather than more
white. **Hide**
keeps the card — the × and Escape do the same — **Cancel** throws it away and
calls off the lookup with it, and saving a word opens the next card that came
back. Writing to the sheet is somebody else's server and can be hidden the same
way: the rail says *writing to the sheet…* while it goes, the card leaves the
rail when the sheet answers, and the line at the bottom says which word went
in. The Vietnamese box is ticked
to begin with, being the column the notebook is kept for; the examples box is
not. The examples are fetched either way, since Cambridge has already parsed
them and they cost nothing to carry, so a sense that wants one later says
**+ example** in the space beside Remove and has it without the lookup
happening again. The Vietnamese is asked for only when its box is ticked: that
one is a model request. Nothing survives a reload: the rail is a few minutes of impatience, not
state.

**Every part of speech, in one entry.** *rough* is an adjective, a verb, a noun
and an adverb, and Cambridge stacks the four as separate entry bodies on one
page — the parser read the first and lost three quarters of the word, twelve
senses out of eighteen. It reads all of them now and they come back as one
entry: the parts of speech listed the way the sheet lists them, `adj, v, n,
adv`, and every sense under it in the page's own order. One model request
covers the lot.

That order is the dictionary's idea of importance, which is rarely the reader's:
each sense is dragged by its number, or moved with the arrow keys while the
number has focus, and the small **+** in the gap under a sense puts a new one
*there* rather than at the end of eighteen others. The form is read off the
page when it is saved, so the order you leave is the order that goes into the
sheet.

Cambridge answers a plain server-side request with **403** (Cloudflare wants a
browser — the entry pages and `robots.txt` alike), so the script reads the page
through `r.jina.ai`, which renders it and returns Cambridge's own markup. Two
pages per word, fetched together: the English dictionary for everything except
the last column, and the English–Vietnamese one for that. Only the Advanced
Learner's entry is read — the page stacks the Academic and Business dictionaries
underneath, and taking all three would fill the form with the same sense written
three ways. A word Cambridge has no entry for at all falls
through to **Merriam-Webster**, which answers a plain request but prints its own
respelling rather than IPA; the form says when that happened.

**The Vietnamese column.** With a model key set, the English–Vietnamese
dictionary is not opened at all: the English page is read and the model glosses
every sense from the definition. That is one page instead of two — half the
fetching — and one voice for the whole entry rather than a human gloss for four
senses of *rough* and something else for the other thirteen. The
English–Vietnamese book is the smaller one and keeps its own order, which is
what made the alternative hard: laid side by side by position it gave the
definition about wine that tastes cheap the gloss for weather.

Without a key it is still the best Vietnamese available, so it is still read,
and the two are matched on the English definition both of them print — half the
words in common is the bar, a low one for a match and a high one for a
coincidence. Below it the sense is left empty on purpose, for Google Translate
rather than for a gloss belonging somewhere else.

So, in order:

1. **A model**, asked for the gloss a learner would write down — one
   to five words, not a translation of the wording — with the sheet's own
   entries shown to it as the house style. Turn it on with **EngrowDict → Key
   for the Vietnamese column** in the sheet; without a key, step 2. Three kinds
   of key work: one beginning `sk-ant-` goes to Claude, one beginning `sk-` to
   OpenAI, and anything else is taken to be a Google key and goes to
   **Gemini** — Google has changed that shape once already, from `AIza…` to
   `AQ.…`, and a prefix test that refused the newer one is why only the two
   promised prefixes are tested for. The same menu item asks for a model name
   where the default is not the one you can use. Gemini is the one to start
   with if none of this is to be paid for: an AI Studio key costs nothing up to
   a daily limit, which a notebook filled a word at a time is unlikely to
   reach. The key is kept in the script's own properties, so the public page
   never sees it.
2. Otherwise Cambridge's own Vietnamese, where that dictionary carries the
   sense, matched as described above.
3. Otherwise `LanguageApp` (Google Translate), cut back to a gloss. Accurate, but
   it reads like a translation: *abaft* comes out "ở phía sau hoặc bên hông tàu
   hoặc thuyền" where Claude writes "ở phía đuôi tàu".

The form says which of the three wrote each draft's Vietnamese, and a key that
fails costs you the gloss, not the draft. That one line under the form carries
the state in its colour: amber while it is looking, green when a draft came
back, red when neither dictionary had the word.

Without a key, step 3 translates the definition and leaves it at that. It reads
like a translation — *abaft* arrives as "ở phía sau hoặc bên hông tàu hoặc
thuyền" — but it is at least the meaning, and you can trim it in the form.
Translating the headword instead was tried and dropped: it gave "sau", which is
shorter and wrong. Condensing a definition into "phía sau (tàu / thuyền)" is a
judgement, and that is what the key buys.

The reader is free and needs no account. If it starts answering **429**, put a
key from jina.ai in the script property `SOTRATU_READER` for a private rate
limit.

**Why the links are pasted rather than shipped:** the site is public, so putting
the Web App link into the page would let anyone who opens it write to your
sheet. The settings sit in your browser's `localStorage` only — not in the repo,
not in `data.json`. Everyone else can still look words up and add their own;
theirs simply stay on their own machine.

This path only works on the **static build**. The claude.ai artifact is not
allowed to call out to other sites, and its Settings box says so.

## Layout

```
source.xlsx      the Google Sheet, downloaded — the origin of everything
parse_sheet.py   source.xlsx  ->  dataset.json
build.py         dataset.json + app.css + app.js  ->  both builds
app.css          the interface
app.js           the whole application
sheet-sync.gs    Apps Script: sheet -> docs/data.json, and web -> sheet
docs/            what GitHub Pages serves
  index.html       the shell, ~322 KB
  data.json        the public data, ~4.1 MB
```

## Rebuilding

```sh
python build.py          # after editing app.css or app.js
python parse_sheet.py    # when source.xlsx changes (download the sheet as .xlsx)
```

Two things write the data, and only one of them is on this machine.
**Publish to the web** in the sheet writes `docs/data.json` straight into the
repo, so the site can be days ahead of `source.xlsx`, which is only as fresh as
the last time somebody downloaded the sheet. `build.py` therefore leaves
`docs/data.json` alone unless it is missing or behind `dataset.json` — it used
to overwrite it every time, quietly putting the public site back to the last
download, and it says on the line what it did either way. The artifact carries
its data inside it and has no such protection: `engrowdict.html` is only ever as
current as `dataset.json`, so download the sheet and run `parse_sheet.py` before
publishing it.

## Tests

```sh
cd test && npm install && npm test
```

283 checks against a fake DOM (jsdom), across twelve areas:

1. the data pulled from the sheet covers a–z, has the right shape, and carries
   no leftover formatting junk
2. search, filters, the letter rail, prev/next, and the virtual list
3. the passcode gate and the Edit buttons in Settings
4. the artifact's self-publish loop: add a word → the page writes its own
   replacement HTML → load it back → the word is still there
5. the static build fetching `data.json`, saving to `localStorage`, and
   surviving a reload
6. the passages, and the card that opens over a selection — notebook hit,
   inflected form, phrasal verb inside a sentence, machine-translation fallback
   and what happens when the translator cannot be reached
7. `sheet-sync.gs` and `parse_sheet.py` reading identical data, character for
   character — the most important check, since the two are written in different
   languages
8. the web → sheet path from both ends: Settings holding the link, the right
   body being posted, a refusal not losing the word, and Apps Script inserting
   into the right tab in the right alphabetical place — verified by reading the
   patched sheet back
9. the Sync button, both when it can republish and when it can only hand the
   entries back for the visit
10. the styling of rows written into the sheet: merged head cell, linked
    headword, dotted rule between senses, nothing drawn into unused columns
11. the list column dragging, folding and being remembered, and a passage
    keeping the full width while folded
12. the floating dictionary: searching, ranking, the selection feeding it,
    dragging, and it belonging to the reading tab

Checks 7 and 8 need `test/grids.json`, which `parse_sheet.py` writes; without it
check 7 skips itself. It also skips, and says so, when `grids.json` and
`dataset.json` have come from different downloads of the sheet — `dataset.json`
can be refreshed from the published `docs/data.json` without anyone downloading
anything, and then there are two snapshots a fortnight apart with nothing to
compare. Downloading the sheet over `source.xlsx` and running `parse_sheet.py`
writes both from the same reading and turns the check back on.

A file that throws is counted as a failure and the throw is printed. It used
not to be: the runner counted the PASS and FAIL lines a file managed to print,
so one that died halfway read as a short file that passed. Four of them had
been dying that way — on a passage renamed in the sheet, on a word somebody
added to the sheet that a test still added as new, on two buttons removed from
the entry a year ago — and none of it showed anywhere except in a total that
was smaller than it should have been.

Google is never touched while testing: `SpreadsheetApp` and `fetch` are both
stand-ins. Deploying the Web App, and CORS, can only be confirmed on the real
thing — that is what the **Test connection** button is for.

### Saying the word

Beside the headword is a speaker — and beside the word on the card that opens
over a selection in a passage, and in the floating dictionary, since a word is
a word wherever it is being read. It uses the browser's own voice —
`speechSynthesis`, an English one where the browser has one — so there is no
audio to embed, no service to call and nothing to fail with no signal: the
installed copy says words on the underground. A second press interrupts the
first rather than queueing behind it, and a browser that ships no voice at all
is given no button rather than a dead one.

### Sync waits for GitHub

The Sync button asks the script to read the sheet and commit `docs/data.json`,
then fetches it back. GitHub Pages serves a commit thirty to sixty seconds
after it lands, so that fetch was very often the copy that was already there —
answering 200, looking fine, changing nothing. Syncing twice was how it
appeared to work.

The sheet says how many entries it wrote, so the page asks for `data.json`
until it has that many: quickly at first, then every four seconds, for a little
over a minute, with the banner saying what it is waiting for. If it never
arrives the banner says so and offers the button again.

### The links, on every device

The sheet link, the Web App link and the sync key live in one browser and
nowhere else. That is what stops a stranger with the address from writing into
the sheet — and what made every new device a trip through Settings with three
fields copied off another screen.

**Publish, locked with the passcode** in Settings writes `docs/link.json`: a
salt, a nonce and a block of AES-GCM holding the three fields, with the key
stretched from the passcode by 210,000 rounds of PBKDF2. On any other device
the passcode does two things at once — it unlocks the page, and it opens that
file — so a new browser types the passcode and has the sync button. Anyone
without it has a file of noise.

The passcode that opens the file is a passcode for the page as well. It has to
be: a browser that has never been set up knows only the one the page shipped
with, which is nobody's passcode, so the right one would be refused on exactly
the devices it was published for.

Which puts the whole weight on the passcode, so make it a long one: the file is
public and can be attacked offline for as long as somebody likes. Publishing
needs the GitHub token — the file is a commit like any other — which lives
under *This page's own repo* in Settings and is the same token that puts a book
on the shelf. Reading the file back needs nothing but the passcode.

### The order the passages read in

The order is the sheet's, which is the order they happened to be pasted in.
Two icon buttons sit at the end of the line that counts them, for whoever has
unlocked the page: the first turns reordering on, the second writes the order
into the sheet. With it on, a row is dragged where it should go — the way the
senses in the word form are — and carries a pair of arrows as well, for a thumb
or a keyboard. The list is virtual, so a drag works off the layout the list
already keeps rather than off the rows, which are thrown away and drawn again
on every move.

Moving a passage is this browser's opinion until it is sent — a Sync would undo
it — so the sending is a button, and it lights amber while there is something
unsent. On the sheet side the Reading Passage tab is gathered, put in the order
the page names, and written down again numbered from one; a passage the page
never knew about keeps its place at the end rather than being lost.

## Books

A whole book is not a passage. It is too big to ship inside the page and too
long to read in one screen, so it is split into chapters and fetched a book at
a time.

There are two ways in. **Add a book** in the Books tab takes a PDF or an EPUB
straight from the browser: the file is read where it is picked — nothing is
uploaded anywhere — and the book is kept in that browser's own storage, so it
is on the device it was added on and no other. Beside the button is **Put it on
the site too**, which sends the same book to `docs/books/` in this repo, and
from there every device has it; a book already on a device gets there the same
way with **Save to the site**, on its contents page. Both need a GitHub token,
and how to get one is under *Books for every device* in Settings.
`import_books.py --publish` does the same two writes from a terminal.

    pip install pymupdf
    python import_books.py books/your-book.pdf            # -> books/out/
    python import_books.py --publish books/your-book.pdf  # -> docs/books/

`import_books.py` reads PDF and EPUB alike and undoes what a page layout does:
the running header repeated on every page, the page number, the drop capital
that comes out of the text layer as a letter standing on its own, and the words
broken in half by a line ending. Chapters come from the book's own table of
contents where it has one, and from its headings where it does not — and only
from headings that are headings: `"SEIZE HIM!"` is a line of the story, not a
chapter title, and all-caps is no evidence either way.

It writes one JSON file per book plus an `index.json`, the shelf. The page reads
the shelf when it opens — a few hundred bytes — and the text of a book only when
a chapter is opened, so a shelf of ten books costs nothing until one is read. A
chapter is then a passage like any other: same prose, same select-a-word-to-look-
it-up, and the service worker keeps it for reading with no signal.

`bookify.js` is the same reasoning again in the browser, for the Add a book
button — with one extra job, because pdf.js hands over loose runs of glyphs
rather than paragraphs, so runs have to be gathered into lines and lines into
paragraphs first. `test/make_layout_pdf.py` draws a PDF that does all of the
awkward things at once, and both importers are held to the same result on it.
pdf.js is vendored in `docs/vendor/`, 1.8 MB that is fetched only when a file is
actually picked.

`books/` is not committed. `--publish` writes to `docs/books/`, which is served
with the site to anyone who has the address, so it is for books that are out of
copyright; a personal copy of one that is not belongs in `books/out/`, or in
the browser through the Add a book button.

### Putting a book up from the page

The tick beside **Add a book** writes those same two files — the book, then the
shelf that names it — over the GitHub API, so a book picked on the phone is on
the laptop as well. What it needs is a fine-grained token with **Contents: read
and write** on this repo, pasted into Settings → *Books for every device*. The
token is kept in this browser exactly as the sheet key is: it never ships inside
the page, so nobody else who opens the address can write to the repo. The repo
itself is worked out from the address the page is served from; the field beside
the token is only for a custom domain, which says nothing about what is behind
it.

The book goes up before the shelf, so the shelf never names a file that is not
there yet. Nothing is ever written over by accident: the repo is asked what it
holds first, and a book of that name already up there stops the send and says
so. Replacing it is a second press — **Replace on the site**, on the contents
page of the book — because a second copy of a book is usually a better scan of
it and sometimes a worse one, and only the person looking at it knows which.

A book that was added before the token was, or added with the tick clear, is
not stranded: open it and **Save to the site** sends the copy in this browser's
storage, no file to pick again. The button reads the shelf the site published,
so it says *Save to the site* for a book only this device has and *Replace on
the site* for one every device has.

GitHub Pages then takes a minute to publish the commit, and an installed copy is
cache-first, so a phone that already has the page may show yesterday's shelf once
and the new book the next time it is opened. The tick is off every time: `docs/`
is public, and putting a book there is a decision worth making on purpose rather
than by leaving a box ticked.

### The top bar while reading

Under 760px the bar wraps to three lines — tabs, buttons, search — over the
column of text the page was opened for. So it gets out of the way while the
text is read, and *how* matters more than *that*: with a passage open the bar
is lifted out of the flow and the passage reads underneath it, so sliding it
moves nothing but itself. It follows the scroll one pixel for one pixel with no
animation at all, and only when the scrolling stops does it settle the short
way — fully there or fully gone. Folding it out of the layout instead, which is
what this did first, moved the passage as well: two things moving for one
gesture, and unpleasant to read against.

The first screenful is the bar's own height, where hiding it would gain
nothing. Changing tab or stepping back to the list brings it down. `--bar-h` is
measured by the script and handed to the stylesheet, since the height of a
wrapped bar is not something CSS can know. Wide enough for one line, none of
this happens.

### Looking a second word up on a phone

One column means the word you opened covers the list, so a search typed while
it is open was being ranked onto a pane nobody could see: the box took the
letters and the screen never changed. The first letter now hands the screen
back to the list, where the matches are, with the word still open behind it —
Back is no longer something to remember before looking the next thing up.
Emptying the box is not a search for anything and leaves the screen alone. On a
window wide enough to hold both, nothing moves: the list is already there.

## Books in the sheet

The site is public, so a book read for oneself is kept in the sheet instead: a
**Books** tab, one row a chapter, and a chapter longer than a cell holds on as
many rows as it needs (`2~` in the Part column means the row carries on the
paragraph the one before it was cut out of). Every text cell is written behind
an apostrophe, so a paragraph that opens with `=` is words, not a formula.

On the device a book was added on, its contents offer **Save to the sheet**
(and then **Replace in the sheet** and **Remove from the sheet**). On another
device, **↻** brings the sheet's shelf down; the shelf is kept between visits,
and a book is fetched from the sheet when a chapter of it is first opened and
kept on that device from then on. Nothing about it needs a GitHub token. It
needs the Apps Script redeployed once (Deploy → Manage deployments → New
version) — the ping lists `books` among what it can do.

## In a terminal

Once, in the repo: `npm link`. That puts `engrow` on the PATH, so from any
folder:

```
engrow                   # the shelf, the passages and the dictionary
engrow petrichor         # look one word up and exit
engrow --sync            # what ↻ does on the page
```

(`node cli.js` is the same program.) On Windows, delete `engrow.ps1` from
`%APPDATA%\npm` if PowerShell refuses to run scripts: `engrow.cmd` is used
instead.

`cli.js` reads what the repo holds — `docs/books/` and `docs/data.json` — and
what the last Sync brought down, kept in `~/.engrowdict-data.json`; whichever
the sheet wrote later wins, so neither `git pull` nor Sync has to be the one
done. Sync is also `s` on the first screen, and carries the answers both ways: those given on other devices come down, and those given here, newer than the sheet's copy, go up (`>` in the questions sends one passage's straight away); they are kept in `~/.engrowdict-answers.json`, under the same keys the page uses. No dependencies. A book
read out of a PDF comes a printed line at a time; the terminal joins a line
that does not end a sentence onto the next one that starts in lower case, so
it reads in paragraphs, set flush on both edges.

The terminal takes the mouse while EngrowDict is open, so selecting text to
copy is Shift + drag.

| Key | Does |
| --- | --- |
| `↑` `↓` / `j` `k` | move, or scroll a line |
| `Enter` | open |
| `Space` `b` / `PgDn` `PgUp` | turn the page |
| `n` `p` | next / previous chapter or passage |
| `g` `G` | start / end of the chapter |
| `Enter` | pick a word from the keyboard: `←` `→` a word, `↑` `↓` a line, `Enter` looks it up, `t` its sentence, `v` holds one end to choose a stretch, `Esc` stops — for terminals that keep the mouse to themselves |
| click a word | its card under the page: the notebook's entry (found under `live` for *lived*), and Google's Vietnamese |
| drag over text | a phrase or a sentence, translated by Google on the card |
| `t` on a word's card | the whole sentence the word stands in, translated |
| wheel | scroll |
| `a` on a passage | its questions, beside the passage in a wide window (`Tab` between the two, `Esc` puts them away) |
| in the questions | `↑` `↓` move; a letter answers (`t` `f` `n` for TRUE / FALSE / NOT GIVEN, `y` `n` `g` for YES / NO / NOT GIVEN), or `←` `→` walk the choices and back to empty; `?` translates the question (with its options), `*` puts a cursor on the words of the questions (arrows, `Enter` looks one up, `t` the whole question, `v` a stretch), and a click on a word looks it up; `Enter` types an answer; `Backspace` clears; `>` sends the answers to the sheet, and putting the questions away (`a`, `Esc`) sends any not sent yet |
| `[` `]` | with the questions beside the passage: the divider left or right, kept for next time; it can be dragged too |
| `/` | the search box under the page, as on the site: what the letters so far find shows while you type, English or Vietnamese; `↑` `↓` (or the wheel) choose one of them, a click opens one; `Enter` opens the one chosen, or what you typed, as the whole entry (and Google's Vietnamese), `Esc` closes it |
| `H` | highlight the word picked (`Enter`, arrows), the stretch chosen with `v`, or what a click or a drag opened the card on; `H` on a highlight takes it off |
| `m` | leave the mark where you stopped, at the word picked or the top of the screen; `m` on it takes it off |
| `'` | back to the mark (▸ beside its line) |
| `q` `Esc` | back |

Where you stopped in each chapter is kept in `~/.engrowdict-cli.json`.

The books kept in the sheet are on the terminal's shelf too, once it has the
Web App link and key from the page's Settings:

```
engrow --sheet <Web App link> <key> [<Google Sheet link>]
```

They are kept in `~/.engrowdict-sheet.json`, the shelf is read again each time
the program starts, and a book is fetched the first time it is opened and kept
in `~/.engrowdict-books/` after that. Books added in a browser and saved
nowhere else live in that browser's storage and are not here.

Windows Terminal, the VS Code terminal and PowerShell all work. Git Bash's own
window (mintty) does not hand keys over one at a time; run it as
`winpty node cli.js` there.

## In Chrome, on any page

`extension/` is a Chrome extension (Manifest V3). Select text on any page and a small **E** button appears; press it, and a card shows:

- the notebook's entry, if the selection is one: the word, its kind and part of speech, IPA, 🔊, and the Vietnamese;
- otherwise Google Translate, with MyMemory as a fallback, the same as the page; Vietnamese is translated into English. A longer selection also lists the notebook words found in it.

The toolbar popup has a box to type or paste into, and the setting for what selecting does: show the button, translate at once, or nothing. Right-click → *Dịch … với EngrowDict* and Alt+Shift+E do the same.

The notebook comes from `docs/data.json` on the published site and is fetched again once a day, so a word added to the sheet shows up without a new release. Only the word, kind, part of speech, IPA and Vietnamese are kept and shown. The English definitions are left out, because the extension is public.

`python extension/pack.py` draws the icons from `docs/icon-512.png` and writes `extension/dist/engrowdict-extension-<version>.zip`. `extension/STORE.md` has the steps for the Web Store and the text for every field. The privacy policy the Store asks for is `docs/privacy.html`. The tests are in `test/37-extension.js`.

## Installing it on a phone

The static copy is a PWA: `docs/manifest.webmanifest`, `docs/sw.js` and three
PNG icons beside `index.html` are all it takes. On iPhone, **Share → Add to Home
Screen**; Android's Chrome offers its own Install button. iOS shows no prompt of
its own, so the page puts a one-line hint under the top bar for an iPhone that
is not already running the installed copy — dismissed once, dismissed for good.

Installed, it opens full screen with no address bar, and the service worker
takes `index.html` and `data.json` in on install, so **the whole dictionary
works with no signal**. Only Auto Fill and Sync need the network. The worker
leaves alone anything that is not a same-origin GET, and anything with a query
string — which is how `data.json?ts=…` after a Sync gets through to the network
rather than being answered from the cache.

`sw.js` is generated by `build.py` from `sw-template.js`, stamped with a hash of
`index.html` + `data.json`. A deploy that changes neither leaves the phone's copy
where it is; one that changes either replaces it whole. `make_icons.py` draws the
icons — iOS masks the corners itself, so what is drawn is a plain square.

There is a second reason to install rather than bookmark: Safari clears a
website's `localStorage` after seven days of not being opened, and the Web App
link, the key and any words not yet pushed to the sheet live there. An installed
PWA is exempt.

## Deploying

GitHub Pages serves `docs/` on the `main` branch directly — no CI. After editing,
run `python build.py`, commit and push. When only the sheet's contents change,
the Publish button handles it without touching the repo.

## Pushing the Apps Script from the command line

The sheet's script project is managed with [clasp](https://github.com/google/clasp),
so `sheet-sync.gs` does not have to be pasted in by hand after the first setup.
`appsscript/.clasp.json` already points at the bound project.

```sh
npm install -g @google/clasp
clasp login                              # one browser consent, once per machine
cp sheet-sync.gs appsscript/Code.js      # Code.js is generated, not committed
cd appsscript && clasp push -f
clasp redeploy <deploymentId> -d "EngrowDict web write endpoint"
```

`clasp list-deployments` prints the id. Use **redeploy** rather than a fresh
`clasp deploy`, so the Web App link stays the same and nothing has to be pasted
into Settings again.

Two things clasp cannot do, because they are consent screens inside your own
Google account: granting the script its scopes the first time, and revealing the
key. Both happen together the first time you use **EngrowDict → Link for the web
to write words** from the sheet.

Careful with `clasp create`: it overwrites the local `appsscript.json` with a
default that has no `webapp` block, which silently turns the deployment into
something that answers 404. Put the block back and push again before deploying.
