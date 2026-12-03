import type { RssConfig } from '../types';
import { createLogger } from '../utils/logger';
import type { WorkerEnv } from '../types';

const CONFIG_KEY = 'config';

const ARTICLE_CACHE_PREFIX = 'cache:article:';
const ARTICLE_CACHE_VERSION = 'v1';
const DEFAULT_ARTICLE_CACHE_TTL = 30 * 24 * 60 * 60; // 30 天

const RSS_OUT_PREFIX = 'cache:rssout:'; // 成品 RSS XML 缓存前缀
const RSS_META_PREFIX = 'cache:rss:';
const RSS_META_VERSION = 'v3';
const DEFAULT_RSS_META_CACHE_TTL = 30 * 24 * 60 * 60; // 30 天

/**
 * pending 标记值：文章缓存沿用同一个 key（由 setArticleCache 覆盖）；
 * 源级重建占位则用独立 key（见 RSS_BUILD_PENDING_PREFIX），不会覆盖任何数据。
 */
const PENDING_MARKER = '__pending__';
const PENDING_TTL = 60; // 60 秒，防止死锁

/** 源级「正在重建成品 RSS」占位 key 前缀（必须独立于翻译记忆表） */
const RSS_BUILD_PENDING_PREFIX = 'cache:rssbuild:';

export interface RssItemMeta {
  title: string;
  description: string;
}

const logger = createLogger();

/** 简单字符串哈希（djb2） */
export function hashString(s: string): string {
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    hash = ((hash << 5) - hash + ch) | 0;
  }
  return (hash >>> 0).toString(16);
}

/** 对 URL 做 djb2 hash，用作子 key */
export function urlHash(url: string): string {
  return hashString(url);
}

function rssMetaKey(sourceId: string, targetLang: string): string {
  return `${RSS_META_PREFIX}${RSS_META_VERSION}:${sourceId}:${targetLang}`;
}

/** 读取某个 source 的翻译元数据缓存（{ urlHash → { title, description } }） */
export async function getRssMeta(
  env: WorkerEnv,
  sourceId: string,
  targetLang: string,
): Promise<Record<string, RssItemMeta> | null> {
  const key = rssMetaKey(sourceId, targetLang);
  try {
    const raw = await env.RSS_CACHE.get(key);
    if (!raw || raw === PENDING_MARKER) return null;
    logger.debug('RSS meta cache hit', { key });
    return JSON.parse(raw) as Record<string, RssItemMeta>;
  } catch (e) {
    logger.error('Failed to read RSS meta cache', { key, error: e });
    return null;
  }
}

/** 写入某个 source 的翻译元数据缓存 */
/** 获取某个 source 的成品 RSS XML 缓存 */
export function rssOutCacheKey(sourceId: string, targetLang: string): string {
  // 与 article key 一致，targetLang 纳入 key，避免不同目标语言互相覆盖成品 RSS
  return `${RSS_OUT_PREFIX}${targetLang}:${sourceId}`;
}

/** 写入某个 source 的成品 RSS XML 缓存（已组装好、文章 link 用相对路径） */
export async function setRssOutCache(
  env: WorkerEnv,
  sourceId: string,
  targetLang: string,
  xml: string,
  expirationTtl?: number,
): Promise<void> {
  const key = rssOutCacheKey(sourceId, targetLang);
  await env.RSS_CACHE.put(key, xml, {
    expirationTtl: expirationTtl ?? DEFAULT_RSS_META_CACHE_TTL,
  });
  logger.debug('RSS output cache set', { key });
}

export async function getRssOutCache(
  env: WorkerEnv,
  sourceId: string,
  targetLang: string,
): Promise<string | null> {
  const key = rssOutCacheKey(sourceId, targetLang);
  try {
    const raw = await env.RSS_CACHE.get(key);
    if (!raw) return null;
    return raw as string;
  } catch {
    return null;
  }
}

export async function setRssMeta(
  env: WorkerEnv,
  sourceId: string,
  targetLang: string,
  meta: Record<string, RssItemMeta>,
  expirationTtl?: number,
): Promise<void> {
  const key = rssMetaKey(sourceId, targetLang);
  await env.RSS_CACHE.put(key, JSON.stringify(meta), {
    expirationTtl: expirationTtl ?? DEFAULT_RSS_META_CACHE_TTL,
  });
  logger.debug('RSS meta cache set', { key, entries: Object.keys(meta).length });
}

export async function getConfig(env: WorkerEnv): Promise<RssConfig | null> {
  try {
    const raw = await env.RSS_CONFIG.get(CONFIG_KEY);
    if (!raw) return null;
    const config = JSON.parse(raw) as RssConfig;
    config.sources = config.sources.filter((s) => s.enabled !== false);
    return config;
  } catch {
    return null;
  }
}

export async function setConfig(_env: WorkerEnv, config: RssConfig): Promise<void> {
  console.log(JSON.stringify(config));
}

/** 删除文章 HTML 缓存 */
export async function deleteArticleCache(
  env: WorkerEnv,
  sourceId: string,
  url: string,
  targetLang: string,
): Promise<void> {
  const key = articleCacheKey(sourceId, url, targetLang);
  try {
    await env.RSS_CACHE.delete(key);
    logger.debug('Article cache deleted', { key });
  } catch (e) {
    logger.warn('Failed to delete article cache', { key, error: e });
  }
}

function articleCacheKey(sourceId: string, url: string, targetLang: string): string {
  const hash = hashString(url);
  return `${ARTICLE_CACHE_PREFIX}${ARTICLE_CACHE_VERSION}:${sourceId}:${hash}:${targetLang}`;
}

/** 获取缓存的翻译后文章 HTML（独立 KV namespace） */
export async function getArticleCache(
  env: WorkerEnv,
  sourceId: string,
  url: string,
  targetLang: string,
): Promise<string | null> {
  const key = articleCacheKey(sourceId, url, targetLang);
  try {
    const raw = await env.RSS_CACHE.get(key);
    if (!raw || raw === PENDING_MARKER) return null;
    logger.debug('Article cache hit', { key });
    return raw as string;
  } catch (e) {
    logger.error('Failed to read article cache', { key, error: e });
    return null;
  }
}

/** 缓存翻译后的文章 HTML（独立 KV namespace） */
export async function setArticleCache(
  env: WorkerEnv,
  sourceId: string,
  url: string,
  targetLang: string,
  html: string,
  expirationTtl?: number,
): Promise<void> {
  const key = articleCacheKey(sourceId, url, targetLang);
  await env.RSS_CACHE.put(key, html, {
    expirationTtl: expirationTtl ?? DEFAULT_ARTICLE_CACHE_TTL,
  });
  logger.debug('Article cache set', { key });
}

// ============== 异步翻译防重复 pending 标记 ==============

/**
 * 在文章缓存 key 上尝试标记 pending。
 * 返回 true：成功标记，可以开始翻译。false：已有缓存或已有 pending。
 * setArticleCache 会直接覆盖 pending 标记。
 */
export async function tryMarkArticlePending(
  env: WorkerEnv,
  sourceId: string,
  url: string,
  targetLang: string,
): Promise<boolean> {
  const key = articleCacheKey(sourceId, url, targetLang);
  try {
    const raw = await env.RSS_CACHE.get(key);
    if (raw) return false;
    await env.RSS_CACHE.put(key, PENDING_MARKER, { expirationTtl: PENDING_TTL });
    return true;
  } catch {
    return false;
  }
}

/** 源级重建占位 key（与翻译记忆表 cache:rss:v3:* 完全分开） */
function rssBuildPendingKey(sourceId: string, targetLang: string): string {
  return `${RSS_BUILD_PENDING_PREFIX}${sourceId}:${targetLang}`;
}

/**
 * 尝试占位「这个源正在重建成品 RSS」。
 * 返回 true：抢到占位，可以开始重建。false：60 秒内已有别的调用在重建。
 *
 * 占位必须用独立 key：历史上它复用了翻译记忆表 key（cache:rss:v3:*），
 * 而记忆表一落地就长期存在，于是返回恒为 false，定时任务的元信息阶段被永久跳过，
 * 各源成品 RSS（以及 /merge）再也没有重建过。
 */
export async function tryMarkRssPending(
  env: WorkerEnv,
  sourceId: string,
  targetLang: string,
): Promise<boolean> {
  const key = rssBuildPendingKey(sourceId, targetLang);
  try {
    const raw = await env.RSS_CACHE.get(key);
    if (raw) return false;
    await env.RSS_CACHE.put(key, PENDING_MARKER, { expirationTtl: PENDING_TTL });
    return true;
  } catch {
    return false;
  }
}
