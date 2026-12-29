/* The toolbar popup: Anh ⇄ Việt with a swap between them, a box to type or
   paste into that translates as you stop typing, and behind the gear what
   selecting on a page does and how fresh the notebook is. */

(function () {
  var $ = function (id) { return document.getElementById(id); };
  var text = $('text'), out = $('out'), count = $('count'), clear = $('clear');
  var style = document.createElement('style');
  style.textContent = EngrowUI.CSS;
  document.head.insertBefore(style, document.head.firstChild);
  $('site').href = EngrowDict.SITE_URL;

  var NAMES = { en: 'Tiếng Anh', vi: 'Tiếng Việt' };
  var dir = 'en2vi';

  function showDir() {
    $('from').textContent = dir === 'en2vi' ? NAMES.en : NAMES.vi;
    $('to').textContent = dir === 'en2vi' ? NAMES.vi : NAMES.en;
    $('swap').classList.toggle('turned', dir === 'vi2en');
    text.placeholder = dir === 'en2vi' ? 'Nhập hoặc dán chữ tiếng Anh' : 'Nhập hoặc dán chữ tiếng Việt';
  }
  function setDir(d, keep) {
    if (d === dir) return;
    dir = d;
    showDir();
    if (!keep) chrome.storage.local.set({ popupDir: dir });
  }

  /* The swap also swaps the words: what was the answer becomes what is asked,
     the way Google Translate does it. */
  $('swap').addEventListener('click', function () {
    var answer = out.dataset.answer;
    setDir(dir === 'en2vi' ? 'vi2en' : 'en2vi');
    if (answer) { text.value = answer; changed(); }
    if (text.value.trim()) go();
    text.focus();
  });

  var asked = 0, timer = 0;
  function go() {
    clearTimeout(timer);
    var t = text.value.trim();
    if (!t) { out.hidden = true; out.replaceChildren(); delete out.dataset.answer; return; }
    /* Vietnamese typed with the arrow pointing from English: it was meant the
       other way. (The other way round cannot be told: Vietnamese typed without
       its marks looks like anything.) */
    if (dir === 'en2vi' && EngrowDict.looksVietnamese(t)) setDir('vi2en');
    var mine = ++asked;
    out.hidden = false;
    if (!out.firstChild) out.replaceChildren(EngrowUI.render(null, { headless: true }));
    chrome.runtime.sendMessage({ type: 'translate', text: t, dir: dir }, function (res) {
      if (mine !== asked) return;
      res = res || { ok: false, text: t, error: 'Không dịch được' };
      out.dataset.answer = res.entry ? '' : res.mt ? res.mt.text : '';
      out.replaceChildren(EngrowUI.render(res, { headless: !res.entry }));
    });
  }

  function changed() {
    var n = text.value.length;
    count.textContent = n ? n.toLocaleString('vi-VN') + ' / 5.000' : '';
    clear.hidden = !n;
    text.style.height = 'auto';
    text.style.height = Math.min(220, Math.max(72, text.scrollHeight)) + 'px';
    chrome.storage.local.set({ popupText: text.value.slice(0, 5000) });
  }

  text.addEventListener('input', function () {
    changed();
    clearTimeout(timer);
    timer = setTimeout(go, 600);
  });
  text.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); go(); }
  });
  $('go').addEventListener('click', go);
  clear.addEventListener('click', function () {
    text.value = '';
    changed();
    go();
    text.focus();
  });

  /* ---- the lookup box, on top: the notebook as the web page searches it.
     The word typed exactly (or a form of it) opens as a card straight away,
     with the other matches under it; otherwise the matches, to pick from. */
  var q = $('q'), lkout = $('lkout'), tr = $('tr');
  var hits = [], at = 0, picked = null, sought = 0, seekTimer = 0;
  var h = EngrowUI.h;

  /* `open`: a word that is exactly the one asked opens as a card at once —
     for a selection brought in from the page. Typing only ever lists. */
  var afterSeek = null;
  function seekThen(fn) { afterSeek = fn; seek(); }
  function seek(open) {
    clearTimeout(seekTimer);
    chrome.storage.local.set({ popupQuery: q.value.slice(0, 200) });
    var v = q.value.trim();
    if (!v) { sought++; hits = []; picked = null; lkout.hidden = true; lkout.replaceChildren(); return; }
    var mine = ++sought;
    chrome.runtime.sendMessage({ type: 'search', q: v }, function (res) {
      if (mine !== sought) return;
      hits = (res && res.hits) || [];
      picked = open === true && hits.length && hits[0].exact ? hits[0] : null;
      at = 0;
      draw(res && !res.ok ? res.error : '');
      if (afterSeek) { var f = afterSeek; afterSeek = null; f(); }
    });
  }

  function others() { return hits.filter(function (e) { return e !== picked; }); }

  function draw(error) {
    var v = q.value.trim(), kids = [];
    /* Not in the notebook: Google's answer in its place, the way a word
       selected on a page gets one, and the long box below for more. */
    if (!hits.length) {
      var none = h('div', 'lkcard');
      none.appendChild(h('div', 'nolab', error ? 'Chưa tải được sổ · Google Dịch' : 'Không có trong sổ · Google Dịch'));
      var slot = h('div');
      slot.appendChild(EngrowUI.render(null, { text: v }));
      none.appendChild(slot);
      kids.push(none);
      var mine = sought;
      /* A moment longer than the notebook waits: Google is asked once the
         typing has stopped, not for every letter on the way. */
      setTimeout(function () {
        if (mine !== sought) return;
        chrome.runtime.sendMessage({ type: 'translate', text: v,
          dir: EngrowDict.looksVietnamese(v) ? 'vi2en' : 'en2vi' }, function (res) {
          if (mine !== sought) return;
          res = res || { ok: false, text: v, error: 'Không dịch được' };
          slot.replaceChildren(EngrowUI.render(res.entry ? { ok: false, text: v, error: 'Không dịch được' } : res, {}));
        });
      }, 400);
    }
    if (picked && hits.length > 1) {
      var back = h('button', 'back');
      back.type = 'button';
      back.title = 'Quay lại danh sách gợi ý (↑ ↓)';
      back.appendChild(h('span', 'arrow', '←'));
      back.appendChild(h('span', '', 'Gợi ý cho “' + v + '”'));
      back.appendChild(h('small', '', hits.length + (hits.length >= 30 ? '+' : '') + ' từ'));
      back.addEventListener('click', unpick);
      kids.push(back);
    }
    if (picked) {
      var card = h('div', 'lkcard');
      card.appendChild(EngrowUI.render({ ok: true, text: picked.word, entry: picked }));
      kids.push(card);
    }
    /* A card is the whole answer: the list waits behind the back bar. */
    var rest = picked ? [] : others();
    if (rest.length) {
      var list = h('div', 'hits');
      rest.forEach(function (e, i) {
        var b = h('button', 'hit' + (i === at && !picked ? ' on' : ''));
        b.type = 'button';
        var top = h('div', 'top');
        top.appendChild(e.how === 'head' ? marked('b', e.word, v) : h('b', '', e.word));
        if (e.pos) top.appendChild(h('i', '', e.pos));
        b.appendChild(top);
        if (e.via) {
          var via = h('small', 'via', 'via ');
          via.appendChild(marked('span', e.via, v));
          b.appendChild(via);
        }
        b.appendChild(e.how === 'mean' ? marked('span', e.vi.join('; '), v) : h('span', '', e.vi.join('; ')));
        b.addEventListener('click', function () { pick(e); });
        list.appendChild(b);
      });
      kids.push(list);
    }
    lkout.replaceChildren.apply(lkout, kids);
    lkout.hidden = false;
    var on = lkout.querySelector('.hit.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }

  /* What was typed, lit up where it is in the word or the meaning — the
     same mark the web page's list uses. */
  function marked(tag, text, typed) {
    var node = h(tag), k = EngrowDict.norm(typed.trim());
    var low = EngrowDict.norm(text), i = -1;
    if (k) {
      i = low.lastIndexOf(k, 0) === 0 ? 0 : low.search(new RegExp('[\\s\\-(/]' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      i = i > 0 ? i + 1 : i === 0 ? 0 : low.indexOf(k);
    }
    if (i < 0 || EngrowDict.norm(text).length !== text.length) {
      node.textContent = text;
      return node;
    }
    node.appendChild(document.createTextNode(text.slice(0, i)));
    node.appendChild(h('mark', '', text.slice(i, i + k.length)));
    node.appendChild(document.createTextNode(text.slice(i + k.length)));
    return node;
  }

  /* Back to the list from a card, on the row that was opened and scrolled
     where it was. */
  var listTop = 0;
  function unpick() {
    var was = hits.indexOf(picked);
    picked = null;
    at = Math.max(0, was);
    draw();
    var list = lkout.querySelector('.hits');
    if (list) list.scrollTop = listTop;
    var on = lkout.querySelector('.hit.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
    q.focus();
  }

  function pick(e) {
    var list = lkout.querySelector('.hits');
    if (!picked && list) listTop = list.scrollTop;
    picked = e;
    at = -1;
    draw();
    lkout.scrollTop = 0;
    window.scrollTo(0, 0);
  }

  q.addEventListener('input', function () {
    clearTimeout(seekTimer);
    seekTimer = setTimeout(seek, 120);
  });
  q.addEventListener('keydown', function (ev) {
    var rest = others();
    if (!picked) rest = hits;
    var d = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
    if (d && hits.length > 1) {
      ev.preventDefault();
      if (picked) { unpick(); return; }
      else at = Math.max(0, Math.min(hits.length - 1, at + d));
      draw();
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      clearTimeout(seekTimer);
      if (!picked && rest[at]) pick(rest[at]);

    }
  });

  /* ---- translating a passage: folded away until it is wanted. */
  function openTr(withText) {
    tr.open = true;
    if (withText) { text.value = withText.slice(0, 5000); changed(); go(); }
    text.focus();
  }
  tr.addEventListener('toggle', function () {
    chrome.storage.local.set({ popupOpen: tr.open });
    if (tr.open) {
      if (text.value.trim() && !out.firstChild) go();
      /* Opened by a hand on the summary, not by the popup putting it back. */
      if (document.activeElement === tr.querySelector('summary')) text.focus();
    } else if (tr.contains(document.activeElement)) {
      q.focus();
    }
  });

  /* Settings behind the gear. */
  $('gear').addEventListener('click', function () {
    var open = $('settings').hidden;
    $('settings').hidden = !open;
    $('main').hidden = open;
    $('gear').setAttribute('aria-expanded', String(open));
  });
  chrome.storage.sync.get({ mode: 'button' }, function (v) {
    var r = document.querySelector('input[name=mode][value="' + v.mode + '"]');
    if (r) r.checked = true;
  });
  /* The English definitions: off unless turned on here. The notebook is
     fetched again with them (or without), then whatever is open is drawn
     again so the change shows at once. */
  chrome.storage.sync.get({ defs: false }, function (v) { $('defs').checked = !!v.defs; });
  $('defs').addEventListener('change', function () {
    var on = $('defs').checked;
    $('status').textContent = on ? 'Đang tải định nghĩa…' : 'Đang cập nhật sổ…';
    chrome.storage.sync.set({ defs: on }, function () {
      chrome.runtime.sendMessage({ type: 'refresh' }, function (res) {
        shown(res);
        if (q.value.trim()) {
          var was = picked && picked.id;
          seekThen(function () {
            if (was == null) return;
            for (var i = 0; i < hits.length; i++) if (hits[i].id === was) { pick(hits[i]); return; }
          });
        }
      });
    });
  });
  document.querySelectorAll('input[name=mode]').forEach(function (r) {
    r.addEventListener('change', function () { chrome.storage.sync.set({ mode: r.value }); });
  });

  function when(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    return d.toLocaleDateString('vi-VN') + ' ' + d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }
  function shown(res) {
    $('status').textContent = res && res.ok
      ? 'Sổ: ' + res.meta.count.toLocaleString('vi-VN') + ' từ · cập nhật ' + when(res.meta.at)
      : 'Chưa tải được sổ' + (res && res.error ? ' (' + res.error + ')' : '') + '. Vẫn dịch được.';
  }
  chrome.runtime.sendMessage({ type: 'status' }, shown);
  /* ↻ beside the gear: fetch the notebook again now, not tomorrow. It turns
     while it works and goes green for a moment when it is done. */
  $('refresh').addEventListener('click', function () {
    var b = $('refresh');
    if (b.classList.contains('spin')) return;
    b.classList.add('spin');
    b.classList.remove('done');
    $('status').textContent = 'Đang tải lại sổ…';
    chrome.runtime.sendMessage({ type: 'refresh' }, function (res) {
      b.classList.remove('spin');
      shown(res);
      if (res && res.ok) {
        b.classList.add('done');
        setTimeout(function () { b.classList.remove('done'); }, 1500);
        if (q.value.trim()) seek();
        if (tr.open && text.value.trim()) go();
      }
    });
  });

  showDir();
  /* Last, so everything above exists when the answer comes. What was left in
     the boxes comes back; then, if something is selected on the page, that
     goes in instead — a word or a short phrase to the lookup, anything longer
     to the translation. */
  chrome.storage.local.get({ popupDir: 'en2vi', popupText: '', popupQuery: '', popupOpen: false }, function (v) {
    setDir(v.popupDir, true);
    showDir();
    if (v.popupText) { text.value = v.popupText; changed(); }
    if (v.popupOpen) tr.open = true;
    if (v.popupQuery) { q.value = v.popupQuery; seek(); q.select(); }
    q.focus();

    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || tab.id == null || !chrome.scripting) return;
      chrome.scripting.executeScript({ target: { tabId: tab.id }, func: function () { return String(getSelection()); } })
        .then(function (r) {
          var t = String((r && r[0] && r[0].result) || '').trim();
          if (!t) return;
          if (t.split(/\s+/).length <= 4 && t.length <= 60) { q.value = t; seek(true); q.focus(); q.select(); }
          else openTr(t);
        }, function () { /* a page the extension may not read */ });
    });
  });
})();
