import type { Hono } from 'hono';
import type { WorkerEnv } from '../types';
import { FAVICON_ICO_BASE64 } from '../assets/favicon-ico';

/** base64 → 二进制（Workers 与 Node 运行时均提供 atob） */
function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * GET /favicon.ico — 站点图标。免鉴权（浏览器请求不带 token），长缓存。
 */
export function registerFaviconRoute(app: Hono<{ Bindings: WorkerEnv }>) {
  const bytes = base64ToBytes(FAVICON_ICO_BASE64);
  app.get('/favicon.ico', () => {
    return new Response(bytes, {
      headers: {
        'Content-Type': 'image/x-icon',
        'Cache-Control': 'public, max-age=2592000, immutable',
      },
    });
  });
}
