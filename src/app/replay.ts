// app/replay.ts —— 牌谱查看（TASK-050 §1.4–1.5，mockup rev050 B ＝ node5b 变体）：导入的牌谱文件逐步查看，四家全明
//
// 牌谱只存 viewer 座位的提交（F2），AI 的每一步在查看时重算：决策来源是本地的（不经 Worker、不发宿主请求）——
//   viewer 座位 ⇒ 记录的下一条 actions（无选择的自动提交逐条核对，不符即出错）；其余座位 ⇒ replayAgents(record) 的同步对手，
//   入参是会话 pendingRequest 给出的该座位自己的 PlayerView 与合法动作（INV-A2；与 replayRecord 里同步 Selector 看到的逐位相同）。
// 推进机器与观战共用（spectate.ts createViewer，replay: true）：初始暂停、速度初值取设置档位、局结果同观战；
//   "上一局 / 下一局"在走过的局之间取缓存帧，"下一局"在当前局沿当前推进快进（每个决策只算一次；2026-10-17 开发者裁决，代替 §1.5 的从头重算）。
// 每个本地决策让出一次宏任务（缺省 MessageChannel，免 setTimeout 嵌套 4 ms 下限）：快进与"继续"中界面不卡死。
// 导入只做解析与版本校验（readRecord，▢-4）；记录与当前代码不同步时走到那一步才报（停在出错前一帧，F6）。
// 不写存档、不动可继续的对局（同观战）。INV-A11：本模块与 spectate.ts 是 bridge/spectator.ts 仅有的生产引用方；flow 不得引用本模块。
import { createSpectatorSession } from '../shell/bridge/spectator.js';
import type { DecisionRequest } from '../shell/bridge/index.js';
import type { Action, MahjongPlayerView } from '../shell/model/index.js';
import type { Selector } from '../ruleset/riichi/index.js';
import { sessionRuleModule } from '../ruleset/registry.js';
import { createViewer } from './spectate.js';
import type { DecisionSource, Fault, SpectateState } from './spectate.js';
import type { VoiceSink } from './voiceTiming.js';
import { assertReplayable, parseRecord, replayAgents, sessionRuleOf } from './matchRecord.js';
import type { MatchRecord } from './matchRecord.js';
import { canonicalJson } from './canonical.js';
import { timerSchedule } from './pacing.js';
import { text } from '../shell/text/index.js';
import type { PacingSpeed, Schedule } from './pacing.js';

export type ReplayAgents = readonly (Selector<MahjongPlayerView, Action> | undefined)[];

export interface Replay {
  /** 导入的牌谱（原样） */
  readonly record: MatchRecord;
  readonly state: SpectateState;
  togglePause(): void;
  step(): void;
  back(): void;
  setSpeed(s: PacingSpeed): void;
  choose(id: 'next' | 'back'): void;
  prevRound(): void;
  nextRound(): void;
  dispose(): void;
}

/** 测试注入：计时器、让出主线程的方式、对手截获；缺省走 setTimeout 与 MessageChannel */
export interface ReplayAssembly {
  /** 初始速度（调用方传设置档位；缺省 skip） */
  readonly speed?: PacingSpeed;
  readonly schedule?: Schedule;
  /** 每个本地决策之前让出一次（须异步） */
  readonly defer?: (fn: () => void) => void;
  /** 包装本地对手（INV-A2 截获测试） */
  readonly tapAgents?: (agents: ReplayAgents) => ReplayAgents;
  /** 测试注入（TASK-090 DoD 6 ④：快进期间 0 段、0 等待）：产品里牌谱查看不传、不播（game.ts watchFactories） */
  readonly voice?: VoiceSink;
}

/** 读入牌谱文件：解析 + 版本校验（不重放，▢-4）；不可查看即抛错（信息原样显示在导入卡里） */
export function readRecord(text: string): MatchRecord {
  const r = parseRecord(text);
  assertReplayable(r);
  return r;
}

/** 顶栏的出错位置（F6） */
export const faultText = (f: Fault): string => text().replay.fault(f.round, f.step);

/** 本地决策：viewer 座位取记录第 submitted 条，其余座位问同步对手 */
function decideLocally(record: MatchRecord, agents: ReplayAgents, req: DecisionRequest, submitted: number): Action {
  if (req.seat === record.viewer) {
    const a = record.actions[submitted];
    if (a === undefined) throw new Error(`牌谱动作已用尽（第 ${submitted + 1} 条）`);
    return a;
  }
  const agent = agents[req.seat];
  if (agent === undefined) throw new Error(`座位 ${req.seat} 没有对手`);
  return agent(req.view, req.legalActions);
}

/** 牌谱查看的决策来源：决策在让出之后、确认仍有效时才算——出错 / 释放后不再计算（防御性检查；现有路径上同一暂停点不会算两次，REVIEW-TASK-050 I3） */
function localSource(record: MatchRecord, agents: ReplayAgents, defer: (fn: () => void) => void): DecisionSource {
  return {
    request(req, submitted, live, onDecided, fail): void {
      defer(() => {
        if (!live()) return;
        let a: Action;
        try {
          a = decideLocally(record, agents, req, submitted);
        } catch (e) {
          return fail(e);
        }
        onDecided(req.seat, a);
      });
    },
    checkAuto(a, index): void {
      const r = record.actions[index];
      if (r === undefined || canonicalJson(r) !== canonicalJson(a)) throw new Error(`牌谱第 ${index + 1} 条动作与当前版本不符`);
    },
  };
}

/** 零延迟宏任务（MessageChannel）；不可用时退回 setTimeout。close 在 dispose 时调用 */
function channelDefer(): { readonly defer: (fn: () => void) => void; readonly close: () => void } {
  if (typeof MessageChannel === 'undefined') return { defer: (fn) => void setTimeout(fn, 0), close: () => undefined };
  const ch = new MessageChannel();
  const queue: (() => void)[] = [];
  ch.port1.onmessage = () => queue.shift()?.();
  (ch.port1 as unknown as { unref?: () => void }).unref?.(); // node（测试）下不让端口拖住进程
  return { defer: (fn) => (queue.push(fn), ch.port2.postMessage(0)), close: () => ch.port1.close() };
}

/** 查看一份牌谱（须已过 readRecord）：初始暂停在第 1 局第一个暂停点；首次 onChange 由调用方负责 */
export function createReplay(record: MatchRecord, onChange: () => void, asm: ReplayAssembly = {}): Replay {
  assertReplayable(record);
  const agentsOf = Array.from({ length: record.seatCount }, () => undefined);
  const ruleId = sessionRuleOf(record); // TASK-055：按牌谱的规则集经注册取模块
  const sess = createSpectatorSession({ ruleId, matchSeed: record.matchSeed, config: sessionRuleModule(ruleId).defaultConfig, seatCount: record.seatCount, agents: agentsOf, viewer: record.viewer });
  const base = replayAgents(record, () => sess.roundOrdinal);
  const agents = asm.tapAgents?.(base) ?? base;
  const ch = asm.defer !== undefined ? { defer: asm.defer, close: () => undefined } : channelDefer();
  const v = createViewer(
    {
      sess,
      source: localSource(record, agents, ch.defer),
      record: { ...record, actions: [] },
      seed: record.matchSeed,
      hooks: { onError: () => onChange() }, // 出错位置在顶栏显示（state.fault），不整页报错
      schedule: asm.schedule ?? timerSchedule,
      speed: asm.speed ?? 'skip',
      replay: true,
      onDispose: ch.close,
      voice: asm.voice,
    },
    onChange,
  );
  return {
    record,
    get state() {
      return v.state;
    },
    togglePause: v.togglePause,
    step: v.step,
    back: v.back,
    setSpeed: v.setSpeed,
    choose: v.choose,
    prevRound: v.prevRound,
    nextRound: v.nextRound,
    dispose: v.dispose,
  };
}
