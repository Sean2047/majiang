// app/aiWorker.ts —— Worker 入口（TASK-024 §1.3-1）：仅平台胶水，只引 ai/index（INV-A2/A4）
//
// 全局可变状态只有下面这一个宿主实例，且活在 Worker 自己的 realm 里，不与主线程共享。
import { createDecisionHost } from '../ai/index.js';
import type { HostRequest, HostResponse } from '../ai/index.js';

const host = createDecisionHost();

self.onmessage = (e: MessageEvent<HostRequest>): void => {
  let resp: HostResponse;
  try {
    resp = host.handle(e.data);
  } catch (err) {
    resp = { t: 'error', id: e.data.t === 'decide' ? e.data.id : null, message: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(resp);
};
