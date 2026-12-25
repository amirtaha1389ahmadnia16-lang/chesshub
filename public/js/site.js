/**
 * ChessHub — اسکریپت سایت (بر پایه الگوی js/script.js مخزن اصلی)
 * • تزریق header.html / footer.html در placeholderها + منوی موبایل + دراپ‌داون لمسی
 * • احراز هویت: ورود/ثبت‌نام با مودال، نشست با کوکی HttpOnly (server/auth.js)
 * • پازل روز و پازل عجله‌ای در js/puzzle.js و js/rush.js با تخته board-ui.js مخزن
 */
(function () {
  'use strict';

  const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
  const fa = (n) => String(n); /* ارقام انگلیسی */

  /* 🔧 v6.4 — استایل یکپارچهٔ UI (دکمه/کارت/جستجو/اسکرول‌بار) بعد از همهٔ
     استایل‌های صفحه تزریق می‌شود تا در دروس/گشایش‌ها/مقالات یکدست باشند. */
  try {
    const uiLink = document.createElement('link');
    uiLink.rel = 'stylesheet';
    uiLink.href = '/css/chesshub-ui.css?v=1.1';
    (document.head || document.documentElement).appendChild(uiLink);
  } catch (e) { /* بدون استایل یکپارچه هم صفحه کار می‌کند */ }

  async function loadComponent(selector, url) {
    const element = document.querySelector(selector);
    if (!element) return false;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      element.innerHTML = await response.text();
      return true;
    } catch (error) {
      // پیام راهنمای ملایم برای کاربر (مثل نسخه اصلی)
      element.innerHTML =
        '<div class="component-error">' +
        '<i class="fas fa-triangle-exclamation"></i>' +
        'ارتباط با سرور برقرار نشد — اتصال اینترنت را بررسی کن و صفحه را دوباره بارگذاری کن.' +
        '</div>';
      return false;
    }
  }

  function initMobileMenu() {
    const toggle = document.getElementById('menuToggle');
    const nav = document.getElementById('mainNav');
    if (!toggle || !nav) return;
    const closeMenu = () => {
      nav.classList.remove('open');
      toggle.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    };
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = nav.classList.toggle('open');
      toggle.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    });
    // بستن با کلیک بیرون از منو
    document.addEventListener('click', (e) => {
      if (!nav.classList.contains('open')) return;
      if (nav.contains(e.target) || toggle.contains(e.target)) return;
      closeMenu();
    });
    // بستن با Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nav.classList.contains('open')) closeMenu();
    });
    // بستن منو پس از کلیک روی لینک ساده (موبایل)
    nav.addEventListener('click', (e) => {
      const link = e.target.closest('a');
      if (!link) return;
      if (link.classList.contains('dropdown-toggle')) return;
      closeMenu();
    });
  }

  function initDropdowns() {
    document.querySelectorAll('.dropdown-toggle').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const li = btn.closest('.dropdown');
        const isOpen = li.classList.toggle('open');
        btn.setAttribute('aria-expanded', String(isOpen));
      });
    });
    document.addEventListener('click', (e) => {
      document.querySelectorAll('.dropdown.open').forEach((li) => {
        if (!li.contains(e.target)) li.classList.remove('open');
      });
    });
  }

  function initActiveLinks() {
    const here = location.pathname.replace(/\/index\.html$/, '/');
    document.querySelectorAll('.nav-list a[href]').forEach((a) => {
      const href = a.getAttribute('href');
      if (href.startsWith('#') || href.startsWith('http')) return;
      const target = href.replace(/\/index\.html$/, '/');
      if (target === here && here !== '/') a.classList.add('active');
    });
  }

  /* ============================================================
     احراز هویت — مودال ورود/ثبت‌نام + منوی کاربر هدر
     ============================================================ */

  const auth = { user: null };

  /* توکن نشست در localStorage — برای محیط‌هایی که کوکی‌شان بلاک می‌شود
     (پیش‌نمایش داخل iframe) درخواست‌ها با هدر ادامه پیدا می‌کنند */
  function sessionToken() {
    try {
      let t = localStorage.getItem('chesshub_session_token') || '';
      if (!t && window.ChessHubSessionVault) {
        /* 🔑 v6.2.1 — خزانهٔ نشست (کوکیِ میزبان): در اپ ویندوز پورت هر اجرا
           عوض می‌شود و localStorage خالی است؛ توکن از خزانه برمی‌گردد */
        t = ChessHubSessionVault.restore() || '';
      }
      return t;
    } catch { return ''; }
  }
  window.ChessHubSessionToken = sessionToken;

  /* آیا مرورگر کوکی قبول می‌کند؟ در پیش‌نمایش داخل iframe کوکی ثالث بلاک است —
     در آن حالت کلاینت «x-cookie-blocked» می‌فرستد تا سرور توکن را در بدنه بدهد */
  const cookiesOK = (() => {
    try {
      document.cookie = 'chb_probe=1; SameSite=Lax; path=/';
      const ok = document.cookie.indexOf('chb_probe') !== -1;
      document.cookie = 'chb_probe=; Max-Age=0; path=/';
      return ok;
    } catch { return false; }
  })();
  window.ChessHubCookiesBlocked = !cookiesOK;

  /* آیا نشستی هست که ارزش چک‌کردن داشته باشد؟ کوکی نشانگر یا توکن ذخیره‌شده —
     مهمانِ تازه‌وارد هیچ درخواست ۴۰۱ بی‌دلیلی نمی‌سازد (کنسول تمیز می‌ماند) */
  window.ChessHubHasSession = function () {
    try {
      return document.cookie.indexOf('chesshub_logged_in=1') !== -1 || !!sessionToken();
    } catch { return false; }
  };
  function authHeaders(extra) {
    const h = Object.assign({}, extra || {});
    const tk = sessionToken();
    if (tk) h['x-session-token'] = tk;
    if (!cookiesOK) h['x-cookie-blocked'] = '1';
    return h;
  }

  async function apiPost(url, body) {
    const attempt = (withToken) => {
      const headers = { 'content-type': 'application/json' };
      const tk = withToken ? sessionToken() : '';
      if (tk) headers['x-session-token'] = tk;
      if (!cookiesOK) headers['x-cookie-blocked'] = '1';
      return fetch(url, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(body || {}),
      });
    };
    let r = await attempt(true).catch(() => null);
    /* توکن ذخیره‌شده بی‌اعتبار شده؟ کوکی سالم را امتحان کن و توکن مرده را پاک کن */
    if (r && r.status === 401 && sessionToken()) {
      r = await attempt(false).catch(() => null);
      if (r && r.ok) { try { localStorage.removeItem('chesshub_session_token'); } catch {} }
    }
    const j = await r.json().catch(() => null);
    if (!r || !r.ok || !j || j.ok === false) {
      throw new Error((j && j.error && j.error.message) || 'خطای نامشخص — دوباره تلاش کن');
    }
    return j.data || j;
  }

  async function fetchMe() {
    if (typeof window.ChessHubHasSession === 'function' && !window.ChessHubHasSession()) return null;
    try {
      const tk = sessionToken();
      const headers = {};
      if (tk) headers['x-session-token'] = tk;
      if (!cookiesOK) headers['x-cookie-blocked'] = '1';
      let r = await fetch('/api/v1/auth/me', { headers: headers, cache: 'no-store' });
      /* توکن ذخیره‌شده بی‌اعتبار شده؟ نشستِ کوکی را از دست نده — فالبک به کوکی */
      if (r.status === 401 && tk) {
        r = await fetch('/api/v1/auth/me', { cache: 'no-store' });
        if (r.ok) {
          try { localStorage.removeItem('chesshub_session_token'); } catch {}
          try { if (window.ChessHubSessionVault) ChessHubSessionVault.clear(); } catch {}
        }
      }
      if (r.status === 401) {
        /* نشست واقعاً تمام شده — خزانهٔ آلوده به توکن مرده هم پاک شود */
        try { if (window.ChessHubSessionVault) ChessHubSessionVault.clear(); } catch {}
        return null;
      }
      if (!r.ok) throw new Error('transient');    // 429/5xx — خطای موقت؛ بیرون نیفتد
      const j = await r.json();
      const u = (j.data && j.data.user) || null;
      if (u) {
        /* 🔧 v6.2.1 — اسنپ‌شات کاربر برای فالبک لحظهٔ قطعی/شلوغی سرور + */
        /* تمدید خودکار توکن (سرور وقتی نصف عمر مانده توکن تازه می‌دهد) */
        try {
          localStorage.setItem('chesshub_me', JSON.stringify({ ok: true, data: { user: u } }));
          localStorage.setItem('chesshub_profile', JSON.stringify(u));
        } catch {}
        if (j.data && j.data.renewedToken && window.ChessHubSessionVault) {
          ChessHubSessionVault.save(j.data.renewedToken, u);
        }
      }
      return u;
    } catch (e) {
      if (e && e.message === 'transient') throw e; // به فالبک نشست محلی برود
      return null;
    }
  }

  function renderNavAuth() {
    const host = document.getElementById('navAuth');
    if (!host) return;
    /* آواتار — فقط مسیر استاندارد images/avatars/N.jpg پذیرفته می‌شود
       (عدد خام «۱» یا مقدار خراب = نمایش حرف اول نام، نه عدد) */
    const letterOf = () => String((auth.user && auth.user.name) || '؟').trim().charAt(0) || '؟';
    let avatar;
    const av = auth.user && auth.user.avatar;
    const avOk = typeof av === 'string' && /^images\/avatars\/[1-8]\.jpg$/.test(av);
    if (avOk) {
      avatar = '<img class="um-avatar" src="' + av + '" alt="" data-letter="' + letterOf() + '"/>';
    } else {
      avatar = '<span class="um-avatar um-avatar-letter">' + letterOf() + '</span>';
    }
    /* مهمان — دکمه‌های ورود/ثبت‌نام */
    if (!auth.user) {
      host.innerHTML =
        '<button type="button" class="btn-auth" data-auth-tab="login"><i class="fas fa-right-to-bracket"></i> ورود</button>' +
        '<button type="button" class="btn-auth btn-auth-primary" data-auth-tab="register"><i class="fas fa-user-plus"></i> ثبت‌نام</button>';
      host.querySelectorAll('[data-auth-tab]').forEach((b) => b.addEventListener('click', () => openAuthModal(b.dataset.authTab)));
      return;
    }
    host.innerHTML =
        '<div class="user-menu" id="userMenu">' +
        '<button type="button" class="user-chip" id="userChip" aria-expanded="false" aria-controls="userMenuList" title="حساب کاربری">' +
        avatar +
        '<span class="user-name"></span>' +
        '<i class="fas fa-chevron-down chev"></i>' +
        '</button>' +
        '<div class="user-menu-list" id="userMenuList" role="menu">' +
        '<div class="um-head">' +
        avatar +
        '<div class="um-head-info"><b></b><small>حساب کاربری ChessHub</small></div>' +
        '</div>' +
        '<div class="um-sep" role="separator"></div>' +
        '<a role="menuitem" href="/settings"><i class="fas fa-gear"></i> تنظیمات <small>تم، تخته و صدا</small></a>' +
        '<a role="menuitem" href="/my-content"><i class="fas fa-folder-open"></i> محتوا <small>آثار منتشرشدهٔ من</small></a>' +
        '<a role="menuitem" href="/security"><i class="fas fa-shield-halved"></i> امنیت <small>ایمیل و پسورد</small></a>' +
        '<button type="button" role="menuitem" class="user-menu-out" id="logoutBtn"><i class="fas fa-right-from-bracket"></i> خروج <small>پایان نشست</small></button>' +
        '</div>' +
        '</div>';
      host.querySelector('.user-name').textContent = auth.user.name;
      const headName = host.querySelector('.um-head-info b');
      if (headName) headName.textContent = auth.user.name;
      const wrap = host.querySelector('.user-menu');
      const chip = host.querySelector('#userChip');
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = wrap.classList.toggle('open');
        chip.setAttribute('aria-expanded', String(open));
      });
      document.addEventListener('click', (e) => {
        if (!wrap.contains(e.target)) {
          wrap.classList.remove('open');
          chip.setAttribute('aria-expanded', 'false');
        }
      });
      host.querySelector('#logoutBtn').addEventListener('click', async () => {
        try {
          await apiPost('/api/v1/auth/logout', {});
          try { localStorage.removeItem('chesshub_session_token'); } catch {}
          try { localStorage.removeItem('chesshub_session'); } catch {}
          try { if (window.ChessHubSessionVault) ChessHubSessionVault.clear(); } catch {}
        } catch (e) {
          /* خروج همیشه کوکی را باطل می‌کند */
        }
        if (window.ChessHubAuth && typeof window.ChessHubAuth._forceClear === 'function') {
          window.ChessHubAuth._forceClear();
        }
        auth.user = null;
        renderNavAuth();
      });
    /* فالبک آواتار خراب → حرف اول نام (نه عدد) */
    host.querySelectorAll('img.um-avatar').forEach((img) => {
      img.addEventListener('error', function () {
        const l = document.createElement('span');
        l.className = 'um-avatar um-avatar-letter';
        l.textContent = this.dataset.letter || '؟';
        this.replaceWith(l);
      });
    });
  }

  function authError(msg) {
    const el = document.getElementById('authError');
    if (!el) return;
    el.hidden = !msg;
    el.innerHTML = msg ? '<i class="fas fa-circle-exclamation"></i> ' + msg : '';
  }

  function switchAuthTab(tab) {
    document.querySelectorAll('.auth-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.getElementById('authFormLogin').hidden = tab !== 'login';
    document.getElementById('authFormRegister').hidden = tab !== 'register';
    document.getElementById('authTitle').textContent = tab === 'login' ? 'خوش برگشتی 👋' : 'به ChessHub خوش آمدی';
    authError('');
  }

  // صفحات پازل هم دکمهٔ ثبت‌نام دارند
  window.__openAuthModal = openAuthModal;

  /* 🔧 v5.4 — دکمهٔ ورود دیگر هیچ‌وقت بی‌اثر نمی‌شود: حتی اگر initAuthModal
     قبلاً به خطا خورده باشد (مثلاً لود هدر شکسته باشد) اینجا خودش مودال را
     می‌سازد و شنونده‌ها را می‌بندد؛ دکمهٔ «ورود/ثبت‌نام» صفحات همکاری، پازل و… */
  function openAuthModal(tab) {
    let overlay = document.getElementById('authOverlay');
    if (!overlay) {
      try {
        document.body.insertAdjacentHTML('beforeend', MODAL_HTML);
        overlay = document.getElementById('authOverlay');
        bindAuthModal();
      } catch (e) { /* حتی اگر ساخت شکست، ادامه می‌دهیم */ }
    }
    if (!overlay) return;
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';
    switchAuthTab(tab === 'register' ? 'register' : 'login');
    const first = tab === 'register' ? document.getElementById('regName') : document.getElementById('loginId');
    if (first) first.focus();
  }

  /* شنونده‌های مودال — یک‌بار از initAuthModal، یک‌بار از فالبک بالا */
  function bindAuthModal() {
    const overlay = document.getElementById('authOverlay');
    if (!overlay || overlay.dataset.bound) return;
    overlay.dataset.bound = '1';
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeAuthModal();
    });
    const closeBtn = document.getElementById('authClose');
    if (closeBtn) closeBtn.addEventListener('click', closeAuthModal);
    document.querySelectorAll('.auth-tab').forEach((b) =>
      b.addEventListener('click', () => switchAuthTab(b.dataset.tab))
    );
  }

  function closeAuthModal() {
    const overlay = document.getElementById('authOverlay');
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = '';
    // ⚠️ فرم‌ها پاک نمی‌شوند — اگر کاربر اشتباهی بست، داده‌های پرشده می‌مانند
    authError('');
  }

  /* مودال در صفحاتی که مارک‌آپ ثابت ندارند (صفحات منتقل‌شده از مخزن قدیمی) ساخته می‌شود */
  const MODAL_HTML = `
    <div class="auth-overlay" id="authOverlay" hidden>
      <div class="auth-modal" role="dialog" aria-modal="true" aria-labelledby="authTitle">
        <button class="auth-close" id="authClose" type="button" aria-label="بستن"><i class="fas fa-xmark"></i></button>
        <div class="auth-head">
          <img src="/assets/img/logo-rook.png" alt="" width="52" height="52" />
          <h2 id="authTitle">به ChessHub خوش آمدی</h2>
        </div>
        <div class="auth-tabs" role="tablist">
          <button type="button" class="auth-tab active" data-tab="login" id="tabLogin">ورود</button>
          <button type="button" class="auth-tab" data-tab="register" id="tabRegister">ثبت‌نام</button>
        </div>
        <form id="authFormLogin" class="auth-form" novalidate>
          <label for="loginId">ایمیل یا نام کاربری</label>
          <input id="loginId" name="identifier" type="text" autocomplete="username" required maxlength="190" />
          <label for="loginPw">رمز عبور</label>
          <input id="loginPw" name="password" type="password" autocomplete="current-password" required maxlength="64" />
          <label class="auth-remember" for="loginRemember">
            <input type="checkbox" id="loginRemember" checked />
            <span class="rm-box" aria-hidden="true"><i class="fas fa-check"></i></span>
            مرا به خاطر بسپار
          </label>
          <button type="submit" class="auth-submit"><i class="fas fa-right-to-bracket"></i> ورود</button>
        </form>
        <form id="authFormRegister" class="auth-form" hidden novalidate>
          <label for="regName">نام کاربری</label>
          <input id="regName" name="name" type="text" autocomplete="username" required minlength="3" maxlength="20" />
          <label for="regEmail">ایمیل</label>
          <input id="regEmail" name="email" type="email" autocomplete="email" required maxlength="190" />
          <label for="regPw">رمز عبور (حداقل 8 نویسه، حرف + رقم)</label>
          <input id="regPw" name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="64" />
          <div class="pw-strength"><div class="pw-bar" id="pwBar"></div></div>
          <button type="submit" class="auth-submit"><i class="fas fa-user-plus"></i> ساخت حساب</button>
        </form>
        <div class="auth-error" id="authError" hidden></div>
      </div>
    </div>`;

  function ensureModal() {
    if (!document.getElementById('authOverlay')) {
      document.body.insertAdjacentHTML('beforeend', MODAL_HTML);
    }
  }

  function initAuthModal() {
    ensureModal();
    bindAuthModal();
    const overlay = document.getElementById('authOverlay');
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !overlay.hidden) closeAuthModal();
    });

    // سنجش قدرت رمز — فقط نمایشی
    document.getElementById('regPw').addEventListener('input', (e) => {
      const v = e.target.value;
      let score = 0;
      if (v.length >= 8) score++;
      if (v.length >= 12) score++;
      if (/\p{N}/u.test(v) && /\p{L}/u.test(v)) score++;
      if (/[^\p{L}\p{N}]/u.test(v)) score++;
      const bar = document.getElementById('pwBar');
      bar.className = 'pw-bar s' + score;
    });

    document.getElementById('authFormLogin').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('.auth-submit');
      const oldHtml = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> در حال ورود…'; }
      const identifier = document.getElementById('loginId').value.trim();
      const password = document.getElementById('loginPw').value;
      if (!identifier || !password) {
        if (btn) { btn.disabled = false; btn.innerHTML = oldHtml; }
        return authError('ایمیل یا نام کاربری و رمز عبور را وارد کن');
      }
      try {
        const d = await apiPost('/api/v1/auth/login', { identifier, password });
        auth.user = d.user;
        try { if (d.token) {
          localStorage.setItem('chesshub_session_token', d.token);
          if (window.ChessHubSessionVault) ChessHubSessionVault.save(d.token, d.user);
        } } catch {}
        // نشست واحد — auth.js هم همان توکن را ببیند تا در صفحات دیگر بیرون نیفتد
        if (window.ChessHubAuth && typeof window.ChessHubAuth._applyLogin === 'function') {
          window.ChessHubAuth._applyLogin({ token: d.token, profile: d.user });
        }
        closeAuthModal();
        renderNavAuth();
        /* 🔧 v6.3 — رویداد نشست: لینک پنل ادمین و بخش‌های وابسته بدون رفرش به‌روز می‌شوند */
        try { document.dispatchEvent(new CustomEvent('chesshub:auth-changed')); } catch (e) {}
      } catch (err) {
        authError(err.message);
      } finally {
        btn.disabled = false;
        btn.innerHTML = oldHtml;
      }
    });

    document.getElementById('authFormRegister').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('.auth-submit');
      const oldHtml = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> در حال ساخت حساب…'; }
      const name = document.getElementById('regName').value.trim();
      const email = document.getElementById('regEmail').value.trim();
      const password = document.getElementById('regPw').value;
      if (!name || !email || !password) {
        if (btn) { btn.disabled = false; btn.innerHTML = oldHtml; }
        return authError('همه فیلدها را پر کن');
      }
      try {
        const d = await apiPost('/api/v1/auth/register', { name, email, password });
        auth.user = d.user;
        try { if (d.token) {
          localStorage.setItem('chesshub_session_token', d.token);
          if (window.ChessHubSessionVault) ChessHubSessionVault.save(d.token, d.user);
        } } catch {}
        // نشست واحد — auth.js هم همان توکن را ببیند تا در صفحات دیگر بیرون نیفتد
        if (window.ChessHubAuth && typeof window.ChessHubAuth._applyLogin === 'function') {
          window.ChessHubAuth._applyLogin({ token: d.token, profile: d.user });
        }
        closeAuthModal();
        renderNavAuth();
        try { document.dispatchEvent(new CustomEvent('chesshub:auth-changed')); } catch (e) {}
      } catch (err) {
        authError(err.message);
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = oldHtml; }
      }
    });

    const cta = document.getElementById('dpLoginCta');
    if (cta) cta.addEventListener('click', () => openAuthModal('register'));
  }

  /* ارتفاع هدر روی متغیر CSS — نوارهای چسبان (مثل فیلتر دروس) دقیقاً زیر هدر می‌چسبند */
  function initHeaderHeightVar() {
    const hdr = document.querySelector('.site-header');
    if (!hdr) return;
    const set = () => document.documentElement.style.setProperty('--site-header-h', hdr.offsetHeight + 'px');
    set();
    window.addEventListener('resize', set);
    if (window.ResizeObserver) new ResizeObserver(set).observe(hdr);
  }

  /* ---------------- بوت ---------------- */

  async function boot() {
    await Promise.all([
      loadComponent('#header-placeholder', '/header.html?v=25'),
      loadComponent('#footer-placeholder', '/footer.html?v=25'),
    ]);
    initHeaderHeightVar();
    initMobileMenu();
    initDropdowns();
    initActiveLinks();
    initAuthModal();
    try {
      auth.user = await fetchMe();
    } catch (e) {
      // خطای موقت سرور (429/5xx) — نشست محلی/کوکی را از دست نده
      auth.user = (window.ChessHubAuth && window.ChessHubAuth.current()) || null;
    }
    renderNavAuth();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
