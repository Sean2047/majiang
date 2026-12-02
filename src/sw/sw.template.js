// src/sw/sw.template.js —— Service Worker 模板（TASK-044 §1.3，DEC-150 ▢-1/▢-4）。不经打包：
//   vite.config.mjs 的 sw 插件在构建末尾替换两处占位（缓存名、预缓存清单）、删去整行注释，写成 dist-web/sw.js。
// INV-A9（DEC-140 ④）：唯一的网络例外是 install 时对同源清单的预缓存（cache.addAll）；运行期只从缓存应答，
//   未命中返回 504，不回落网络。产物扫描只对 sw.js 放行恰好一个事件监听名（scripts/scan-dist-network.mjs）。
// 预缓存以 cache:'reload' 绕过 HTTP 缓存（REVIEW-TASK-044 W1）：'./' 与 index.html 每版同名，服务器若发 max-age（如 GitHub Pages 600 s）
//   或只带 Last-Modified（启发式缓存），默认模式会把旧页存进新缓存，旧页引用的旧哈希资产随旧缓存删除后全部 504 ⇒ 白屏且无法自愈。
// activate 只删本游戏的旧缓存（'majiang-' 前缀、vite.config.mjs 缓存名）：*.github.io 下同一用户的各项目页同源、共用 Cache Storage（TASK-106，外部评审 5 #4a）。
// 更新：不 skipWaiting、不 clients.claim——新版本在全部窗口关闭后下次打开才生效（对局中途不换代码）。
// ?seed= / ?start=1：ignoreSearch 使带查询串的导航命中缓存的页面。
// ignoreVary：服务器可能带 Vary（如 vite preview），而 <script type="module" crossorigin> 的 cors 请求比安装期 addAll 多一个 Origin 头，
//   不忽略 Vary 会对 JS/CSS 全部未命中（实测：smoke-web 第④路回到主界面后白屏，资源 504）。资产全部同源静态，忽略 Vary 无副作用。

const CACHE = '__SW_CACHE__';
const PRECACHE = /* __SW_PRECACHE__ */ [];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('majiang-') && k !== CACHE).map((k) => caches.delete(k)))));
});

// TASK-110（微信实测）：安卓微信内置浏览器打开 …/majiang/?diag=1 得 net::ERR_HTTP_RESPONSE_CODE_FAILURE（即本 SW 的 504）——
//   疑其 Cache.match 不认 ignoreSearch，带查询串的导航全部未命中。页面导航未命中时再按 './' 取缓存的页面（本游戏只有这一个页面）。
const MATCH = { ignoreSearch: true, ignoreVary: true };

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache
        .match(event.request, MATCH)
        .then((hit) => hit ?? (event.request.mode === 'navigate' ? cache.match('./', MATCH) : undefined))
        .then((hit) => hit ?? new Response('', { status: 504, statusText: 'Not in offline cache' })),
    ),
  );
});
