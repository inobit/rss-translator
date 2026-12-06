/// <reference types="@cloudflare/workers-types" />
import { Hono } from 'hono';
import type { WorkerEnv } from './types';
import { authMiddleware } from './middleware/auth';
import { registerRssRoute } from './routes/rss';
import { registerRawRoute } from './routes/raw';
import { registerMergeRoute } from './routes/merge';
import { registerTriggerRoute } from './routes/trigger';
import { registerFaviconRoute } from './routes/favicon';
// import { registerRefreshRoute } from './routes/refresh';        // 见下方注释

const app = new Hono<{ Bindings: WorkerEnv }>();

// 健康检查端点（无需鉴权）
app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// 需要鉴权的端点
app.use('/rss', authMiddleware);
app.use('/raw', authMiddleware);
app.use('/merge', authMiddleware);
app.use('/trigger', authMiddleware);
app.use('/refresh', authMiddleware);

// 站点图标（免鉴权，浏览器请求不带 token）
registerFaviconRoute(app);

registerRssRoute(app);
registerRawRoute(app);
registerMergeRoute(app);
registerTriggerRoute(app);
// ================================================================
// [VPS 迁移后回退旧版] 若需人工刷新，取消下面注释：
//   registerRefreshRoute(app);
// ================================================================
// registerRefreshRoute(app);

/**
 * 触发 box 执行定时任务（纯触发器，不阻塞、不求响应内容）。
 * box 后台执行解析/翻译，Worker 只发出唤醒。请求 header 带共享鉴权 token。
 * 地址由唯一的 RSS_BOX_URL 拼出（<base>/run），不再单独配唤醒 URL。
 */
async function wakeBox(env: WorkerEnv, mode: string): Promise<void> {
  const base = env.RSS_BOX_URL;
  const token = env.RSS_BOX_TOKEN;
  if (!base || !token) return;
  try {
    await fetch(`${base.replace(/\/+$/, '')}/run?mode=${mode}`, {
      method: 'POST',
      headers: { 'X-Box-Token': token },
    });
  } catch {
    // 纯触发器：失败静默，下一轮再触发
  }
}

// CF Worker 标准导出（fetch 路由 + scheduled 定时触发）
const worker = {
  fetch: app.fetch,
  // [instabox] Cron 定时任务：每 3 小时唤醒 box（mode=full）。
  // box 是唯一解析/翻译执行者，Worker 只做纯触发。
  async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    // 纯触发器：唤醒不阻塞 cron 返回，转由 ctx.waitUntil 挂起后台执行
    ctx.waitUntil(wakeBox(env, 'full'));
  },
};

export default worker;
