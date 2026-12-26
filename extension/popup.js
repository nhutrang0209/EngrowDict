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
        if (text.value.trim()) go();
      }
    });
  });

  /* Opened with something selected on the page: start with that. */
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    var tab = tabs && tabs[0];
    if (!tab || tab.id == null || !chrome.scripting) return;
    chrome.scripting.executeScript({ target: { tabId: tab.id }, func: function () { return String(getSelection()); } })
      .then(function (r) {
        var t = r && r[0] && r[0].result;
        if (t && t.trim()) { text.value = t.trim().slice(0, 5000); changed(); go(); }
      }, function () { /* a page the extension may not read */ });
  });

  showDir();
  /* Last, so everything above exists when the answer comes. */
  chrome.storage.local.get({ popupDir: 'en2vi', popupText: '' }, function (v) {
    setDir(v.popupDir, true);
    showDir();
    if (v.popupText && !text.value) { text.value = v.popupText; changed(); go(); }
  });
})();
