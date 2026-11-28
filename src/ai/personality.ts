// src/ai/personality.ts —— 场级人格抽样（TASK-029 §1.3；ADR-029 C1；AI_DESIGN AI-4.1/AI-4.3）
//
// 每场为全部座位按固定顺序（座位 0..seatCount-1，viewer 座位也消耗随机数）从区间表抽一整套参数：
// 座位号与抽样结果的对应不随 viewer 变（S5-INTERFACE-DESIGN §5.2）。纯函数，随机性只来自 samplingSeed(matchSeed)（INV-B7）。
// S5 处置（DEC-110 ▢-1/2/3）：readDepth 从 {1, 2} 抽（3 待 S6）；w.urgency 照区间抽并参与归一化（S5 轴值恒 0，argmax 不变）；
// foldThreshold 照区间抽（消耗随机数，使 S6 解除时抽样流不变）但解析为 null（DEC-106）。
// 牌型偏好不在此抽：preference.ts 用独立的 preferenceRng（"改区间表不改偏好分配"，§1.5）。

import type { Seat } from '../platform/seat.js';
import type { AxisWeights } from './params.js';
import { createRng, samplingSeed, uniformIn, type Rng } from './rng.js';

type Range = readonly [lo: number, hi: number];

/** S5 可抽的 readDepth（ADR-029 区间 {1,2,3}，3 在 S6 落地后恢复） */
export const S5_READ_DEPTHS = [1, 2] as const;
export type SampledReadDepth = (typeof S5_READ_DEPTHS)[number];

/** ADR-029 C1 区间表（端点继承原网格，"待实测"） */
export const PARAM_RANGES = {
  /** ε 与 readDepth 负相关：按所抽 readDepth 取子区间 */
  epsilon: { 1: [0.1, 0.15], 2: [0.04, 0.08], 3: [0.02, 0.05] } as const satisfies Record<1 | 2 | 3, Range>,
  w: {
    progress: [0.1, 0.5],
    value: [0.1, 0.5],
    exposure: [0.1, 0.5],
    urgency: [0.1, 0.4],
  } as const satisfies Record<keyof AxisWeights, Range>,
  callThreshold: [0.2, 0.8] as Range,
  foldThreshold: [0.2, 0.8] as Range,
  commitThreshold: [0.25, 0.75] as Range,
} as const;

/** 四轴的固定抽样顺序（改顺序即改抽样流） */
export const AXES: readonly (keyof AxisWeights)[] = ['progress', 'value', 'exposure', 'urgency'];

/** 约束"三家 readDepth 不全同"的拒绝采样上限；用尽后按 repairReadDepths 确定性修复 */
export const MAX_RESAMPLE = 8;

export interface Personality {
  readonly readDepth: SampledReadDepth;
  readonly epsilon: number;
  /** 四轴的区间内原始抽样值（未归一化）：抖动在这一层做并夹到区间，再归一化（resolve.ts） */
  readonly wRaw: AxisWeights;
  /** 归一化后的四轴权重（和为 1） */
  readonly w: AxisWeights;
  readonly callThreshold: number;
  /** DEC-106：S5 一律 null（抽样照常消耗随机数） */
  readonly foldThreshold: null;
  readonly commitThreshold: number;
}

export function normalizeWeights(raw: AxisWeights): AxisWeights {
  const sum = raw.progress + raw.value + raw.exposure + raw.urgency;
  return { progress: raw.progress / sum, value: raw.value / sum, exposure: raw.exposure / sum, urgency: raw.urgency / sum };
}

/** 一个座位的抽样：固定消耗 10 个均匀数（readDepth 1 · ε 1 · 四轴 4 · 三阈值 3） */
function drawOne(rng: Rng): Personality {
  const readDepth = S5_READ_DEPTHS[Math.floor(rng.next() * S5_READ_DEPTHS.length)];
  const epsilon = uniformIn(rng, PARAM_RANGES.epsilon[readDepth]);
  const raw = {} as Record<keyof AxisWeights, number>;
  for (const axis of AXES) raw[axis] = uniformIn(rng, PARAM_RANGES.w[axis]);
  const callThreshold = uniformIn(rng, PARAM_RANGES.callThreshold);
  uniformIn(rng, PARAM_RANGES.foldThreshold); // 消耗但不用（DEC-106）
  const commitThreshold = uniformIn(rng, PARAM_RANGES.commitThreshold);
  return { readDepth, epsilon, wRaw: raw, w: normalizeWeights(raw), callThreshold, foldThreshold: null, commitThreshold };
}

/** 约束 2（ADR-029）：AI 座位（≥ 2 家时）的 readDepth 不得全同 */
export function readDepthsOk(table: readonly Personality[], aiSeats: readonly Seat[]): boolean {
  if (aiSeats.length < 2) return true;
  const first = table[aiSeats[0]].readDepth;
  return aiSeats.some((s) => table[s].readDepth !== first);
}

/** 把 x 从区间 from 线性映到区间 to（修复翻转 readDepth 后 ε 随之换子区间，不消耗随机数） */
function remap(x: number, from: Range, to: Range): number {
  return to[0] + ((x - from[0]) / (from[1] - from[0])) * (to[1] - to[0]);
}

/** 确定性修复：翻转最低座位号 AI 的 readDepth（1↔2），ε 线性映到新子区间 */
export function repairReadDepths(table: readonly Personality[], aiSeats: readonly Seat[]): Personality[] {
  const out = [...table];
  const s = Math.min(...aiSeats);
  const p = out[s];
  const flipped: SampledReadDepth = p.readDepth === 1 ? 2 : 1;
  out[s] = { ...p, readDepth: flipped, epsilon: remap(p.epsilon, PARAM_RANGES.epsilon[p.readDepth], PARAM_RANGES.epsilon[flipped]) };
  return out;
}

/**
 * 场级抽样：返回长度 seatCount 的表（按座位号索引；viewer 座位也有一项，调用方不用）。
 * 约束只对 aiSeats 检查：违反则用同一 PRNG 继续整表重抽，最多 maxResample 次，仍违反则 repairReadDepths。
 * ★ viewer 不同（aiSeats 不同）时，只要两边都在首次抽样即满足约束，重叠座位的结果逐位相同；触发重抽时可能不同（约束本身依赖 AI 座位集合）。
 */
export function samplePersonalities(matchSeed: number, seatCount: number, aiSeats: readonly Seat[], maxResample: number = MAX_RESAMPLE): Personality[] {
  const rng = createRng(samplingSeed(matchSeed));
  let table: Personality[] = [];
  for (let attempt = 0; attempt <= maxResample; attempt++) {
    table = Array.from({ length: seatCount }, () => drawOne(rng));
    if (readDepthsOk(table, aiSeats)) return table;
  }
  return repairReadDepths(table, aiSeats);
}
