/**
 * 博客 51.la 统计代理（分享链接数据源版 v2）
 * ------------------------------------------------------------
 * 背景：51.la OpenAPI（v6-open.51.la）对该账号持续返回 5005「鉴权失败」，
 *      51.la 客服确认为其服务端授权问题、拒绝修复。为恢复站点统计显示，
 *      改用【51.la 分享报表页】的公开内部接口取数（不需要 OpenAPI 密钥）：
 *
 *       1) POST https://v6.51.la/api/share/check   {comId, shareCode, password}
 *          → 下发会话 Cookie: SHARESID=<sid>; SHAREMENU=<comId>:3
 *       2) POST https://v6.51.la/api/report/overview/title           → 今日/昨日/本月/累计 PV·UV
 *       3) POST https://v6.51.la/api/report/overview/listInterview   → 受访页排行（阅读排行）
 *       4) POST https://v6.51.la/api/report/overview/regionProvincePage → 省份分布（访客地图）
 *
 *      分享链接是公开可访问的（任何人打开都能看），因此这条通道不涉及密钥泄露，
 *      也不受 OpenAPI「100 次/月」额度限制。
 *
 * 端点（前端按这些路径调用，契约保持不变，前端零改动）：
 *   GET /health        健康检查，无需鉴权
 *   GET /stats         站点概况：今日/昨日/本月/累计 的 PV·UV
 *   GET /hot-articles  热门文章排行（按 PV，自动过滤非文章页与 404 页）
 *   GET /visitor-map   访客省份分布（用于中国地图，省份用简称）
 *
 * ⚠️ 分享链接若在 51.la 后台重新生成，需要同步下面的 SHARE_CODE / COM_ID
 *    （或通过环境变量 LA_SHARE_CODE / LA_COM_ID 覆盖）。
 */

const LA_WEB_BASE = 'https://v6.51.la/api';

// 分享链接配置（来自 51.la 后台「分享报表」；公开信息，非密钥）
const DEFAULT_SHARE_CODE = '6UM59uqfZnTfbQa';
const DEFAULT_COM_ID = '3156645';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 前端允许调用的来源（换域名务必同步）。其余来源一律 403。
const ALLOWED_ORIGINS = new Set([
  'https://mfy-lifeline.com',
  'https://www.mfy-lifeline.com',
  'https://lifelinest.github.io',
]);
const DEV_ORIGINS = new Set([
  'http://localhost:4000',
  'http://localhost:4001',
  'http://localhost:4002',
  'http://127.0.0.1:4000',
  'http://127.0.0.1:4001',
  'http://127.0.0.1:4002',
]);

// 缓存策略：尽量少打 51.la（分享接口虽不限 OpenAPI 额度，但也要礼貌）
const FRESH_TTL = 6 * 3600;            // /stats 6 小时新鲜期（今日数据波动大，不宜太久）
const HOT_FRESH_TTL = 1 * 24 * 3600;   // 阅读排行：1 天新鲜期（原 7 天导致看起来像死数据，2026-12-02 调短）
const MAP_FRESH_TTL = 1 * 24 * 3600;   // 访客地图：1 天新鲜期（同上）
const CACHE_HARD_TTL = 30 * 24 * 3600; // 缓存最多保留 30 天，上游异常时长期回退，绝不空白造假
const ERROR_TTL = 15 * 60;             // 熔断窗口：上游报错后 15 分钟内不再打 51.la
const SID_KEY = 'share:sid';           // 分享会话 Cookie 缓存 key（跨接口复用）
const SID_TTL = 20 * 3600;             // 51.la 给的 SHARESID 有效期 24h，这里留 4h 余量

// 限流（按访客 IP）：防刷
const LIMIT_PER_MINUTE = 10;
const LIMIT_PER_DAY = 200;

const CANONICAL_ORIGIN = 'https://mfy-lifeline.com';

// ===================== 工具：URL / 标题清洗 =====================

const SITE_TITLE_SUFFIX = /\s*[|\-–—]\s*[^|\-–—]*Lifeline\s*$/i;

function cleanTitle(t) {
  return String(t || '')
    .replace(/\s+/g, ' ')
    .replace(SITE_TITLE_SUFFIX, '')
    .trim();
}

function cleanUrl(u) {
  // 去掉锚点与查询串：51.la 记录的 URL 常带中文锚点，前端会再编码导致失效
  return String(u || '').replace(/[?#][\s\S]*$/, '');
}

function urlPath(u) {
  if (!u) return '';
  try {
    return new URL(u).pathname || '/';
  } catch (e) {
    return String(u).split(/[?#]/)[0] || '/';
  }
}

// 只保留文章页；其余（首页 / 分页 / 标签页 / 自建页）排除
const FILTER_PATTERNS = [
  /localhost/i,
  /^\/$/,
  /^\/page\/\d+/i,
  /^\/tags?\/?/i,
  /^\/categories\/?/i,
  /^\/archives\/?/i,
  /^\/about\/?/i,
  /^\/link\/?/i,
  /^\/music\/?/i,
  /^\/albums?\/?/i,
  /^\/essay\/?/i,
  /^\/equipment\/?/i,
  /^\/update\/?/i,
  /^\/todolist\/?/i,
  /^\/privacy\/?/i,
  /^\/docs\/?/i,
  /^\/charts\/?/i,
  /^\/dailyPhoto\/?/i,
  /^\/wordScenery\/?/i,
  /^\/FootprintMap\/?/i,
  /^\/air-conditioner\/?/i,
  /^\/tarot\/?/i,
  /^\/maze-lab\/?/i,
];

const ARTICLE_PATH_PATTERNS = [
  /^\/posts\/[0-9a-zA-Z]{6,}\/?$/,          // 现代 abbrlink 型
  /^\/\d{4}\/\d{1,2}\/\d{1,2}\/[^/]+\/?$/,  // 旧版日期型 permalink
];

function isArticlePath(p) {
  if (FILTER_PATTERNS.some((r) => r.test(p))) return false;
  return ARTICLE_PATH_PATTERNS.some((r) => r.test(p));
}

// 404 页的标题特征：会被记入受访页，对榜单是噪声，默认过滤
const NOT_FOUND_TITLE_PATTERNS = [
  /不要走/,
  /页面没有找到/,
  /not\s*found/i,
  /\b404\b/,
];

function looksNotFound(title) {
  return NOT_FOUND_TITLE_PATTERNS.some((r) => r.test(String(title || '')));
}

// 归并键：迁站后同一篇在新旧域名会被记两条，按 abbrlink 归并，链接统一为规范域名
function mergeKey(url) {
  const path = urlPath(url);
  let dec = path;
  try {
    dec = decodeURIComponent(path);
  } catch (e) {}
  const m = dec.match(/\/posts\/([0-9a-zA-Z]{6,})(?:\/|$)/);
  if (m) return 'post:' + m[1].toLowerCase();
  return 'page:' + (dec.replace(/\/+$/, '') || '/');
}

function mergeByKey(items) {
  const map = new Map();
  for (const it of items) {
    const key = mergeKey(it.url);
    if (!map.has(key)) {
      map.set(key, { title: it.title, url: it.url, pv: 0, uv: 0, notFound: false });
    }
    const cur = map.get(key);
    cur.pv += parseInt(it.pv, 10) || 0;
    cur.uv += parseInt(it.uv, 10) || 0;
    if (it.notFound) cur.notFound = true;
    if (/mfy-lifeline\.com/.test(it.url || '')) {
      cur.url = it.url;
      if (it.title) cur.title = it.title;
    } else if (!cur.title && it.title) {
      cur.title = it.title;
    }
  }
  return [...map.values()]
    .map((it) => ({ ...it, url: CANONICAL_ORIGIN + urlPath(it.url) }))
    .sort((a, b) => b.pv - a.pv);
}

// 把「中国 广东」/「广东省」→「广东」；海外省份/国家忽略（地图只画中国）
const PROVINCES = [
  '北京', '天津', '上海', '重庆', '河北', '山西', '辽宁', '吉林', '黑龙江', '江苏',
  '浙江', '安徽', '福建', '江西', '山东', '河南', '湖北', '湖南', '广东', '海南',
  '四川', '贵州', '云南', '陕西', '甘肃', '青海', '台湾', '内蒙古', '广西', '西藏',
  '宁夏', '新疆', '香港', '澳门',
];

function normalizeRegion(name) {
  if (!name) return '';
  name = String(name).trim();
  if (name.startsWith('中国')) name = name.slice(2).trim();
  for (const p of PROVINCES) {
    if (name === p || name.startsWith(p)) return p;
  }
  return ''; // 海外/国家级别忽略
}

// ===================== 时间工具（按中国时区 UTC+8 计算日期，匹配 51.la 口径） =====================

function cnDate(offsetDays = 0) {
  const t = Date.now() + 8 * 3600000 + offsetDays * 86400000;
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateRangeDays(days) {
  return { startDate: cnDate(-(days - 1)), endDate: cnDate(0) };
}

// ===================== 51.la 分享报表接口（公开，无需 OpenAPI 密钥） =====================

function shareCfg(env) {
  return {
    code: (env && env.LA_SHARE_CODE) || DEFAULT_SHARE_CODE,
    com: (env && env.LA_COM_ID) || DEFAULT_COM_ID,
  };
}

function sharePage(code) {
  return `https://v6.51.la/s/${code}`;
}

// 用分享码建立会话，返回可用的 Cookie 串（SHARESID 必需；SHAREMENU 为固定格式）
// 真正向 51.la 建立分享会话（单次，不带重试）
async function checkShareCookie(env) {
  const { code, com } = shareCfg(env);
  const res = await fetch(`${LA_WEB_BASE}/share/check`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': sharePage(code),
      'Origin': 'https://v6.51.la',
      'User-Agent': UA,
    },
    body: `comId=${com}&shareCode=${code}&password=`,
  });
  let sid = '';
  let raw = '';
  try {
    raw =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie().join('; ')
        : res.headers.get('set-cookie') || '';
    const m = /SHARESID=([^;]+)/.exec(raw || '');
    if (m) sid = m[1];
  } catch (e) {}
  if (!sid) {
    const body = await res.text().catch(() => '');
    throw new Error(
      `51.la 分享会话建立失败（未取到 SHARESID；HTTP ${res.status}；响应 ${String(body).slice(0, 120) || '空'}）`
    );
  }
  return `SHARESID=${sid}; SHAREMENU=${com}:3`;
}

// 取会话 Cookie：优先复用 KV 缓存（SHARESID 官方 24h 有效），避免每次请求都去 check
// —— 51.la 对 check 有偶发拒绝/频控，缓存后每天只需建一次会话，稳定且更快。
async function getShareCookie(env, forceRefresh = false) {
  const kv = env.LA_STATS_KV;
  if (kv && !forceRefresh) {
    try {
      const cached = await kv.get(SID_KEY);
      if (cached) return cached;
    } catch (e) {}
  }
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try {
      const cookie = await checkShareCookie(env);
      if (kv) {
        try {
          await kv.put(SID_KEY, cookie, { expirationTtl: SID_TTL });
        } catch (e) {}
      }
      return cookie;
    } catch (e) {
      lastErr = e;
      if (i < 2) await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw lastErr || new Error('51.la 分享会话建立失败');
}

// 调报表：会话失效（5001/无权限）时自动换新会话重试一次
async function reportWithRetry(env, path, params) {
  let cookie = await getShareCookie(env);
  try {
    return await callReport(env, path, params, cookie);
  } catch (e) {
    if (/5001|没有权限|权限/.test(e.message || '')) {
      console.warn('[la-stats] 会话可能失效，换新会话重试：', e.message);
      cookie = await getShareCookie(env, true);
      return await callReport(env, path, params, cookie);
    }
    throw e;
  }
}

// 调报表接口。path 形如 'overview/title'；params 为额外业务参数
async function callReport(env, path, params, cookie) {
  const { code, com } = shareCfg(env);
  const body = new URLSearchParams(
    Object.assign({ comId: com, shareCode: code }, params || {})
  ).toString();
  const res = await fetch(`${LA_WEB_BASE}/report/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': sharePage(code),
      'Origin': 'https://v6.51.la',
      'Cookie': cookie,
      'User-Agent': UA,
    },
    body,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (e) {}

  if (!res.ok || !data || data.success === false || (data.code && data.code !== '0000')) {
    const msg = data
      ? `51.la ${data.code}：${data.message || '(无信息)'}`
      : `51.la HTTP ${res.status}（无响应体）`;
    throw new Error(msg);
  }
  return data;
}

// ===================== KV 缓存（stale-while-revalidate） =====================

async function readCache(kv, key) {
  if (!kv) return null;
  const v = await kv.get(key);
  if (!v) return null;
  try {
    const o = JSON.parse(v);
    if ('error' in o) return o; // 熔断标记
    return 'data' in o ? o : { data: o, cachedAt: 0 };
  } catch (e) {
    return null;
  }
}

async function writeCache(kv, key, data) {
  if (!kv) return;
  await kv.put(key, JSON.stringify({ data, cachedAt: Date.now() }), {
    expirationTtl: CACHE_HARD_TTL,
  });
}

// 熔断标记：只在没有可用数据时写入（已有数据的键不会被覆盖，30 天 stale 回退不受影响）
async function writeError(kv, key, msg) {
  if (!kv) return;
  await kv.put(key, JSON.stringify({ error: msg, cachedAt: Date.now() }), {
    expirationTtl: CACHE_HARD_TTL,
  });
}

// 优先读缓存：新鲜直接返回；过期则刷新、刷新失败回退旧缓存（绝不空白）；
// 上游报错后进入 ERROR_TTL 熔断窗口，窗口内直接复用错误、不再打 51.la
async function withCache(kv, key, fetcher, freshTtl = FRESH_TTL) {
  const cached = await readCache(kv, key);
  if (cached && cached.error) {
    if (Date.now() - (cached.cachedAt || 0) < ERROR_TTL * 1000) {
      throw new Error(cached.error);
    }
  } else if (cached && cached.data) {
    const fresh = Date.now() - (cached.cachedAt || 0) < freshTtl * 1000;
    if (fresh) return { data: cached.data, stale: false, cachedAt: cached.cachedAt };
    try {
      const data = await fetcher();
      await writeCache(kv, key, data);
      return { data, stale: false, cachedAt: Date.now() };
    } catch (e) {
      console.warn('[la-stats] 刷新失败，回退旧缓存：', e.message);
      if (cached.data.length || typeof cached.data === 'object') {
        return { data: cached.data, stale: true, cachedAt: cached.cachedAt };
      }
      await writeError(kv, key, e.message);
      throw e;
    }
  }
  try {
    const data = await fetcher();
    await writeCache(kv, key, data);
    return { data, stale: false, cachedAt: Date.now() };
  } catch (e) {
    await writeError(kv, key, e.message);
    throw e;
  }
}

// ===================== 限流（按 IP） =====================

async function rateLimited(kv, ip) {
  if (!kv) return false;
  const now = Date.now();
  const minuteKey = `rl:${ip}:${Math.floor(now / 60000)}`;
  const dayKey = `rl:${ip}:${Math.floor(now / 86400000)}`;
  const [m, d] = await Promise.all([kv.get(minuteKey), kv.get(dayKey)]);
  const mc = parseInt(m || '0', 10);
  const dc = parseInt(d || '0', 10);
  if (mc >= LIMIT_PER_MINUTE || dc >= LIMIT_PER_DAY) return true;
  await Promise.all([
    kv.put(minuteKey, String(mc + 1), { expirationTtl: 120 }),
    kv.put(dayKey, String(dc + 1), { expirationTtl: 90000 }),
  ]);
  return false;
}

// ===================== 业务：三个接口 =====================

// 站点概况：一次 overview/title 拿到 今日/昨日/本月/累计 的 PV·UV
async function fetchStats(env) {
  const r = await reportWithRetry(env, 'overview/title', {});
  const b = (r && r.bean) || {};
  return {
    todayPV: parseInt(b.curPv, 10) || 0,
    todayUV: parseInt(b.curUv, 10) || 0,
    yesterdayPV: parseInt(b.beforePv, 10) || 0,
    yesterdayUV: parseInt(b.beforeUv, 10) || 0,
    monthPV: parseInt(b.monthPv, 10) || 0,
    totalPV: parseInt(b.totalPv, 10) || 0,
  };
}

// 热门文章：近 90 天受访页，最多翻 3 页（每页 50），过滤非文章/404，归并排序
async function fetchHot(env, limit) {
  const { startDate, endDate } = dateRangeDays(90);
  const all = [];
  for (let page = 1; page <= 3; page++) {
    const r = await reportWithRetry(env, 'overview/listInterview', {
      startDate,
      endDate,
      page,
      pageSize: 50,
    });
    const rows = (r && r.data) || [];
    if (!rows.length) break;
    for (const item of rows) {
      const url = item.url || item.path || '';
      const title = item.title || '';
      if (!title || !url) continue;
      if (!isArticlePath(urlPath(url))) continue;
      if (/localhost/i.test(url)) continue;
      if (looksNotFound(title)) continue;
      all.push({
        title: cleanTitle(title),
        url: cleanUrl(url),
        pv: parseInt(item.pv, 10) || 0,
        uv: parseInt(item.uv, 10) || 0,
      });
    }
    const pages = parseInt(r && r.pages, 10) || 1;
    if (page >= pages) break;
    if (all.length >= limit * 2) break;
  }
  return mergeByKey(all).slice(0, limit);
}

// 访客省份分布：近 90 天省份页访量（pv=访问量, uv=访客数），返回简称
async function fetchMap(env) {
  const { startDate, endDate } = dateRangeDays(90);
  const r = await reportWithRetry(env, 'overview/regionProvincePage', {
    country: '中国',
    startDate,
    endDate,
  });
  const rows = (r && r.data) || [];
  const map = new Map();
  for (const item of rows) {
    const region = normalizeRegion(item.province || item.region || '');
    if (!region) continue;
    const pv = parseInt(item.pv, 10) || 0;
    const uv = parseInt(item.uv, 10) || 0;
    const cur = map.get(region) || { name: region, value: 0, uv: 0 };
    cur.value += pv;
    cur.uv += uv;
    map.set(region, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.value - a.value);
}

// ===================== 路由 =====================

function json(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
  });
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.has(origin) || DEV_ORIGINS.has(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : 'https://mfy-lifeline.com',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    };

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'GET') return json({ error: 'Method Not Allowed' }, 405, cors);
    if (!allowed) return json({ error: 'Forbidden Origin' }, 403, cors);

    if (
      env.RATE_LIMIT_KV &&
      (await rateLimited(env.RATE_LIMIT_KV, request.headers.get('CF-Connecting-IP') || 'unknown'))
    ) {
      return json({ error: '请求过于频繁，请稍后再试' }, 429, cors);
    }

    const { pathname, searchParams } = new URL(request.url);
    try {
      switch (pathname) {
        case '/health':
          return json({ status: 'ok', time: new Date().toISOString() }, 200, cors);

        case '/stats': {
          // 每 3 小时一个缓存键：兼顾「今日数据当日口径」与少打上游
          const bucket = Math.floor(Date.now() / (3 * 3600 * 1000));
          const r = await withCache(env.LA_STATS_KV, `stats2:${cnDate()}:${bucket}`, () =>
            fetchStats(env)
          );
          return json({ code: 0, data: r.data, stale: r.stale, cachedAt: r.cachedAt }, 200, cors);
        }

        case '/hot-articles': {
          const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '20', 10), 1), 100);
          const r = await withCache(
            env.LA_STATS_KV,
            `hot2:${limit}`,
            () => fetchHot(env, limit),
            HOT_FRESH_TTL
          );
          return json({ code: 0, data: r.data, stale: r.stale, cachedAt: r.cachedAt }, 200, cors);
        }

        case '/visitor-map': {
          const r = await withCache(env.LA_STATS_KV, 'map3', () => fetchMap(env), MAP_FRESH_TTL);
          return json({ code: 0, data: r.data, stale: r.stale, cachedAt: r.cachedAt }, 200, cors);
        }

        default:
          return json({ error: 'Not Found' }, 404, cors);
      }
    } catch (e) {
      // 透明暴露 51.la 真因，不再含糊
      return json({ error: '服务器内部错误', detail: e.message }, 500, cors);
    }
  },
};
