// Vite 资源导入的类型声明（仅 app 使用；tsconfig 未引入 vite/client 以免把整套 DOM/Node 类型带进来）
declare module '*.webp' {
  const url: string;
  export default url;
}

// 测试用：仅 readFileSync 的最小声明（读 style.css / yaku JSON 原文；不引入整套 Node 类型，也不新增依赖）。
// vitest 对 *.css?raw 返回空串，故不用 ?raw。
declare module 'node:fs' {
  // TASK-100：另读 JPEG 夹具字节（不给 encoding ⇒ 字节）
  const fs: { readFileSync(path: URL | string, encoding: 'utf8'): string; readFileSync(path: URL | string): Uint8Array };
  export default fs;
  // TASK-058：港式 AI 自对局重测试把报告追加到 MACAU_AI_LOG（通过的用例 vitest 不显示 console 输出）
  export function appendFileSync(path: string, data: string): void;
  // TASK-087：语音包字节数（voicePath.heavy.test 核对按需分块解回的字节 ＝ 文件大小）
  export function statSync(path: URL | string): { readonly size: number };
}

// 测试用：仅环境变量的最小声明（TASK-058 港式 AI 自对局重测试的场数与报告路径；pilot / 正式运行由开发者终端给出）。理由同上
declare module 'node:process' {
  export const env: Readonly<Record<string, string | undefined>>;
}

// 测试用：仅 performance.now() 的最小声明（重测试计时，TASK-057 M5；引擎层禁全局 performance，INV-A3）。理由同上
declare module 'node:perf_hooks' {
  export const performance: { now(): number };
}

// 测试用：仅 resolveObjectURL 的最小声明（TASK-101：核对生产 objectUrl 生成的 blob: URL 的类型与字节）。理由同上
declare module 'node:buffer' {
  export function resolveObjectURL(url: string): Blob | undefined;
}

// 构建时注入的提交短号（vite.config.mjs define，TASK-043 ▢-8）；vitest / tsc 下未定义，使用处以 typeof 判断
declare const __BUILD_ID__: string | undefined;
// 构建目标（TASK-107）：网页构建 false、离线包构建 true（两个 vite 配置各自 define）；只在 main.ts 的 PROD 分支里读，vitest / tsc 下不求值
declare const __OFFLINE__: boolean;
// Vite 内联 Worker（TASK-107：只有 workerTransport.offline.ts 这样导入）：默认导出为构造器，Worker 脚本以字符串内联进主包、经 Blob URL 创建
declare module '*?worker&inline' {
  const InlineWorker: new (options?: { name?: string }) => Worker;
  export default InlineWorker;
}

// Vite 注入的 import.meta.env 的最小声明（TASK-044：只用 PROD 判断是否注册 SW；不引入 vite/client 类型，理由同上）
// TASK-045：import.meta.glob 的最小声明（portraits.ts 只用 eager + ?url + default 这一种形态）
interface ImportMeta {
  readonly env: { readonly PROD: boolean };
  glob<T>(pattern: string, options: { readonly eager: true; readonly query: '?url'; readonly import: 'default' }): Record<string, T>;
  // TASK-087：语音包按需载入（voiceData.ts）——非 eager，?inline 的 mp3 与 JSON 段表各一种形态
  glob<T>(pattern: string, options: { readonly query?: '?inline'; readonly import: 'default' }): Record<string, () => Promise<T>>;
}
