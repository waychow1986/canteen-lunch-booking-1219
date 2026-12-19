/* 原型交互：切换演示状态、打开对话框、轻提示。数据全部写死，不连后端。 */
(function () {
  var params = new URLSearchParams(location.search);
  var role = params.get('role') || document.body.getAttribute('data-default-role') || 'employee';

  // 角色：行政管理员也能订餐，员工页按角色显示不同的导航
  document.querySelectorAll('[data-role-only]').forEach(function (el) {
    var roles = el.getAttribute('data-role-only').split(' ');
    if (roles.indexOf(role) < 0) el.classList.add('hidden');
  });
  // 站内链接带上角色参数
  if (role !== 'employee') {
    document.querySelectorAll('a[href$=".html"], a[href*=".html?"]').forEach(function (a) {
      var href = a.getAttribute('href');
      if (/^https?:/.test(href) || /role=/.test(href)) return;
      a.setAttribute('href', href + (href.indexOf('?') < 0 ? '?' : '&') + 'role=' + role);
    });
  }

  // 演示状态
  var btns = document.querySelectorAll('[data-state-btn]');
  function setState(s) {
    btns.forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-state-btn') === s); });
    document.querySelectorAll('[data-show]').forEach(function (el) {
      el.classList.toggle('hidden', el.getAttribute('data-show').split(' ').indexOf(s) < 0);
    });
    document.querySelectorAll('[data-hide]').forEach(function (el) {
      el.classList.toggle('hidden', el.getAttribute('data-hide').split(' ').indexOf(s) >= 0);
    });
    document.querySelectorAll('input[data-checked-in]').forEach(function (el) {
      el.checked = el.getAttribute('data-checked-in').split(' ').indexOf(s) >= 0;
    });
    document.querySelectorAll('.mask').forEach(function (m) { m.classList.add('hidden'); });
  }
  if (btns.length) {
    var init = params.get('s');
    var valid = Array.prototype.some.call(btns, function (b) { return b.getAttribute('data-state-btn') === init; });
    setState(valid ? init : btns[0].getAttribute('data-state-btn'));
  }

  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('__toast');
    if (!t) { t = document.createElement('div'); t.id = '__toast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2600);
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-state-btn],[data-goto-state],[data-open],[data-close],[data-toast]');
    if (!el) return;
    if (el.hasAttribute('data-state-btn')) setState(el.getAttribute('data-state-btn'));
    if (el.hasAttribute('data-close')) { var m = el.closest('.mask'); if (m) m.classList.add('hidden'); }
    if (el.hasAttribute('data-goto-state')) setState(el.getAttribute('data-goto-state'));
    if (el.hasAttribute('data-open')) { var d = document.getElementById(el.getAttribute('data-open')); if (d) d.classList.remove('hidden'); }
    if (el.hasAttribute('data-toast')) toast(el.getAttribute('data-toast'));
    if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
    if (el.tagName === 'BUTTON' && el.type === 'submit') e.preventDefault();
  });
  document.addEventListener('submit', function (e) { e.preventDefault(); });
})();
