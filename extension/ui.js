/* The card that shows an answer: on a page (content.js, in a shadow root) and
   in the toolbar popup. Built from elements and textContent only — nothing the
   page or a translation says is ever read as HTML. */

var EngrowUI = (function () {
  var KIND = { phrasal: 'phrasal verb', idiom: 'idiom', expression: 'expression', compare: 'so sánh' };
  var LANG = { en: 'Anh', vi: 'Việt' };

  var CSS = [
    ':host{all:initial}',
    '.eg{font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1d2b26;',
    '  -webkit-font-smoothing:antialiased;text-align:left}',
    '.eg *{box-sizing:border-box}',
    '.head{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;margin:0 0 6px}',
    '.word{font:600 19px/1.25 Georgia,"Source Serif 4",serif;color:#0d6b50}',
    '.meta{color:#5d6b66;font-size:12.5px}',
    '.ipa{font-family:"Segoe UI","Lucida Sans Unicode","Arial Unicode MS",sans-serif;color:#3d4a45}',
    '.say{all:unset;cursor:pointer;font-size:14px;line-height:1;padding:3px 5px;border-radius:6px;color:#0d6b50}',
    '.say:hover{background:#e3eee9}',
    'ol.vi{margin:4px 0 0;padding:0 0 0 20px}',
    'ol.vi li{margin:2px 0}',
    'ol.vi.one{list-style:none;padding:0}',
    '.mt{font-size:15px;white-space:pre-wrap;word-wrap:break-word}',
    '.dir{color:#5d6b66;font-size:12px;margin:0 0 4px}',
    '.alts{margin:8px 0 0;font-size:13px}',
    '.alts div{margin:2px 0}',
    '.alts b{color:#5d6b66;font-weight:500;margin-right:6px}',
    '.found{margin:10px 0 0;padding:8px 0 0;border-top:1px solid #e3e8e5}',
    '.found .t{color:#5d6b66;font-size:12px;margin:0 0 4px}',
    '.found div{margin:3px 0;font-size:13.5px}',
    '.found .fw{font-weight:600;color:#0d6b50;margin-right:6px}',
    '.err{color:#a33b2b}',
    '.busy{color:#5d6b66}',
    '.foot{display:flex;align-items:center;gap:10px;margin:10px 0 0;font-size:12px;color:#7a8682}',
    '.foot .src{flex:1}',
    '.foot a,.foot button{all:unset;cursor:pointer;color:#0d6b50}',
    '.foot a:hover,.foot button:hover{text-decoration:underline}'
  ].join('\n');

  function h(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function speak(text, lang) {
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = lang || 'en-US';
      u.rate = 0.9;
      speechSynthesis.speak(u);
    } catch (err) { /* no voice: nothing to do */ }
  }

  function sayButton(text) {
    var b = h('button', 'say', '🔊');
    b.title = 'Nghe đọc';
    b.setAttribute('aria-label', 'Nghe đọc');
    b.addEventListener('click', function (ev) { ev.stopPropagation(); speak(text); });
    return b;
  }

  function gtUrl(text, to) {
    return 'https://translate.google.com/?sl=auto&tl=' + (to || 'vi') + '&op=translate&text='
      + encodeURIComponent(text.slice(0, 4000));
  }

  function foot(src, text, to, copyText) {
    var f = h('div', 'foot');
    f.appendChild(h('span', 'src', src));
    if (copyText) {
      var c = h('button', '', 'Sao chép');
      c.addEventListener('click', function (ev) {
        ev.stopPropagation();
        navigator.clipboard.writeText(copyText).then(function () { c.textContent = 'Đã chép ✓'; },
          function () { c.textContent = 'Không chép được'; });
      });
      f.appendChild(c);
    }
    var a = h('a', '', 'Google Dịch ↗');
    a.href = gtUrl(text, to);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    f.appendChild(a);
    return f;
  }

  function entryHead(e) {
    var head = h('div', 'head');
    head.appendChild(h('span', 'word', e.word));
    var bits = [];
    if (KIND[e.type]) bits.push(KIND[e.type]);
    if (e.pos) bits.push(e.pos);
    if (bits.length) head.appendChild(h('span', 'meta', bits.join(' · ')));
    if (e.ipa) head.appendChild(h('span', 'ipa', e.ipa));
    head.appendChild(sayButton(e.word));
    return head;
  }

  function render(res) {
    var box = h('div', 'eg');
    if (!res) { box.appendChild(h('div', 'busy', 'Đang dịch…')); return box; }

    if (res.entry) {
      var e = res.entry;
      box.appendChild(entryHead(e));
      var ol = h('ol', 'vi' + (e.vi.length === 1 ? ' one' : ''));
      e.vi.forEach(function (v) { ol.appendChild(h('li', '', v)); });
      box.appendChild(ol);
      box.appendChild(foot('Từ sổ EngrowDict', res.text, 'vi', e.vi.join('; ')));
      return box;
    }

    if (res.mt) {
      var m = res.mt;
      if (m.from && LANG[m.from] && LANG[m.to]) box.appendChild(h('div', 'dir', LANG[m.from] + ' → ' + LANG[m.to]));
      var line = h('div', 'mt', m.text);
      box.appendChild(line);
      if (m.alts && m.alts.length) {
        var alts = h('div', 'alts');
        m.alts.forEach(function (a) {
          var d = h('div');
          d.appendChild(h('b', '', a.pos));
          d.appendChild(document.createTextNode(a.terms.join(', ')));
          alts.appendChild(d);
        });
        box.appendChild(alts);
      }
    } else if (res.error) {
      box.appendChild(h('div', 'err', res.error));
    }

    if (res.found && res.found.length) {
      var f = h('div', 'found');
      f.appendChild(h('div', 't', 'Trong sổ EngrowDict:'));
      res.found.forEach(function (e) {
        var d = h('div');
        d.appendChild(h('span', 'fw', e.word));
        d.appendChild(document.createTextNode(e.vi.join('; ')));
        f.appendChild(d);
      });
      box.appendChild(f);
    }
    box.appendChild(foot(res.mt ? res.mt.via : '', res.text || '', res.mt ? res.mt.to : 'vi',
                         res.mt ? res.mt.text : ''));
    return box;
  }

  return { CSS: CSS, render: render, h: h, speak: speak };
})();
