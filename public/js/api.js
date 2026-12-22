/** کلاینت API v1 — شکل ثابت ApiOk/ApiError */

export class ApiClientError extends Error {
  constructor(code, message, statusCode) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function fetchGames(platform, username) {
  let res;
  try {
    res = await fetch(`/api/v1/games/${platform}/${encodeURIComponent(username)}`);
  } catch {
    throw new ApiClientError('NETWORK_ERROR', 'ارتباط با سرور برقرار نشد.', 0);
  }
  let body;
  try {
    body = await res.json();
  } catch {
    throw new ApiClientError('INTERNAL_ERROR', 'پاسخ سرور نامعتبر بود.', res.status);
  }
  if (!res.ok || !body.ok || !body.data) {
    throw new ApiClientError(body.error?.code ?? 'INTERNAL_ERROR', body.error?.message ?? 'دریافت بازی‌ها ناموفق بود.', res.status);
  }
  return body.data;
}
