// src/sw/sw.template.js —— Service Worker 模板（TASK-044 §1.3，DEC-150 ▢-1/▢-4）。不经打包：
//   vite.config.mjs 的 sw 插件在构建末尾替换两处占位（缓存名、预缓存清单）、删去整行注释，写成 dist-web/sw.js。
// INV-A9（DEC-140 ④）：唯一的网络例外是 install 时对同源清单的预缓存（cache.add，TASK-110 前为 addAll）；运行期只从缓存应答，
//   未命中返回 504，不回落网络。产物扫描只对 sw.js 放行恰好一个事件监听名（scripts/scan-dist-network.mjs）。
// 预缓存以 cache:'reload' 绕过 HTTP 缓存（REVIEW-TASK-044 W1）：'./' 与 index.html 每版同名，服务器若发 max-age（如 GitHub Pages 600 s）
//   或只带 Last-Modified（启发式缓存），默认模式会把旧页存进新缓存，旧页引用的旧哈希资产随旧缓存删除后全部 504 ⇒ 白屏且无法自愈。
// activate 只删本游戏的旧缓存（'majiang-' 前缀、vite.config.mjs 缓存名）：*.github.io 下同一用户的各项目页同源、共用 Cache Storage（TASK-106，外部评审 5 #4a）。
// 更新：不 skipWaiting、不 clients.claim——新版本在全部窗口关闭后下次打开才生效（对局中途不换代码）。
// ?seed= / ?start=1：ignoreSearch 使带查询串的导航命中缓存的页面。
// ignoreVary：服务器可能带 Vary（如 vite preview），而 <script type="module" crossorigin> 的 cors 请求比安装期 addAll 多一个 Origin 头，
//   不忽略 Vary 会对 JS/CSS 全部未命中（实测：smoke-web 第④路回到主界面后白屏，资源 504）。资产全部同源静态，忽略 Vary 无副作用。

// TASK-110 §1.3（下载完再开局）：安装改为逐个文件下载（并发 PARALLEL），每完成一个向全部窗口（含未受控的首个页面）postMessage 进度
//   { t: 'majiang-precache', cache, done, total }（app/readiness.ts 解析）；任一文件失败 ⇒ 安装失败（同 addAll 的全有或全无：未装好的版本不会接管页面）。
//   续传：本版缓存里已有的条目跳过（缓存名含全部内容的哈希，同名即同内容）——重试只下缺的。
//   带内容哈希的文件（assets/<名>-<8 位哈希>.<扩展名>）用缺省缓存模式：首次打开时页面刚下过的主程序 / 样式从 HTTP 缓存取，不下第二遍（F2）；
//   同名即同内容，不受上面 W1 的旧页问题影响。其余（'./'、index.html、manifest、图标等每版同名的文件）照旧 cache:'reload'。
const CACHE = '__SW_CACHE__';
const PRECACHE = /* __SW_PRECACHE__ */ [];
const PARALLEL = 4;
const HASHED = /\/assets\/[^/]+-[\w-]{8}\.\w+$/;

function report(done) {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((cs) => cs.forEach((c) => c.postMessage({ t: 'majiang-precache', cache: CACHE, done, total: PRECACHE.length })));
}

function precache(cache) {
  let next = 0;
  let done = 0;
  const one = () => {
    if (next >= PRECACHE.length) return Promise.resolve();
    const url = new URL(PRECACHE[next++], self.location.href).href;
    return cache
      .match(url)
      .then((hit) => hit ?? cache.add(new Request(url, { cache: HASHED.test(url) ? 'default' : 'reload' })))
      .then(() => report((done += 1)))
      .then(one);
  };
  return report(0).then(() => Promise.all(Array.from({ length: PARALLEL }, one)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then(precache));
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
