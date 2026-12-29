/* The card that shows an answer — the same card the EngrowDict page opens
   over a selection: the headword in serif with its speaker, part of speech and
   IPA in mono under it, the meanings in their own box, the buttons in a row.
   Used on any page (content.js, in a shadow root) and in the toolbar popup.
   Built from elements and textContent only: nothing a page or a translation
   says is ever read as HTML. */

var EngrowUI = (function () {
  var KIND = { phrasal: 'phrasal verb', idiom: 'idiom', expression: 'expression' };

  /* The page's own tokens, light and dark. The page loads IBM Plex and
     Source Serif from Google; the extension asks nobody for fonts, so they are
     used where installed and Georgia / Segoe UI / Consolas stand in. */
  var TOKENS = [
    ':host, :root {',
    '  --surface:#ffffff; --raised:#ffffff; --sunk:#e8ebe6; --tint:#f5f7f3; --ground:#eef0ec;',
    '  --ink:#101613; --ink-2:#3c4741; --muted:#697570; --faint:#9aa49e; --rule:#dfe4de; --hair:#ebeeea;',
    '  --accent:#0d6b4f; --accent-hi:#0a5540; --accent-soft:#dff0e6; --on-accent:#f2fbf6; --flag:#b04a2b;',
    '  --ring:0 0 0 3px rgba(13,107,79,.16);',
    '  --lift-1:0 1px 2px rgba(16,22,19,.05),0 1px 1px rgba(16,22,19,.04);',
    '  --lift-3:0 4px 10px rgba(16,22,19,.08),0 26px 60px -28px rgba(16,22,19,.42);',
    '  --sans:"IBM Plex Sans",ui-sans-serif,system-ui,"Segoe UI",Roboto,sans-serif;',
    '  --serif:"Source Serif 4",Georgia,"Times New Roman",serif;',
    '  --mono:"IBM Plex Mono",ui-monospace,"Cascadia Mono",Consolas,monospace;',
    '  --r-s:9px; --r-m:13px;',
    '}',
    '@media (prefers-color-scheme: dark) { :host, :root {',
    '  --surface:#1c211e; --raised:#232925; --sunk:#111513; --tint:#191e1b; --ground:#151917;',
    '  --ink:#ccd4cf; --ink-2:#a8b2ad; --muted:#86918b; --faint:#67726c; --rule:#2f3733; --hair:#242b27;',
    '  --accent:#57bd93; --accent-hi:#7ccfad; --accent-soft:#1b3127; --on-accent:#05130d; --flag:#d8926f;',
    '  --ring:0 0 0 3px rgba(87,189,147,.2);',
    '  --lift-3:0 4px 10px rgba(0,0,0,.3),0 26px 60px -28px rgba(0,0,0,.7);',
    '} }'
  ].join('\n');

  var CSS = TOKENS + '\n' + [
    '.eg { font:14px/1.5 var(--sans); color:var(--ink); -webkit-font-smoothing:antialiased; text-align:left; }',
    '.eg * { box-sizing:border-box; }',
    '.picked { font-family:var(--serif); font-size:19px; font-weight:600; letter-spacing:-.01em;',
    '  line-height:1.3; padding-right:24px; word-break:break-word; display:flex; align-items:center; gap:8px; }',
    '.picked.line { font-family:var(--sans); font-size:14.5px; font-weight:500; line-height:1.5;',
    '  letter-spacing:0; align-items:flex-start; }',
    '.picked.line .say { margin-top:1px; }',
    '.say { all:unset; flex:none; cursor:pointer; width:24px; height:24px; box-sizing:border-box;',
    '  display:inline-flex; align-items:center; justify-content:center; border:1px solid var(--rule);',
    '  border-radius:999px; background:var(--surface); color:var(--muted); box-shadow:var(--lift-1);',
    '  transition:color .12s, border-color .12s, background .12s; }',
    '.say svg { width:13px; height:13px; display:block; }',
    '.say:hover { color:var(--accent-hi); border-color:var(--accent); background:var(--accent-soft); }',
    '.say:focus-visible, .btn:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }',
    '.sub { margin-top:2px; font-family:var(--mono); font-size:10.5px; color:var(--faint); }',
    '.sub .ipa { color:var(--accent-hi); }',
    '.sub .n { color:var(--muted); }',
    '.glosses { margin-top:11px; display:flex; flex-direction:column; gap:8px; }',
    '.eg > .glosses:first-child { margin-top:0; }',
    '.glosses.senses { max-height:min(272px,46vh); overflow-y:auto; overflow-x:hidden;',
    '  overscroll-behavior:contain; border:1px solid var(--hair); border-radius:var(--r-m);',
    '  padding:9px 11px; scrollbar-width:thin; scrollbar-color:var(--rule) transparent; }',
    '.g { font-size:14px; color:var(--ink); line-height:1.5; overflow-wrap:anywhere; white-space:pre-wrap; }',
    '.g em { color:var(--muted); font-style:normal; font-size:12.5px; display:block; margin-top:2px; }',
    '.g.busy { color:var(--muted); }',
    '.g.err { color:var(--flag); }',
    '.alts { margin-top:6px; display:flex; flex-direction:column; gap:3px; font-size:13px; color:var(--ink-2); }',
    '.alts b { font-family:var(--mono); font-size:10.5px; font-weight:500; color:var(--faint);',
    '  text-transform:uppercase; letter-spacing:.06em; margin-right:6px; }',
    '.also { margin-top:13px; padding-top:11px; border-top:1px solid var(--hair); }',
    '.also-lab { font-family:var(--mono); font-size:9.5px; letter-spacing:.09em; text-transform:uppercase;',
    '  color:var(--faint); display:block; margin-bottom:5px; }',
    '.also-item { margin:4px 0; font-size:13.5px; color:var(--ink-2); line-height:1.45; }',
    '.also-word { font-family:var(--serif); font-size:15px; font-weight:600; color:var(--ink); margin-right:7px; }',
    '.senses-list { list-style:none; margin:12px 0 0; padding:0; display:flex; flex-direction:column; gap:12px;',
    '  max-height:min(300px,50vh); overflow-y:auto; overscroll-behavior:contain;',
    '  scrollbar-width:thin; scrollbar-color:var(--rule) transparent; }',
    '.sense { display:flex; gap:11px; align-items:baseline; }',
    '.sense .num { flex:none; width:12px; font-family:var(--mono); font-size:11px; color:var(--accent); text-align:right; }',
    '.sense .sb { flex:1; min-width:0; }',
    '.sense .def { font-size:13.5px; line-height:1.5; color:var(--ink); overflow-wrap:anywhere; }',
    '.sense .vi { margin-top:5px; padding:1px 0 1px 10px; border-left:2px solid var(--accent);',
    '  font-size:13.5px; line-height:1.45; color:var(--ink-2); overflow-wrap:anywhere; }',
    '.sense .vi.only { margin-top:0; color:var(--ink); font-size:14px; }',
    '.senses-list + .row { margin-top:14px; }',
    '.btn.wide { flex:1; justify-content:center; font-weight:600; padding:8px 11px; }',
    '.row { margin-top:13px; display:flex; gap:7px; flex-wrap:wrap; align-items:center; }',
    '.glosses.senses + .row { margin-top:12px; }',
    '.btn { all:unset; box-sizing:border-box; display:inline-flex; align-items:center; gap:6px; cursor:pointer;',
    '  border:1px solid var(--rule); background:var(--surface); color:var(--ink); padding:6px 11px;',
    '  border-radius:var(--r-s); font:500 12.5px/1.2 var(--sans); white-space:nowrap; box-shadow:var(--lift-1);',
    '  transition:background .14s, border-color .14s; }',
    '.btn:hover { background:var(--tint); border-color:var(--muted); }',
    '.btn:active { transform:translateY(1px); }',
    '.src { margin-left:auto; font-family:var(--mono); font-size:9.5px; letter-spacing:.06em;',
    '  text-transform:uppercase; color:var(--faint); }'
  ].join('\n');

  var SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'
    + '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';

  function h(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  var VI = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

  function speak(text) {
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = VI.test(text) ? 'vi-VN' : 'en-US';
      u.rate = 0.92;
      speechSynthesis.speak(u);
    } catch (err) { /* no voice: nothing to do */ }
  }

  function sayButton(text) {
    var b = h('button', 'say');
    b.type = 'button';
    b.title = 'Nghe đọc';
    b.setAttribute('aria-label', 'Nghe đọc');
    /* A constant, not anything from the page. */
    b.innerHTML = SPEAKER;
    b.addEventListener('click', function (ev) { ev.stopPropagation(); speak(text); });
    return b;
  }

  function gtUrl(text, from, to) {
    return 'https://translate.google.com/?sl=' + (from || 'auto') + '&tl=' + (to || 'vi')
      + '&op=translate&text=' + encodeURIComponent(text.slice(0, 4000));
  }

  function row(text, from, to, copy, src) {
    var r = h('div', 'row');
    if (copy) {
      var c = h('button', 'btn', 'Sao chép');
      c.type = 'button';
      c.addEventListener('click', function (ev) {
        ev.stopPropagation();
        navigator.clipboard.writeText(copy).then(function () { c.textContent = 'Đã chép ✓'; },
          function () { c.textContent = 'Không chép được'; });
      });
      r.appendChild(c);
    }
    var a = h('a', 'btn', 'Google Dịch ↗');
    a.href = gtUrl(text, from, to);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    r.appendChild(a);
    if (src) r.appendChild(h('span', 'src', src));
    return r;
  }

  function subLine(e, count) {
    var sub = h('div', 'sub');
    var bits = [];
    if (KIND[e.type]) bits.push(KIND[e.type]);
    if (e.pos) bits.push(e.pos + '.');
    if (bits.length) sub.appendChild(document.createTextNode(bits.join(' · ') + ' '));
    if (e.ipa) sub.appendChild(h('span', 'ipa', e.ipa));
    if (count > 1) sub.appendChild(h('span', 'n', (sub.textContent ? ' · ' : '') + count + ' nghĩa'));
    return sub;
  }

  /**
   * res: null while waiting; else what the service worker answered —
   * { text, entry } from the notebook, or { text, mt, found } translated,
   * or { text, error }. opts.headless leaves the picked text out (the popup
   * already shows it in its box).
   */
  function render(res, opts) {
    opts = opts || {};
    var box = h('div', 'eg');
    var text = (res && res.text) || opts.text || '';

    /* A word in the notebook, laid out as the web page's lookup card: each
       sense numbered, its English definition (when turned on) with the
       Vietnamese set under it behind a rule, and a way into the full page. */
    if (res && res.entry) {
      var e = res.entry;
      var picked = h('div', 'picked', e.word);
      picked.appendChild(sayButton(e.word));
      box.appendChild(picked);
      var items = e.senses && e.senses.length ? e.senses
        : e.vi.map(function (v) { return ['', v]; });
      var sub = subLine(e, items.length);
      if (sub.textContent) box.appendChild(sub);
      var list = h('ol', 'senses-list');
      items.forEach(function (sn, i) {
        var li = h('li', 'sense');
        li.appendChild(h('span', 'num', String(i + 1)));
        var body = h('div', 'sb');
        if (sn[0]) body.appendChild(h('div', 'def', sn[0]));
        if (sn[1]) body.appendChild(h('div', 'vi' + (sn[0] ? '' : ' only'), sn[1]));
        li.appendChild(body);
        list.appendChild(li);
      });
      box.appendChild(list);
      var r = h('div', 'row');
      if (e.link) {
        var open = h('a', 'btn wide', 'Mở trong từ điển ↗');
        open.href = e.link;
        open.target = '_blank';
        open.rel = 'noopener';
        r.appendChild(open);
      }
      var c = h('button', 'btn', 'Sao chép');
      c.type = 'button';
      c.addEventListener('click', function (ev) {
        ev.stopPropagation();
        navigator.clipboard.writeText(e.word + ': ' + e.vi.join('; ')).then(function () { c.textContent = 'Đã chép ✓'; },
          function () { c.textContent = 'Không chép được'; });
      });
      r.appendChild(c);
      box.appendChild(r);
      return box;
    }

    if (!opts.headless && text) {
      var shown = text.length > 280 ? text.slice(0, 280).trim() + '…' : text;
      var line = h('div', 'picked' + (text.length > 40 || /\s\S+\s/.test(text) ? ' line' : ''), shown);
      line.appendChild(sayButton(text));
      box.appendChild(line);
    }

    var gl = h('div', 'glosses');
    if (!res) {
      gl.appendChild(h('div', 'g busy', 'Đang dịch…'));
    } else if (res.mt) {
      var g = h('div', 'g', res.mt.text);
      gl.appendChild(g);
      if (res.mt.alts && res.mt.alts.length) {
        var alts = h('div', 'alts');
        res.mt.alts.forEach(function (a) {
          var d = h('div');
          d.appendChild(h('b', '', a.pos));
          d.appendChild(document.createTextNode(a.terms.join(', ')));
          alts.appendChild(d);
        });
        gl.appendChild(alts);
      }
    } else {
      gl.appendChild(h('div', 'g err', res.error || 'Không dịch được'));
    }
    box.appendChild(gl);

    if (res && res.found && res.found.length) {
      var also = h('div', 'also');
      also.appendChild(h('span', 'also-lab', 'Trong sổ EngrowDict'));
      res.found.forEach(function (f) {
        var item = h('div', 'also-item');
        item.appendChild(h('span', 'also-word', f.word));
        item.appendChild(document.createTextNode(f.vi.join('; ')));
        also.appendChild(item);
      });
      box.appendChild(also);
    }

    if (res) {
      var m = res.mt || {};
      box.appendChild(row(text, m.from || 'auto', m.to || 'vi', m.text || '', m.via || ''));
    }
    return box;
  }

  return { CSS: CSS, TOKENS: TOKENS, render: render, h: h, speak: speak };
})();
