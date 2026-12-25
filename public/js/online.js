/* ============================================================
   ♛ ChessHub — کلاینت بازی آنلاین v2.0 (2.30.0 — بازطراحی به سبک chess.com)
   ------------------------------------------------------------
   چیدمان: تخته چپ + پنل راست با Grid Areas، سه تب «بازی جدید / بازی‌ها / بازیکنان»
   • تب بازی جدید: انتخابگر زمان گروهی + شروع بازی + چالش اختصاصی (لینک دعوت خصوصی)
     + بازی با دوست (دعوت مستقیم از فهرست آنلاین‌ها)
   • تب بازی‌ها: روزانه (خالیِ صادقانه) + تاریخچه با جست‌وجوی نام کاربری + تماشای زنده
   • تب بازیکنان: جست‌وجو + وضعیت آنلاین واقعی + دعوت + درخواست‌های دریافتی
   • بازی فعال: فهرست حرکات با کامپوننت عمومی PGNViewer + پیش‌نمایش موقعیت + کنترل‌ها
   • ساعت سرور-محور، لغو/تسلیم/مساوی، قطعی + reconnect، ارقام انگلیسی در کل رابط
   ============================================================ */
(function () {
  "use strict";

  (function applySavedTheme() {
    try {
      const s = JSON.parse(localStorage.getItem("chesshub_settings"));
      if (s && s.theme) document.body.classList.add("theme-" + s.theme);
    } catch (e) {}
  })();

  // 📐 ارقام انگلیسی در کل رابط — طبق استاندارد ChessHub 2.30
  function en(n) { return String(n); }
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ===== وضعیت =====
  let ws = null;
  let authed = false;
  let myProfile = null;
  let myUserId = null;
  let selectedTc = "180+0"; // پیش‌فرض 3+0 — همان پیش‌فرض سیستم فعلی
  let game = null;            // chess.js جاری (وضعیت زنده)
  let previewGame = null;     // وضعیت تاریخی هنگام کلیک روی فهرست حرکات
  let previewPly = 0;         // 0 = زنده؛ >0 = پیش‌نمایش تا این نیم‌حرکت
  let sans = [];              // SAN حرکات
  let uciMoves = [];          // from+to+promo
  let myBoard = null;
  let curGameId = null;
  let myColor = "w";
  let flipped = false;
  let oppInfo = null;
  let lastMove = null;
  let isSpectating = false;
  let spectInfo = null; // {white:{...}, black:{...}} برای تماشا
  let clocks = { w: 180, b: 180 };
  let localTick = null;
  let lastServerClock = 0;
  let lastMoveCount = 0;
  let lastFen = null;
  let posStarted = false;
  let searching = false;
  let pendingInvite = null;
  let lastGameEnd = null;
  let connectRetry = 0;
  let liveUsers = [];   // آنلاین‌های واقعی
  let liveGames = [];   // بازی‌های زنده
  let lbList = [];      // لیدربورد
  let histList = [];    // تاریخچهٔ من
  let histPage = 1;
  const HIST_PAGE = 15;
  let inviteCode = null;
  let histTimer = null;

  const PROFILE_KEY = "chesshub_online_profile";

  // ===== ابزار =====
  function toast(msg) {
    const el = $("olToast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }
  function fmtClock(s) {
    s = Math.max(0, Math.floor(s));
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return en(m) + ":" + en(String(sec).padStart(2, "0"));
  }
  // «180+0» → «3+0» — نمایش دقیقه؛ پروتکل ثانیه می‌ماند
  function tcMinuteStr(code) {
    const parts = String(code).split("+");
    if (parts.length !== 2) return String(code);
    const base = parseInt(parts[0], 10), inc = parseInt(parts[1], 10);
    if (isNaN(base) || isNaN(inc)) return String(code);
    const baseStr = base % 60 === 0 ? String(base / 60) : String(base);
    return baseStr + "+" + String(inc);
  }
  function tcLabel(code) { return code === "custom" ? "سفارشی" : tcMinuteStr(code); }
  function parseTcCode(code) {
    if (code === "custom") {
      const m = Math.max(1, Math.min(120, parseInt($("olCustomMin").value, 10) || 7));
      const i = Math.max(0, Math.min(60, parseInt($("olCustomInc").value, 10) || 0));
      return { base: m * 60, inc: i };
    }
    const p = code.split("+");
    return { base: parseInt(p[0], 10), inc: parseInt(p[1], 10) || 0 };
  }
  function tcIcon(code) {
    const base = parseInt(String(code).split("+")[0], 10) || 0;
    if (base < 180) return "fa-bolt";           // بولت
    if (base <= 600) return "fa-fire";          // بلیتز
    return "fa-gauge-high";                     // رپید/کلاسیک
  }
  function timeFa(dateStr) {
    const d = new Date(dateStr);
    return d.toLocaleDateString("fa-IR") + " · " + en(String(d.getHours()).padStart(2, "0")) + ":" + en(String(d.getMinutes()).padStart(2, "0"));
  }
  function reasonFa(r) {
    return {
      checkmate: "کیش و مات", timeout: "اتمام وقت", resign: "تسلیم", "draw-agreement": "توافق مساوی",
      stalemate: "پات", insufficient: "متریال ناکافی", threefold: "تکرار سه‌باره", fifty: "قانون ۵۰ حرکت",
      disconnect: "قطع اتصال", abort: "لغو", timeoutvsinsufficient: "اتمام وقت",
    }[r] || r;
  }

  function savedProfile() {
    try { return JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch (e) { return null; }
  }
  function storeProfile(p) {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch (e) {}
  }

  // ===== اتصال =====
  function connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    try {
      ws = new WebSocket(proto + "://" + location.host);
    } catch (e) {
      return showOffline();
    }
    ws.onopen = function () {
      connectRetry = 0;
      const saved = savedProfile() || {};
      const g = window.ChessHubProfile && ChessHubProfile.has() ? ChessHubProfile.profile : null;
      const token = (window.ChessHubAuth && ChessHubAuth.token()) || "";
      ws.send(
        JSON.stringify({
          t: "auth",
          token: token,
          userId: token ? null : saved.userId || null,
          name: token ? null : (g && g.name) || saved.name || null,
          avatar: token ? null : (g && g.avatar) || saved.avatar || null,
        })
      );
    };
    ws.onmessage = function (e) {
      let msg = null;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      route(msg);
    };
    ws.onclose = function () {
      authed = false;
      stopLocalTick();
      if (connectRetry < 5) {
        connectRetry++;
        setTimeout(connect, 1500 * connectRetry);
      } else {
        showOffline();
      }
    };
    ws.onerror = function () {};
  }
  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }
  function showOffline() {
    setStatus("اتصال به سرور برقرار نشد", true);
    const page = $("ptabNew");
    if (page && !document.getElementById("offlineBox")) {
      const box = document.createElement("div");
      box.id = "offlineBox";
      box.className = "ol-section";
      box.innerHTML =
        '<div class="ol-section-body show" style="padding-top:0.7rem">' +
        '<div style="font-size:0.76rem;color:var(--ol-red);font-weight:800;margin-bottom:0.5rem"><i class="fas fa-plug-circle-xmark"></i> سرور بازی آنلاین در دسترس نیست</div>' +
        '<button class="ol-btn primary wide" id="retryConn"><i class="fas fa-rotate-right"></i> تلاش مجدد</button>' +
        "</div>";
      page.insertBefore(box, page.firstChild);
      box.querySelector("#retryConn").addEventListener("click", function () {
        box.remove();
        connectRetry = 0;
        connect();
      });
    }
  }

  // ===== مسیریابی پیام‌ها =====
  function route(msg) {
    switch (msg.t) {
      case "authed": return onAuthed(msg.profile);
      case "users": return onUsers(msg.list);
      case "live": return onLive(msg.list);
      case "searching": return setSearching(true, msg.tc);
      case "searchCancelled": return setSearching(false);
      case "gameStart": return onGameStart(msg);
      case "position": return onPosition(msg);
      case "gameEnd": return onGameEnd(msg);
      case "drawOffered": return onDrawOffered();
      case "drawDeclined": return toast("حریف مساوی را رد کرد");
      case "opponentDisconnected": return onOppDisconnect(msg.seconds);
      case "opponentReconnected": return setStatus("حریف وصل شد — بازی ادامه دارد", false);
      case "chat": return addChat(msg.from, msg.text);
      case "challengeIncoming": return onChallengeIncoming(msg);
      case "challengeSent": return toast("دعوت ارسال شد — منتظر پاسخ…");
      case "challengeDeclined": return toast("دعوت رد شد");
      case "challengeFailed": return toast(msg.reason === "playing" ? "این بازیکن در حال بازی است" : "این بازیکن آنلاین نیست");
      case "games": return onMyGames(msg.list);
      case "findGames": return onFindGames(msg);
      case "leaderboard": return onLeaderboard(msg.list);
      case "inviteCreated": return onInviteCreated(msg);
      case "inviteCancelled": return onInviteCancelled();
      case "inviteGone": return onInviteGone(msg);
      case "inviteSelf": return onInviteGone(msg);
      case "spectateStart": return onSpectateStart(msg);
      case "spectateEnd": return;
      case "spectators": return onSpectCount(msg);
      case "error": return onError(msg);
      default: return;
    }
  }
  function onError(msg) {
    if (msg.code === "nameCooldown") {
      const d = new Date(msg.nextChange);
      toast("تغییر نام فقط هر 15 روز — بعدی: " + d.toLocaleDateString("fa-IR"));
    } else {
      toast(msg.msg || "خطا");
      if (msg.fen && game && curGameId === msg.gameId) {
        try { game.load(msg.fen); refreshBoard(); } catch (e) {}
      }
    }
  }

  function onAuthed(profile) {
    authed = true;
    myProfile = profile;
    myUserId = profile.userId;
    try {
      const saved = savedProfile() || {};
      // userId عمومی (pid) فقط برای شناسایی در لیست‌هاست؛ کلید خصوصی مهمان (guestKey) جداست و فقط برای خودش می‌آید
      if (profile.guestKey) saved.userId = profile.guestKey;
      if (!saved.name) saved.name = profile.name;
      if (!saved.avatar) saved.avatar = profile.avatar;
      storeProfile(saved);
    } catch (e) {}
    renderMyProfile();
    if (!curGameId) setStatus("آماده — از تب «بازی جدید» شروع کن", false);
    const g = window.ChessHubProfile && ChessHubProfile.has() ? ChessHubProfile.profile : null;
    if (g && profile.name !== g.name) {
      send({ t: "updateProfile", name: g.name, avatar: g.avatar || profile.avatar });
    }
    if (!myProfile.name && !g) openModal("profileModal");

    // 🎮 پشتیبانِ پیوستن خودکار پس از رفرش
    if (connect._resumeTimer) clearTimeout(connect._resumeTimer);
    connect._gotGame = false;
    connect._resumeTimer = setTimeout(function () {
      if (connect._gotGame || !authed) return;
      let lastGame = null;
      try { lastGame = sessionStorage.getItem("chesshub_last_game"); } catch (e) {}
      if (lastGame && !curGameId) send({ t: "resume", gameId: lastGame });
    }, 1200);

    // 🔗 لینک دعوت در URL؟ → پیوستن خودکار
    try {
      const u = new URL(location.href);
      const code = u.searchParams.get("invite");
      if (code && !curGameId) {
        send({ t: "joinInvite", code: code });
        u.searchParams.delete("invite");
        history.replaceState(null, "", u.pathname + (u.searchParams.toString() ? "?" + u.searchParams.toString() : ""));
      }
      // 📺 لینک تماشای مستقیم بازی زنده (از کادر «بازی‌های زنده» صفحهٔ اصلی)
      const spectId = u.searchParams.get("spectate");
      if (spectId && !curGameId) {
        send({ t: "spectate", gameId: spectId });
        u.searchParams.delete("spectate");
        history.replaceState(null, "", u.pathname + (u.searchParams.toString() ? "?" + u.searchParams.toString() : ""));
      }
    } catch (e) {}

    send({ t: "listUsers" });
    send({ t: "listLive" });
    send({ t: "leaderboard" });
    send({ t: "myGames" });
  }

  function renderMyProfile() {
    if (!myProfile) return;
    $("myName").textContent = myProfile.name;
    $("myRating").textContent = en(myProfile.rating);
    $("myStats").innerHTML =
      "<span><i class='fas fa-circle-check' style='color:#26825a'></i> " + en(myProfile.wins || 0) + "</span>" +
      "<span><i class='fas fa-circle-xmark' style='color:#d64545'></i> " + en(myProfile.losses || 0) + "</span>" +
      "<span><i class='fas fa-equals' style='color:#5b6577'></i> " + en(myProfile.draws || 0) + "</span>";
    setAvatarImg($("myAvatar"), myProfile.avatar);
    setAvatarImg($("meAvatar2"), myProfile.avatar);
    $("meName2").textContent = myProfile.name;
  }
  function setAvatarImg(el, url) {
    /* پنل آنلاین همیشه «آدمک» استاندارد — بدون عکس/تزئین اضافه (خواستهٔ مدیریت) */
    void url;
    if (el) el.innerHTML = '<i class="fas fa-user"></i>';
  }

  // ===== مودال‌ها =====
  function openModal(id) { $(id).classList.add("open"); }
  function closeModal(id) { $(id).classList.remove("open"); }

  function buildAvatarPicker(containerId, cb) {
    const wrap = $(containerId);
    wrap.innerHTML = "";
    for (let i = 1; i <= 8; i++) {
      const img = document.createElement("img");
      img.src = "images/avatars/" + i + ".jpg";
      img.alt = "آواتار " + i;
      img.onerror = function () {
        this.onerror = null;
        this.src = window.chFb(String(i));
      };
      img.addEventListener("click", function () {
        wrap.querySelectorAll("img").forEach(function (x) { x.classList.remove("active"); });
        this.classList.add("active");
        cb(this.src);
      });
      wrap.appendChild(img);
    }
  }

  function updateOlStats() {
    const a = document.getElementById("olStatUsers");
    const b = document.getElementById("olStatLive");
    if (a) a.textContent = en(liveUsers.length + 1);
    if (b) b.textContent = en(liveGames.length);
  }

  // ===== تب‌ها =====
  function switchPtab(tab) {
    document.querySelectorAll(".ol-ptab").forEach(function (x) {
      x.classList.toggle("active", x.dataset.ptab === tab);
    });
    $("ptabNew").style.display = tab === "new" ? "" : "none";
    $("ptabGames").style.display = tab === "games" ? "" : "none";
    $("ptabPlayers").style.display = tab === "players" ? "" : "none";
    if (tab === "games") { renderHistoryPage(); }
    if (tab === "players") { renderPlayersPage(); }
  }
  function switchSubtab(sub) {
    document.querySelectorAll(".ol-subtab").forEach(function (x) {
      x.classList.toggle("active", x.dataset.subtab === sub);
    });
    $("subDaily").style.display = sub === "daily" ? "" : "none";
    $("subHist").style.display = sub === "hist" ? "" : "none";
    $("subWatch").style.display = sub === "watch" ? "" : "none";
    if (sub === "watch") { renderWatchList(); }
  }

  // ===== فهرست آنلاین‌ها (دادهٔ خام) =====
  function onUsers(list) {
    liveUsers = list || [];
    updateOlStats();
    renderFriendList();
    renderPlayersPage();
  }
  function onLive(list) {
    liveGames = list || [];
    updateOlStats();
    renderWatchList();
  }
  function onLeaderboard(list) {
    lbList = list || [];
    renderPlayersPage();
  }

  // ════════ تب بازی جدید ════════
  function renderFriendList() {
    const box = $("olFriendList");
    if (!box || $("ptabNew").style.display === "none") return;
    const free = liveUsers.filter(function (u) { return u.userId !== myUserId && !u.playing; });
    if (!free.length) {
      box.innerHTML = '<div class="ol-empty">الان دوستِ آنلاینی نیست — هر وقت وارد شوند همین‌جا می‌بینیشان.</div>';
      return;
    }
    box.innerHTML = "";
    free.forEach(function (u) {
      const div = document.createElement("div");
      div.className = "ol-row";
      div.innerHTML =
        '<div class="mini-av">' + (u.avatar ? '<img src="' + esc(u.avatar) + '" onerror="this.remove()">' : '<i class="fas fa-user"></i>') + "</div>" +
        '<div class="ol-row-main"><div class="ol-row-title">' + esc(u.name) + "</div>" +
        '<div class="ol-row-sub"><span class="ol-online-dot"></span> ریتینگ ' + en(u.rating) + "</div></div>" +
        '<button class="ol-btn sm primary"><i class="fas fa-paper-plane"></i> دعوت</button>';
      div.querySelector("button").addEventListener("click", function (e) {
        e.stopPropagation();
        send({ t: "challenge", target: u.userId, tc: currentTc() });
      });
      box.appendChild(div);
    });
  }

  // 🔗 چالش اختصاصی — لینک دعوت خصوصی
  function onInviteCreated(msg) {
    inviteCode = msg.code;
    const link = location.origin + "/online?invite=" + msg.code;
    $("olInviteBox").style.display = "";
    $("olInviteLink").textContent = link;
    $("olInviteStatus").className = "ol-invite-status";
    $("olInviteStatus").innerHTML =
      '<i class="fas fa-hourglass-half"></i> در انتظار حریف — لینک ۳۰ دقیقه اعتبار دارد و فقط یک‌بار مصرف است';
    toast("لینک دعوت ساخته شد");
  }
  function onInviteCancelled() {
    inviteCode = null;
    $("olInviteBox").style.display = "none";
    toast("دعوت لغو شد");
  }
  function onInviteGone(msg) {
    inviteCode = null;
    $("olInviteBox").style.display = "";
    $("olInviteLink").textContent = "—";
    $("olInviteStatus").className = "ol-invite-status gone";
    $("olInviteStatus").innerHTML = '<i class="fas fa-circle-exclamation"></i> ' + (msg.msg || "این دعوت‌نامه معتبر نیست");
    toast(msg.msg || "دعوت‌نامه معتبر نیست");
  }
  function copyText(text, okMsg) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text)
        .then(function () { toast(okMsg || "کپی شد"); })
        .catch(function () { fallbackCopy(text, okMsg); });
    } else {
      fallbackCopy(text, okMsg);
    }
  }
  function fallbackCopy(text, okMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast(okMsg || "کپی شد"); } catch (e) { toast("کپی نشد"); }
    ta.remove();
  }

  // ════════ تب بازی‌ها ════════
  function renderHistoryPage() {
    // با هر ورود به تب، تاریخچهٔ تازه از سرور
    send({ t: "myGames" });
    if (histTimer) { clearTimeout(histTimer); histTimer = null; }
    renderHistRows();
  }
  function onMyGames(list) {
    histList = list || [];
    if (!String($("olHistSearch").value || "").trim()) {
      histPage = 1;
      renderHistRows();
    }
  }
  function onFindGames(msg) {
    if (String($("olHistSearch").value || "").trim() !== (msg.query || "")) return;
    histList = msg.list || [];
    histPage = 1;
    renderHistRows();
  }
  /* 🔧 v6.7 — ساخت PGN از حرکات UCI برای دکمهٔ دانلود تاریخچه */
  function uciToPgn(g, wName, bName) {
    try {
      const cg = new Chess();
      (g.moves || []).forEach(function (m) {
        if (!m || m.length < 4) return;
        cg.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m.length > 4 ? m[4] : undefined });
      });
      const d = new Date(g.date || Date.now());
      const hdr = '[Event "ChessHub — بازی آنلاین"]\n[Site "ChessHub"]\n[Date "' +
        d.getFullYear() + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + String(d.getDate()).padStart(2, "0") + '"]\n' +
        '[White "' + wName + '"]\n[Black "' + bName + '"]\n[Result "' + (g.result || "*") + '"]\n\n';
      return hdr + (cg.pgn({ maxWidth: 80, newline: "\n" }) || "") + " " + (g.result || "*");
    } catch (e0) { return ""; }
  }
  function downloadPgnFile(pgn, name) {
    if (!pgn) return;
    const blob = new Blob([pgn], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name || "chesshub-online-game.pgn";
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function resultForMe(g) {
    const won = (g.myColor === "w" && g.result === "1-0") || (g.myColor === "b" && g.result === "0-1");
    const draw = g.result === "1/2-1/2" || g.result === "*";
    return draw ? "draw" : won ? "win" : "loss";
  }
  function renderHistRows() {
    const box = $("olGameList");
    const q = String($("olHistSearch").value || "").trim();
    if (!histList.length) {
      box.innerHTML = q
        ? '<div class="ol-empty"><i class="fas fa-magnifying-glass"></i> بازی‌ای با نام «' + esc(q) + "» پیدا نشد</div>"
        : '<div class="ol-empty">هنوز بازی آنلاینی ثبت نشده — اولین بازی را از تب «بازی جدید» شروع کن!</div>';
      $("olHistMore").style.display = "none";
      return;
    }
    const shown = histList.slice(0, histPage * HIST_PAGE);
    box.innerHTML = "";
    shown.forEach(function (g) {
      const isMine = typeof g.myColor === "string";
      const wName = isMine ? (g.myColor === "w" ? (myProfile ? myProfile.name : "من") : g.opponent.name) : g.white.name;
      const bName = isMine ? (g.myColor === "b" ? (myProfile ? myProfile.name : "من") : g.opponent.name) : g.black.name;
      const wRating = isMine ? (g.myColor === "w" ? (myProfile ? myProfile.rating : 0) : g.opponent.rating) : g.white.rating;
      const bRating = isMine ? (g.myColor === "b" ? (myProfile ? myProfile.rating : 0) : g.opponent.rating) : g.black.rating;
      const div = document.createElement("div");
      div.className = "ol-row";
      const resBadge = isMine
        ? '<span class="ol-res ' + resultForMe(g) + '">' + ({ win: "برد", loss: "باخت", draw: "مساوی" }[resultForMe(g)]) + "</span>" +
          (typeof g.myDelta === "number" && g.myDelta !== 0 ? '<span class="ol-delta ' + (g.myDelta > 0 ? "pos" : "neg") + '">' + (g.myDelta > 0 ? "+" : "") + en(g.myDelta) + "</span>" : "")
        : '<span class="ol-res ' + (g.result === "1-0" ? "win" : g.result === "0-1" ? "loss" : "draw") + '">' +
          (g.result === "1-0" ? "1-0" : g.result === "0-1" ? "0-1" : "½") + "</span>";
      div.innerHTML =
        '<div class="mini-av"><i class="fas fa-chess-pawn"></i></div>' +
        '<div class="ol-row-main">' +
          '<div class="ol-row-title" style="direction:ltr;text-align:right">' + esc(wName) + " <small style='color:var(--ol-dim)'>" + en(wRating) + "</small>" +
          " · ⚫ " + esc(bName) + " <small style='color:var(--ol-dim)'>" + en(bRating) + "</small></div>" +
          '<div class="ol-row-sub"><i class="fas ' + tcIcon(g.tc) + ' ol-tc-ic"></i> <span class="ol-tc-code">' + tcMinuteStr(g.tc) + "</span> · " +
          timeFa(g.date) + " · " + reasonFa(g.reason) +
          (isMine ? "" : ' <span class="ol-private-note">حرکات خصوصی</span>') + "</div>" +
        "</div>" +
        '<div class="ol-row-side">' + resBadge +
        (isMine && g.moves && g.moves.length ? '<button type="button" class="ol-row-act ol-row-review" title="مرور بازی"><i class="fas fa-chess-knight"></i></button>' : "") +
        (isMine && g.moves && g.moves.length ? '<button type="button" class="ol-row-act ol-row-dl" title="دانلود PGN"><i class="fas fa-download"></i></button>' : "") +
        "</div>";
      if (isMine && g.moves && g.moves.length) {
        div.addEventListener("click", function () {
          window.GameReview.open({
            moves: g.moves || [],
            white: wName,
            black: bName,
            title: "بازی آنلاین ChessHub",
            subtitle: "برابر " + (g.opponent ? g.opponent.name : "") + " — " + tcMinuteStr(g.tc),
            result: g.result,
          });
        });
        div.querySelector(".ol-row-review").addEventListener("click", function (ev) {
          ev.stopPropagation();
          window.GameReview.open({
            moves: g.moves || [],
            white: wName,
            black: bName,
            title: "بازی آنلاین ChessHub",
            subtitle: "برابر " + (g.opponent ? g.opponent.name : "") + " — " + tcMinuteStr(g.tc),
            result: g.result,
          });
        });
        div.querySelector(".ol-row-dl").addEventListener("click", function (ev) {
          ev.stopPropagation();
          downloadPgnFile(uciToPgn(g, wName, bName), "chesshub-online-" + (g.gameId || "game") + ".pgn");
        });
      } else {
        div.style.cursor = "default";
        div.title = "برای حفظ حریم خصوصی، حرکات بازی‌های دیگران قابل مرور نیست";
      }
      box.appendChild(div);
    });
    $("olHistMore").style.display = shown.length < histList.length ? "" : "none";
  }

  function renderWatchList() {
    const box = $("olWatchList");
    if (!box || $("subWatch").style.display === "none") return;
    if (!liveGames.length) {
      box.innerHTML = '<div class="ol-empty">الان هیچ بازی در جریانی نیست — وقتی بازی‌ای شروع شود همین‌جا ظاهر می‌شود.</div>';
      return;
    }
    box.innerHTML = "";
    liveGames.forEach(function (g) {
      const div = document.createElement("div");
      div.className = "ol-row";
      div.innerHTML =
        '<div class="mini-av"><i class="fas fa-tv"></i></div>' +
        '<div class="ol-row-main">' +
          '<div class="ol-row-title" style="direction:ltr;text-align:right">⚪ ' + esc(g.white.name) + " <small>" + en(g.white.rating || 0) + "</small> · ⚫ " + esc(g.black.name) + " <small>" + en(g.black.rating || 0) + "</small></div>" +
          '<div class="ol-row-sub"><i class="fas ' + tcIcon(g.tc) + ' ol-tc-ic"></i> <span class="ol-tc-code">' + tcMinuteStr(g.tc) + "</span> · حرکت " + en(g.moveCount) + " · <i class=\"fas fa-eye\"></i> " + en(g.spectators) + "</div>" +
        "</div>" +
        '<div class="ol-row-side"><span class="ol-res live">زنده</span><span class="ol-watch-chip"><i class="fas fa-tv"></i> تماشا</span></div>';
      div.addEventListener("click", function () {
        send({ t: "spectate", gameId: g.gameId });
      });
      box.appendChild(div);
    });
  }

  // ════════ تب بازیکنان ════════
  function renderPlayersPage() {
    const box = $("olPlayersList");
    if (!box || $("ptabPlayers").style.display === "none") return;
    const q = String($("olPlayerSearch").value || "").trim().toLowerCase();
    // برترین‌ها = همهٔ بازیکنان ریتینگ‌دار (پایگاه واقعی) — وضعیت آنلاین فقط از فهرست زندهٔ سرور
    const onlineMap = {};
    liveUsers.forEach(function (u) { onlineMap[u.userId] = u; });
    let pool = lbList.map(function (p) {
      const online = onlineMap[p.userId];
      return {
        userId: p.userId, name: p.name, avatar: p.avatar, rating: p.rating,
        wins: p.wins, losses: p.losses, draws: p.draws,
        online: !!online, playing: online ? online.playing : false,
      };
    });
    // آنلاین‌هایی که هنوز بازی ریتینگ‌دار ندارند هم دیده شوند
    liveUsers.forEach(function (u) {
      if (!pool.some(function (p) { return p.userId === u.userId; })) {
        pool.push({ userId: u.userId, name: u.name, avatar: u.avatar, rating: u.rating, wins: 0, losses: 0, draws: 0, online: true, playing: u.playing });
      }
    });
    if (q) pool = pool.filter(function (p) { return String(p.name || "").toLowerCase().indexOf(q) >= 0; });
    pool.sort(function (a, b) {
      return (b.online ? 1 : 0) - (a.online ? 1 : 0) || b.rating - a.rating;
    });
    if (!pool.length) {
      box.innerHTML = '<div class="ol-empty">' + (q ? "بازیکنی با این نام پیدا نشد" : "هنوز بازیکنی ثبت نشده") + "</div>";
      return;
    }
    box.innerHTML = "";
    pool.slice(0, 60).forEach(function (p) {
      const isMe = p.userId === myUserId;
      const div = document.createElement("div");
      div.className = "ol-row";
      div.innerHTML =
        '<div class="mini-av">' + (p.avatar ? '<img src="' + esc(p.avatar) + '" onerror="this.remove()">' : '<i class="fas fa-user"></i>') + "</div>" +
        '<div class="ol-row-main"><div class="ol-row-title">' + esc(p.name) + (isMe ? ' <span class="ol-badge-free">تو</span>' : "") + "</div>" +
        '<div class="ol-row-sub">' + (p.online ? '<span class="ol-online-dot"></span> آنلاین' : '<span class="ol-offline-dot"></span> آفلاین') +
        " · ریتینگ " + en(p.rating) + " · " + en(p.wins) + "/" + en(p.losses) + "/" + en(p.draws) + "</div></div>" +
        '<div class="ol-row-side">' +
        (p.playing ? '<span class="ol-badge-playing">در حال بازی</span>' : "") +
        (!isMe && p.online && !p.playing ? '<button class="ol-btn sm primary"><i class="fas fa-paper-plane"></i> دعوت</button>' : "") +
        "</div>";
      const btn = div.querySelector("button");
      if (btn) {
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          send({ t: "challenge", target: p.userId, tc: currentTc() });
        });
      }
      box.appendChild(div);
    });
  }

  // درخواست‌های بازی دریافتی — ردیف در تب بازیکنان + مودال
  function renderPendingRequest() {
    const head = $("olReqHead");
    const list = $("olReqList");
    if (!pendingInvite) {
      head.style.display = "none";
      list.innerHTML = "";
      return;
    }
    head.style.display = "";
    list.innerHTML = "";
    const div = document.createElement("div");
    div.className = "ol-row";
    div.style.borderColor = "rgba(214,158,46,0.45)";
    div.innerHTML =
      '<div class="mini-av">' + (pendingInvite.from.avatar ? '<img src="' + esc(pendingInvite.from.avatar) + '" onerror="this.remove()">' : '<i class="fas fa-user"></i>') + "</div>" +
      '<div class="ol-row-main"><div class="ol-row-title">' + esc(pendingInvite.from.name) + "</div>" +
      '<div class="ol-row-sub">دعوت به بازی <span class="ol-tc-code">' + tcMinuteStr(pendingInvite.tc.base + "+" + pendingInvite.tc.inc) + "</span></div></div>" +
      '<div class="ol-row-side">' +
        '<button class="ol-btn sm primary" data-act="accept"><i class="fas fa-check"></i> پذیرش</button>' +
        '<button class="ol-btn sm danger" data-act="decline"><i class="fas fa-xmark"></i> رد</button>' +
      "</div>";
    div.querySelector('[data-act="accept"]').addEventListener("click", function () {
      send({ t: "challengeResp", id: pendingInvite.id, accept: true });
      pendingInvite = null;
      renderPendingRequest();
      closeModal("inviteModal");
    });
    div.querySelector('[data-act="decline"]').addEventListener("click", function () {
      send({ t: "challengeResp", id: pendingInvite.id, accept: false });
      pendingInvite = null;
      renderPendingRequest();
      closeModal("inviteModal");
    });
    list.appendChild(div);
  }
  function onChallengeIncoming(msg) {
    pendingInvite = msg;
    $("inviteText").innerHTML =
      "<b>" + esc(msg.from.name) + "</b> (ریتینگ " + en(msg.from.rating) + ") دعوتت کرده به یک بازی" +
      " <b dir='ltr'>" + tcMinuteStr(msg.tc.base + "+" + msg.tc.inc) + "</b>. می‌پذیری؟";
    renderPendingRequest();
    openModal("inviteModal");
  }
  function onDrawOffered() {
    openModal("drawModal");
  }

  // ===== تخته =====
  // یک نمونهٔ تخته برای همهٔ حالت‌ها (پیش‌نمایش شروع / بازی / تماشا)
  function boardGame() {
    if (previewPly > 0 && previewGame) return previewGame;
    if (game) return game;
    return previewGame; // حالت «بازی جدید» — موقعیت شروع برای پیش‌نمایش
  }
  function createBoardInstance() {
    if (myBoard) { try { myBoard.destroy(); } catch (e) {} }
    myBoard = ChessBoardUI.create({
      boardEl: $("olBoard"),
      arrowsEl: $("olArrows"), /* 🔧 v6.2 — فلش لایچز (کلیک راست) در بازی آنلاین */
      getGame: function () { return boardGame(); },
      canMove: function () {
        return !isSpectating && authed && game && previewPly === 0 && !game.game_over() && game.turn() === myColor;
      },
      userColor: function () { return myColor; },
      orientation: function () {
        const base = myColor === "b" ? "b" : "w";
        return flipped ? (base === "w" ? "b" : "w") : base;
      },
      onAttempt: function (from, to, promo) {
        const mv = game.move({ from: from, to: to, promotion: promo || "q" });
        if (!mv) return false;
        send({ t: "move", gameId: curGameId, from: from, to: to, promotion: promo || "q" });
        lastMove = { from: mv.from, to: mv.to };
        // نکته: SAN در onPosition از پخش سرور ثبت می‌شود — اینجا دوبل ثبت نمی‌کنیم
        renderMovesList();
        refreshBoard();
        return true;
      },
    });
    myBoard.build();
  }
  function buildPreviewBoard() {
    // حالت «بازی جدید»: موقعیت شروع، بدون امکان حرکت
    game = null;
    previewGame = new Chess();
    previewPly = 0;
    sans = [];
    uciMoves = [];
    lastMove = null;
    createBoardInstance();
    myBoard.render({});
  }
  function recordMove(mv) {
    sans.push(mv.san);
    uciMoves.push(mv.from + mv.to + (mv.promotion || ""));
  }
  function refreshBoard() {
    if (!myBoard) return;
    const lm = previewPly > 0 && previewGame
      ? (uciMoves[previewPly - 1] ? { from: uciMoves[previewPly - 1].slice(0, 2), to: uciMoves[previewPly - 1].slice(2, 4) } : null)
      : lastMove;
    myBoard.render({ lastMove: lm });
  }

  // ===== فهرست حرکات — کامپوننت عمومی PGNViewer =====
  function renderMovesList() {
    const wrap = $("olMoves");
    if (!wrap) return;
    if (!sans.length) {
      wrap.innerHTML = '<div class="ol-moves-empty">هنوز حرکتی زده نشده</div>';
      return;
    }
    if (!window.PGNViewer) {
      // احتیاط بدون کامپوننت
      wrap.innerHTML = "";
      for (let i = 0; i < sans.length; i += 2) {
        const row = document.createElement("div");
        row.className = "pgn-moverow";
        let html = "<b style='color:var(--ol-dim)'>" + en(i / 2 + 1) + ".</b> " + esc(sans[i]);
        if (sans[i + 1]) html += " " + esc(sans[i + 1]);
        row.innerHTML = html;
        wrap.appendChild(row);
      }
      wrap.scrollTop = wrap.scrollHeight;
      return;
    }
    const shownPly = previewPly > 0 ? previewPly : sans.length;
    window.PGNViewer.render(wrap, {
      moves: sans,
      currentPly: shownPly,
      showResult: curGameId && lastGameEnd && lastGameEnd.gameId === curGameId && lastGameEnd.result ? lastGameEnd.result : null,
      onGoTo: function (ply) {
        // 🎯 data-ply صفرمبناست → تعداد نیم‌حرکت‌های نمایش‌داده‌شده = ply + 1
        const shown = ply + 1;
        if (shown >= sans.length) {
          previewPly = 0; // زنده
          previewGame = null;
        } else {
          previewPly = shown;
          previewGame = new Chess();
          for (let i = 0; i < shown; i++) {
            try { previewGame.move(uciMoves[i]); } catch (e) { break; }
          }
        }
        renderMovesList();
        refreshBoard();
        setStatusPreview();
      },
    });
    const cur = wrap.querySelector(".pgn-move.cur");
    if (cur) {
      try {
        const boxRect = wrap.getBoundingClientRect();
        const elRect = cur.getBoundingClientRect();
        const target = wrap.scrollTop + (elRect.top - boxRect.top) - (wrap.clientHeight - elRect.height) / 2;
        wrap.scrollTop = Math.max(0, Math.min(target, Math.max(0, wrap.scrollHeight - wrap.clientHeight)));
      } catch (e) {}
    }
  }
  function setStatusPreview() {
    if (previewPly > 0) {
      setStatus("مرحلهٔ " + en(Math.ceil(previewPly / 2)) + " از " + en(sans.length) + " نیم‌حرکت — برای بازگشت به بازی زنده آخرین حرکت را بزن", false);
    }
  }

  // ===== بازی =====
  function onGameStart(msg) {
    if (connect._resumeTimer) { clearTimeout(connect._resumeTimer); connect._resumeTimer = null; }
    connect._gotGame = true;
    closeModal("inviteModal");
    pendingInvite = null;
    renderPendingRequest();
    setSearching(false);
    inviteCode = null;
    $("olInviteBox").style.display = "none";
    lastMoveCount = 0;
    lastFen = null;
    curGameId = msg.gameId;
    myColor = msg.color;
    oppInfo = msg.opp;
    isSpectating = false;
    spectInfo = null;
    previewPly = 0;
    previewGame = null;
    sans = [];
    uciMoves = [];
    game = new Chess();
    if (msg.reconnect && msg.moves && msg.moves.length) {
      // 🔄 ادامه بعد از رفرش — بازسازی کامل فهرست حرکات از دادهٔ سرور
      for (let i = 0; i < msg.moves.length; i++) {
        const u = msg.moves[i];
        try {
          const mv = game.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" });
          if (mv) recordMove(mv);
        } catch (e) { break; }
      }
      const lastU = msg.moves[msg.moves.length - 1];
      lastMove = { from: lastU.slice(0, 2), to: lastU.slice(2, 4) };
      lastMoveCount = msg.moves.length;
      lastFen = game.fen();
      posStarted = true;
    } else if (msg.fen && msg.fen !== "start") {
      game.load(msg.fen);
      lastMove = null;
    } else {
      lastMove = null;
    }
    if (msg.clocks) clocks = { w: msg.clocks.w, b: msg.clocks.b };
    lastServerClock = Date.now();
    if (!(msg.reconnect && msg.moves && msg.moves.length)) posStarted = false;
    lastFen = game.fen(); // 🎯 مبنای استخراج SAN حرکت اول در onPosition
    lastGameEnd = null;

    try {
      sessionStorage.setItem("chesshub_last_game", msg.gameId);
      sessionStorage.setItem("chesshub_ingame", "1");
    } catch (e) {}

    // پنل → حالت بازی فعال
    $("olPTabs").style.display = "none";
    ["ptabNew", "ptabGames", "ptabPlayers"].forEach(function (id) { $(id).style.display = "none"; });
    $("olLivePanel").style.display = "";
    $("olSpectHud").classList.remove("show");
    $("olExitSpectate").style.display = "none";
    $("olChatReadonly").style.display = "none";
    $("olChatForm").style.display = "flex";
    $("olChatLog").innerHTML = "";
    $("olMovesTc").textContent = tcMinuteStr(msg.tc.base + "+" + msg.tc.inc);

    // اطلاعات بازیکن‌ها
    $("oppName").textContent = oppInfo ? oppInfo.name : "حریف";
    $("oppRating").textContent = oppInfo ? "ریتینگ " + en(oppInfo.rating) : "";
    setAvatarImg($("oppAvatar"), oppInfo ? oppInfo.avatar : null);
    $("meColorLabel").textContent = myColor === "w" ? "مهره‌های سفید" : "مهره‌های سیاه";
    $("oppClock").textContent = fmtClock(msg.tc.base);
    $("meClock").textContent = fmtClock(msg.tc.base);

    updateActionButtons(0);
    createBoardInstance();
    renderMovesList();

    setStatus(msg.reconnect ? "ادامه‌ی بازی پس از قطعی — نوبت " + (game.turn() === myColor ? "تو" : "حریف") : "شروع بازی! مهره‌های " + (myColor === "w" ? "سفید" : "سیاه") + " با توست", false);
    startLocalTick();
    renderMyProfile();
  }

  // ===== 📺 تماشای زنده =====
  function onSpectateStart(msg) {
    isSpectating = true;
    curGameId = msg.gameId;
    myColor = "w";
    spectInfo = { white: msg.white, black: msg.black };
    oppInfo = msg.black;
    previewPly = 0;
    previewGame = null;
    sans = [];
    uciMoves = [];
    game = new Chess();
    lastMove = null;
    clocks = { w: msg.tc.base, b: msg.tc.base };
    lastServerClock = Date.now();
    posStarted = (msg.moveCount || 0) > 0;
    lastGameEnd = null;

    $("olPTabs").style.display = "none";
    ["ptabNew", "ptabGames", "ptabPlayers"].forEach(function (id) { $(id).style.display = "none"; });
    $("olLivePanel").style.display = "";
    $("olSpectHud").classList.add("show");
    $("olSpectCount").textContent = en(msg.spectators || 0);
    $("olGameActions").style.display = "none";
    $("olChatForm").style.display = "none";
    $("olChatReadonly").style.display = "";
    $("olExitSpectate").style.display = "";
    $("olMovesTc").textContent = tcMinuteStr(msg.tc.base + "+" + msg.tc.inc);

    $("oppName").textContent = msg.black ? msg.black.name : "سیاه";
    $("oppRating").textContent = "مهره‌های سیاه" + (msg.black ? " — ریتینگ " + en(msg.black.rating || 0) : "");
    setAvatarImg($("oppAvatar"), msg.black ? msg.black.avatar : null);
    $("meName2").textContent = msg.white ? msg.white.name : "سفید";
    $("meColorLabel").textContent = "مهره‌های سفید" + (msg.white ? " — ریتینگ " + en(msg.white.rating || 0) : "");
    setAvatarImg($("meAvatar2"), msg.white ? msg.white.avatar : null);
    $("oppClock").textContent = fmtClock(msg.tc.base);
    $("meClock").textContent = fmtClock(msg.tc.base);

    createBoardInstance();
    renderMovesList();
    setStatus("در حال تماشای زنده — " + (msg.white ? msg.white.name : "سفید") + " در برابر " + (msg.black ? msg.black.name : "سیاه"), false);
    startLocalTick();
  }
  function onSpectCount(msg) {
    const el = $("olSpectCount");
    if (el && typeof msg.n === "number") el.textContent = en(msg.n);
  }

  function updateActionButtons(moveCount) {
    const n = typeof moveCount === "number" ? moveCount : (game ? game.history().length : 0);
    const iAmBlack = myColor === "b";
    let showAbort = false, showResign = false, showDraw = false;
    if (n === 0) {
      showAbort = true;
    } else if (n === 1) {
      showAbort = iAmBlack;
      showResign = !iAmBlack; showDraw = !iAmBlack;
    } else {
      showResign = true; showDraw = true;
    }
    $("olAbortBtn").style.display = showAbort ? "" : "none";
    $("olResignBtn").style.display = showResign ? "" : "none";
    $("olDrawBtn").style.display = showDraw ? "" : "none";
  }

  function fenPieceCount(fen) {
    let n = 0;
    for (const ch of fen.split(" ")[0]) {
      if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) n++;
    }
    return n;
  }

  function onPosition(msg) {
    if (msg.gameId !== curGameId) return;
    const prevCount = lastMoveCount;
    const prevFen = lastFen;
    // استخراج SAN حرکت جدید برای فهرست حرکات
    if ((msg.moveCount || 0) > prevCount && prevFen && msg.lastMove) {
      try {
        const tmp = new Chess(prevFen);
        const mv = tmp.move({ from: msg.lastMove.from, to: msg.lastMove.to, promotion: (msg.lastMove.promotion || "q") });
        if (mv) { sans.push(mv.san); uciMoves.push(mv.from + mv.to + (mv.promotion || "")); }
      } catch (e) {}
    }
    try {
      if (msg.fen && game && game.fen() !== msg.fen) game.load(msg.fen);
    } catch (e) {}
    if (msg.lastMove) lastMove = msg.lastMove;
    clocks = { w: msg.clocks.w, b: msg.clocks.b };
    lastServerClock = Date.now();
    posStarted = (msg.moveCount || 0) > 0;
    lastMoveCount = msg.moveCount || 0;
    lastFen = game.fen();
    // حرکت جدید → پیش‌نمایش بسته شود و زنده شود
    if (previewPly > 0) {
      previewPly = 0;
      previewGame = null;
    }
    refreshBoard();
    if ((msg.moveCount || 0) > prevCount && prevFen && window.ChessHub) {
      const captured = fenPieceCount(game.fen()) < fenPieceCount(prevFen);
      ChessHub.Sound.play(game.in_check() ? "check" : captured ? "capture" : "move");
    }
    updateClockUI();
    updateActionButtons(msg.moveCount || 0);
    renderMovesList();
    if (typeof msg.reconnectIn === "number" && msg.reconnectIn > 0) {
      setStatus("حریف قطع شد — " + en(Math.ceil(msg.reconnectIn)) + " ثانیه تا برد تو…", true);
    } else if (typeof msg.abortIn === "number" && msg.abortIn > 0 && (msg.moveCount || 0) < 2 && !isSpectating) {
      setStatus("اگر نوبت‌دار تا " + en(Math.ceil(msg.abortIn)) + " ثانیه حرکت نکند، بازی خودکار لغو می‌شود", true);
    } else if (!game.game_over()) {
      if (isSpectating) {
        setStatus(posStarted ? "نوبت " + (game.turn() === "w" ? "سفید" : "سیاه") + (game.in_check() ? " — کیش!" : "") : "در انتظار شروع بازی…", false);
      } else {
        setStatus("نوبت " + (game.turn() === myColor ? "تو" : "حریف") + (game.in_check() ? " — کیش!" : ""), false);
      }
    }
  }

  function updateClockUI() {
    const elapsed = posStarted ? (Date.now() - lastServerClock) / 1000 : 0;
    const turn = game ? game.turn() : "w";
    const wLeft = Math.max(0, clocks.w - (turn === "w" ? elapsed : 0));
    const bLeft = Math.max(0, clocks.b - (turn === "b" ? elapsed : 0));
    const my = myColor === "w" ? wLeft : bLeft;
    const op = myColor === "w" ? bLeft : wLeft;
    $("meClock").textContent = fmtClock(my);
    $("oppClock").textContent = fmtClock(op);
    $("meClock").classList.toggle("active", game && game.turn() === myColor);
    $("oppClock").classList.toggle("active", game && game.turn() !== myColor);
    $("meClock").classList.toggle("low", my < 10 && game && game.turn() === myColor);
    $("oppClock").classList.toggle("low", op < 10 && game && game.turn() !== myColor);
  }
  function startLocalTick() {
    stopLocalTick();
    localTick = setInterval(updateClockUI, 300);
  }
  function stopLocalTick() {
    if (localTick) { clearInterval(localTick); localTick = null; }
  }

  function setStatus(txt, danger) {
    const st = $("olStatus");
    st.textContent = txt;
    st.classList.toggle("danger", !!danger);
  }
  function onOppDisconnect(seconds) {
    let left = seconds;
    setStatus("حریف قطع شد — اگر تا " + en(seconds) + " ثانیه برنگردد برنده‌ای", true);
    const iv = setInterval(function () {
      left--;
      if (left <= 0) { clearInterval(iv); return; }
      const st = $("olStatus");
      if (st.textContent.indexOf("قطع") < 0) { clearInterval(iv); return; }
      setStatus("حریف قطع شد — " + en(left) + " ثانیه تا برد تو…", true);
    }, 1000);
  }

  function onGameEnd(msg) {
    if (msg.gameId !== curGameId) return;
    stopLocalTick();
    lastGameEnd = msg;
    try {
      sessionStorage.removeItem("chesshub_ingame");
      sessionStorage.removeItem("chesshub_last_game");
    } catch (e) {}
    send({ t: "leaderboard" });
    const won =
      (myColor === "w" && msg.result === "1-0") ||
      (myColor === "b" && msg.result === "0-1");
    const draw = msg.result === "1/2-1/2" || msg.result === "*" || msg.result === null;
    const REASONS = {
      checkmate: "کیش و مات", timeout: "اتمام وقت", resign: won ? "تسلیم حریف" : "تسلیم کردی", "draw-agreement": "مساوی با توافق",
      stalemate: "پات", insufficient: "متریال ناکافی", threefold: "تکرار سه‌باره", fifty: "قانون ۵۰ حرکت",
      disconnect: won ? "قطع اتصال حریف" : "قطع اتصال تو", abort: "لغو بازی",
    };
    let icon, title, sub;
    if (isSpectating) {
      icon = "📺"; title = "بازی تمام شد";
      sub = "نتیجه: " + (msg.result === "1-0" ? "برد سفید" : msg.result === "0-1" ? "برد سیاه" : "مساوی") + " (" + (REASONS[msg.reason] || msg.reason) + ")";
    } else if (draw) {
      icon = "🤝"; title = "مساوی!"; sub = REASONS[msg.reason] || "بازی برابر شد.";
    } else if (won) {
      icon = "🏆"; title = "برد!"; sub = REASONS[msg.reason] || "آفرین!";
      if (window.ChessHub) ChessHub.Sound.play("win");
    } else {
      icon = "😔"; title = "باخت!";
      if (window.ChessHub) ChessHub.Sound.play("lose");
      sub = REASONS[msg.reason] || "دفعه‌ی بعد بهتر می‌شود.";
    }
    $("olResultIcon").textContent = icon;
    $("olResultTitle").textContent = title;
    $("olResultSub").textContent = sub;
    const deltaEl = $("olResultDelta");
    if (!isSpectating && typeof msg.ratingChange === "number" && msg.ratingChange !== 0) {
      deltaEl.textContent = (msg.ratingChange > 0 ? "+" : "") + en(msg.ratingChange) + " ریتینگ";
      deltaEl.className = "ol-result-delta " + (msg.ratingChange > 0 ? "pos" : "neg");
      deltaEl.style.display = "";
    } else {
      deltaEl.style.display = "none";
    }
    $("olReviewBtn").style.display = msg.moves && msg.moves.length ? "" : "none";
    $("olCopyPgnBtn").style.display = msg.pgn ? "" : "none";
    $("olDlPgnBtn").style.display = msg.pgn ? "" : "none";
    $("olResultOverlay").classList.add("open");
    renderMovesList(); // با showResult نهایی
  }

  function backToMenu() {
    $("olResultOverlay").classList.remove("open");
    $("olLivePanel").style.display = "none";
    $("olSpectHud").classList.remove("show");
    $("olPTabs").style.display = "";
    $("ptabNew").style.display = "";
    $("ptabGames").style.display = "none";
    $("ptabPlayers").style.display = "none";
    if (isSpectating) send({ t: "unSpectate" });
    curGameId = null;
    isSpectating = false;
    spectInfo = null;
    try {
      sessionStorage.removeItem("chesshub_ingame");
      sessionStorage.removeItem("chesshub_last_game");
    } catch (e) {}
    buildPreviewBoard();
    setStatus("آماده — از تب «بازی جدید» شروع کن", false);
    send({ t: "listUsers" });
    send({ t: "listLive" });
  }

  // ===== چت =====
  function addChat(from, text) {
    const log = $("olChatLog");
    const isMe = myProfile && from === myProfile.name;
    const av = isMe ? (myProfile && myProfile.avatar) : (oppInfo && oppInfo.avatar);
    const now = new Date();
    const hh = en(String(now.getHours()).padStart(2, "0"));
    const mm = en(String(now.getMinutes()).padStart(2, "0"));
    const div = document.createElement("div");
    div.className = "ol-chat-msg" + (isMe ? " me" : "");
    div.innerHTML =
      '<div class="ol-chat-av">' + (av ? '<img src="' + esc(av) + '" alt="" onerror="this.remove()">' : '<i class="fas fa-user"></i>') + "</div>" +
      '<div class="ol-chat-bubble">' +
        '<div class="ol-chat-name">' + esc(from) + "<span>" + hh + ":" + mm + "</span></div>" +
        '<div class="ol-chat-text">' + esc(text) + "</div>" +
      "</div>";
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    while (log.children.length > 60) log.removeChild(log.firstChild);
  }

  // ===== جست‌وجوی جفت‌یابی =====
  function setSearching(on, tcCode) {
    searching = on;
    const btn = $("quickBtn");
    const box = $("olSeeking");
    if (on) {
      btn.classList.add("cancel");
      btn.innerHTML = '<i class="fas fa-xmark"></i> لغو جست‌وجو';
      $("olSeekingText").textContent = "در حال جست‌وجوی حریف" + (tcCode ? " (" + tcMinuteStr(tcCode) + ")" : "") + "…";
      box.style.display = "flex";
      setStatus("در صف جفت‌یابی — با پیدا شدن حریف اتاق بازی ساخته می‌شود", false);
    } else {
      btn.classList.remove("cancel");
      btn.innerHTML = '<i class="fas fa-play"></i> شروع بازی';
      box.style.display = "none";
      setStatus("آماده — از تب «بازی جدید» شروع کن", false);
    }
  }

  // ===== کنترل‌های زمان (FIDE + دلخواه) =====
  const TC_GROUPS = [
    { label: "بولت", icon: "fa-bolt", list: ["60+0", "60+1", "120+0", "120+1"] },
    { label: "بلیتز", icon: "fa-fire", list: ["180+0", "180+2", "300+0", "300+3"] },
    { label: "رپید", icon: "fa-gauge-high", list: ["600+0", "600+5", "900+10", "1500+10", "1800+0", "1800+20"] },
    { label: "کلاسیک", icon: "fa-chess-king", list: ["3600+0", "5400+30", "7200+0"] },
  ];
  function currentTc() {
    const chip = $("tcChips").querySelector(".tc-chip.active");
    const code = chip ? chip.dataset.tc : selectedTc;
    selectedTc = code;
    return parseTcCode(code);
  }
  function buildTcChips(container) {
    container.innerHTML = "";
    TC_GROUPS.forEach(function (grp) {
      const row = document.createElement("div");
      row.className = "tc-group";
      row.innerHTML = '<span class="tc-group-label"><i class="fas ' + grp.icon + '"></i> ' + grp.label + "</span>";
      const chips = document.createElement("div");
      chips.className = "tc-chips";
      grp.list.forEach(function (code) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tc-chip" + (code === selectedTc ? " active" : "");
        b.dataset.tc = code;
        b.textContent = tcMinuteStr(code);
        chips.appendChild(b);
      });
      row.appendChild(chips);
      container.appendChild(row);
    });
    const row = document.createElement("div");
    row.className = "tc-group";
    row.innerHTML = '<span class="tc-group-label"><i class="fas fa-sliders"></i> دلخواه</span>';
    const chips = document.createElement("div");
    chips.className = "tc-chips";
    chips.innerHTML = '<button type="button" class="tc-chip' + (selectedTc === "custom" ? " active" : "") + '" data-tc="custom">سفارشی</button>';
    row.appendChild(chips);
    container.appendChild(row);
    container.querySelectorAll(".tc-chip").forEach(function (c) {
      c.addEventListener("click", function () {
        container.querySelectorAll(".tc-chip").forEach(function (x) { x.classList.remove("active"); });
        this.classList.add("active");
        selectedTc = this.dataset.tc;
        $("olTcDisplay").textContent = selectedTc === "custom" ? "سفارشی" : tcMinuteStr(selectedTc);
        $("olInviteTcMini").textContent = selectedTc === "custom"
          ? "سفارشی — دقیقه " + ($("olCustomMin").value || 7) + " + افزوده " + ($("olCustomInc").value || 0)
          : tcMinuteStr(selectedTc);
        $("olCustomTc").classList.toggle("show", selectedTc === "custom");
      });
    });
    $("olInviteTcMini").textContent = tcMinuteStr(selectedTc);
  }

  // ===== رویدادهای UI =====
  async function init() {
    if (typeof Chess === "undefined") return;
    // موتور فقط هنگام باز شدن «مرور بازی» (GameReview.open) بالا می‌آید — لود ۱٫۴ مگابایتی Stockfish برای هر ورود به لابی لازم نیست

    if (window.ChessUtils && ChessUtils.loadPieces) {
      try { await ChessUtils.loadPieces(); } catch (e) {}
    }
    document.addEventListener("pieceSetChanged", function () {
      if (window.ChessUtils) ChessUtils.loadPieces();
      refreshBoard();
    });
    document.addEventListener("themeChanged", function () { refreshBoard(); });

    buildTcChips($("tcChips"));
    $("olTcDisplay").textContent = tcMinuteStr(selectedTc);
    buildPreviewBoard(); // تختهٔ پیش‌نمایش حالت «بازی جدید»

    // تب‌ها و زیرتب‌ها
    document.querySelectorAll(".ol-ptab").forEach(function (t) {
      t.addEventListener("click", function () { switchPtab(this.dataset.ptab); });
    });
    document.querySelectorAll(".ol-subtab").forEach(function (t) {
      t.addEventListener("click", function () { switchSubtab(this.dataset.subtab); });
    });

    // شروع/لغو جفت‌یابی
    $("quickBtn").addEventListener("click", function () {
      if (searching) {
        send({ t: "cancelQuick" });
      } else {
        send({ t: "quick", tc: currentTc() });
      }
    });
    $("olCancelSeekBtn").addEventListener("click", function () {
      send({ t: "cancelQuick" });
    });

    // بخش‌های تاشو
    $("olChallengeToggle").addEventListener("click", function () {
      this.classList.toggle("open");
      $("olChallengeBody").classList.toggle("show");
    });
    $("olFriendToggle").addEventListener("click", function () {
      this.classList.toggle("open");
      $("olFriendBody").classList.toggle("show");
      renderFriendList();
    });
    $("olInviteColor").querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        $("olInviteColor").querySelectorAll("button").forEach(function (x) { x.classList.remove("active"); });
        this.classList.add("active");
      });
    });
    $("olMakeInviteBtn").addEventListener("click", function () {
      const color = $("olInviteColor").querySelector(".active").dataset.color;
      send({ t: "createInvite", tc: currentTc(), color: color });
    });
    $("olCopyInviteBtn").addEventListener("click", function () {
      copyText($("olInviteLink").textContent, "لینک دعوت کپی شد");
    });
    $("olShareInviteBtn").addEventListener("click", function () {
      const link = $("olInviteLink").textContent;
      if (navigator.share) {
        navigator.share({ title: "دعوت به بازی شطرنج ChessHub", url: link }).catch(function () {});
      } else {
        copyText(link, "لینک دعوت کپی شد");
      }
    });
    $("olCancelInviteBtn").addEventListener("click", function () {
      send({ t: "cancelInvite" });
    });
    $("olInviteLink").addEventListener("click", function () {
      copyText($("olInviteLink").textContent, "لینک دعوت کپی شد");
    });

    // تاریخچه — جست‌وجو + نمایش بیشتر
    $("olHistSearch").addEventListener("input", function () {
      const q = this.value.trim();
      if (histTimer) clearTimeout(histTimer);
      histTimer = setTimeout(function () {
        if (q.length >= 2) {
          send({ t: "findGames", name: q });
        } else {
          send({ t: "myGames" });
          histList = [];
          renderHistRows();
        }
      }, 400);
    });
    $("olHistMore").addEventListener("click", function () {
      histPage++;
      renderHistRows();
    });

    // بازیکنان — جست‌وجو
    $("olPlayerSearch").addEventListener("input", function () {
      renderPlayersPage();
    });

    // 👤 همگام‌سازی پروفایل سراسری
    document.addEventListener("chesshub:profile-changed", function (e) {
      if (authed && e.detail && e.detail.name) {
        send({
          t: "updateProfile",
          name: e.detail.name,
          avatar: e.detail.avatar || (myProfile ? myProfile.avatar : ""),
        });
      }
    });

    // فالبک پروفایل
    let pickedAvatar = "";
    buildAvatarPicker("avatarPick", function (src) { pickedAvatar = src; $("customAvatarUrl").value = ""; });
    $("customAvatarUrl").addEventListener("input", function () {
      if (this.value) {
        pickedAvatar = this.value;
        document.querySelectorAll("#avatarPick img").forEach(function (x) { x.classList.remove("active"); });
      }
    });
    $("saveProfileBtn").addEventListener("click", function () {
      const name = $("newName").value.trim();
      if (name.length < 2) return toast("نام باید حداقل 2 حرف باشد");
      const url = $("customAvatarUrl").value.trim() || pickedAvatar;
      const saved = savedProfile() || {};
      saved.name = name;
      saved.avatar = url;
      if (!saved.userId) saved.userId = "u" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      storeProfile(saved);
      closeModal("profileModal");
      if (authed) {
        send({ t: "updateProfile", name: name, avatar: url });
      } else {
        connect();
      }
    });

    // دعوت مستقیم
    $("acceptInviteBtn").addEventListener("click", function () {
      if (pendingInvite) send({ t: "challengeResp", id: pendingInvite.id, accept: true });
      pendingInvite = null;
      renderPendingRequest();
      closeModal("inviteModal");
    });
    $("declineInviteBtn").addEventListener("click", function () {
      if (pendingInvite) send({ t: "challengeResp", id: pendingInvite.id, accept: false });
      pendingInvite = null;
      renderPendingRequest();
      closeModal("inviteModal");
    });

    // مساوی
    $("acceptDrawBtn").addEventListener("click", function () {
      send({ t: "drawResp", gameId: curGameId, accept: true });
      closeModal("drawModal");
    });
    $("declineDrawBtn").addEventListener("click", function () {
      send({ t: "drawResp", gameId: curGameId, accept: false });
      closeModal("drawModal");
    });

    // کنترل‌های بازی
    $("olAbortBtn").addEventListener("click", function () {
      send({ t: "abort", gameId: curGameId });
    });
    $("olResignBtn").addEventListener("click", function () {
      openModal("resignModal");
      setTimeout(function () { try { $("cancelResignBtn").focus(); } catch (e) {} }, 30); // پیش‌فرض ایمن: ادامه بازی
    });
    $("confirmResignBtn").addEventListener("click", function () {
      closeModal("resignModal");
      if (curGameId) send({ t: "resign", gameId: curGameId });
    });
    $("cancelResignBtn").addEventListener("click", function () { closeModal("resignModal"); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && $("resignModal").classList.contains("open")) closeModal("resignModal");
    });
    $("olDrawBtn").addEventListener("click", function () {
      send({ t: "drawOffer", gameId: curGameId });
      toast("پیشنهاد مساوی ارسال شد");
    });
    $("olShareGameBtn").addEventListener("click", function () {
      // اشتراک واقعی: PGN تا این لحظهٔ بازی
      if (!game) return;
      let pgn = "";
      try {
        const tmp = new Chess();
        uciMoves.forEach(function (u) {
          try {
            tmp.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" });
          } catch (e) {}
        });
        tmp.header("Event", "ChessHub آنلاین", "Site", "ChessHub");
        pgn = tmp.pgn({ maxWidth: 80, newline: "\n" });
      } catch (e) {}
      if (!pgn) return toast("هنوز حرکتی برای اشتراک نیست");
      copyText(pgn, "PGN بازی کپی شد");
    });
    $("olFlipBtn").addEventListener("click", function () {
      flipped = !flipped;
      refreshBoard();
      toast(flipped ? "تخته چرخید" : "تخته به حالت اول برگشت");
    });
    $("olExitSpectate").addEventListener("click", function () {
      send({ t: "unSpectate" });
      backToMenu();
    });

    // چت
    function sendChat() {
      const inp = $("olChatInput");
      const text = inp.value.trim();
      if (!text || !curGameId || isSpectating) return;
      send({ t: "chat", gameId: curGameId, text: text });
      inp.value = "";
    }
    $("olChatSend").addEventListener("click", sendChat);
    $("olChatInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); sendChat(); }
    });

    // نتیجه
    $("olNewGameBtn").addEventListener("click", function () {
      const wasSpectating = isSpectating;
      backToMenu();
      if (wasSpectating) return;
      switchPtab("new");
      send({ t: "quick", tc: parseTcCode(lastTcUsed || selectedTc) });
    });
    $("olReviewBtn").addEventListener("click", function () {
      if (!lastGameEnd) return;
      const g = lastGameEnd;
      if (isSpectating) {
        window.GameReview.open({
          moves: g.moves || [],
          white: g.whiteName || "سفید",
          black: g.blackName || "سیاه",
          title: "بازی آنلاین ChessHub",
          subtitle: "تماشای بازی — " + (g.whiteName || "سفید") + " برابر " + (g.blackName || "سیاه"),
          result: g.result,
        });
        return;
      }
      const myName = myProfile ? myProfile.name : "من";
      const oppName = g.opponentName || "حریف";
      window.GameReview.open({
        moves: g.moves || [],
        white: myColor === "w" ? myName : oppName,
        black: myColor === "b" ? myName : oppName,
        title: "بازی آنلاین ChessHub",
        subtitle: "برابر " + oppName,
        result: g.result,
      });
    });
    $("olCopyPgnBtn").addEventListener("click", function () {
      if (!lastGameEnd || !lastGameEnd.pgn) return;
      copyText(lastGameEnd.pgn, "PGN کپی شد");
    });
    $("olDlPgnBtn").addEventListener("click", function () {
      if (!lastGameEnd || !lastGameEnd.pgn) return;
      const blob = new Blob([lastGameEnd.pgn], { type: "text/plain" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "chesshub-online.pgn";
      a.click();
      URL.revokeObjectURL(a.href);
    });
    $("olBackMenuBtn").addEventListener("click", backToMenu);

    connect();
  }

  let lastTcUsed = null;
  const origOnGameStart = onGameStart;
  onGameStart = function (msg) {
    lastTcUsed = msg.tc.base + "+" + msg.tc.inc;
    origOnGameStart(msg);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
