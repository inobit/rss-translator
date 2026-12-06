import type { Hono } from 'hono';
import type { Context } from 'hono';
import type { WorkerEnv } from '../types';
import { makeBoxBytes } from '../instabox/box-http';

/** /trigger 唤醒 box 的合法模式（与 box POST /run 的 mode 对齐） */
const TRIGGER_MODES = ['full', 'meta', 'articles'] as const;

/**
 * GET/POST /trigger — 手动唤醒 box 后台跑一轮定时任务（mode=full|meta|articles，默认 full）。
 *
 * 纯转发：与 /merge 同路子，Worker 不读 config、不跑翻译，只把请求转成
 * box 的 POST /run；box 立即回 202 并在后台执行（single-flight，重复触发跳过）。
 */
async function triggerBox(c: Context<{ Bindings: WorkerEnv }>) {
  const mode = c.req.query('mode') ?? 'full';
  if (!(TRIGGER_MODES as readonly string[]).includes(mode)) {
    return c.json({ error: `Invalid mode: ${mode} (expected ${TRIGGER_MODES.join('|')})` }, 400);
  }

  const boxUrl = c.env.RSS_BOX_URL;
  const boxToken = c.env.RSS_BOX_TOKEN ?? '';

  if (!boxUrl) {
    return c.json({ error: 'Box not configured' }, 502);
  }

  const fwd = await makeBoxBytes(boxUrl, {
    method: 'POST',
    path: '/run',
    query: `mode=${mode}`,
    token: boxToken,
  });

  if (!fwd.boxOk) {
    const status = fwd.status >= 400 && fwd.status < 600 ? fwd.status : 502;
    return c.json({ error: `Forward to box failed: ${fwd.status}` }, status);
  }

  // 透传 box 的 202 响应体（{status, mode, watchdog_ms}）
  return new Response(fwd.body, {
    status: fwd.status,
    headers: { 'Content-Type': fwd.contentType },
  });
}

export function registerTriggerRoute(app: Hono<{ Bindings: WorkerEnv }>) {
  app.get('/trigger', triggerBox);
  app.post('/trigger', triggerBox);
}
