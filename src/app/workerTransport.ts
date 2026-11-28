// app/workerTransport.ts —— 浏览器 Worker 的 AiTransport（TASK-024 §1.3-3）：浏览器专用，Node 测试不覆盖
import type { AiTransport } from './aiClient.js';
import type { HostResponse } from '../ai/index.js';

export function workerTransport(): AiTransport {
  // 必须是内联字面量写法，Vite 才识别并把 aiWorker.ts 打成独立 Worker 产物
  const worker = new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' });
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
