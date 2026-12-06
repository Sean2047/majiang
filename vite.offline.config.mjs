// 离线包构建（TASK-107 §1.1，DEC-352 / DEC-353）：`npm run build:offline` → dist-offline/，解压后双击 index.html（file://）即可玩。
//
// 与网页构建（vite.config.mjs → dist-web/）的差别只有三处，网页产物不受影响：
//   ① 主包为单个经典脚本（Rollup output.format 'iife'，动态导入随之内联）：file:// 下 <script type="module"> 被按跨源拦截；
//      index.html 里的 type="module" / crossorigin 去掉、改 defer（与模块脚本同样在文档解析完后执行）。
//   ② AI Worker 内联：resolve.alias 把 './workerTransport.js' 换成 src/app/workerTransport.offline.ts（`?worker&inline`，Blob URL ＋ 经典 Worker）。
//   ③ 不注册 Service Worker（__OFFLINE__ ＝ true；file:// 不支持），不生成 sw.js，去掉 manifest 链接与 manifest.webmanifest。
// 构建号 ＝ "v<package.json 版本>"，不取 git 提交（REVIEW-TASK-107 W1，开发者 2026-11-29 裁定）：离线包在源仓库打，源仓库的提交在发布仓库里不存在；
//   取版本号后，任何仓库里同一份源码的离线构建逐字节相同，他人在发布仓库里 npm run build:offline 即可与压缩包比对（导出检查 ⑤ 比的就是随包发出的产物）。
//   网页构建仍取提交短号（vite.config.mjs，不变）。AI 表登记 alias 同网页构建（自 vite.config.mjs 具名导入）。运行期仍零网络请求（INV-A9，scan-dist-network 对 dist-offline 也跑）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIdHtmlPlugin, stampPlugin, TABLES_ALIAS } from './vite.config.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = 'dist-offline';
const MANIFEST = 'manifest.webmanifest';

/** index.html：模块脚本 → 经典 defer 脚本；去掉 crossorigin 与 manifest 链接（构建末尾、Vite 注入资源标签之后）；换行归一为 LF（见 lfTextFiles） */
export function offlineHtml(html) {
  const out = html
    .replace(/\r\n/g, '\n')
    .replace(/<script type="module" crossorigin src=/g, '<script defer src=')
    .replace(/ crossorigin(?=[\s>])/g, '')
    .replace(/[ \t]*<link rel="manifest"[^>]*>\r?\n?/g, '');
  if (/type="module"|crossorigin|rel="manifest"/.test(out)) throw new Error('离线 index.html 仍含 type="module" / crossorigin / manifest 链接');
  return out;
}

function offlinePlugin() {
  let outDir = OUT_DIR;
  return {
    name: 'majiang-offline',
    apply: 'build',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    transformIndexHtml: { order: 'post', handler: offlineHtml },
    closeBundle() {
      fs.rmSync(path.join(outDir, MANIFEST), { force: true }); // public/ 里的 PWA 清单：离线包用不到
      lfTextFiles(outDir);
    },
  };
}

/**
 * 产物里的 .txt（public/ 原样复制来的 CREDITS.txt）与 index.html 换行归一为 LF。Windows 上 core.autocrlf=true 的检出把 index.html 与 public/*.txt 变成 CRLF，
 * 原样进产物（JS / CSS 经压缩、不受影响；index.html 里 Vite 在 transformIndexHtml 之后删去入口 <script> 行，留下该行的回车符，故在 closeBundle 再归一一次）——归一后离线产物与检出时的换行设置无关，他人自行构建可与压缩包逐字节比对（107：本机 CRLF 检出实测 index.html / CREDITS.txt 两处不同）。
 */
export function lfTextFiles(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || !/\.(txt|html)$/.test(e.name)) continue;
    const f = path.join(e.parentPath, e.name);
    const t = fs.readFileSync(f, 'utf8');
    if (t.includes('\r\n')) fs.writeFileSync(f, t.replace(/\r\n/g, '\n'));
  }
}

/** 离线构建号：v<版本>（W1：与 git 无关） */
export const offlineBuildId = (root = ROOT) => `v${JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version}`;
const id = offlineBuildId();

export default {
  root: ROOT,
  base: './',
  define: { __BUILD_ID__: JSON.stringify(id), __OFFLINE__: 'true' },
  resolve: {
    alias: [TABLES_ALIAS, { find: /^\.\/workerTransport\.js$/, replacement: path.join(ROOT, 'src/app/workerTransport.offline.ts') }],
  },
  plugins: [buildIdHtmlPlugin(id), offlinePlugin(), stampPlugin('offline', OUT_DIR)], // 构建记录（TASK-111 §1.5，产物之外）
  worker: { format: 'iife' },
  build: {
    outDir: OUT_DIR,
    modulePreload: false,
    chunkSizeWarningLimit: 2048, // 单个经典脚本（含语音包分块）约 1.1 MB，是本构建的预期形态
    rollupOptions: {
      output: { format: 'iife' }, // Vite 8：iife 输出自动关闭分块（codeSplitting: false），动态导入随之内联
      // EMPTY_IMPORT_META：iife 下 import.meta 被换成 {}——只出现在 Vite 的预载助手（动态导入已内联，无分块可预载，不读 url）与语音包 glob 的包装里；
      // 资源 URL 由 Rolldown 改写为 document.currentScript / document.baseURI，不经 import.meta（107：第㉑路 file:// 下精灵图、头像、语音包、Worker 均实测可用）。只滤这一种
      onwarn(warning, warn) {
        if (warning.code !== 'EMPTY_IMPORT_META') warn(warning);
      },
    },
  },
};
