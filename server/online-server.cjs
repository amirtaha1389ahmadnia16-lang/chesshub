/* ============================================================
   ♛ ChessHub — ماژول بازی آنلاین (سرور WebSocket خالص)
   ------------------------------------------------------------
   بدون هیچ وابستگی npm — RFC 6455 با crypto خود Node.
   اتصال: در server.js فقط  require("./online-server").attach(server)

   قواعد کامل:
     • قبل از اولین حرکت: لغو آزاد هر دو طرف + لغو خودکار پس از ۱۵ثانیه
     • بعد از اولین حرکت: تسلیم / پیشنهاد مساوی (با پذیرش)
     • قطعی: ۱۵ثانیه مهلت reconnect → باخت قطع‌شده (قبل از حرکت اول = لغو)
     • ساعت سمت سرور معتبر؛ ریتینگ Elo با K=32
     • همه‌ی بازی‌های تمام‌شده در data/online_games.json (فایل مدیر)
     • هر کاربر فقط بازی‌های خودش را می‌بیند (myGames فیلترشده)
   ============================================================ */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

// ---------- chess.js سمت سرور ----------
let ChessCtor = null;
try {
  const mod = require("./lib/chess.min.cjs");
  ChessCtor = mod.Chess || mod;
} catch (e) {
  try {
    const mod2 = require("./lib/chess.min.cjs");
    ChessCtor = mod2.Chess || mod2;
  } catch (e2) {
    console.error("[Online] lib/chess.min.js یافت نشد — اعتبارسنجی حرکات غیرفعال");
  }
}

const ROOT = __dirname;
// 🧪 تست‌ها می‌توانند دیتادیر جدا بدهند تا دادهٔ واقعی آلوده نشود
const DATA_DIR = process.env.CHESSHUB_ONLINE_DATA
  ? path.resolve(process.env.CHESSHUB_ONLINE_DATA)
  : path.join(ROOT, "data");
const USERS_FILE = path.join(DATA_DIR, "online_users.json");
const GAMES_FILE = path.join(DATA_DIR, "online_games.json");
// 🔄 ماندگاری داده‌ها با گیت‌هاب (اختیاری — با GITHUB_TOKEN فعال می‌شود)
let dataSync = null;
try { dataSync = require("./data-sync-missing"); } catch (e) { dataSync = null; }
const ELO_K = 32;
const START_RATING = 1200;
const NAME_COOLDOWN_MS = 15 * 24 * 3600 * 1000; // ۱۵ روز
const ABORT_TIMEOUT_MS = 15000;
const DISCONNECT_TIMEOUT_MS = 15000;

// ---------- داده‌ها ----------
let users = {};       // userId → {name, avatar, rating, wins, losses, draws, nameChangedAt, createdAt, lastSeen}
let games = [];       // آرشیو همه‌ی بازی‌های تمام‌شده (فایل مدیر)
let dirtyUsers = false;
let dirtyGames = false;

function loadFiles() {
  try { users = JSON.parse(fs.readFileSync(USERS_FILE, "utf8")) || {}; } catch (e) { users = {}; }
  try { games = JSON.parse(fs.readFileSync(GAMES_FILE, "utf8")) || []; } catch (e) { games = []; }
}
function saveFiles(force) {
  if (dirtyUsers || force) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(USERS_FILE + ".tmp", JSON.stringify(users));
      fs.renameSync(USERS_FILE + ".tmp", USERS_FILE);
      dirtyUsers = false;
      if (dataSync) dataSync.pushLater("users.json"); // 🔄 همگام‌سازی گیت‌هاب
    } catch (e) { console.error("[Online] ذخیره users:", e.message); }
  }
  if (dirtyGames || force) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(GAMES_FILE + ".tmp", JSON.stringify(games));
      fs.renameSync(GAMES_FILE + ".tmp", GAMES_FILE);
      dirtyGames = false;
      if (dataSync) dataSync.pushLater("online_games.json"); // 🔄 همگام‌سازی گیت‌هاب
    } catch (e) { console.error("[Online] ذخیره games:", e.message); }
  }
}

// ---------- WebSocket (RFC 6455) ----------
const clients = new Set(); // {ws, userId, profile, alive, isAlive}

// ---------- 🔐 هویت امن ----------
// userId = «کلید خصوصی» نشست؛ هرگز برای دیگران ارسال نمی‌شود.
// pid    = شناسهٔ عمومی (hash یک‌طرفه) که در لیست‌ها/چالش‌ها دیده می‌شود.
// قبلاً userId واقعی برای همه broadcast می‌شد و هر کس می‌توانست با آن به‌جای دیگری وارد شود.
const PID_SALT = (process.env.CHESSHUB_PID_SALT || "") + crypto.randomBytes(16).toString("hex");
const pidToUser = new Map(); // pid → userId (فقط درون‌حافظه)
function pidOf(userId) {
  if (!userId) return null;
  const pid = "p" + crypto.createHash("sha256").update(PID_SALT + "|" + userId).digest("hex").slice(0, 14);
  pidToUser.set(pid, userId);
  return pid;
}
function cleanName(v) {
  // بدون کاراکترهای HTML/کنترلی — حتی اگر کلاینتی فراموش کند escape کند، XSS ممکن نیست
  return String(v == null ? "" : v).replace(/[<>"'&`\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
}
function cleanAvatar(v) {
  const a = String(v == null ? "" : v).trim();
  if (a.length > 300) return "";
  // فقط مسیر نسبی داخل سایت یا https (بدون javascript:/data:/http ناامن)
  if (/^\/?[A-Za-z0-9_\-][A-Za-z0-9_\-./]*$/.test(a) && !a.includes("..")) return a;
  if (/^https:\/\/[^\s"'<>`]+$/.test(a)) return a;
  return "";
}
let AUTH = { verifyToken: null, tokenFromReq: null };
const MAX_PREAUTH_MS = 10000; // سوکتی که ۱۰ثانیه auth نفرستد بسته می‌شود
const gamesMap = new Map(); // gameId → Game
const quickQueue = new Map(); // tcKey → [userId]
const challenges = new Map(); // challengeId → {from, to, tc, createdAt}
const invites = new Map(); // 🔗 کد دعوت → {from, tc, color, createdAt, expires}
const INVITE_TTL_MS = 30 * 60 * 1000; // اعتبار لینک دعوت: ۳۰ دقیقه
const userSockets = new Map(); // userId → client

// 🛡 Rate Limit سبک پیام WS — سطل توکن per-user (محافظت از حلقهٔ بازی)
const RATE_MAX = 40;         // سقف توکن
const RATE_REFILL = 20;      // توکن بر ثانیه
const rateBuckets = new Map(); // userId → {tokens, last}
function rateAllowed(userId) {
  if (!userId) return true;
  const now = Date.now();
  let b = rateBuckets.get(userId);
  if (!b) { b = { tokens: RATE_MAX, last: now, warned: false }; rateBuckets.set(userId, b); }
  b.tokens = Math.min(RATE_MAX, b.tokens + ((now - b.last) / 1000) * RATE_REFILL);
  b.last = now;
  if (b.tokens < 1) {
    if (!b.warned) { b.warned = true; return "warn"; }
    return false;
  }
  b.tokens -= 1;
  b.warned = false;
  return true;
}
setInterval(function () { // پاک‌سازی سطل‌های بی‌مصرف
  const now = Date.now();
  rateBuckets.forEach(function (b, uid) {
    if (now - b.last > 5 * 60 * 1000 && !userSockets.get(uid)) rateBuckets.delete(uid);
  });
}, 60000).unref();

function wsSend(client, obj) {
  if (!client || !client.ws) return;
  // ⚠️ net.Socket.readyState رشته است: "open" | "opening" | "closed" …
  const rs = client.ws.readyState;
  if (rs !== "open" && rs !== "writeOnly") return;
  try {
    client.ws.write(encodeFrame(JSON.stringify(obj)));
  } catch (e) {}
}
function wsSendTo(userId, obj) {
  const c = userSockets.get(userId);
  if (c) wsSend(c, obj);
}

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function acceptKey(key) {
  return crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
}

function encodeFrame(str, opcode) {
  const op = opcode || 0x81;
  const payload = Buffer.from(str, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([op, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = op; header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = op; header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

// پارسر فریم — پیام‌های کامل را برمی‌گرداند (بافر تکه‌تکه مدیریت می‌شود)
function createFrameParser(client, onMessage) {
  let buffer = Buffer.alloc(0);
  return function (chunk) {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      if (buffer.length < 2) return;
      const fin = (buffer[0] & 0x80) !== 0;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      if (len > 128 * 1024) { // 128KB سقف
        try { client.ws.destroy(); } catch (e) {}
        return;
      }
      let maskKey = null;
      if (masked) {
        if (buffer.length < offset + 4) return;
        maskKey = buffer.slice(offset, offset + 4);
        offset += 4;
      }
      if (buffer.length < offset + len) return;
      let payload = buffer.slice(offset, offset + len);
      if (maskKey) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
      }
      buffer = buffer.slice(offset + len);

      if (opcode === 0x8) { // close
        try { client.ws.end(encodeFrame("", 0x88)); } catch (e) {}
        try { client.ws.destroy(); } catch (e) {}
        return;
      }
      if (opcode === 0x9) { // ping → pong
        try { client.ws.write(encodeFrame(payload.toString("utf8"), 0x8a)); } catch (e) {}
        continue;
      }
      if (opcode === 0xa) continue; // pong
      if (opcode === 0x1 || opcode === 0x0 || opcode === 0x2) {
        if (!fin) continue; // فریم‌های چندتکه نادر — ساده رد می‌شویم (پیام‌های ما کوچک‌اند)
        onMessage(payload.toString("utf8"));
      }
    }
  };
}

// ---------- بازی ----------
let gameSeq = 1;
function newGameId() {
  return "g" + Date.now().toString(36) + (gameSeq++).toString(36);
}

function tcKey(tc) { return tc.base + "+" + tc.inc; }

function createGame(whiteId, blackId, tc) {
  const w = users[whiteId], b = users[blackId];
  const g = {
    id: newGameId(),
    white: whiteId,
    black: blackId,
    tc: { base: tc.base, inc: tc.inc },
    fen: ChessCtor ? new ChessCtor().fen() : "start",
    chess: ChessCtor ? new ChessCtor() : null,
    moves: [],
    lastMove: null,
    clocks: { w: tc.base, b: tc.base },
    lastTick: Date.now(),
    started: false,       // اولین حرکت زده شده؟
    startedAt: null,
    over: false,
    result: null,
    reason: null,
    drawOffer: null,      // userId کسی که پیشنهاد داده
    disconnectTimer: null,
    disconnectSide: null,
    abortTimer: null,
    abortDeadline: 0,     // ⏱ مهلت ۱۵ثانیه‌ای نوبت‌دار قبل از دو حرکت کامل
    spectators: new Set(),
    chat: [],
  };
  gamesMap.set(g.id, g);
  armAbortTimer(g);
  return g;
}

// ⏱ لغو خودکار دومرحله‌ای:
//   • تا وقتی کمتر از ۲ حرکت کامل است، «نوبت‌دار» ۱۵ ثانیه فرصت دارد
//   • سفید زد (۱ حرکت) → سیاه ۱۵ ثانیه فرصت دارد؛ نزد → لغو
//   • سیاه هم زد (۲ حرکت) → تایمر برای همیشه خاموش
//   • اگر نوبت‌دار آنلاین نیست (قطع شده) تایمر لغو مسلح نمی‌شود — تایمر قطعی می‌جوزد
function armAbortTimer(g) {
  clearTimeout(g.abortTimer);
  g.abortTimer = null;
  g.abortDeadline = 0;
  if (g.over || g.moves.length >= 2 || !g.chess) return;
  const turn = g.chess.turn();
  const turnId = turn === "w" ? g.white : g.black;
  if (!userSockets.get(turnId)) return; // قطع شده → تایمر قطعی
  g.abortDeadline = Date.now() + ABORT_TIMEOUT_MS;
  g.abortTimer = setTimeout(function () {
    if (!g.over && g.moves.length < 2) {
      finishGame(g, null, "abort", false);
    }
  }, ABORT_TIMEOUT_MS);
}

function gameClients(g) {
  const list = [];
  const wc = userSockets.get(g.white);
  const bc = userSockets.get(g.black);
  if (wc) list.push(wc);
  if (bc) list.push(bc);
  g.spectators.forEach(function (uid) {
    const sc = userSockets.get(uid);
    if (sc) list.push(sc);
  });
  return list;
}

function broadcastGame(g, msg) {
  gameClients(g).forEach(function (c) { wsSend(c, msg); });
}

function colorOf(g, userId) {
  return g.white === userId ? "w" : g.black === userId ? "b" : null;
}
function opponentOf(g, userId) {
  return g.white === userId ? g.black : g.black === userId ? g.white : null;
}
function oppProfile(g, userId) {
  const oid = opponentOf(g, userId);
  const o = oid ? users[oid] : null;
  if (!o || !oid) return null;
  return { userId: pidOf(oid), name: o.name, avatar: o.avatar, rating: o.rating };
}

function publicPosition(g) {
  const p = {
    t: "position",
    gameId: g.id,
    fen: g.fen,
    lastMove: g.lastMove,
    clocks: { w: Math.max(0, Math.ceil(g.clocks.w)), b: Math.max(0, Math.ceil(g.clocks.b)) },
    turn: g.chess ? g.chess.turn() : "w",
    moveCount: g.moves.length,
    started: g.started,
  };
  // ⏱ شمارش معکوس لغو خودکار — فقط وقتی مسلح است
  if (g.abortDeadline) p.abortIn = Math.max(0, (g.abortDeadline - Date.now()) / 1000);
  return p;
}

// ساعت: کم‌کردن از نوبت‌دار — هر ۱۰۰ms
function tickGames() {
  const now = Date.now();
  gamesMap.forEach(function (g) {
    if (g.over || !g.started) return;
    const turn = g.chess ? g.chess.turn() : "w";
    const dt = (now - g.lastTick) / 1000;
    g.lastTick = now;
    g.clocks[turn] = Math.max(0, g.clocks[turn] - dt);
    if (g.clocks[turn] <= 0) {
      // باخت با اتمام وقت (متریال ناکافی = مساوی)
      const loser = turn === "w" ? g.white : g.black;
      const insuff = g.chess && g.chess.insufficient_material();
      if (insuff) finishGame(g, "1/2-1/2", "insufficient", true);
      else finishGame(g, turn === "w" ? "0-1" : "1-0", "timeout", true, loser);
      return;
    }
  });
}

let clockSecond = 0;
setInterval(function () {
  tickGames();
  // ارسال ساعت ۱ بار در ثانیه
  clockSecond++;
  if (clockSecond % 10 === 0) {
    gamesMap.forEach(function (g) {
      // ⏱ برای بازی‌های هنوز شروع‌نشده هم فرستاده می‌شود تا شمارش معکوسِ
      // لغو ۱۵ثانیه‌ای (abortIn) روی صفحه‌ی هر دو بازیکن دیده شود
      if (!g.over) broadcastGame(g, publicPosition(g));
    });
  }
  // users/live هر ۲ ثانیه اگر تغییر
  if (clockSecond % 20 === 0) {
    broadcastUsers();
    broadcastLive();
    saveFiles(false);
  }
}, 100);

// ---------- پایان بازی ----------
function expectedScore(ra, rb) {
  return 1 / (1 + Math.pow(10, (rb - ra) / 400));
}
function eloDelta(ra, rb, score) {
  return Math.round(ELO_K * (score - expectedScore(ra, rb)));
}

function buildPgn(g) {
  if (!ChessCtor) return "";
  const cg = new ChessCtor();
  (g.moves || []).forEach(function (u) {
    try { cg.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" }); } catch (e) {}
  });
  const w = users[g.white] || { name: "؟" };
  const b = users[g.black] || { name: "؟" };
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, ".");
  const headers =
    '[Event "ChessHub آنلاین"]\n[Site "ChessHub"]\n[Date "' + date + '"]\n' +
    '[White "' + w.name + '"]\n[Black "' + b.name + '"]\n[Result "' + g.result + '"]\n' +
    '[TimeControl "' + g.tc.base + "+" + g.tc.inc + '"]\n\n';
  return headers + (cg.pgn ? (cg.pgn({ maxWidth: 80, newline: "\n" }) || "") : "") + " " + g.result;
}

function finishGame(g, result, reason, rated, loserId) {
  if (g.over) return;
  g.over = true;
  g.result = result || "*";
  g.reason = reason;
  clearTimeout(g.abortTimer);
  g.abortTimer = null;
  g.abortDeadline = 0;
  clearTimeout(g.disconnectTimer);
  g.disconnectTimer = null;

  const w = users[g.white];
  const b = users[g.black];
  let dw = 0, db = 0;
  if (rated && result !== "*") {
    const sw = result === "1-0" ? 1 : result === "0-1" ? 0 : 0.5;
    dw = eloDelta(w.rating, b.rating, sw);
    db = eloDelta(b.rating, w.rating, 1 - sw);
    w.rating = Math.max(100, w.rating + dw);
    b.rating = Math.max(100, b.rating + db);
    if (sw === 1) { w.wins++; b.losses++; }
    else if (sw === 0) { w.losses++; b.wins++; }
    else { w.draws++; b.draws++; }
    dirtyUsers = true;
    lbCache = null; // 🏆 جدول برترین‌ها باید از نو محاسبه شود
  }
  g.ratingDelta = { [g.white]: dw, [g.black]: db };

  // PGN + آرشیو (فایل مدیر — همه‌ی بازی‌ها)
  // ⚠️ بازی‌های «لغوشده» (قبل از دو حرکت) آرشیو نمی‌شوند تا فایل مدیر تمیز بماند
  if (reason !== "abort") {
    g.pgn = buildPgn(g);
    games.push({
      id: g.id,
      date: new Date().toISOString(),
      tc: g.tc.base + "+" + g.tc.inc,
      white: { id: g.white, name: w ? w.name : "؟", rating: w ? w.rating - dw : 0, delta: dw },
      black: { id: g.black, name: b ? b.name : "؟", rating: b ? b.rating - db : 0, delta: db },
      result: g.result,
      reason: reason,
      moves: g.moves,
      pgn: g.pgn,
    });
    if (games.length > 5000) games = games.slice(-4000); // نگه‌داری حافظه
    dirtyGames = true;
    saveFiles(false);
  }

  // پیام به بازیکن‌ها و تماشاگرها
  [g.white, g.black].forEach(function (uid) {
    const selfDelta = (g.ratingDelta || {})[uid] || 0;
    const opponent = oppProfile(g, uid);
    wsSendTo(uid, {
      t: "gameEnd",
      gameId: g.id,
      result: g.result,
      reason: reason,
      pgn: g.pgn,
      moves: g.moves,
      ratingChange: selfDelta,
      opponentName: opponent ? opponent.name : "حریف",
    });
  });
  // 📺 تماشاگرها هم نتیجه + حرکات + PGN می‌گیرند تا بتوانند بازی را مرور کنند
  const wNameEnd = w ? w.name : "؟", bNameEnd = b ? b.name : "؟";
  g.spectators.forEach(function (uid) {
    wsSendTo(uid, {
      t: "gameEnd", gameId: g.id, result: g.result, reason: reason,
      moves: g.moves || [], pgn: g.pgn || null,
      whiteName: wNameEnd, blackName: bNameEnd,
    });
  });

  setTimeout(function () {
    gamesMap.delete(g.id);
    broadcastLive();
  }, 10000);
  broadcastUsers();
}

// ---------- پروفایل ----------
function ensureUser(userId, name, avatar) {
  if (!users[userId]) {
    users[userId] = {
      name: cleanName(name) || "بازیکن",
      avatar: cleanAvatar(avatar),
      rating: START_RATING,
      wins: 0, losses: 0, draws: 0,
      // ⚠️ ۰ یعنی کاربر تازه‌وارد بلافاصله می‌تواند «نام اصلی» را انتخاب کند؛
      // پس از اولین تغییر نام، مهلت ۱۵ روزه فعال می‌شود
      nameChangedAt: 0,
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    dirtyUsers = true;
  }
  return users[userId];
}
function publicProfile(userId) {
  const u = users[userId];
  if (!u) return null;
  return {
    userId: pidOf(userId),
    name: u.name,
    avatar: u.avatar,
    rating: u.rating,
    wins: u.wins, losses: u.losses, draws: u.draws,
    playing: isPlaying(userId),
    nameChangeAvailable: Date.now() - u.nameChangedAt >= NAME_COOLDOWN_MS,
    nextNameChange: u.nameChangedAt + NAME_COOLDOWN_MS,
  };
}
function isPlaying(userId) {
  let found = false;
  gamesMap.forEach(function (g) {
    if (!g.over && (g.white === userId || g.black === userId)) found = true;
  });
  return found;
}

// ---------- broadcast لیست‌ها ----------
function broadcastUsers() {
  const list = [];
  userSockets.forEach(function (c, uid) {
    const p = publicProfile(uid);
    if (p) list.push(p);
  });
  const msg = { t: "users", list: list };
  userSockets.forEach(function (c) { wsSend(c, msg); });
}
function broadcastLive() {
  const list = [];
  gamesMap.forEach(function (g) {
    if (g.over) return;
    const w = users[g.white], b = users[g.black];
    list.push({
      gameId: g.id,
      white: { name: w ? w.name : "؟", rating: w ? w.rating : 0 },
      black: { name: b ? b.name : "؟", rating: b ? b.rating : 0 },
      tc: g.tc.base + "+" + g.tc.inc,
      moveCount: g.moves.length,
      spectators: g.spectators.size,
    });
  });
  const msg = { t: "live", list: list };
  userSockets.forEach(function (c) { wsSend(c, msg); });
}

// ---------- مدیریت پیام ----------
function handleAuth(client, msg) {
  // ۱) اگر نشست معتبر دارد (کوکی HttpOnly هنگام upgrade، یا توکن در پیام) → هویت از «حساب» می‌آید، نه از کلاینت
  let payload = client.session || null;
  if (!payload && msg.token && AUTH.verifyToken) payload = AUTH.verifyToken(String(msg.token));
  let userId, name, avatar, guestKey = null;
  if (payload) {
    userId = "a_" + crypto.createHash("sha256").update("acct|" + payload.u).digest("hex").slice(0, 24);
    name = payload.n;
    avatar = msg.avatar;
  } else {
    // ۲) مهمان: شناسهٔ خصوصی خودش (فقط [a-z0-9]؛ پیشوند a_ مخصوص حساب‌هاست و برای مهمان ممنوع)
    const g = String(msg.userId || "");
    userId = /^[A-Za-z0-9]{7,40}$/.test(g) ? g : "u" + crypto.randomBytes(8).toString("hex");
    name = msg.name;
    avatar = msg.avatar;
    guestKey = userId;
  }
  client.authedAt = Date.now();
  client.userId = userId;
  client.profile = ensureUser(userId, name, avatar);
  client.profile.lastSeen = Date.now();
  dirtyUsers = true;
  userSockets.set(userId, client);
  const p = publicProfile(userId);
  // guestKey فقط برای خودِ مهمان و فقط روی سوکت خودش — تا بعد از رفرش همان هویت را بگیرد
  if (guestKey) p.guestKey = guestKey;
  wsSend(client, { t: "authed", profile: p });
  broadcastUsers();
  broadcastLive();

  // بازی در جریان؟ → ادامه بعد از رفرش
  gamesMap.forEach(function (g) {
    if (g.over) return;
    const color = colorOf(g, userId);
    if (!color) return;
    // پاک‌سازی تایمر قطعی
    if (g.disconnectTimer && g.disconnectSide === userId) {
      clearTimeout(g.disconnectTimer);
      g.disconnectTimer = null;
      g.disconnectSide = null;
      broadcastGame(g, { t: "opponentReconnected", gameId: g.id });
    }
    wsSend(client, {
      t: "gameStart",
      gameId: g.id,
      color: color,
      fen: g.fen,
      tc: g.tc,
      opp: oppProfile(g, userId),
      reconnect: g.moves.length > 0,
      reconnectSecondsLeft: g.disconnectTimer ? DISCONNECT_TIMEOUT_MS / 1000 : 0,
      moves: g.moves.slice(), // 🔄 بازسازی فهرست حرکات پس از رفرش
      clocks: { w: Math.max(0, Math.ceil(g.clocks.w)), b: Math.max(0, Math.ceil(g.clocks.b)) },
    });
    wsSend(client, publicPosition(g));
    g.chat.forEach(function (ch) { wsSend(client, { t: "chat", gameId: g.id, from: ch.from, text: ch.text }); });
  });
}

function handleQuick(client, msg) {
  if (isPlaying(client.userId)) return wsSend(client, { t: "error", msg: "در حال بازی هستی — اول بازی را تمام کن" });
  const tc = validTC(msg.tc);
  if (!tc) return wsSend(client, { t: "error", msg: "کنترل زمان نامعتبر است" });
  const key = tcKey(tc);
  if (!quickQueue.has(key)) quickQueue.set(key, []);
  const q = quickQueue.get(key);
  if (process.env.QDBG) console.log("[QDBG] quick from", client.userId, "queue:", q.slice(), "own sockets:", userSockets.size);
  // حریف در صف؟
  const idx = q.findIndex(function (uid) { return uid !== client.userId; });
  if (idx >= 0) {
    const otherId = q.splice(idx, 1)[0];
    const other = userSockets.get(otherId);
    if (!other) {
      if (process.env.QDBG) console.log("[QDBG] matched with dead socket", otherId, "— requeue self");
      if (!q.includes(client.userId)) q.push(client.userId);
      return wsSend(client, { t: "searching", tc: tc.base + "+" + tc.inc });
    }
    // شروع بازی: سفید تصادفی
    const whiteFirst = Math.random() < 0.5;
    const g = createGame(whiteFirst ? otherId : client.userId, whiteFirst ? client.userId : otherId, tc);
    if (process.env.QDBG) console.log("[QDBG] matched", otherId, "vs", client.userId, "→", g.id);
    startForBoth(g);
  } else {
    // اگر خودش قبلاً در صف همین tc است، کاری نکن
    if (!q.includes(client.userId)) q.push(client.userId);
    wsSend(client, { t: "searching", tc: tc.base + "+" + tc.inc });
  }
}
function handleCancelQuick(client) {
  quickQueue.forEach(function (q, key) {
    const i = q.indexOf(client.userId);
    if (i >= 0) q.splice(i, 1);
  });
  wsSend(client, { t: "searchCancelled" });
}

function startForBoth(g) {
  [g.white, g.black].forEach(function (uid) {
    wsSendTo(uid, {
      t: "gameStart",
      gameId: g.id,
      color: colorOf(g, uid),
      fen: g.fen,
      tc: g.tc,
      opp: oppProfile(g, uid),
    });
  });
  broadcastLive();
  broadcastUsers();
}

function handleChallenge(client, msg) {
  if (isPlaying(client.userId)) return wsSend(client, { t: "error", msg: "در حال بازی هستی — اول بازی را تمام کن" });
  const targetId = pidToUser.get(String(msg.target || ""));
  const target = targetId ? userSockets.get(targetId) : null;
  const tc = validTC(msg.tc);
  if (!tc) return wsSend(client, { t: "error", msg: "کنترل زمان نامعتبر است" });
  if (!target) return wsSend(client, { t: "challengeFailed", reason: "offline" });
  if (isPlaying(targetId)) return wsSend(client, { t: "challengeFailed", reason: "playing" });
  const id = "c" + crypto.randomBytes(4).toString("hex");
  challenges.set(id, { from: client.userId, to: targetId, tc: tc, createdAt: Date.now() });
  const fromP = publicProfile(client.userId);
  wsSend(target, { t: "challengeIncoming", id: id, from: { userId: fromP.userId, name: fromP.name, avatar: fromP.avatar, rating: fromP.rating }, tc: tc });
  wsSend(client, { t: "challengeSent" });
}
function handleChallengeResp(client, msg) {
  const ch = challenges.get(msg.id);
  if (!ch || ch.to !== client.userId) return;
  challenges.delete(msg.id);
  const fromC = userSockets.get(ch.from);
  if (!msg.accept) {
    if (fromC) wsSend(fromC, { t: "challengeDeclined" });
    return;
  }
  if (!fromC || isPlaying(ch.from) || isPlaying(ch.to)) {
    if (fromC) wsSend(fromC, { t: "error", msg: "دعوت دیگر معتبر نیست" });
    return;
  }
  const whiteFirst = Math.random() < 0.5;
  const g = createGame(whiteFirst ? ch.from : ch.to, whiteFirst ? ch.to : ch.from, ch.tc);
  startForBoth(g);
}

function handleMove(client, msg) {
  const g = gamesMap.get(msg.gameId);
  if (!g || g.over) return;
  const color = colorOf(g, client.userId);
  if (!color) return; // تماشاگر
  if (!g.chess) return;
  if (g.chess.turn() !== color) return;
  // شروع رسمی بازی با اولین حرکت
  if (g.moves.length === 0) {
    g.started = true;
    g.startedAt = Date.now();
  }
  if (g.disconnectTimer) { clearTimeout(g.disconnectTimer); g.disconnectTimer = null; g.disconnectSide = null; }

  const mv = g.chess.move({ from: msg.from, to: msg.to, promotion: msg.promotion || "q" });
  if (!mv) {
    return wsSend(client, { t: "error", msg: "حرکت غیرقانونی", gameId: g.id, fen: g.fen });
  }
  // 🧹 promotion فقط برای ترفیع واقعی ذخیره می‌شود
  const promoStored = mv.promotion ? (msg.promotion || "q") : "";
  g.moves.push(msg.from + msg.to + promoStored);
  g.fen = g.chess.fen();
  g.lastMove = { from: mv.from, to: mv.to };
  g.drawOffer = null;
  // ⏱ ساعت لغو: بعد از هر حرکت، تا وقتی کمتر از ۲ حرکت است تایمر برای نوبت‌دار بعدی مسلح می‌شود
  armAbortTimer(g);
  // افزوده
  const turn = g.chess.turn(); // نوبت بعدی
  const other = turn === "w" ? "b" : "w";
  g.clocks[other] += g.tc.inc;
  g.lastTick = Date.now();
  broadcastGame(g, publicPosition(g));

  // تشخیص پایان
  const cg = g.chess;
  if (cg.in_checkmate()) {
    return finishGame(g, color === "w" ? "1-0" : "0-1", "checkmate", true);
  }
  if (cg.in_stalemate()) return finishGame(g, "1/2-1/2", "stalemate", true);
  if (cg.insufficient_material()) return finishGame(g, "1/2-1/2", "insufficient", true);
  if (cg.in_threefold_repetition()) return finishGame(g, "1/2-1/2", "threefold", true);
  if (cg.in_draw()) return finishGame(g, "1/2-1/2", "fifty", true);
}

function handleResign(client, msg) {
  const g = gamesMap.get(msg.gameId);
  if (!g || g.over) return;
  const color = colorOf(g, client.userId);
  if (!color || g.moves.length === 0) return; // قبل از حرکت اول = لغو نه تسلیم
  finishGame(g, color === "w" ? "0-1" : "1-0", "resign", true, client.userId);
}

// 🚫 لغو بازی — قاعده‌ی کامل:
//   • حرکتی زده نشده (۰ حرکت): هر دو طرف می‌توانند لغو کنند
//   • سفید حرکت اول را زده (۱ حرکت): فقط سیاه می‌تواند لغو کند
//   • سیاه هم زده (۲+ حرکت): هیچ‌کس — به‌جایش تسلیم/مساوی
function handleAbort(client, msg) {
  const g = gamesMap.get(msg.gameId);
  if (!g || g.over) return;
  const color = colorOf(g, client.userId);
  if (!color) return;
  if (g.moves.length === 0) return finishGame(g, null, "abort", false);
  if (g.moves.length === 1 && color === "b") return finishGame(g, null, "abort", false);
}

function handleDrawOffer(client, msg) {
  const g = gamesMap.get(msg.gameId);
  if (!g || g.over || g.moves.length === 0) return;
  if (colorOf(g, client.userId)) {
    g.drawOffer = client.userId;
    const opp = opponentOf(g, client.userId);
    wsSendTo(opp, { t: "drawOffered", gameId: g.id });
  }
}
function handleDrawResp(client, msg) {
  const g = gamesMap.get(msg.gameId);
  if (!g || g.over) return;
  if (colorOf(g, client.userId)) {
    if (msg.accept && g.drawOffer && g.drawOffer !== client.userId) {
      finishGame(g, "1/2-1/2", "draw-agreement", true);
    } else {
      g.drawOffer = null;
      const opp = opponentOf(g, client.userId);
      wsSendTo(opp, { t: "drawDeclined", gameId: g.id });
    }
  }
}

function handleChat(client, msg) {
  const g = gamesMap.get(msg.gameId);
  if (!g) return;
  const color = colorOf(g, client.userId);
  if (!color) {
    // 📺 تماشاگر اجازه‌ی چت ندارد
    return wsSend(client, { t: "error", msg: "تماشاگر نمی‌تواند چت کند" });
  }
  const me = users[client.userId];
  const text = String(msg.text || "").slice(0, 300).trim();
  if (!text) return;
  g.chat.push({ from: me.name, text: text });
  if (g.chat.length > 50) g.chat.shift();
  broadcastGame(g, { t: "chat", gameId: g.id, from: me.name, text: text });
}

function handleSpectate(client, msg) {
  const g = gamesMap.get(msg.gameId);
  if (!g) return wsSend(client, { t: "error", msg: "بازی یافت نشد" });
  // 🚫 بازیکن خودِ بازی نمی‌تواند بازی خودش را تماشا کند
  if (colorOf(g, client.userId)) {
    return wsSend(client, { t: "error", msg: "بازی خودت را نمی‌توانی تماشا کنی" });
  }
  g.spectators.add(client.userId);
  const wU = users[g.white] || {}, bU = users[g.black] || {};
  wsSend(client, {
    t: "spectateStart",
    gameId: g.id,
    tc: g.tc,
    white: { name: wU.name || "؟", avatar: wU.avatar || "", rating: wU.rating || 0 },
    black: { name: bU.name || "؟", avatar: bU.avatar || "", rating: bU.rating || 0 },
    moveCount: g.moves.length,
    spectators: g.spectators.size,
  });
  wsSend(client, publicPosition(g));
  g.chat.forEach(function (ch) { wsSend(client, { t: "chat", gameId: g.id, from: ch.from, text: ch.text }); });
  wsSend(client, { t: "spectators", gameId: g.id, n: g.spectators.size });
  broadcastGame(g, { t: "spectators", gameId: g.id, n: g.spectators.size });
  broadcastLive();
}
function handleUnSpectate(client) {
  gamesMap.forEach(function (g) {
    if (g.spectators.delete(client.userId)) {
      broadcastGame(g, { t: "spectators", gameId: g.id, n: g.spectators.size });
    }
  });
  wsSend(client, { t: "spectateEnd" });
}

function handleUpdateProfile(client, msg) {
  const u = users[client.userId];
  if (!u) return;
  let changed = false;
  if (msg.name && typeof msg.name === "string") {
    const name = cleanName(msg.name);
    if (name.length >= 2 && name !== u.name) {
      if (Date.now() - u.nameChangedAt < NAME_COOLDOWN_MS) {
        return wsSend(client, {
          t: "error",
          code: "nameCooldown",
          msg: "نام کاربری فقط هر ۱۵ روز یک‌بار قابل تغییر است",
          nextChange: u.nameChangedAt + NAME_COOLDOWN_MS,
        });
      }
      u.name = name;
      u.nameChangedAt = Date.now();
      changed = true;
    }
  }
  if (typeof msg.avatar === "string") {
    u.avatar = cleanAvatar(msg.avatar);
    changed = true;
  }
  if (changed) dirtyUsers = true;
  wsSend(client, { t: "authed", profile: publicProfile(client.userId) });
  broadcastUsers();
}

// 🏆 لیدربورد — رتبه‌بندی بازیکنان بر اساس ریتینگ Elo، برد/باخت/مساوی و کیفیت حریف‌ها
let lbCache = null; // کش — با هر بازی ریتینگ‌دار باطل می‌شود

function computeLeaderboard() {
  if (lbCache) return lbCache;
  const stats = {};
  Object.keys(users).forEach(function (uid) {
    const u = users[uid];
    const played = (u.wins || 0) + (u.losses || 0) + (u.draws || 0);
    if (played <= 0) return; // فقط کسانی که بازی ریتینگ‌دار دارند
    stats[uid] = {
      userId: pidOf(uid), name: u.name, avatar: u.avatar || "", rating: u.rating || START_RATING,
      wins: u.wins || 0, losses: u.losses || 0, draws: u.draws || 0,
      games: played, winRate: 0, avgOpp: 0, bestWin: null,
      _oppSum: 0, _oppN: 0,
    };
  });
  // میانگین ریتینگ حریف‌ها + بهترین برد (حریف قوی‌تر شکست‌داده‌شده) از آرشیو
  games.forEach(function (g) {
    if (!g || !g.white || !g.black) return;
    [[g.white, g.black], [g.black, g.white]].forEach(function (pair) {
      const me = pair[0], opp = pair[1];
      const s = stats[me.id];
      if (!s) return;
      const oppR = opp.rating || 0;
      s._oppSum += oppR; s._oppN++;
      const iWon = (me === g.white && g.result === "1-0") || (me === g.black && g.result === "0-1");
      if (iWon && (!s.bestWin || oppR > s.bestWin.rating)) {
        s.bestWin = { rating: oppR, name: opp.name || "؟" };
      }
    });
  });
  const list = Object.keys(stats).map(function (uid) {
    const s = stats[uid];
    s.winRate = s.games ? Math.round(((s.wins + s.draws * 0.5) / s.games) * 100) : 0;
    s.avgOpp = s._oppN ? Math.round(s._oppSum / s._oppN) : 0;
    delete s._oppSum; delete s._oppN;
    return s;
  });
  list.sort(function (a, b) {
    return b.rating - a.rating || b.wins - a.wins || b.winRate - a.winRate || String(a.name).localeCompare(String(b.name), "fa");
  });
  lbCache = list.slice(0, 500); // تا ۵۰۰ نفر نمایش داده می‌شوند
  return lbCache;
}

function handleLeaderboard(client) {
  wsSend(client, { t: "leaderboard", list: computeLeaderboard() });
}

function handleMyGames(client) {
  const mine = games
    .filter(function (g) { return g.white.id === client.userId || g.black.id === client.userId; })
    .slice(-50)
    .reverse()
    .map(function (g) {
      const iAmWhite = g.white.id === client.userId;
      return {
        id: g.id,
        date: g.date,
        tc: g.tc,
        result: g.result,
        reason: g.reason,
        opponent: (function (o) { return { name: o.name, rating: o.rating, delta: o.delta }; })(iAmWhite ? g.black : g.white),
        myColor: iAmWhite ? "w" : "b",
        moves: g.moves,
        pgn: g.pgn,
        myDelta: iAmWhite ? g.white.delta : g.black.delta,
      };
    });
  wsSend(client, { t: "games", list: mine });
}

// 🔗 دعوت‌نامهٔ خصوصی — بازی فقط با بازکردن لینک معتبر قابل پیوستن است
function inviteCleanup() {
  const now = Date.now();
  invites.forEach(function (inv, code) {
    if (inv.expires < now) invites.delete(code);
  });
}
setInterval(inviteCleanup, 60000).unref();

function handleCreateInvite(client, msg) {
  inviteCleanup();
  if (isPlaying(client.userId)) {
    return wsSend(client, { t: "error", msg: "در حال بازی هستی — اول بازی را تمام کن" });
  }
  // هر کاربر حداکثر یک دعوت فعال
  invites.forEach(function (inv, code) {
    if (inv.from === client.userId) invites.delete(code);
  });
  const tc = validTC(msg.tc);
  if (!tc) return wsSend(client, { t: "error", msg: "کنترل زمان نامعتبر است" });
  const color = msg.color === "w" || msg.color === "b" ? msg.color : "any";
  const code = crypto.randomBytes(4).toString("hex"); // ۸ کاراکتر
  invites.set(code, { from: client.userId, tc: tc, color: color, createdAt: Date.now(), expires: Date.now() + INVITE_TTL_MS });
  wsSend(client, { t: "inviteCreated", code: code, tc: tc, color: color, expiresIn: INVITE_TTL_MS / 1000 });
}
function handleJoinInvite(client, msg) {
  inviteCleanup();
  const code = String(msg.code || "").trim().toLowerCase();
  const inv = invites.get(code);
  if (!inv) return wsSend(client, { t: "inviteGone", msg: "این دعوت‌نامه معتبر نیست" });
  if (inv.expires < Date.now()) { invites.delete(code); return wsSend(client, { t: "inviteGone", msg: "این دعوت‌نامه منقضی شده است" }); }
  if (inv.from === client.userId) return wsSend(client, { t: "inviteSelf", msg: "نمی‌توانی دعوت خودت را بپذیری" });
  if (isPlaying(client.userId)) return wsSend(client, { t: "error", msg: "در حال بازی هستی — اول بازی را تمام کن" });
  const creator = userSockets.get(inv.from);
  if (!creator) { invites.delete(code); return wsSend(client, { t: "inviteGone", msg: "سازندهٔ دعوت آنلاین نیست — دعوت باطل شد" }); }
  if (isPlaying(inv.from)) { invites.delete(code); return wsSend(client, { t: "inviteGone", msg: "سازندهٔ دعوت الآن در بازی است" }); }
  invites.delete(code); // تک‌مصرف
  // رنگ‌ها: سازنده رنگ انتخابی‌اش را می‌گیرد (any = تصادفی)
  let whiteId, blackId;
  if (inv.color === "any") {
    const creatorWhite = Math.random() < 0.5;
    whiteId = creatorWhite ? inv.from : client.userId;
    blackId = creatorWhite ? client.userId : inv.from;
  } else if (inv.color === "w") {
    whiteId = inv.from; blackId = client.userId;
  } else {
    whiteId = client.userId; blackId = inv.from;
  }
  const g = createGame(whiteId, blackId, inv.tc);
  startForBoth(g);
}
function handleCancelInvite(client) {
  let found = false;
  invites.forEach(function (inv, code) {
    if (inv.from === client.userId) { invites.delete(code); found = true; }
  });
  wsSend(client, { t: "inviteCancelled", cancelled: found });
}

// 🔍 جستجوی بازی‌های آرشیو با نام کاربری — قانون دسترسی:
//   • بازی‌هایی که خودِ درخواست‌کننده در آن‌ها بوده → حرکات + PGN کامل (مرور ممکن)
//   • بقیه → فقط خلاصهٔ عمومی (بازیکن‌ها، ریتینگ، نتیجه، زمان، تاریخ) بدون حرکات
function handleFindGames(client, msg) {
  const q = String(msg.name || "").trim().toLowerCase();
  if (q.length < 2) return wsSend(client, { t: "findGames", list: [], query: q });
  const mine = games
    .filter(function (g) {
      return (g.white.name || "").toLowerCase().indexOf(q) >= 0 || (g.black.name || "").toLowerCase().indexOf(q) >= 0;
    })
    .slice(-120)
    .reverse()
    .map(function (g) {
      const involved = g.white.id === client.userId || g.black.id === client.userId;
      return {
        id: g.id,
        date: g.date,
        tc: g.tc,
        result: g.result,
        reason: g.reason,
        white: { name: g.white.name, rating: g.white.rating, delta: g.white.delta },
        black: { name: g.black.name, rating: g.black.rating, delta: g.black.delta },
        involved: involved,
        // حرکات فقط برای بازی‌های خودِ کاربر (قانون حریم خصوصی myGames)
        moves: involved ? g.moves : null,
        pgn: involved ? g.pgn : null,
      };
    });
  wsSend(client, { t: "findGames", list: mine, query: q });
}

function validTC(tc) {
  if (!tc) return null;
  let base = parseInt(tc.base, 10);
  let inc = parseInt(tc.inc, 10);
  if (!isFinite(base) || !isFinite(inc)) return null;
  base = Math.max(30, Math.min(7200, base));
  inc = Math.max(0, Math.min(60, inc));
  return { base: base, inc: inc };
}

// ---------- قطع اتصال ----------
function handleDisconnect(client) {
  if (client.userId) {
    // از صف‌ها پاک کن
    quickQueue.forEach(function (q) {
      const i = q.indexOf(client.userId);
      if (i >= 0) q.splice(i, 1);
    });
    challenges.forEach(function (ch, id) {
      if (ch.from === client.userId) challenges.delete(id);
    });
    invites.forEach(function (inv, code) {
      if (inv.from === client.userId) invites.delete(code);
    });
    if (userSockets.get(client.userId) === client) userSockets.delete(client.userId);

    // اگر در بازی فعال است → مهلت ۱۵ثانیه
    gamesMap.forEach(function (g) {
      if (g.over) return;
      const color = colorOf(g, client.userId);
      if (!color) {
        if (g.spectators.delete(client.userId)) {
          broadcastGame(g, { t: "spectators", gameId: g.id, n: g.spectators.size });
        }
        return;
      }
      if (g.moves.length === 0) {
        // هنوز حرکتی نزده → لغو بازی
        clearTimeout(g.abortTimer);
        g.abortTimer = null;
        g.abortDeadline = 0;
        finishGame(g, null, "abort", false);
        return;
      }
      const opp = opponentOf(g, client.userId);
      // تایمر قطعی اولویت دارد — تایمر لغو خاموش شود تا دو حکم متناقض نیایند
      clearTimeout(g.abortTimer);
      g.abortTimer = null;
      g.abortDeadline = 0;
      wsSendTo(opp, { t: "opponentDisconnected", gameId: g.id, seconds: DISCONNECT_TIMEOUT_MS / 1000 });
      clearTimeout(g.disconnectTimer);
      g.disconnectSide = client.userId;
      g.disconnectTimer = setTimeout(function () {
        if (!g.over) {
          finishGame(g, color === "w" ? "0-1" : "1-0", "disconnect", true, client.userId);
        }
      }, DISCONNECT_TIMEOUT_MS);
    });
    broadcastUsers();
  }
  clients.delete(client);
}

// ---------- اتصال ----------
function attach(server, opts) {
  if (opts) AUTH = { verifyToken: opts.verifyToken || null, tokenFromReq: opts.tokenFromReq || null };
  loadFiles();
  // 🔧 unref — تایمر ذخیره نباید اجازهٔ خروج پروسهٔ تست/سرور را ببندد
  const saveTimer = setInterval(function () { saveFiles(false); }, 2000);
  if (saveTimer.unref) saveTimer.unref();

  // 🔄 ماندگاری گیت‌هاب — اگر فایل‌های محلی نبودند از ریپو برمی‌گردند
  if (dataSync) {
    dataSync.init().then(function (fetched) {
      if (fetched && fetched.length) {
        loadFiles(); // داده‌های بازیابی‌شده را دوباره بخوان
        broadcastUsers();
        broadcastLive();
        console.log("[Sync] بازگردانی از گیت‌هاب: " + fetched.join(", "));
      }
    }).catch(function () {});
  }

  process.on("SIGTERM", function () { saveFiles(true); });
  process.on("SIGINT", function () { saveFiles(true); });
  process.on("exit", function () { saveFiles(true); });

  server.on("upgrade", function (req, socket, head) {
    try {
      const key = req.headers["sec-websocket-key"];
      if (!key) { socket.destroy(); return; }
      // 🛡 Cross-Site WebSocket Hijacking: مرورگر همیشه Origin می‌فرستد؛ فقط همین سایت مجاز است
      const origin = req.headers.origin;
      if (origin) {
        let okOrigin = false;
        try { okOrigin = new URL(String(origin)).host === String(req.headers.host || ""); } catch (e) { okOrigin = false; }
        if (!okOrigin) {
          socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
      }
      let session = null;
      try { if (AUTH.verifyToken && AUTH.tokenFromReq) session = AUTH.verifyToken(AUTH.tokenFromReq(req)) || null; } catch (e) { session = null; }
      const accept = acceptKey(key);
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        "Sec-WebSocket-Accept: " + accept + "\r\n\r\n"
      );
      socket.setNoDelay(true);

      const client = { ws: socket, userId: null, profile: null, session: session };
      clients.add(client);
      // سوکت بدون auth تا ۱۰ثانیه → بسته (جلوگیری از انباشت اتصال‌های بی‌صاحب)
      const preAuth = setTimeout(function () { if (!client.userId) { try { socket.destroy(); } catch (e) {} } }, MAX_PREAUTH_MS);
      if (preAuth.unref) preAuth.unref();
      socket.on("close", function () { clearTimeout(preAuth); });

      const parser = createFrameParser(client, function (text) {
        try {
          const msg = JSON.parse(text);
          if (!msg || typeof msg !== "object") return;
          if (!client.userId && msg.t !== "auth" && msg.t !== "ping") return; // بدون هویت فقط auth/ping
          // 🛡 Rate Limit — پیام‌های بازی/چت را کنترل می‌کند (auth و ping آزادند)
          if (client.userId && msg.t !== "auth" && msg.t !== "ping") {
            const rl = rateAllowed(client.userId);
            if (rl === false) return; // بی‌صدا رد — حمله‌کننده
            if (rl === "warn") return wsSend(client, { t: "error", msg: "پیام‌ها خیلی سریع است — آرام‌تر" });
          }
          route(client, msg);
        } catch (e) {
          console.error("[Online] خطای پردازش پیام:", e.message);
        }
      });

      socket.on("data", parser);
      socket.on("close", function () { handleDisconnect(client); });
      socket.on("error", function () { handleDisconnect(client); });
      if (head && head.length) parser(head);
    } catch (e) {
      try { socket.destroy(); } catch (e2) {}
    }
  });

  console.log("[Online] ماژول بازی آنلاین فعال شد — ws://<host> (WebSocket خالص)");
}

function route(client, msg) {
  switch (msg.t) {
    case "auth": return handleAuth(client, msg);
    case "quick": return handleQuick(client, msg);
    case "cancelQuick": return handleCancelQuick(client);
    case "challenge": return handleChallenge(client, msg);
    case "challengeResp": return handleChallengeResp(client, msg);
    case "move": return handleMove(client, msg);
    case "resign": return handleResign(client, msg);
    case "abort": return handleAbort(client, msg);
    case "drawOffer": return handleDrawOffer(client, msg);
    case "drawResp": return handleDrawResp(client, msg);
    case "chat": return handleChat(client, msg);
    case "spectate": return handleSpectate(client, msg);
    case "unSpectate": return handleUnSpectate(client);
    case "leaderboard": return handleLeaderboard(client);
    case "listUsers": return broadcastUsers();
    case "listLive": return broadcastLive();
    case "myGames": return handleMyGames(client);
    case "findGames": return handleFindGames(client, msg);
    case "createInvite": return handleCreateInvite(client, msg);
    case "joinInvite": return handleJoinInvite(client, msg);
    case "cancelInvite": return handleCancelInvite(client);
    case "updateProfile": return handleUpdateProfile(client, msg);
    case "ping": return wsSend(client, { t: "pong" });
    default: break;
  }
}

// 📺 فهرست بازی‌های زنده برای صفحهٔ اصلی (/api/live-games) — نام، ساعت و
// لینک تماشای مستقیم؛ شناسهٔ بازی فقط برای «spectate» در URL می‌آید و
// هیچ دادهٔ خصوصی‌ای (FEN/حرکت‌ها) از این مسیر بیرون نمی‌رود
function fmtClock(sec) {
  const t = Math.max(0, Math.floor(Number(sec) || 0));
  return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
}
function liveGames() {
  const out = [];
  gamesMap.forEach(function (g) {
    if (g.over || !g.started) return;
    const w = users[g.white], b = users[g.black];
    out.push({
      white: w ? w.name : "؟",
      black: b ? b.name : "؟",
      status: "در جریان — " + g.tc.base / 60 + "+" + g.tc.inc,
      clockWhite: fmtClock(g.clocks && g.clocks.w),
      clockBlack: fmtClock(g.clocks && g.clocks.b),
      url: "/online?spectate=" + encodeURIComponent(g.id),
    });
  });
  return out.slice(0, 6);
}

module.exports = { attach: attach, liveGames: liveGames };
