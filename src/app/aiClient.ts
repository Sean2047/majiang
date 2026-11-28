// app/aiClient.ts —— 主线程侧的 AI 决策客户端（TASK-024 §1.3-2）：纯 TS，Node 可测
//
// 经 AiTransport 与决策宿主交换纯数据协议（ai/hostProtocol）；传输有两个真实实现：
// 浏览器 Worker（workerTransport.ts）与测试里的 MessageChannel（M1 合规）。
import type { Action } from '../families/mahjong/index.js';
import type { Seat } from '../platform/seat.js';
import { AI_VERSION_BY_RULE } from '../ai/index.js';
import type { DecisionTrace, HostRequest, HostResponse } from '../ai/index.js';
import type { DecisionRequest } from '../shell/bridge/index.js';
import type { SessionRuleId } from '../ruleset/registry.js';

export interface AiTransport {
  send(req: HostRequest): void;
  onResponse(cb: (r: HostResponse) => void): void;
  close(): void;
}

export interface AiDecisionResult {
  readonly action: Action;
  readonly trace: DecisionTrace;
}

export interface AiHooks {
  /** 宿主握手完成（冒烟用：证明 Worker 真的被创建并应答） */
  readonly onReady?: () => void;
  /** 每收到一个 Worker 的决策应答（可观测性：页面据此累计 data-ai-decisions，肉眼可确认 AI 真的在经 Worker 决策） */
  readonly onDecision?: (seat: Seat) => void;
  /** 通道级错误或某次决策失败；不回退、不重试（S5 开发阶段，错误应响，TASK-024 §6-4） */
  readonly onError?: (e: Error) => void;
}

export interface AiClient {
  decide(req: DecisionRequest): Promise<AiDecisionResult>;
  ready(): boolean;
  /** 之后到达的任何响应丢弃；pending 的 Promise 不再 settle（调用方凭"已 dispose"丢弃） */
  dispose(): void;
}

interface Pending {
  readonly resolve: (r: AiDecisionResult) => void;
  readonly reject: (e: Error) => void;
}

function rejectAll(pending: Map<number, Pending>, err: Error): void {
  const all = [...pending.values()];
  pending.clear();
  all.forEach((p) => p.reject(err));
}

/** 按 id 解析/拒绝一个 pending；未知 id 忽略并返回 false */
function settleOne(pending: Map<number, Pending>, r: Exclude<HostResponse, { t: 'ready' }>): boolean {
  const p = pending.get(r.id as number);
  if (p === undefined) return false;
  pending.delete(r.id as number);
  if (r.t === 'decision') p.resolve({ action: r.action, trace: r.trace });
  else p.reject(new Error(r.message));
  return true;
}

/** init 的版本与恢复字段（TASK-042 §1.3）：新开局缺省 aiVersion＝本规则集的当前版本（AI_VERSION_BY_RULE，TASK-059 §1.3）、不快进；
 *  继续对局传记录里的版本与各座位已决策次数。
 *  sampleScope（TASK-047 §1.1）：人格抽样作用域，缺省 ＝ seats（宿主侧口径） */
export interface HostInit {
  /** 规则集（TASK-055 §1.4，宿主 init 必填）；缺省 'riichi' */
  readonly ruleId?: SessionRuleId;
  readonly aiVersion?: string;
  readonly resumeDecisions?: readonly number[];
  readonly sampleScope?: readonly Seat[];
}

/** difficulty：全桌标量 ∈ [0, 1]，随 init 交给宿主（TASK-034；越界由宿主拒绝，经 error 应答到 onError） */
export function createAiClient(
  transport: AiTransport,
  matchSeed: number,
  seatCount: number,
  seats: readonly Seat[],
  difficulty: number,
  hooks: AiHooks = {},
  init: HostInit = {},
): AiClient {
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let isReady = false;
  let disposed = false;
  let fatal: Error | null = null;

  const onResponse = (r: HostResponse): void => {
    if (disposed) return;
    if (r.t === 'ready') {
      isReady = true;
      hooks.onReady?.();
    } else if (r.id === null) {
      fatal = new Error(r.t === 'error' ? r.message : 'unexpected response');
      rejectAll(pending, fatal);
      hooks.onError?.(fatal);
    } else {
      if (settleOne(pending, r) && r.t === 'decision') hooks.onDecision?.(r.seat);
    }
  };
  transport.onResponse(onResponse);
  const resume = init.resumeDecisions === undefined ? {} : { resumeDecisions: init.resumeDecisions };
  const scope = init.sampleScope === undefined ? {} : { sampleScope: init.sampleScope };
  const ruleId = init.ruleId ?? 'riichi';
  transport.send({ t: 'init', ruleId, matchSeed, seatCount, seats, difficulty, aiVersion: init.aiVersion ?? AI_VERSION_BY_RULE[ruleId], ...resume, ...scope });

  return {
    decide(req) {
      if (disposed) return Promise.reject(new Error('aiClient: decide() after dispose()'));
      if (fatal !== null) return Promise.reject(fatal);
      const id = nextId++;
      return new Promise<AiDecisionResult>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        transport.send({ t: 'decide', id, seat: req.seat, view: req.view, legalActions: req.legalActions, roundOrdinal: req.roundOrdinal });
      });
    },
    ready: () => isReady,
    dispose() {
      if (disposed) return;
      disposed = true;
      pending.clear();
      transport.close();
    },
  };
}
