// app/preload.ts —— 不支持 SW 时的开局前预加载（TASK-110 §1.3 无 SW 路径；TASK-111：SW 注册被拒时同样走这里）：浏览器专用，node 测试不覆盖（smoke:web 第㉓路禁用 SW 与注册被拒两段覆盖）
//
// 预加载对局里才会用到的产物：牌面图与 32 张立绘 / 头像（Image().decode）、语音包分块（loadVoicePack 的 import()，模块载入后留在模块表）、
//   AI 脚本（建一次 Worker、收到任一回复即结束，之后开局再建时脚本走 HTTP 缓存）。
// INV-A9：只用 <img> / import() / new Worker，不用 fetch / XHR（scan-dist-network 照扫）。
// 语音包缺失（占位资产，INV-A8）不算失败；图片或 AI 脚本取不到 ⇒ 失败（readiness 显示重试）。
import spriteUrl from '../assets/mahjong-tiles.webp';
import { allPortraitUrls } from './portraits.js';
import { loadVoicePack } from './voiceData.js';
import { workerTransport } from './workerTransport.js';

function image(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`image ${url}`));
    img.src = url;
  });
}

/** AI 脚本：建 Worker、发一条它不认识的消息，收到任一回复（含 error）即脚本已载入，随即结束 */
function warmWorker(): Promise<void> {
  return new Promise((resolve) => {
    const t = workerTransport();
    t.onResponse(() => {
      t.close();
      resolve();
    });
    t.send({ t: 'preload' } as unknown as Parameters<typeof t.send>[0]);
  });
}

export function preloadAll(progress: (done: number, total: number) => void): Promise<void> {
  const jobs: (() => Promise<unknown>)[] = [
    ...[spriteUrl, ...allPortraitUrls()].map((u) => () => image(u)),
    () => loadVoicePack().catch(() => undefined),
    warmWorker,
  ];
  let done = 0;
  progress(0, jobs.length);
  return Promise.all(jobs.map((j) => j().then(() => progress((done += 1), jobs.length)))).then(() => undefined);
}
