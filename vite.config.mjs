// 浏览器构建（TASK-016）。INV-A9：关闭 modulepreload polyfill（其含 fetch 调用，产物扫描会判违规）。
// TASK-043 ▢-8：构建时把提交短号注入为 __BUILD_ID__（设置屏"关于 · 引擎构建"；不是运行期依赖）。取不到（非 git 目录）记 unknown。
// TASK-044 §1.5：resolve.alias 把 src/ai/tableSet.ts 的 './tables/index.js' 换成浏览器版登记表（去 b1/b2；主包与 Worker 包都生效）。
//   ★ alias 按导入说明符匹配：全仓库只有 tableSet.ts 这样写（scripts/web-bundle-report.mjs 按特征常量核对两个包确无 b1/b2）。
// TASK-046 §1.3：buildIdHtmlPlugin 把 index.html 静态启动画面里的 __BUILD_ID__ 换成同一个构建号（dev 与 build 都生效）。
// TASK-044 §1.3：swPlugin 在构建末尾按 dist-web 实际文件生成 sw.js（模板 src/sw/sw.template.js；不引入 workbox 等依赖，DEC-150 ▢-1）。
// TASK-107 §1.1：离线构建 vite.offline.config.mjs 复用这里的 buildId / buildIdHtmlPlugin / TABLES_ALIAS（具名导出）；网页构建 __OFFLINE__ 恒 false（死代码消除后产物逐字节不变）。
// TASK-111 §1.5：stampPlugin 在构建末尾于产物目录之外（node_modules/.cache/majiang-build/<web|offline>.json）记下构建时的提交与产物输入是否有未提交改动，
//   冒烟（scripts/build-stamp.mjs）据此拒绝旧产物。不进产物（两份产物逐字节不变）；取不到 git（发布导出时 git 被屏蔽、非 git 目录）或产物目录不是缺省目录 ⇒ 不写。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = 'dist-web';
const SW_FILE = 'sw.js';

export function buildId() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

/** outDir 下全部文件的相对路径（正斜杠，排序；sw.js 自身除外） */
function listFiles(dir, base = dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).split(path.sep).join('/')]))
    .filter((f) => f !== SW_FILE)
    .sort();
}

/** 预缓存清单 ＝ './' + outDir 全部文件；缓存名 ＝ majiang-<构建号>-<模板 + 清单与内容的哈希>（任一文件或 SW 模板变化即换代） */
function swSource(outDir, id) {
  const files = listFiles(outDir);
  const template = fs.readFileSync(path.join(ROOT, 'src/sw/sw.template.js'), 'utf8');
  const h = createHash('sha256').update(template);
  for (const f of files) h.update(f).update(fs.readFileSync(path.join(outDir, f)));
  return template
    .split(/\r?\n/) // 工作区可能是 CRLF（core.autocrlf）；产物统一 LF
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n')
    .replace(/^\n+/, '')
    .replace('__SW_CACHE__', `majiang-${id}-${h.digest('hex').slice(0, 12)}`)
    .replace('/* __SW_PRECACHE__ */ []', JSON.stringify(['./', ...files]));
}

function swPlugin(id) {
  let outDir = OUT_DIR;
  return {
    name: 'majiang-sw',
    apply: 'build',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      fs.writeFileSync(path.join(outDir, SW_FILE), swSource(outDir, id));
    },
  };
}

/** index.html 里的构建号占位（Boot 底部"engine build …"）；define 不作用于 HTML，故单独替换 */
export function buildIdHtmlPlugin(id) {
  return {
    name: 'majiang-build-id-html',
    transformIndexHtml: (html) => html.replaceAll('__BUILD_ID__', id),
  };
}

/** 产物输入路径（TASK-111 §1.5）：自构建记录的提交到 HEAD 这些路径无差异、且工作区状态相符，才算产物由当前代码构建。
 *  网页构建号取提交、不读 package.json（只改版本号 ⇒ 只有离线产物旧，DoD 7 ③）；依赖版本经 package-lock.json 计入 */
export const STAMP_INPUTS = {
  web: ['src', 'public', 'index.html', 'vite.config.mjs', 'package-lock.json'],
  offline: ['src', 'public', 'index.html', 'vite.config.mjs', 'vite.offline.config.mjs', 'package.json', 'package-lock.json'],
};
/** 构建记录目录（相对仓库根；node_modules 在源仓库与发布仓库都不入库） */
export const STAMP_DIR = 'node_modules/.cache/majiang-build';

/** 构建记录插件：kind ＝ 'web' | 'offline'；defaultOutDir ＝ 该构建的缺省产物目录（构建到别处时不写） */
export function stampPlugin(kind, defaultOutDir) {
  let outDir = defaultOutDir;
  return {
    name: 'majiang-build-stamp',
    apply: 'build',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      if (outDir !== path.resolve(ROOT, defaultOutDir)) return;
      try {
        const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        const commit = git(['rev-parse', 'HEAD']).trim();
        const dirty = git(['status', '--porcelain', '--', ...STAMP_INPUTS[kind]]).trim() !== '';
        fs.mkdirSync(path.join(ROOT, STAMP_DIR), { recursive: true });
        fs.writeFileSync(path.join(ROOT, STAMP_DIR, `${kind}.json`), `${JSON.stringify({ kind, commit, dirty })}\n`);
      } catch {
        // 取不到 git / 写不了：不写（冒烟按"记录缺失"视为旧）
      }
    },
  };
}

/** 浏览器版 AI 表登记（TASK-044 §1.5；网页与离线构建共用） */
export const TABLES_ALIAS = { find: /^\.\/tables\/index\.js$/, replacement: path.join(ROOT, 'src/ai/tables/index.browser.ts') };

const id = buildId();

export default {
  base: './',
  define: { __BUILD_ID__: JSON.stringify(id), __OFFLINE__: 'false' },
  resolve: {
    alias: [TABLES_ALIAS],
  },
  plugins: [buildIdHtmlPlugin(id), swPlugin(id), stampPlugin('web', OUT_DIR)],
  build: {
    outDir: OUT_DIR,
    modulePreload: { polyfill: false },
  },
};
