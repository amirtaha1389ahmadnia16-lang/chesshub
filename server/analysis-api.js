/**
 * API مسیرهای v1 — health و games. منطق در games.js؛ اینجا فقط HTTP.
 * حریم خصوصی: نام کاربری در لاگ ثبت نمی‌شود.
 */
import { getRecentGames } from './games.js';
import { PlatformError } from './platform.js';
import { ERROR_MESSAGES_FA } from './security.js';
import { ok, fail } from './router.js';

export function registerApiRoutes(router, corsOrigin) {
  router.add('GET', '/api/v1/health', (req, res, params, requestId) => {
    ok(res, requestId, { status: 'ok', uptimeSec: Math.floor(process.uptime()) }, corsOrigin);
  });

  router.add('GET', '/api/v1/games/:platform/:username', async (req, res, params, requestId) => {
    try {
      const result = await getRecentGames(params.platform, params.username);
      ok(
        res,
        requestId,
        {
          platform: params.platform,
          username: params.username,
          games: result.games,
          stats: result.stats,
        },
        corsOrigin
      );
    } catch (e) {
      handleApiError(e, res, requestId, corsOrigin);
    }
  });
}

export function handleApiError(e, res, requestId, corsOrigin) {
  if (e instanceof PlatformError) {
    fail(res, requestId, e.code, e.statusCode, e.message, corsOrigin);
    return;
  }
  // خطای ناشناخته — جزئیات داخلی افشا نمی‌شود (§9)
  console.error('[unhandled]', { requestId });
  fail(res, requestId, 'INTERNAL_ERROR', 500, ERROR_MESSAGES_FA.INTERNAL_ERROR, corsOrigin);
}
