/* ============================================================
   ♛ ChessHub 2.0 — بازی با بات‌ها: کاتالوگ نسخهٔ اول (10 بات)
   ------------------------------------------------------------
   • دقیقاً 10 بات در 3 دسته: تازه‌کارها (5)، باشگاهی‌ها (3)، چالش‌برانگیزها (2)
   • هر بات engineProfile مستقل دارد: سطح مهارت Stockfish، عمق، زمان فکر،
     تعداد نامزدها (MultiPV)، احتمال خطا و وزن‌های سبک (گرفتن مهره، کیش/حمله،
     امنیت شاه، ساختار پیاده‌ای، مرکز، توسعهٔ مهره‌ها)
   • انتخاب حرکت: نامزدهای قانونیِ موتور با MultiPV → امتیازدهی با وزن‌های
     سبک همین بات → مدل خطای انسانی → گارد قانونی‌بودن با chess.js
   • آواتارها: /assets/bots/botX-Y.png (مالک پروژه بعداً می‌گذارد؛ فالبک
     .jpg و بعد فالبک محلی SVG — هیچ تصویر ساختگی تولید نمی‌شود)
   ============================================================ */
(function () {
  "use strict";

  const G = typeof window !== "undefined" ? window : globalThis;
  // استاندارد اعداد سایت: ارقام انگلیسی — faDigits برای سازگاری هویت است
  function faDigits(s) {
    return String(s);
  }

  /* ---------- پروفایل موتور هر بات ----------
     skill: Skill Level استوک‌فیش (0..20)
     depth/movetime: سقف جست‌وجو (مصرف CPU کنترل‌شده)
     multiPV: تعداد نامزدهای قانونی که بات می‌بیند
     blunder: احتمال انتخاب حرکت آشکارا ضعیف‌تر (خطای انسانی)
     weights (همه در امتیازدهی نامزدها ضرب می‌شوند):
       capture گرفتن مهره | check کیش | kingAttack حمله به شاه
       kingSafety امنیت شاه (قلعه+) | pawnStructure ساختار پیاده‌ای
       center مرکز | activity توسعه/فعالیت | noise نویز تصمیم
     earlyQueen: میل به واردکردن زودهنگام وزیر (لونا)
     mateGuard: تشخیص ماتِ یک‌حرکته و ماتِ خودیِ فوری را نمی‌بیند/می‌بیند */
  function profile(o) {
    return Object.assign({
      skill: 10, depth: 8, movetime: 250, multiPV: 3,
      blunder: 0.15,
      capture: 30, check: 25, kingAttack: 15, kingSafety: 20,
      pawnStructure: 10, center: 15, activity: 12, noise: 25,
      earlyQueen: false, mateGuard: true,
    }, o);
  }

  const BOTS = [
    // ——— دستهٔ 1: تازه‌کارها ———
    {
      id: "bot1-1", name: "نیکو", latin: "Nico", rating: 250,
      countryCode: "MX", countryName: "مکزیک", flag: "🇲🇽",
      categoryId: "beginners", engineProfileId: "nico-250",
      style: "بازیگوش و عجول",
      profile: profile({
        skill: 0, depth: 1, movetime: 120, multiPV: 4, blunder: 0.55,
        capture: 10, check: 8, kingAttack: 5, kingSafety: 2,
        pawnStructure: 4, center: 4, activity: 6, noise: 60, mateGuard: false,
      }),
      greet: "سلام! نیکو هستم — هنوز دارم شطرنج یاد می‌گیرم، بازی کنیم؟",
    },
    {
      id: "bot1-2", name: "لونا", latin: "Luna", rating: 450,
      countryCode: "ES", countryName: "اسپانیا", flag: "🇪🇸",
      categoryId: "beginners", engineProfileId: "luna-450",
      style: "پرانرژی و تهاجمی",
      profile: profile({
        skill: 1, depth: 2, movetime: 140, multiPV: 4, blunder: 0.45,
        capture: 35, check: 45, kingAttack: 35, kingSafety: 4,
        pawnStructure: 4, center: 8, activity: 18, noise: 45,
        earlyQueen: true, mateGuard: false,
      }),
      greet: "من لونام! وزیرم را زود وارد میدان می‌کنم — حواست باشد!",
    },
    {
      id: "bot1-3", name: "میلو", latin: "Milo", rating: 650,
      countryCode: "CA", countryName: "کانادا", flag: "🇨🇦",
      categoryId: "beginners", engineProfileId: "milo-650",
      style: "حریص و نتیجه‌محور",
      profile: profile({
        skill: 2, depth: 3, movetime: 160, multiPV: 4, blunder: 0.38,
        capture: 60, check: 18, kingAttack: 10, kingSafety: 8,
        pawnStructure: 5, center: 8, activity: 10, noise: 38, mateGuard: false,
      }),
      greet: "میلو هستم — هر مهره‌ای که ببینم می‌گیرم!",
    },
    {
      id: "bot1-4", name: "بوریس", latin: "Boris", rating: 850,
      countryCode: "RU", countryName: "روسیه", flag: "🇷🇺",
      categoryId: "beginners", engineProfileId: "boris-850",
      style: "سرسخت و محافظه‌کار",
      profile: profile({
        skill: 3, depth: 4, movetime: 180, multiPV: 3, blunder: 0.3,
        capture: 22, check: 12, kingAttack: 6, kingSafety: 18,
        pawnStructure: 40, center: 10, activity: 5, noise: 30,
      }),
      greet: "بوریس هستم. بازی مستقیم، پیاده‌های منظم — بدون شوخی.",
    },
    {
      id: "bot1-5", name: "مینا", latin: "Mina", rating: 1000,
      countryCode: "DE", countryName: "آلمان", flag: "🇩🇪",
      categoryId: "beginners", engineProfileId: "mina-1000",
      style: "منظم و محتاط",
      profile: profile({
        skill: 4, depth: 5, movetime: 200, multiPV: 3, blunder: 0.2,
        capture: 30, check: 20, kingAttack: 12, kingSafety: 30,
        pawnStructure: 15, center: 20, activity: 20, noise: 20,
      }),
      greet: "سلام، من مینا هستم — اصول گشایش را جدی می‌گیرم!",
    },
    // ——— دستهٔ 2: بازیکنان باشگاهی ———
    {
      id: "bot2-1", name: "آکیرا", latin: "Akira", rating: 1200,
      countryCode: "JP", countryName: "ژاپن", flag: "🇯🇵",
      categoryId: "club", engineProfileId: "akira-1200",
      style: "آرام، دقیق و صبور",
      profile: profile({
        skill: 6, depth: 7, movetime: 240, multiPV: 3, blunder: 0.15,
        capture: 25, check: 15, kingAttack: 10, kingSafety: 25,
        pawnStructure: 30, center: 30, activity: 12, noise: 15,
      }),
      greet: "آکیرا هستم. صبر و ساختار — عجله نکن.",
    },
    {
      id: "bot2-2", name: "رافائل", latin: "Rafael", rating: 1400,
      countryCode: "BR", countryName: "برزیل", flag: "🇧🇷",
      categoryId: "club", engineProfileId: "rafael-1400",
      style: "جسور و پرریسک",
      profile: profile({
        skill: 8, depth: 8, movetime: 260, multiPV: 4, blunder: 0.14,
        capture: 30, check: 40, kingAttack: 55, kingSafety: 8,
        pawnStructure: 8, center: 15, activity: 30, noise: 22,
      }),
      greet: "رافائلم! به شاهت نزدیک شویم — من عاشق حمله‌ام!",
    },
    {
      id: "bot2-3", name: "نورا", latin: "Nora", rating: 1600,
      countryCode: "NO", countryName: "نروژ", flag: "🇳🇴",
      categoryId: "club", engineProfileId: "nora-1600",
      style: "آرام و باانضباط",
      profile: profile({
        skill: 10, depth: 9, movetime: 280, multiPV: 3, blunder: 0.09,
        capture: 28, check: 18, kingAttack: 14, kingSafety: 40,
        pawnStructure: 18, center: 20, activity: 18, noise: 12,
      }),
      greet: "نورا هستم — امنیت شاه اول، بعد برنامه.",
    },
    // ——— دستهٔ 3: چالش‌برانگیزها ———
    {
      id: "bot3-1", name: "النا", latin: "Elena", rating: 1800,
      countryCode: "IT", countryName: "ایتالیا", flag: "🇮🇹",
      categoryId: "advanced", engineProfileId: "elena-1800",
      style: "محاسبه‌گر و استراتژیک",
      profile: profile({
        skill: 13, depth: 11, movetime: 380, multiPV: 4, blunder: 0.06,
        capture: 25, check: 15, kingAttack: 12, kingSafety: 30,
        pawnStructure: 35, center: 30, activity: 20, noise: 8,
      }),
      greet: "النا هستم — ضعف‌های پوزیسیونت را پیدا می‌کنم.",
    },
    {
      id: "bot3-2", name: "ویکتور", latin: "Viktor", rating: 2000,
      countryCode: "GE", countryName: "گرجستان", flag: "🇬🇪",
      categoryId: "advanced", engineProfileId: "viktor-2000",
      style: "آرام، جدی و باتجربه",
      profile: profile({
        skill: 15, depth: 13, movetime: 480, multiPV: 4, blunder: 0.03,
        capture: 25, check: 16, kingAttack: 14, kingSafety: 32,
        pawnStructure: 22, center: 22, activity: 18, noise: 5,
      }),
      greet: "ویکتور هستم. تهدیدهایت را قبل از برنامه‌ام بررسی می‌کنم — موفق باشی.",
    },
  ];

  const GROUPS = [
    { id: "beginners", title: "تازه‌کارها", desc: "برای شروع و یادگیری" },
    { id: "club", title: "بازیکنان باشگاهی", desc: "برای بازیکن با تجربه" },
    { id: "advanced", title: "چالش‌برانگیزها", desc: "حریفان جدی" },
  ];

  // غنی‌سازی + مسیر آواتار طبق قرارداد
  BOTS.forEach(function (b) {
    b.faRating = faDigits(b.rating);
    b.avatar = "/assets/bots/" + b.id + ".png?v=66";
    b.avatarAlt = "/assets/bots/" + b.id + ".jpg";
    b.engineProfile = b.profile;
  });

  G.CHESSHUB_BOTS = BOTS;
  G.CHESSHUB_BOT_GROUPS = GROUPS.map(function (g) {
    return Object.assign({}, g, { bots: BOTS.filter(function (b) { return b.categoryId === g.id; }) });
  });

  // فالبک محلی آواتار (بدون سرویس بیرونی) — حرف اول نام با رنگ ثابتِ شناسه
  function avatarFallback(bot) {
    let h = 0;
    for (let i = 0; i < bot.id.length; i++) h = (h * 31 + bot.id.charCodeAt(i)) >>> 0;
    const hue = h % 360;
    const letter = (bot.name || "?").slice(0, 1);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">' +
      '<rect width="96" height="96" rx="18" fill="hsl(' + hue + ',55%,42%)"/>' +
      '<text x="48" y="62" font-size="42" font-family="sans-serif" font-weight="bold" fill="#fff" text-anchor="middle">' + letter + "</text></svg>";
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  // 🎨 آواتار حرفی روی canvas — حرف اولِ نام با همان فونت سایت (وزیرمتن)
  // رندر می‌شود، نه فونت سیستمیِ SVG داخل <img>. نتیجه: PNG data-URL.
  const LETTER_AVATAR_CACHE = {};
  function letterAvatarDataURL(bot, size, refresh) {
    size = size || 96;
    const key = (bot && bot.id || bot && bot.name || "?") + ":" + size;
    if (!refresh && LETTER_AVATAR_CACHE[key]) return LETTER_AVATAR_CACHE[key];
    let h = 0;
    const idStr = (bot && (bot.id || bot.name)) || "?";
    for (let i = 0; i < idStr.length; i++) h = (h * 31 + idStr.charCodeAt(i)) >>> 0;
    const hue = h % 360;
    const letter = ((bot && bot.name) || "?").slice(0, 1);
    const cv = document.createElement("canvas");
    cv.width = size; cv.height = size;
    const ctx = cv.getContext("2d");
    const r = size * 0.19;
    ctx.fillStyle = "hsl(" + hue + ",55%,42%)";
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.arcTo(size, 0, size, size, r);
    ctx.arcTo(size, size, 0, size, r);
    ctx.arcTo(0, size, 0, 0, r);
    ctx.arcTo(0, 0, size, 0, r);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "800 " + Math.round(size * 0.44) + 'px Vazirmatn, Vazir, Tahoma, sans-serif';
    ctx.fillText(letter, size / 2, size / 2 + size * 0.03);
    const url = cv.toDataURL("image/png");
    LETTER_AVATAR_CACHE[key] = url;
    return url;
  }
  G.letterAvatarDataURL = letterAvatarDataURL;

  G.botAvatarFallback = avatarFallback;

  /* ---------- جمله‌های شخصیت (داخلی — فقط برای پیام وضعیت) ---------- */
  const LINES_BY_STYLE = {
    "بازیگوش و عجول": {
      think: ["🤔 صبر کن… کدوم مهره مال من بود؟", "😵 دارم فکر می‌کنم! (شاید)", "🌀 یک ایدهٔ ناب به ذهنم رسید! شاید!"],
      move: ["🎲 حرکت زدم! خودشم نمی‌دونم چرا!", "✨ نابغه‌وار! یا نه."],
      capture: ["🤩 گرفتمش! تصادفی بود ولی مهم نیست!", "😋 اوه! یه مهره خوردم!"],
      check: ["😱 کیش؟ خودمم تعجب کردم!"],
      win: ["🤯 بردتم؟! کسی بهم بگه چی شد!"],
      lose: ["😅 باختم! مثل همیشه!"],
      draw: ["🤝 مساوی؟ یعنی چی؟!"],
    },
    "پرانرژی و تهاجمی": {
      think: ["🔥 دنبال سوراخ دفاعیت می‌گردم…", "⚡ یک حمله پیدا کنم، تمام!"],
      move: ["⚔️ پیشروی! دفاع بی‌معنیه.", "🔥 فشار رو کم نمی‌کنم!"],
      capture: ["🩸 قربانی پذیرفته!", "💪 گرفتن، همیشه جذابه!"],
      check: ["🔥 کیش! یا مات می‌شی یا مهره می‌دی!"],
      win: ["🏆 حملهٔ من همیشه می‌رسه!"],
      lose: ["😤 دفعهٔ بعد حملهٔ سنگین‌تر!"],
      draw: ["🤝 مساوی؟ یعنی نتونستم نفوذ کنم…"],
    },
    "حریص و نتیجه‌محور": {
      think: ["💰 چه چیزی اینجا قابل گرفته؟", "🧮 ماده مهمه، بقیه بعداً!"],
      move: ["💪 مهرهٔ فعال رو جلو می‌برم.", "👀 چیزی از دست ندم فقط!"],
      capture: ["😋 مالِ من شد!", "🤑 یکی دیگه اضافه شد!"],
      check: ["📌 کیش؟ اگر مهره هم بگیرم که عالیه!"],
      win: ["🏆 مادهٔ بیشتر = برد. همیشه."],
      lose: ["😅 همه‌چیز رو گرفتم ولی مات شدم…"],
      draw: ["🤝 نصف مهره‌ها نصف نصف شد!"],
    },
    "سرسخت و محافظه‌کار": {
      think: ["🧱 پیاده‌ها باید مرتب باشند…", "🤔 تعویض به نفعم هست؟"],
      move: ["🧱 ساختار حفظ شد.", "♻️ تعویض حساب‌شده."],
      capture: ["♻️ تعویض سودده — قبول."],
      check: ["🛡️ کیش؟ دفع امن انجام می‌شه."],
      win: ["🏆 نظم، پاداشش رو می‌ده."],
      lose: ["🤝 بازی خوبی بود، تو بهتر بودی."],
      draw: ["🧊 بدون اشتباه، بدون باخت."],
    },
    "منظم و محتاط": {
      think: ["📐 توسعه، مرکز، امنیت شاه…", "🧮 حساب کنم بعد بزنم."],
      move: ["📚 گام‌به‌گام، بدون عجله.", "🏰 جا گرفتن مهره‌ها مهمه."],
      capture: ["💪 مهرهٔ آزاد رو رها نمی‌کنم."],
      check: ["📌 دقت کن، کیش‌ها گاهی تله‌ان."],
      win: ["🏆 بدون هدیه بازی کردم."],
      lose: ["📚 یاد گرفتم؛ دفعهٔ بعد محکم‌تر."],
      draw: ["🤝 تساوی منصفانه‌ست."],
    },
    "آرام، دقیق و صبور": {
      think: ["♟️ کدوم ساختار پیاده‌ای بهتره؟", "🔍 خانه‌های مرکزی مهم‌ان."],
      move: ["🧭 فضا برای من طلاست.", "♟️ خانهٔ خوب = فشار آرام."],
      capture: ["♻️ مبادلهٔ حساب‌شده."],
      check: ["📌 شاهت رو حساب کن — هدف بعدی منه!"],
      win: ["👑 موقعیت‌سازی، مات می‌آورد."],
      lose: ["🤝 اشتباه من رو مجازات کردی — احترام!"],
      draw: ["🤝 تعادل ساختاری — منصفانه."],
    },
    "جسور و پرریسک": {
      think: ["⚔️ ستون باز = راه حمله!", "🩸 بوی شاه می‌شمم!"],
      move: ["🔥 همه‌چیز رو به سمت شاه!", "⚡ مهره‌ها رو می‌کشم جلو!"],
      capture: ["🩸 گرفتن در حمله، طلاست!"],
      check: ["🔥 کیش پیاپی، راه حمله‌ست!"],
      win: ["👑 تهاجم، بهترین حمله‌ست!"],
      lose: ["💥 حمله‌ام نیمه‌کاره موند…"],
      draw: ["⚔️ دفعه بعد سرعت بیشتر!"],
    },
    "آرام و باانضباط": {
      think: ["🛡️ امنیت شاه اول.", "🧮 تاکتیک روشن؟ اگر بود می‌زنم."],
      move: ["🧊 بازی امن، بدون پیچیدگی بی‌دلیل.", "🏰 قلعه یا جابه‌جایی امن."],
      capture: ["♻️ تعویض به سمت آخربازی تمیز."],
      check: ["🛡️ کیش رو سرد دفع می‌کنم."],
      win: ["🏆 محکم بازی کردم، نتیجه اومد."],
      lose: ["🤝 بازی تمیزی بود."],
      draw: ["🤝 آخربازی ساده — منصفانه."],
    },
    "محاسبه‌گر و استراتژیک": {
      think: ["🔍 ضعف دائمی حریف کجاست؟", "♟️ مانور بعدی کجاست؟"],
      move: ["🧭 برنامهٔ بلندمدت مهمه.", "🎯 خانهٔ ضعیف رو هدف می‌گیرم."],
      capture: ["♟️ تعویض بی‌هدف نمی‌کنم؛ این یکی هدف داشت."],
      check: ["🧊 کیش؟ اگر معلول ضعف باشه مات می‌شه."],
      win: ["🎯 برنامه جواب داد."],
      lose: ["♟️ دقیق‌تر بازی کنم دفعهٔ بعد."],
      draw: ["🤝 ساختارها برابر بود."],
    },
    "آرام، جدی و باتجربه": {
      think: ["🧠 اول تهدیدهای حریف، بعد برنامهٔ خودم.", "🧮 چند مرحله جلو حساب می‌کنم."],
      move: ["♟️ حرکت مطمئن، بدون ریسک بی‌دلیل.", "🛡️ دفاع پیشگیرانه."],
      capture: ["♻️ تعویض درست، در زمان درست."],
      check: ["📌 کیش حریف رو جدی می‌گیرم."],
      win: ["👑 برتری رو تبدیل به نتیجه کردم."],
      lose: ["🤝 بازی سطح بالایی بود."],
      draw: ["🤝 تساوی فنی — درست."],
    },
  };

  /* ---------- ابزارهای ارزیابی حرکت (با chess.js) ---------- */
  const PIECE_CP = { p: 100, n: 300, b: 320, r: 500, q: 900, k: 0 };
  const CENTER = ["d4", "e4", "d5", "e5"];
  const CENTER_BIG = ["c3", "d3", "e3", "f3", "c4", "f4", "c5", "f5", "c6", "d6", "e6", "f6", "d4", "e4", "d5", "e5"];

  function distance(a, b) {
    return Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(+a[1] - +b[1]));
  }

  function featuresOf(game, mv, fen) {
    const f = {};
    f.capture = mv.captured ? PIECE_CP[mv.captured] || 0 : 0;
    const g2 = game.move({ from: mv.from, to: mv.to, promotion: mv.promotion || "q" });
    if (g2) {
      f.check = g2.san.indexOf("+") >= 0 ? 100 : 0;
      f.mateIn1 = g2.in_checkmate ? (game.in_checkmate() ? 1 : 0) : 0;
      // حمله به شاه: مقصد نزدیک شاه حریف
      const enemyKing = findKing(game, game.turn() === "w" ? "b" : "w");
      f.kingAttack = enemyKing ? Math.max(0, 100 - distance(mv.to, enemyKing) * 30) : 0;
      // امنیت شاه: قلعه += زیاد؛ حرکت شاه در opening −
      f.kingSafety = g2.san === "O-O" || g2.san === "O-O-O" ? 100 : g2.piece === "k" ? -60 : 0;
      game.undo();
    } else { f.check = 0; f.mateIn1 = 0; f.kingAttack = 0; f.kingSafety = 0; }
    f.center = CENTER_BIG.indexOf(mv.to) >= 0 ? (CENTER.indexOf(mv.to) >= 0 ? 100 : 45) : 0;
    // توسعهٔ مهره در شروع بازی (اسب/فیل از ردیف اول) + میل زودهنگام به وزیر
    const moveNo = Math.floor(game.history().length / 2);
    f.activity = 0;
    if (moveNo < 8) {
      if ((mv.piece === "n" || mv.piece === "b") && mv.from[1] === (mv.color === "w" ? "1" : "8")) f.activity = 80;
      if (mv.piece === "q" && mv.from[1] === (mv.color === "w" ? "1" : "8")) f.activity = 70;
    }
    // ساختار پیاده‌ای: حرکت پیادهٔ حساب‌شده (بوریس!)
    f.pawnStructure = mv.piece === "p" && moveNo < 12 ? 60 : 0;
    if (mv.piece === "q" && moveNo < 8) f.earlyQueen = 100; else f.earlyQueen = 0;
    return f;
  }

  function findKing(game, color) {
    const board = game.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = board[r][c];
        if (sq && sq.type === "k" && sq.color === color) {
          return "abcdefgh"[c] + (8 - r);
        }
      }
    }
    return null;
  }

  /* ---------- انتخاب حرکت بات: نامزدهای موتور + امتیاز شخصیت ---------- */
  async function getMove(fen, bot, game) {
    const legal = game.moves({ verbose: true });
    if (!legal.length) return null;

    const P = bot.profile || bot;
    let candidates = []; // [{uci, cp}] از دید بات
    let engineOk = false;
    try {
      if (G.ChessEngine) {
        const res = await G.ChessEngine.ask(fen, {
          depth: P.depth,
          movetime: P.movetime,
          skill: P.skill,
          multiPV: P.multiPV || 3,
        });
        if (res && res.lines) {
          Object.keys(res.lines).forEach(function (k) {
            const L = res.lines[k];
            if (!L || !L.pv || !L.pv.length) return;
            const uci = L.pv[0];
            candidates.push({ uci: uci, cp: G.ChessEngine.cpOf(L.score) });
          });
          engineOk = candidates.length > 0;
        } else if (res && res.bestUci) {
          candidates.push({ uci: res.bestUci, cp: G.ChessEngine.cpOf(res.score) });
          engineOk = true;
        }
      }
    } catch (e) { engineOk = false; }

    if (!engineOk) {
      // فالبک صادقانه: حرکت قانونی تصادفیِ متمایل به گرفتن — نه وانمود به هوشمندی
      G.BotBrain.lastEngineOk = false;
      const greedy = legal.filter(function (m) { return m.captured; });
      const pool = greedy.length && Math.random() < 0.7 ? greedy : legal;
      return pool[Math.floor(Math.random() * pool.length)];
    }
    G.BotBrain.lastEngineOk = true;

    // نگاشت نامزد به حرکت قانونی chess.js
    const byUci = {};
    legal.forEach(function (m) {
      byUci[m.from + m.to + (m.promotion || "")] = m;
      byUci[m.from + m.to] = byUci[m.from + m.to] || m;
    });
    const scored = [];
    candidates.forEach(function (c) {
      const mv = byUci[c.uci] || byUci[c.uci.slice(0, 4)];
      if (!mv) return;
      const f = featuresOf(game, mv, fen);
      let s = c.cp;
      s += P.capture * (f.capture / 100);
      s += P.check * (f.check / 100);
      if (!P.mateGuard || Math.random() > P.blunder * 0.5) {
        s += f.mateIn1 ? 50000 : 0;
      }
      s += P.kingAttack * (f.kingAttack / 100);
      s += P.kingSafety * (f.kingSafety / 100);
      s += P.pawnStructure * (f.pawnStructure / 100);
      s += P.center * (f.center / 100);
      s += P.activity * (f.activity / 100);
      if (P.earlyQueen) s += 40 * (f.earlyQueen / 100);
      s += (Math.random() * 2 - 1) * P.noise;
      scored.push({ mv: mv, s: s, cp: c.cp });
    });
    if (!scored.length) return legal[Math.floor(Math.random() * legal.length)];
    scored.sort(function (a, b) { return b.s - a.s; });

    // مدل خطای انسانی: بات ضعیف گاهی از نامزدهای ضعیف‌تر انتخاب می‌کند
    let pick = scored[0];
    if (Math.random() < P.blunder && scored.length > 1) {
      const idx = 1 + Math.floor(Math.random() * Math.min(3, scored.length - 1));
      pick = scored[idx];
    }

    // گارد ماتِ خودیِ فوری — فقط بات‌های باتجربه (mateGuard) این را می‌بینند
    // (درون try/catch: خرابی گارد هرگز نباید حرکت بات را متوقف کند)
    if (P.mateGuard) {
      try {
        const ChessCtor = G.Chess || game.constructor;
        const probe = new ChessCtor(game.fen());
        const ap = probe.move({ from: pick.mv.from, to: pick.mv.to, promotion: pick.mv.promotion || "q" });
        if (ap && probe.in_checkmate && probe.in_checkmate() === false && probe.moves) {
          const replies = probe.moves({ verbose: true });
          const mated = replies.some(function (r) {
            probe.move({ from: r.from, to: r.to, promotion: r.promotion || "q" });
            const m = probe.in_checkmate();
            probe.undo();
            return m;
          });
          if (mated) {
            const safe = scored.find(function (x) { return x !== pick; });
            if (safe) pick = safe;
          }
        }
      } catch (e) { /* گارد غیربحرانی است */ }
    }
    return pick.mv;
  }

  /* ---------- پیام‌های وضعیت ---------- */
  function speak(bot, type) {
    const lines = (LINES_BY_STYLE[bot.style] || {})[type];
    if (!lines) return bot.greet || "♟️";
    return lines[Math.floor(Math.random() * lines.length)];
  }

  G.BotBrain = {
    letterAvatarDataURL: letterAvatarDataURL,
    pickBotById: function (id) {
      for (const b of BOTS) if (b.id === id) return b;
      return BOTS[0];
    },
    groupOf: function (categoryId) {
      const g = G.CHESSHUB_BOT_GROUPS.filter(function (x) { return x.id === categoryId; })[0];
      return g || G.CHESSHUB_BOT_GROUPS[0];
    },
    speak: speak,
    greet: function (bot) { return bot.greet; },
    getMove: getMove,
    avatarFallback: avatarFallback,
    // گزارش فالبک موتور — UI با آن پیام صادقانه نشان می‌دهد
    lastEngineOk: false,
  };
})();
