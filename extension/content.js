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

  var host = null, root, dot, card, picked = null, asked = 0;

  function build() {
    if (host) return;
    host = document.createElement('engrow-dict');
    host.style.cssText = 'all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647';
    root = host.attachShadow({ mode: 'closed' });
    var style = document.createElement('style');
    style.textContent = UI.CSS + '\n' + [
      '.dot{all:unset;position:absolute;width:26px;height:26px;border-radius:7px;cursor:pointer;',
      '  background:#0d6b50;color:#eef0eb;font:700 15px/26px Georgia,serif;text-align:center;',
      '  box-shadow:0 1px 4px rgba(0,0,0,.25)}',
      '.dot:hover{background:#0a5841}',
      '.card{position:absolute;width:max-content;min-width:220px;max-width:min(380px,calc(100vw - 16px));',
      '  max-height:60vh;overflow:auto;background:#fdfdfb;border:1px solid #d6ddd9;border-radius:10px;',
      '  padding:12px 14px;box-shadow:0 6px 24px rgba(20,40,32,.18)}',
      '[hidden]{display:none!important}'
    ].join('\n');
    root.appendChild(style);
    dot = UI.h('button', 'dot', 'E');
    dot.title = 'Dịch với EngrowDict';
    dot.hidden = true;
    card = UI.h('div', 'card');
    card.hidden = true;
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
    card.replaceChildren(UI.render(null));
    fit(rect);
    var mine = ++asked;
    chrome.runtime.sendMessage({ type: 'translate', text: text }, function (res) {
      if (mine !== asked) return;               // closed, or something newer asked
      if (chrome.runtime.lastError || !res) {
        res = { ok: false, text: text, error: 'EngrowDict vừa được cập nhật: tải lại trang này để dùng tiếp.' };
      }
      card.replaceChildren(UI.render(res));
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
