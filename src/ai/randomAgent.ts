// src/ai/randomAgent.ts
// TASK-012 CREATES #3 — createRandomAgent：Selector<MahjongPlayerView, Action> 的第一个真实实现
//
// 依据：docs/tasks/TASK-012-driver-selfplay.md §1.5 · docs/adr/ADR-022-baseline-tool-split.md
//       （"RandomAgent 几乎零成本"）· docs/invariants.md INV-B7（随机性派生自 matchSeed、
//       独立实例，禁 Math.random）
// TASK-058b §1.3：Selector / deriveRoundSeed 改取族级（立直 match.ts 原本即再导出），视图放宽为任意扩展——值与随机流不变，港式价值检验同用此代理

import { Selector } from '../families/mahjong/ruleModule.js';
import { deriveRoundSeed } from '../families/mahjong/matchKit.js';
import { Action } from '../families/mahjong/actions.js';
import { MahjongPlayerView } from '../families/mahjong/view.js';
import { Seat } from '../platform/seat.js';
import type { Decision } from './decision.js';

/** 座位索引空间与局序号空间的整洁隔离——纯代码整洁考虑，不是正确性要求（§1.5 说明：
 *  即便真撞了同一个数值，两处消费的是两个独立 PRNG 实例，互不影响） */
const SEAT_SEED_OFFSET = 1_000_000;

/**
 * [INV-B7] 与 init.ts 的 mulberry32 同一先例：专用实例，不导出、不与其他用途共用，
 * 不从 init.ts import（该文件故意不导出它，"专用实例"是结构性保证，见 init.ts 注释）。
 * TASK-024：改为纯函数形态（状态＝单个 32 位整数）——同步 Selector 与 Worker 决策宿主
 * 共用这一份算术，等价性由构造保证。
 */
function advance(state: number): { readonly state: number; readonly value: number } {
  const a = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { state: a, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
}

/** 某座位的 PRNG 初始状态：由 matchSeed 派生，独立于牌墙 PRNG 与其他座位（INV-B7） */
export function seedRandomState(matchSeed: number, seat: Seat): number {
  return deriveRoundSeed(matchSeed, SEAT_SEED_OFFSET + seat) >>> 0;
}

/**
 * 纯函数决策：每次调用恰好消耗一次随机数，即便 legalActions 只有一个（stepRound 对响应窗口
 * 里只有 Pass 的座位也会询问，round.ts）。调用方（含 Worker 宿主）不得跳过任何决策点，否则其后错位。
 */
export function decideRandom(_view: MahjongPlayerView<unknown>, legalActions: readonly Action[], rngState: number): Decision {
  const next = advance(rngState);
  return {
    action: legalActions[Math.floor(next.value * legalActions.length)],
    trace: { kind: 'random', candidateCount: legalActions.length },
    rngState: next.state,
  };
}

/**
 * [ADR-022]"几乎零成本"：均匀随机选择候选合法动作，不做任何策略评估——只依赖 legalActions()
 * 返回正确的候选集。种子派生复用 deriveRoundSeed（与 matchSeed→roundSeed 同一形状的
 * "父 seed + 索引 → 子 seed"哈希，见 §1.5），独立于牌墙 PRNG 与其他座位的 PRNG 实例。
 * TASK-024：薄壳，闭包持有 rngState，调用 decideRandom。
 */
export function createRandomAgent(matchSeed: number, seat: Seat): Selector<MahjongPlayerView<unknown>, Action> {
  let rngState = seedRandomState(matchSeed, seat);
  return (view, legalActions) => {
    const d = decideRandom(view, legalActions, rngState);
    rngState = d.rngState;
    return d.action;
  };
}
