#!/usr/bin/env python3
"""
ادغام دادهٔ نسخهٔ قدیمی ChessHub (فایل‌های gh-*.json کنار همین اسکریپت)
با دادهٔ محلی server/data — بدون از دست رفتن حساب/محتوای محلی.
اجرا: python import-data.py   (از همین پوشهٔ migration/)
"""
import json, os, hashlib, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)          # ریشهٔ پروژه
DATA = os.path.join(ROOT, "server", "data")
os.makedirs(DATA, exist_ok=True)

def norm(name):
    return " ".join(str(name).split()).lower()

def read_json(path, default):
    if not os.path.exists(path):
        return default
    try:
        return json.load(open(path, encoding="utf-8"))
    except Exception as e:
        print("⚠️ خواندن", path, "ناموفق:", e)
        return default

# ---------- حساب‌ها ----------
gh_acc = read_json(os.path.join(HERE, "gh-accounts.json"), {}).get("accounts", {})
acc_path = os.path.join(DATA, "accounts.json")
local = read_json(acc_path, {})
accounts = local.get("accounts", local) if isinstance(local, dict) else {}

added = 0
for disp, rec in gh_acc.items():
    key = norm(disp)
    if key in accounts:
        continue
    accounts[key] = {
        "name": rec.get("name", disp),
        "email": rec.get("email", ""),
        "salt": rec["salt"],
        "hash": rec["hash"],
        "avatar": rec.get("avatar", ""),
        "createdAt": rec.get("createdAt", 0),
        "lastLoginAt": rec.get("lastLoginAt", 0),
    }
    added += 1

# حساب ادمین اگر نبود بساز — رمز: Amirtaha1389
ADMIN = "Team ChessHub"
if norm(ADMIN) not in accounts:
    out = subprocess.check_output(
        ["node", "-e",
         "const c=require('crypto');const s=c.randomBytes(16).toString('hex');"
         "const h=c.scryptSync(process.argv[1],Buffer.from(s,'hex'),64,{N:16384,r:8,p:1}).toString('hex');"
         "console.log(s+' '+h);", "Amirtaha1389"],
        text=True,
    ).strip()
    salt, phash = out.split()
    accounts[norm(ADMIN)] = {
        "name": ADMIN, "email": "team@chesshub.local", "salt": salt, "hash": phash,
        "avatar": "images/avatars/1.jpg", "createdAt": 0, "lastLoginAt": 0, "isAdmin": True,
    }
    print("حساب ادمین Team ChessHub ساخته شد (رمز: Amirtaha1389)")

json.dump({"accounts": accounts}, open(acc_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("حساب‌ها:", len(accounts), "| اضافه‌شده از نسخهٔ قدیمی:", added)

# ---------- محتوای انجمنی ----------
gh_cc = read_json(os.path.join(HERE, "gh-community.json"), {})
deleted = set(gh_cc.get("deleted", {}).keys())
comm_path = os.path.join(DATA, "community.json")
lc = read_json(comm_path, {"lessons": [], "openings": [], "articles": [], "endgames": []})

def conv(items, existing_ids):
    out = []
    for it in items or []:
        if it.get("id") in deleted or it.get("id") in existing_ids:
            continue
        rec = dict(it)
        author = it.get("author", "نامشخص")
        rec["authorUsername"] = norm(author)
        rec["authorName"] = author
        rec.setdefault("visibility", "public")
        rec.setdefault("id", "srv_migrated_" + hashlib.md5(json.dumps(it, sort_keys=True).encode()).hexdigest()[:10])
        rec.setdefault("createdAt", 0)
        rec.setdefault("updatedAt", 0)
        out.append(rec)
    return out

for kind in ("lessons", "openings", "articles", "endgames"):
    existing_ids = {x.get("id") for x in lc.get(kind, [])}
    new_items = conv(gh_cc.get(kind), existing_ids)
    lc[kind] = list(new_items) + list(lc.get(kind, []))
    if new_items:
        print(kind, "+", len(new_items))

json.dump(lc, open(comm_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# ---------- پروفایل‌های بازی آنلاین ----------
gh_users = read_json(os.path.join(HERE, "gh-users.json"), {})
on_path = os.path.join(DATA, "online_users.json")
online = read_json(on_path, {})
added_u = 0
for uid, u in gh_users.items():
    if uid in online:
        continue
    online[uid] = {
        "name": u.get("name", ""), "avatar": u.get("avatar", ""),
        "rating": u.get("rating", 1200),
        "wins": u.get("wins", 0), "losses": u.get("losses", 0), "draws": u.get("draws", 0),
        "nameChangedAt": u.get("nameChangedAt", 0), "createdAt": u.get("createdAt", 0),
        "lastSeen": u.get("lastSeen", 0),
    }
    added_u += 1
json.dump(online, open(on_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("پروفایل آنلاین اضافه‌شده:", added_u)
print("✅ ادغام کامل شد — سرور را ری‌استارت کن (node server.js)")
