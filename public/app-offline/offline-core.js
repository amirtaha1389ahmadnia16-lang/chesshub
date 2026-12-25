/* ═══════════════════════════════════════════════════════════════
   ChessHub — offline-core.js  (هستهٔ آفلاین اپ‌های دسکتاپ/موبایل)
   ─────────────────────────────────────────────────────────────
   • همهٔ صفحه‌ها از حافظهٔ محلی (کش) خوانده می‌شوند → بدون اینترنت کار می‌کنند
   • اولین نصب هم درس‌ها/گشایش‌ها را دارد (اسنپ‌شات جاسازی‌شده)
   • وقتی اینترنت وصل شود، محتوای تازه در پس‌زمینه به‌روز می‌شود
   • ساخت درس/مقاله/گشایش آفلاین → صف محلی؛ با وصل‌شدن اینترنت ارسال می‌شود
   • فقط ورود/ثبت‌نام و بازی آنلاین به اینترنت نیاز دارند (خطای فارسیِ روشن)
   • بنر «نسخهٔ جدید» به‌محض تغییر گیت‌هاب (سرور از فایل app-version.json)
   ───────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  /* آدرس سرور واقعی — اگر روزی عوض شد فقط همین خط را تغییر بده
     (پیشرفته: در کنسول ← localStorage.setItem('ch.remote','http://192.168.1.5:3000')) */
  var REMOTE = (function () {
    try { var v = (localStorage.getItem('ch.remote') || '').trim(); if (/^https?:\/\/.+/.test(v)) return v; } catch (e) {}
    return 'https://chesshub-online.onrender.com';
  })();
  var REMOTE_HOST = REMOTE.replace(/^https?:\/\//, '');
  /* 🔧 v6.1 — تشخیص اپ: فقط در اپ‌های رسمی فعال شو؛ روی خودِ سایت همه‌چیز بومی می‌ماند
     (قبلاً روی سایت هم fetch را می‌گرفت و انتشار محتوا تا ۹۰ ثانیه صف می‌شد) */
  var IN_APP = (function () {
    try {
      var h = location.hostname, pr = location.protocol;
      /* 🔧 v6.5 — localhost/127.0.0.1 دیگر به‌خودی‌خود «اپ» فرض نمی‌شود!
         قبلاً هر صفحه‌ای که از لوکال‌هاست لود می‌شد اپ‌مود می‌شد و همهٔ
         درخواست‌های API به سرور لایو می‌رفت → نشست روی سایت محلی/پیش‌نمایش
         «بیرون می‌افتاد» و انتشار محتوا جواب اشتباه می‌گرفت.
         حالا لوکال‌هاست فقط وقتی اپ است که:
           ۱) پوستهٔ دسکتاپ واقعی باشد (Neutralino)، یا
           ۲) ریموت به‌طور صریح تنظیم شده باشد (ch.remote). */
      var hostWithPort = location.host || h;
      if (hostWithPort === REMOTE_HOST || h === 'chesshub-online.onrender.com') return false; // سایت لایو
      if (pr.indexOf('appassets') === 0 || pr.indexOf('neutralino') === 0 ||
        pr.indexOf('file:') === 0 || h === 'appassets.androidplatform.net') return true;
      if (h === '127.0.0.1' || h === 'localhost') {
        var isDesktopShell = false;
        try { isDesktopShell = !!(window.Neutralino || window.NL_PORT); } catch (e) {}
        var hasExplicitRemote = false;
        try { hasExplicitRemote = !!localStorage.getItem('ch.remote'); } catch (e) {}
        return isDesktopShell || hasExplicitRemote;
      }
      return false;
    } catch (e) { return false; }
  })();
  /* پرچم اپ — صفحه‌ها با window.CH_APP رفتار اپ را می‌شناسند (بدون پاپ‌آپ و…) */
  try { window.CH_APP = IN_APP; window.CH_REMOTE = REMOTE; } catch (e) {}
  var APP_VER = '6.2';
  var APP_HEADER = { 'x-chesshub-app': 'chesshub-app-' + APP_VER };

  /* 🔧 v6.2 — هات‌فیکس: هر بار که اپ آنلاین است، فایل اصلاحیِ سرور تازه
     دریافت و اجرا می‌شود؛ فیکس‌های آینده بدون نصب مجدد به اپ می‌رسند.
     🔧 v6.4 — فقط در اپ؛ روی سایت لایو این درخواست بی‌فایده است و
     CSP را هم خطا می‌دهد (script-src دامنهٔ دیگر را نمی‌پذیرد). */
  if (IN_APP) {
    try {
      var hf = document.createElement('script');
      hf.src = REMOTE + '/app-offline/hotfix.js?_=' + Date.now();
      hf.onerror = function () {};
      (document.head || document.documentElement).appendChild(hf);
    } catch (e) {}
  }

  /* ---------- ابزارهای کوچک ---------- */
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function lsGetRaw(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function jsonResp(status, obj) {
    return new Response(JSON.stringify(obj), {
      status: status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-chesshub-offline': '1' },
    });
  }
  function offlineErr(msg) {
    return jsonResp(503, { ok: false, error: { code: 'OFFLINE', message: msg || 'این بخش به اینترنت نیاز دارد — دوباره تلاش کن.' } });
  }

  /* ---------- وضعیت آنلاین + نشانگر + بنر آپدیت ---------- */
  var online = null; // null = هنوز نمی‌دانیم
  var probeTimer = null;

  function badge(text, color) {
    var el = document.getElementById('ch-offline-badge');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ch-offline-badge';
      el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647;font:11px/1.6 Tahoma,sans-serif;' +
        'padding:5px 12px;border-radius:14px;background:#1d3557;color:#fff;opacity:.85;pointer-events:none;' +
        'box-shadow:0 2px 8px rgba(0,0,0,.35);direction:rtl';
      document.documentElement.appendChild(el);
    }
    el.textContent = text;
    el.style.background = color || '#1d3557';
  }
  function setBadge() {
    try {
      if (online) badge('🟢 آنلاین — ChessHub ' + APP_VER, '#2c7da0');
      else badge('⚪ آفلاین — درس‌ها و ابزارها از حافظه فعال‌اند', '#40516b');
    } catch (e) {}
  }
  function toast(msg) {
    try {
      var el = document.createElement('div');
      el.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
        'font:13px/1.8 Tahoma,sans-serif;padding:10px 18px;border-radius:10px;background:#1d3557;color:#fff;' +
        'box-shadow:0 4px 14px rgba(0,0,0,.4);direction:rtl;max-width:86vw;text-align:center';
      el.textContent = msg;
      document.documentElement.appendChild(el);
      setTimeout(function () { el.remove(); }, 4200);
    } catch (e) {}
  }

  /* بنر «نسخهٔ جدید» — وقتی گیت‌هاب تغییر کند و سرور نسخهٔ تازه بدهد */
  function semverGt(a, b) {
    var pa = String(a || '').split('.').map(Number), pb = String(b || '').split('.').map(Number);
    for (var i = 0; i < 3; i++) {
      var x = pa[i] || 0, y = pb[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return false;
  }
  function showUpdateBanner(u) {
    if (sessionStorage.getItem('ch.update.seen') === u.version) return;
    var el = document.getElementById('ch-update-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ch-update-banner';
      el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483646;font:12px/1.9 Tahoma,sans-serif;' +
        'padding:9px 14px;background:#b5651d;color:#fff;text-align:center;direction:rtl;' +
        'box-shadow:0 2px 10px rgba(0,0,0,.4);cursor:pointer';
      el.innerHTML = '🆕 نسخهٔ جدید ChessHub (' + u.version + ') آماده است — برای دانلود لمس کن' +
        ' <span id="ch-upd-x" style="position:absolute;left:10px;top:4px;font-weight:bold;padding:2px 8px">×</span>';
      el.addEventListener('click', function (ev) {
        if (ev.target && ev.target.id === 'ch-upd-x') {
          el.remove();
          sessionStorage.setItem('ch.update.seen', u.version);
          return;
        }
        var url = u.downloadUrl || ('https://github.com/amirtaha1389ahmadnia16-lang/chesshub/releases');
        try { window.open(url, '_blank'); } catch (e) { location.href = url; }
      });
      document.documentElement.appendChild(el);
    }
  }
  function checkAppUpdate(data) {
    try {
      var u = data && data.appUpdate;
      if (u && u.version && semverGt(u.version, APP_VER)) showUpdateBanner(u);
    } catch (e) {}
  }

  /* ---------- پروب آنلاین — بدون هدر سفارشی (preflight لازم ندارد) ---------- */
  function probe(cb) {
    var done = false;
    var finish = function (okRes, data) {
      if (done) return;
      done = true;
      var was = online;
      online = !!okRes;
      if (was !== online) { setBadge(); if (online) flushQueue(); }
      if (online && data) checkAppUpdate(data);
      if (cb) cb(online);
    };
    try {
      var ctl = new AbortController();
      var t = setTimeout(function () { ctl.abort(); finish(false); }, 5000);
      _fetch(REMOTE + '/api/health?probe=' + Date.now(), { cache: 'no-store', signal: ctl.signal })
        .then(function (r) {
          clearTimeout(t);
          if (!r.ok) return finish(false);
          return r.json().then(function (j) { finish(true, j && j.data); }).catch(function () { finish(true); });
        })
        .catch(function () { clearTimeout(t); finish(false); });
    } catch (e) { finish(false); }
  }
  function keepProbing() {
    if (probeTimer) return;
    probeTimer = setInterval(function () { probe(); }, 60 * 1000);
    window.addEventListener('online', function () { probe(); });
    window.addEventListener('offline', function () { online = false; setBadge(); });
  }

  /* ---------- کش محتوا ---------- */
  var CACHE_CONTENT = 'ch.offline.content';   // دادهٔ /api/community/content
  var CACHE_GEN = 'ch.offline.gen';           // GETهای دیگر: url → پاسخ JSON
  var QUEUE_KEY = 'ch.offline.queue';         // انتشارهای آفلاین
  var ME_KEY = 'ch.offline.me';               // آخرین وضعیت نشست

  function cacheableGet(path) {
    return path === '/api/community/content' ||
      path === '/api/community/mine' ||
      path === '/api/admin/overrides' ||
      /^\/api\/v1\/reviews\/[A-Za-z0-9_-]+$/.test(path);
  }
  function snapshotIntoCache() {
    /* اسنپ‌شات جاسازی‌شده — اولین اجرا بدون اینترنت هم محتوا دارد */
    try {
      if (lsGet(CACHE_CONTENT, null)) return;
      var r = new XMLHttpRequest();
      r.open('GET', '/app-offline/content-snapshot.json', false); // همگام — قبل از رندر
      r.send(null);
      if (r.status === 200) {
        try { lsSet(CACHE_CONTENT, JSON.parse(r.responseText)); } catch (e) {}
      }
    } catch (e) {}
  }

  function mergePending(items) {
    var q = lsGet(QUEUE_KEY, []);
    if (!q.length || !Array.isArray(items)) return items;
    var ids = {};
    items.forEach(function (it) { if (it && it.id) ids[it.id] = 1; });
    q.forEach(function (job) {
      var it = job && job.item;
      if (it && it.id && !ids[it.id]) items.push(it);
    });
    return items;
  }

  /* صف انتشار آفلاین → وقتی آنلاین شد خودکار ارسال می‌شود */
  function flushQueue() {
    var q = lsGet(QUEUE_KEY, []);
    if (!q.length) return;
    var rest = [];
    var sent = 0;
    var chain = Promise.resolve();
    q.forEach(function (job) {
      chain = chain.then(function () {
        return _fetch(REMOTE + job.url, {
          method: 'POST',
          headers: Object.assign({ 'content-type': 'application/json', 'x-session-token': lsGetRaw('chesshub_session_token') || '' }, APP_HEADER),
          body: JSON.stringify(job.body || {}),
          credentials: 'include',
        })
          .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { r: r, j: j }; }); })
          .then(function (res) {
            if (res.r && res.r.ok && (!res.j || res.j.ok !== false)) {
              sent++;
            } else { rest.push(job); }
          })
          .catch(function () { rest.push(job); });
      });
    });
    chain.then(function () {
      lsSet(QUEUE_KEY, rest);
      if (sent) toast(sent + ' محتوای ساخته‌شدهٔ آفلاین به سرور ارسال شد ✅');
      refreshContent();
    });
  }

  /* رفرش پس‌زمینهٔ محتوا (بدون مزاحمت برای صفحه) */
  function refreshContent() {
    if (!online) return;
    _fetch(REMOTE + '/api/community/content', { cache: 'no-store', credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.ok !== false && j.data) lsSet(CACHE_CONTENT, j); })
      .catch(function () {});
    /* mine هم اگر نشست هست */
    try {
      if (lsGetRaw('chesshub_session_token')) {
        _fetch(REMOTE + '/api/community/mine', {
          cache: 'no-store', credentials: 'include',
          headers: { 'x-session-token': lsGetRaw('chesshub_session_token') },
        })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { if (j && j.ok !== false) { var g = lsGet(CACHE_GEN, {}); g['/api/community/mine'] = j; lsSet(CACHE_GEN, g); } })
          .catch(function () {});
      }
    } catch (e) {}
  }

  /* ---------- fetch اصلی بدون واسطه ---------- */
  var _fetch = window.fetch ? window.fetch.bind(window) : null;
  if (!_fetch) return; // مرورگر خیلی قدیمی — کاری نمی‌کنیم

  function urlOf(input) {
    try {
      if (typeof input === 'string') return new URL(input, location.href);
      if (input && typeof input.url === 'string') return new URL(input.url, location.href);
    } catch (e) {}
    return null;
  }

  window.fetch = function chessHubFetch(input, init) {
    /* 🔧 v6.1 — روی خودِ سایت هیچ واسطه‌ای نداریم: انتشار بلافاصله به سرور می‌رود */
    if (!IN_APP) return _fetch(input, init);
    var u = urlOf(input);
    if (!u) return _fetch(input, init);
    var path = u.pathname;
    var isLocalApi = path.indexOf('/api/') === 0 && u.host === location.host;

    if (!isLocalApi) return _fetch(input, init); // بقیهٔ چیزها دست‌نخورده

    var method = String((init && init.method) || 'GET').toUpperCase();
    var remote = REMOTE + path + (u.search || '');

    /* ── احراز هویت: همیشه آنلاین ── */
    if (path.indexOf('/api/v1/auth/') === 0) {
      if (path === '/api/v1/auth/me') {
        if (online === false && lsGetRaw('chesshub_session_token')) {
          var me = lsGet(ME_KEY, null);
          if (me) return Promise.resolve(jsonResp(200, me));
        }
        return _fetch(remote, {
          method: method, headers: initHeaders(init, true), body: init && init.body, credentials: 'include', cache: 'no-store',
        }).then(function (r) {
          if (r.ok) return r.clone().json().then(function (j) { if (j && j.ok !== false) lsSet(ME_KEY, j); return r; }).catch(function () { return r; });
          return r;
        }).catch(function () { return offlineErr(); });
      }
      if (path === '/api/v1/auth/logout') {
        try { localStorage.removeItem('chesshub_session_token'); } catch (e) {}
        lsSet(ME_KEY, null);
        if (online === false) return Promise.resolve(jsonResp(200, { ok: true, data: { offline: true } }));
        return _fetch(remote, { method: 'POST', headers: initHeaders(init, true), body: init && init.body, credentials: 'include' })
          .catch(function () { return jsonResp(200, { ok: true, data: { offline: true } }); });
      }
      if (online === false) {
        return Promise.resolve(offlineErr('برای ورود و ثبت‌نام به اینترنت نیاز است — اینترنت را وصل کن و دوباره تلاش کن.'));
      }
      return _fetch(remote, {
        method: method, headers: initHeaders(init, true), body: init && init.body, credentials: 'include', cache: 'no-store',
      }).then(function (r) {
        if (r.ok && (path === '/api/v1/auth/login' || path === '/api/v1/auth/register')) {
          return r.clone().json().then(function (j) { if (j && j.ok !== false) lsSet(ME_KEY, j); return r; }).catch(function () { return r; });
        }
        return r;
      }).catch(function () {
        return offlineErr('اتصال به سرور برقرار نشد — اینترنت را چک کن و دوباره تلاش کن.');
      });
    }

    /* ── محتوای عمومی: کش اول، رفرش پس‌زمینه ── */
    if (method === 'GET' && cacheableGet(path)) {
      if (path === '/api/community/content') {
        var cached = lsGet(CACHE_CONTENT, null);
        if (cached) {
          probe(); // شاید اینترنت آمده باشد → رفرش پس‌زمینه
          var items = cached && cached.data && cached.data.items;
          if (items) {
            var merged = JSON.parse(JSON.stringify(cached));
            merged.data.items = mergePending(items);
            return Promise.resolve(jsonResp(200, merged));
          }
          return Promise.resolve(jsonResp(200, cached));
        }
        if (online === false) return Promise.resolve(offlineErr('محتوا هنوز دانلود نشده — با اینترنت یک‌بار برنامه را باز کن.'));
        return _fetch(remote, { credentials: 'include', cache: 'no-store' })
          .then(function (r) {
            if (r.ok) return r.clone().json().then(function (j) { if (j && j.ok !== false) lsSet(CACHE_CONTENT, j); return r; }).catch(function () { return r; });
            return r;
          }).catch(function () { return offlineErr('محتوا هنوز دانلود نشده — با اینترنت یک‌بار برنامه را باز کن.'); });
      }
      /* GETهای دیگر: کش عمومی */
      var gen = lsGet(CACHE_GEN, {});
      var key = path + (u.search || '');
      if (gen[key]) return Promise.resolve(jsonResp(200, gen[key]));
      if (online === false) return Promise.resolve(offlineErr());
      return _fetch(remote, { headers: initHeaders(init, true), credentials: 'include', cache: 'no-store' })
        .then(function (r) {
          if (r.ok) return r.clone().json().then(function (j) { if (j && j.ok !== false) { gen[key] = j; lsSet(CACHE_GEN, gen); } return r; }).catch(function () { return r; });
          return r;
        }).catch(function () { return offlineErr(); });
    }

    /* ── انتشار محتوا: آفلاین → صف محلی ── */
    if (method === 'POST' && (path === '/api/community/publish' || path === '/api/community/delete')) {
      var bodyObj = null;
      try { bodyObj = JSON.parse(String((init && init.body) || '{}')); } catch (e) {}
      if (online !== false && lsGetRaw('chesshub_session_token')) {
        /* 🔧 v6.1 — تا وقتی قطع بودن قطعی نیست، مستقیم بفرست؛ فقط در خطای شبکه صف شود */
        return _fetch(remote, {
          method: 'POST',
          headers: Object.assign({ 'content-type': 'application/json', 'x-session-token': lsGetRaw('chesshub_session_token') }, APP_HEADER),
          body: init && init.body, credentials: 'include',
        }).then(function (r) {
          if (r && r.ok) return r;
          return queuePublish(path, bodyObj);
        }).catch(function () { return queuePublish(path, bodyObj); });
      }
      return queuePublish(path, bodyObj);
    }

    /* ── بقیهٔ APIها (بازی آنلاین، rush، ادمین، بازی‌های chess.com…): فقط آنلاین ── */
    if (online === false) return Promise.resolve(offlineErr());
    return _fetch(remote, {
      method: method, headers: initHeaders(init, true), body: init && init.body, credentials: 'include', cache: 'no-store',
    }).catch(function () { return offlineErr('اتصال به سرور برقرار نشد — این بخش به اینترنت نیاز دارد.'); });
  };

  function initHeaders(init, withApp) {
    var h = {};
    try {
      if (init && init.headers) {
        if (typeof Headers !== 'undefined' && init.headers instanceof Headers) {
          init.headers.forEach(function (v, k) { h[k] = v; });
        } else if (Object.prototype.toString.call(init.headers) === '[object Object]') {
          h = Object.assign({}, init.headers);
        }
      }
    } catch (e) {}
    if (withApp) {
      /* هدر اپ فقط برای POST لازم است (GET با هدر سفارشی preflight می‌خواهد) */
      var isPost = String((init && init.method) || 'GET').toUpperCase() === 'POST';
      if (isPost) h['x-chesshub-app'] = 'chesshub-app-' + APP_VER;
      var tk = lsGetRaw('chesshub_session_token');
      if (tk && !h['x-session-token']) h['x-session-token'] = tk;
    }
    return h;
  }

  function queuePublish(path, bodyObj) {
    var q = lsGet(QUEUE_KEY, []);
    var item = (bodyObj && (bodyObj.item || bodyObj)) || {};
    if (!item.id) {
      item.id = 'local-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      if (bodyObj) bodyObj.id = item.id;
    }
    item.pending = true;
    q.push({ url: path, body: bodyObj, item: item, ts: Date.now() });
    lsSet(QUEUE_KEY, q);
    /* در کش محتوا هم بنشاند تا همین حالا در فهرست‌ها دیده شود */
    var cached = lsGet(CACHE_CONTENT, null);
    if (cached && cached.data && Array.isArray(cached.data.items) && item) {
      cached.data.items.unshift(item);
      lsSet(CACHE_CONTENT, cached);
    }
    setTimeout(function () { toast('ذخیره شد ✅ — وقتی اینترنت وصل شود خودکار به سرور ارسال می‌شود'); }, 60);
    probe();
    return Promise.resolve(jsonResp(200, { ok: true, data: { pending: true, item: item } }));
  }

  /* ── بازی آنلاین: WebSocket هم به سرور واقعی هدایت شود ── */
  var OrigWS = window.WebSocket;
  function ChessHubWS(url, protocols) {
    try {
      var u = new URL(url, location.href);
      if (u.host === location.host || u.host === REMOTE_HOST) {
        u.protocol = REMOTE.indexOf('https:') === 0 ? 'wss:' : 'ws:';
        u.host = REMOTE_HOST;
        url = u.toString();
      }
    } catch (e) {}
    return protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
  }
  ChessHubWS.prototype = OrigWS.prototype;
  try { window.WebSocket = ChessHubWS; } catch (e) {}

  /* ── لینک‌های بدون پسوند (/analysis → /analysis.html) — فقط در اپِ محلی لازم است ── */
  document.addEventListener('click', function (ev) {
    if (!IN_APP) return;
    try {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (a.target || href.indexOf('/') !== 0 || href.indexOf('/api/') === 0) return;
      var clean = href.split('?')[0].split('#')[0];
      if (clean.indexOf('.') !== -1 || clean === '/') return; // فایل یا ریشه
      ev.preventDefault();
      /* مسیر زیبای درس (/lesson/<id>) → الگوی جدید هش‌دار مثل مقالات و گشایش‌ها */
      var m = clean.match(/^\/lesson\/([^/]+)$/);
      if (m) {
        location.href = '/lessons.html#l=' + encodeURIComponent(m[1]);
        return;
      }
      /* صفحهٔ دانلود اپ‌ها — در اپ با نام فایل واقعی باز می‌شود */
      if (clean === '/app') {
        location.href = '/download-apps.html' + href.slice(clean.length);
        return;
      }
      location.href = clean.replace(/\/+$/, '') + '.html' + href.slice(clean.length);
    } catch (e) {}
  }, true);

  /* ---------- شروع ---------- */
  if (!IN_APP) return; // 🔧 v6.1 — سایت لایو: بدون پروب/کش/نشانگر — همه‌چیز بومی
  snapshotIntoCache();
  function boot() {
    setBadge();          // قبل از پروب: «آفلاین»
    probe(function (okRes) {
      if (okRes) refreshContent();
      keepProbing();
      setInterval(function () { flushQueue(); }, 90 * 1000);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
