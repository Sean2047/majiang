// app/workerTransport.offline.ts —— 离线包（file:// 打开）的 AiTransport（TASK-107 §1.1）：浏览器专用，Node 测试不覆盖
//
// 只在离线构建里出现：vite.offline.config.mjs 的 resolve.alias 把 session.ts / spectate.ts 的 './workerTransport.js' 换成本文件，
// 网页构建不经过这里（dist-web 逐字节不变）。file:// 下模块 Worker 与从文件 URL 建的 Worker 都被浏览器按跨源拦截（107-0 实测 Edge / Chrome），
// 故 Worker 脚本经 Vite `?worker&inline` 打成经典脚本字符串内联进主包，由 Blob URL 创建（worker.format 'iife'）。
// 消息协议、错误折叠与 workerTransport.ts 相同；Worker 入口仍是 aiWorker.ts（INV-A2 / A4：它在 Worker 自己的 realm 里跑，不进主线程）。
import AiWorker from './aiWorker.ts?worker&inline';
import type { AiTransport } from './aiClient.js';
import type { HostResponse } from '../ai/index.js';

export function workerTransport(): AiTransport {
  const worker = new AiWorker();
  return {
    send: (req) => worker.postMessage(req),
    onResponse: (cb) => {
      worker.onmessage = (e: MessageEvent<HostResponse>) => cb(e.data);
      // Worker 加载/运行期失败：折成通道级 error，由客户端统一上报
      worker.onerror = (e) => cb({ t: 'error', id: null, message: e.message || 'worker failed to load' });
    },
    close: () => worker.terminate(),
  };
}
