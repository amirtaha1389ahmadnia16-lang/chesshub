/**
 * خطای پلتفرم + fetch امن با timeout و سقف حجم پاسخ.
 */
export class PlatformError extends Error {
  constructor(code, statusCode, message) {
    super(message);
    this.name = 'PlatformError';
    this.code = code; // PLATFORM_USER_NOT_FOUND | UPSTREAM_ERROR | NO_ANALYZABLE_GAMES | VALIDATION_ERROR
    this.statusCode = statusCode;
  }
}

export const UPSTREAM_TIMEOUT_MS = 10_000;
export const MAX_UPSTREAM_BYTES = 8 * 1024 * 1024;

/** fetch با AbortController؛ خطای شبکه → UPSTREAM_ERROR */
export async function safeFetch(url, headers = {}, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { headers, signal: controller.signal });
  } catch (e) {
    throw new PlatformError(
      'UPSTREAM_ERROR',
      502,
      e && e.name === 'AbortError' ? 'پاسخ پلتفرم بیش از حد طول کشید.' : 'اتصال به پلتفرم برقرار نشد.'
    );
  } finally {
    clearTimeout(timer);
  }
}

/** خواندن بدنه با سقف حجم */
export async function readBodyWithLimit(res) {
  const lenHeader = res.headers.get('content-length');
  if (lenHeader && Number(lenHeader) > MAX_UPSTREAM_BYTES) {
    throw new PlatformError('UPSTREAM_ERROR', 502, 'پاسخ پلتفرم بیش از حد بزرگ است.');
  }
  const text = await res.text();
  if (text.length > MAX_UPSTREAM_BYTES) {
    throw new PlatformError('UPSTREAM_ERROR', 502, 'پاسخ پلتفرم بیش از حد بزرگ است.');
  }
  return text;
}

const RETRYABLE_STATUS = new Set([403, 429, 500, 502, 503, 504]);

/**
 * fetch با تلاش مجدد برای خطاهای موقت upstream (رفتار متناوب Lichess/Cloudflare).
 * 404 فقط در صورت درخواست تماس‌گیرنده قابل تلاش مجدد است.
 * @returns {Promise<{res: Response, attempts: number}>}
 */
export async function fetchWithRetry(url, headers, fetchImpl, { retries = 2, baseDelayMs = 700, retryOn404 = false, delayFn = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let res = null;
  let attempts = 0;
  for (let i = 0; i <= retries; i++) {
    attempts = i + 1;
    res = await safeFetch(url, headers, fetchImpl);
    const retryable = RETRYABLE_STATUS.has(res.status) || (retryOn404 && res.status === 404);
    if (res.ok || !retryable || i === retries) break;
    await delayFn(baseDelayMs * 2 ** i);
  }
  return { res, attempts };
}

