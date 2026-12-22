/**
 * ChessHub — admin-overrides.js (بازسازی‌شده)
 * ------------------------------------------------------------
 * لایهٔ اورراید ادمین روی محتوای پایهٔ سایت:
 *   GET /api/admin/overrides → { ok, overrides: { lessons:{id:{deleted|patch}}, openings:{cXiYj:{patch|deleted}} } }
 *   • load()               → Promise<{lessons, openings}> — شکل نرمال‌شده برای مصرف‌کننده‌ها
 *   • apply(type, list)    → Promise<list> — پچ/حذف روی یک فهرست محلی
 */
(function () {
  "use strict";

  var AdminOverrides = {
    _cache: null,

    load: function (force) {
      var self = this;
      if (!force && this._cache) return Promise.resolve(this._cache);
      return fetch("/api/admin/overrides", { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : {}; })
        .then(function (j) {
          var raw = (j && j.overrides) || {};
          var lessons = {};
          var src = raw.lessons || {};
          Object.keys(src).forEach(function (k) {
            var v = src[k];
            if (v === null) lessons[k] = null;
            else if (v && v.deleted) lessons[k] = null;
            else if (v && v.patch) lessons[k] = v.patch;
            else lessons[k] = v || null;
          });
          self._cache = {
            lessons: lessons,
            openings: raw.openings || {},
            articles: raw.articles || {},
            endgames: raw.endgames || {},
          };
          return self._cache;
        })
        .catch(function () {
          return { lessons: {}, openings: {}, articles: {}, endgames: {} };
        });
    },

    apply: function (type, list) {
      return this.load().then(function (ov) {
        var m = ov[type] || {};
        var out = [];
        (list || []).forEach(function (item) {
          var patch = m[String(item && item.id)];
          if (patch === null || (patch && patch.deleted)) return;
          out.push(patch ? Object.assign({}, item, patch) : item);
        });
        return out;
      });
    },
  };

  window.AdminOverrides = AdminOverrides;
})();
