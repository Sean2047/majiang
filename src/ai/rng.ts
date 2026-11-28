// src/ai/rng.ts —— ai/ 自有 PRNG 与四条随机流的种子派生（TASK-029 §1.3；S5-INTERFACE-DESIGN §5.2/§5.3）
//
// [INV-B7] 专用实例：mulberry32 在 ai/ 内自有一份，不从 ruleset/ 导入、不与 randomAgent.ts 共享（两者的实现均故意不导出）。
// 种子派生沿用 deriveRoundSeed 作"父 seed + 整数索引 → 子 seed"（对固定 matchSeed 是索引的双射），每类流占一段互不相交的索引：
//   局牌墙 [0, 局数) · RandomAgent 1_000_000+seat · 抽样 2_000_000 · 偏好 3_000_000 · 抖动 4_000_000+seat（再按局序号二级派生）· ε 5_000_000+seat
// 两两互异由 rng.test.ts 遍历断言（§5.3 要求以测试替代推导）。全部为纯函数；状态是单个 32 位整数（结构化克隆安全，INV-D10）。

import { deriveRoundSeed } from '../ruleset/riichi/match.js';
import type { Seat } from '../platform/seat.js';

/** 四条新流的索引基址（S5-INTERFACE-DESIGN §5.2 表） */
export const STREAM_INDEX = {
  sampling: 2_000_000,
  preference: 3_000_000,
  jitter: 4_000_000,
  epsilon: 5_000_000,
} as const;

/** mulberry32 一步：纯函数形态（同 randomAgent.ts 的 TASK-024 做法，但独立一份） */
export function nextRandom(state: number): { readonly state: number; readonly value: number } {
  const a = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { state: a, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
}

/** 连续 n 步 nextRandom 后的状态（TASK-042 §1.3：继续对局时宿主把 ε 流快进到已决策次数）；n 须为非负整数 */
export function advanceRandom(state: number, n: number): number {
  let s = state;
  for (let i = 0; i < n; i++) s = nextRandom(s).state;
  return s;
}

/** 顺序消耗的 PRNG 实例（场级抽样/偏好/每局抖动用；闭包持有状态，不跨边界） */
export interface Rng {
  /** [0, 1) 均匀 */
  next(): number;
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return {
    next() {
      const r = nextRandom(state);
      state = r.state;
      return r.value;
    },
  };
}

/** [lo, hi] 均匀（端点为区间表里的闭区间；浮点上 hi 本身取不到，不影响"落在区间内"） */
export function uniformIn(rng: Rng, range: readonly [lo: number, hi: number]): number {
  return range[0] + (range[1] - range[0]) * rng.next();
}

/** 标准正态（Box-Muller）：固定消耗 2 个均匀数；u1 取 1−next() ∈ (0,1] 避免 log(0) */
export function standardNormal(rng: Rng): number {
  const u1 = 1 - rng.next();
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function samplingSeed(matchSeed: number): number {
  return deriveRoundSeed(matchSeed, STREAM_INDEX.sampling);
}

export function preferenceSeed(matchSeed: number): number {
  return deriveRoundSeed(matchSeed, STREAM_INDEX.preference);
}

/** 抖动流按局重播种：ξ(n) 是 (matchSeed, seat, n) 的纯函数，不携带跨局状态 */
export function jitterSeed(matchSeed: number, seat: Seat, roundOrdinal: number): number {
  return deriveRoundSeed(deriveRoundSeed(matchSeed, STREAM_INDEX.jitter + seat), roundOrdinal);
}

/** ε 流：决策级连续消耗，初始状态即决策宿主持有的 rngState */
export function epsilonSeed(matchSeed: number, seat: Seat): number {
  return deriveRoundSeed(matchSeed, STREAM_INDEX.epsilon + seat);
}
