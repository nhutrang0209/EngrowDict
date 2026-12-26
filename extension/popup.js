/* The toolbar popup: type or paste something to translate, choose what
   selecting on a page does, and see how fresh the notebook is. */

(function () {
  var text = document.getElementById('text');
  var out = document.getElementById('out');
  var status = document.getElementById('status');
  var style = document.createElement('style');
  style.textContent = EngrowUI.CSS;
  document.head.appendChild(style);
  document.getElementById('site').href = EngrowDict.SITE_URL;

  var asked = 0;
  function go() {
    var t = text.value.trim();
    if (!t) { text.focus(); return; }
    var mine = ++asked;
    out.replaceChildren(EngrowUI.render(null));
    chrome.runtime.sendMessage({ type: 'translate', text: t }, function (res) {
      if (mine !== asked) return;
      out.replaceChildren(EngrowUI.render(res || { ok: false, text: t, error: 'Không dịch được' }));
    });
  }
  document.getElementById('go').addEventListener('click', go);
  text.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); go(); }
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
    if (res && res.ok) {
      status.textContent = 'Sổ: ' + res.meta.count.toLocaleString('vi-VN') + ' từ · cập nhật ' + when(res.meta.at);
    } else {
      status.textContent = 'Chưa tải được sổ' + (res && res.error ? ' (' + res.error + ')' : '') + ' — vẫn dịch được';
    }
  }
  chrome.runtime.sendMessage({ type: 'status' }, shown);
  document.getElementById('refresh').addEventListener('click', function () {
    status.textContent = 'Đang tải lại sổ…';
    chrome.runtime.sendMessage({ type: 'refresh' }, shown);
  });

  /* Opened with something selected on the page: start with that. */
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    var tab = tabs && tabs[0];
    if (!tab || tab.id == null || !chrome.scripting) return;
    chrome.scripting.executeScript({ target: { tabId: tab.id }, func: function () { return String(getSelection()); } })
      .then(function (r) {
        var t = r && r[0] && r[0].result;
        if (t && t.trim() && !text.value) { text.value = t.trim(); go(); }
      }, function () { /* a page the extension may not read */ });
  });
})();
