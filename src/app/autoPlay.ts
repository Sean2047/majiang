// app/autoPlay.ts —— 外部决策交宿主（TASK-047 §1.2 / F1）：AI 座位、"自动"托管的 viewer 座位、观战的 viewer 座位共用这一条路径
//
// 观战 ＝ "viewer 座位永远托管" ＋ 全亮视图：会话把 viewer 的决策点交成 humanDecision（带 legalActions），
// app 把 viewer 自己的 PlayerView（table.view）与 legalActions 交给宿主即得到一个 AI 决策，再 submit——会话与 driver 不改（INV-A5）。
// INV-A2（观众看得见 ≠ AI 看得见）：viewer 的请求只取 table.view 与 pause.legalActions，不碰 table.showdown 或任何他家视图；
// AI 座位的请求来自 MatchSession.pendingRequest（该座位自己的 project）。截获请求的测试见 autoPlay.test.ts。
import type { DecisionRequest, MatchSession } from '../shell/bridge/index.js';
import type { Action, TableView } from '../shell/model/index.js';
import type { AiClient, AiHooks } from './aiClient.js';

/** viewer 座位的决策请求（拷贝）；非 humanDecision 暂停点为 null */
export function viewerRequest(table: TableView, roundOrdinal: number): DecisionRequest | null {
  const p = table.pause;
  if (p.t !== 'humanDecision') return null;
  return { seat: p.seat, view: structuredClone(table.view), legalActions: structuredClone(p.legalActions), roundOrdinal };
}

/**
 * 请求 → ai.decide → onDecided（异步）。本场已过期（live() 为 false，dispose 之后）则丢弃迟到的响应；
 * 失败不回退、不重试，交 hooks.onError。成功回调里抛错也走同一个错误出口（否则成为未处理的 Promise 拒绝，页面不报、对局卡死）。
 */
export function requestDecision(req: DecisionRequest, ai: AiClient | undefined, hooks: AiHooks, live: () => boolean, onDecided: (seat: number, a: Action) => void): void {
  if (ai === undefined) throw new Error('decision pause but no AiClient (session/assembly mismatch)');
  ai.decide(req)
    .then(({ action }) => {
      if (live()) onDecided(req.seat, action);
    })
    .catch((e: unknown) => {
      if (live()) hooks.onError?.(e instanceof Error ? e : new Error(String(e)));
    });
}

/** aiDecision 暂停点：pendingRequest（该座位自己的视图）交宿主；不在 aiDecision 则什么都不做 */
export function pumpAi(sess: MatchSession, ai: AiClient | undefined, hooks: AiHooks, live: () => boolean, onDecided: (seat: number, a: Action) => void): void {
  const req = sess.pendingRequest();
  if (req !== null) requestDecision(req, ai, hooks, live, onDecided);
}
