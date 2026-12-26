/* On every page: select some text and a small button appears beside it; press
   it (or choose "translate at once" in the popup) and a card shows what the
   notebook says, or the translation. Everything lives in one closed shadow
   root, so the page's styles cannot reach it and it cannot reach the page's. */

(function () {
  if (window.__engrowDict) return;
  window.__engrowDict = true;

  var UI = EngrowUI;
  var mode = 'button';            // button | instant | off
  try {
    chrome.storage.sync.get({ mode: 'button' }, function (v) { mode = v.mode; });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area === 'sync' && ch.mode) mode = ch.mode.newValue;
    });
  } catch (err) { /* outside the extension (tests): the default stands */ }

  var host = null, root, dot, card, body, picked = null, asked = 0;

  function build() {
    if (host) return;
    host = document.createElement('engrow-dict');
    host.style.cssText = 'all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647';
    root = host.attachShadow({ mode: 'closed' });
    var style = document.createElement('style');
    style.textContent = UI.CSS + '\n' + [
      /* The button beside a selection: the site's own mark, small, on a white
         chip that lifts on hover, the way a translate button usually sits. */
      '.dot { all:unset; position:absolute; box-sizing:border-box; width:30px; height:30px; padding:4px;',
      '  border-radius:10px; cursor:pointer; background:var(--raised); border:1px solid var(--rule);',
      '  box-shadow:0 2px 8px rgba(16,22,19,.14); transition:transform .12s, box-shadow .12s;',
      '  animation:pop .14s ease-out; }',
      '.dot:hover { transform:translateY(-1px); box-shadow:0 4px 14px rgba(16,22,19,.2); }',
      '.dot span { display:block; width:100%; height:100%; border-radius:6px; background:#0d6b4f;',
      '  color:#f2fbf6; font:700 14px/20px Georgia,"Source Serif 4",serif; text-align:center; }',
      /* The card itself: .lookup on the page. */
      '.card { position:absolute; box-sizing:border-box; width:min(340px,calc(100vw - 24px));',
      '  background:var(--raised); border:1px solid var(--rule); border-radius:var(--r-m);',
      '  box-shadow:var(--lift-3); padding:13px 15px 14px; }',
      '.card .body { max-height:min(70vh,560px); overflow:auto; scrollbar-width:thin; }',
      '.x { all:unset; position:absolute; top:9px; right:9px; width:22px; height:22px; border-radius:6px;',
      '  cursor:pointer; color:var(--faint); font:15px/22px var(--sans); text-align:center; z-index:1; }',
      '.x:hover { color:var(--ink); background:var(--sunk); }',
      '@keyframes pop { from { opacity:0; transform:translateY(3px) scale(.98); } }',
      '[hidden] { display:none !important; }'
    ].join('\n');
    root.appendChild(style);
    dot = UI.h('button', 'dot');
    dot.appendChild(UI.h('span', '', 'E'));
    dot.title = 'Dịch với EngrowDict (Alt+Shift+E)';
    dot.hidden = true;
    card = UI.h('div', 'card');
    card.hidden = true;
    var x = UI.h('button', 'x', '×');
    x.title = 'Đóng (Esc)';
    x.addEventListener('click', function (ev) { ev.stopPropagation(); hide(); });
    body = UI.h('div', 'body');
    card.appendChild(x);
    card.appendChild(body);
    root.appendChild(dot);
    root.appendChild(card);
    dot.addEventListener('mousedown', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
    dot.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (picked) show(picked.text, picked.rect);
    });
    card.addEventListener('mousedown', function (ev) { ev.stopPropagation(); });
  }

  function attach() {
    build();
    if (!host.isConnected) (document.body || document.documentElement).appendChild(host);
  }

  function hide() {
    if (!host) return;
    dot.hidden = true;
    card.hidden = true;
    asked++;
  }

  /** The selected text and where it ends, in page coordinates. */
  function selection(ev) {
    var a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && /^(text|search|url|)$/i.test(a.type)))) {
      try {
        var t = a.value.slice(a.selectionStart, a.selectionEnd);
        if (t.trim() && ev) return { text: t, rect: { left: ev.clientX, right: ev.clientX, top: ev.clientY, bottom: ev.clientY } };
      } catch (err) { /* an input with no selection range */ }
      return null;
    }
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    var text = sel.toString();
    if (!text.trim()) return null;
    var rects = sel.getRangeAt(0).getClientRects();
    var r = rects.length ? rects[rects.length - 1] : sel.getRangeAt(0).getBoundingClientRect();
    var all = sel.getRangeAt(0).getBoundingClientRect();
    return { text: text, rect: { left: r.left, right: r.right, top: all.top, bottom: r.bottom } };
  }

  function place(el, x, y) {
    el.style.left = (x + window.scrollX) + 'px';
    el.style.top = (y + window.scrollY) + 'px';
  }

  function showDot(p) {
    attach();
    card.hidden = true;
    dot.hidden = false;
    var x = Math.min(p.rect.right + 4, window.innerWidth - 32);
    var y = p.rect.bottom + 4;
    if (y + 30 > window.innerHeight) y = p.rect.top - 30;
    place(dot, Math.max(4, x), Math.max(4, y));
  }

  function fit(rect) {
    var w = card.offsetWidth, hgt = card.offsetHeight;
    var x = Math.min(Math.max(8, rect.left), window.innerWidth - w - 8);
    var y = rect.bottom + 8;
    if (y + hgt > window.innerHeight - 8 && rect.top - hgt - 8 > 8) y = rect.top - hgt - 8;
    place(card, Math.max(8, x), Math.max(8, y));
  }

  function show(text, rect) {
    attach();
    dot.hidden = true;
    card.hidden = false;
    body.replaceChildren(UI.render(null, { text: text }));
    fit(rect);
    var mine = ++asked;
    chrome.runtime.sendMessage({ type: 'translate', text: text }, function (res) {
      if (mine !== asked) return;               // closed, or something newer asked
      if (chrome.runtime.lastError || !res) {
        res = { ok: false, text: text, error: 'EngrowDict vừa được cập nhật: tải lại trang này để dùng tiếp.' };
      }
      body.replaceChildren(UI.render(res));
      fit(rect);
    });
  }

  function center() {
    return { left: window.innerWidth / 2 - 150, right: window.innerWidth / 2, top: 80, bottom: 80 };
  }

  document.addEventListener('mouseup', function (ev) {
    if (ev.button !== 0 || (host && ev.composedPath().indexOf(host) > -1)) return;
    setTimeout(function () {
      if (mode === 'off') return;
      var p = selection(ev);
      if (!p || p.text.length > 5000) { picked = null; if (host && card.hidden) dot.hidden = true; return; }
      if (picked && picked.text === p.text && host && !card.hidden) return;
      picked = p;
      if (mode === 'instant') show(p.text, p.rect); else showDot(p);
    }, 10);
  }, true);

  document.addEventListener('mousedown', function (ev) {
    if (host && ev.composedPath().indexOf(host) < 0) hide();
  }, true);

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && host && (!card.hidden || !dot.hidden)) hide();
  }, true);

  chrome.runtime.onMessage.addListener(function (msg) {
    if (!msg) return;
    if (msg.type === 'show' && msg.text) {
      var p = selection(null);
      show(msg.text, p ? p.rect : center());
    }
    if (msg.type === 'show-selection') {
      var q = selection(null);
      if (q) show(q.text, q.rect);
    }
  });
})();
