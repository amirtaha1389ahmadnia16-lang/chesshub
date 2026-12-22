/**
 * روتر مینیمال — روش+الگو؛ پاسخ JSON با شکل ثابت؛ CORS دستی (بدون وابستگی).
 */
export class Router {
  constructor() {
    this.routes = []; // { method, pattern: RegExp, keys, handler }
  }

  add(method, pathPattern, handler) {
    // '/api/v1/games/:platform/:username' → regex با گروه‌ها
    const keys = [];
    const regexSrc = pathPattern
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          keys.push(seg.slice(1));
          return '([^/]+)';
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    this.routes.push({ method, pattern: new RegExp(`^${regexSrc}/?$`), keys, handler });
    return this;
  }

  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = r.pattern.exec(pathname);
      if (!m) continue;
      const params = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1] ?? '')));
      return { handler: r.handler, params };
    }
    return null;
  }
}

export function sendJson(res, statusCode, body, requestId, corsOrigin = '*') {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'access-control-allow-origin': corsOrigin,
    vary: 'Origin',
    'x-request-id': requestId,
    'cache-control': 'no-store',
  });
  res.end(payload);
}

export function ok(res, requestId, data, corsOrigin) {
  sendJson(res, 200, { ok: true, data, meta: { requestId } }, requestId, corsOrigin);
}

export function fail(res, requestId, code, statusCode, message, corsOrigin) {
  sendJson(res, statusCode, { ok: false, error: { code, message }, meta: { requestId } }, requestId, corsOrigin);
}
