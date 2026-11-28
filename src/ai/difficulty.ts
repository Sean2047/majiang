// src/ai/difficulty.ts —— difficulty：全桌标量 → ε 平移（TASK-034 §1.2；AI_DESIGN AI-5.1 第二步 / AI-5.2；DEC-117 ②）
//
// 纯函数，不消耗随机数（INV-B7/B1：抽样、偏好、抖动、ε 四条流的消耗个数不变）。只动 ε：readDepth、四轴、阈值、偏好全部不变。
// Δε(d) = K·(0.5 − d)：难度越低，全桌对手 ε 越大（失误越多）。抽样值与它的夹取区间（ADR-029 按 readDepth 的子区间）同时平移 Δ，
// 再与包络（三个子区间的并）取交；整段平移出包络时，区间取出界一侧的包络端点 [b, b]。
// d = 0.5 逐位恒等（Δ = 0 时原样返回输入与 ADR-029 子区间）：浏览器对手、牌谱 v3 重放、宿主等价测试全部不变。
// K 与包络为手工值（KNOWLEDGE TD，待试玩与价值检验校准）。

import { PARAM_RANGES, type Personality } from './personality.js';

type Range = readonly [lo: number, hi: number];

/** 中级（恒等） */
export const DIFFICULTY_DEFAULT = 0.5;
/** 三档（DEC-117 ②）；界面在 TASK-035 */
export const DIFFICULTY_LEVELS = { easy: 0.3, normal: 0.5, hard: 0.7 } as const;
/** K：每单位难度的 ε 平移（DEC-123 ▢-2，手工值） */
export const EPSILON_SHIFT_PER_UNIT = 0.4;
/** ε 包络 ＝ ADR-029 三个 readDepth 子区间的并（DEC-123 ▢-3：难度不让 ε 走出 ADR 定义过的范围） */
export const EPSILON_ENVELOPE: Range = [0.02, 0.15];

/** 定义域 [0, 1] 的有限数；越界或非数抛错（不静默夹取，同 DEC-112 W6① 对 roundOrdinal 的处理） */
export function assertDifficulty(difficulty: unknown): asserts difficulty is number {
  if (typeof difficulty !== 'number' || !Number.isFinite(difficulty) || difficulty < 0 || difficulty > 1) {
    throw new Error(`difficulty must be a finite number in [0, 1], got ${String(difficulty)}`);
  }
}

/** Δε(d) = K·(0.5 − d) */
export function epsilonShift(difficulty: number): number {
  assertDifficulty(difficulty);
  return EPSILON_SHIFT_PER_UNIT * (DIFFICULTY_DEFAULT - difficulty);
}

const clampToEnvelope = (x: number): number => Math.min(EPSILON_ENVELOPE[1], Math.max(EPSILON_ENVELOPE[0], x));

/** 区间平移 Δ 后与包络取交；整段出界 → 出界一侧端点 [b, b] */
function shiftRange(range: Range, shift: number): Range {
  const lo = Math.max(range[0] + shift, EPSILON_ENVELOPE[0]);
  const hi = Math.min(range[1] + shift, EPSILON_ENVELOPE[1]);
  if (lo <= hi) return [lo, hi];
  const b = shift > 0 ? EPSILON_ENVELOPE[1] : EPSILON_ENVELOPE[0];
  return [b, b];
}

/**
 * 管线第二步（AI-5.1【固定】顺序：抽样 → difficulty → 偏好 → AR(1)）。
 * 返回平移后的人格（只有 epsilon 变）与 AR(1) 输出 ε 的夹取区间（取代 PARAM_RANGES.epsilon[readDepth]）。
 */
export function applyDifficulty(p: Personality, difficulty: number): { readonly personality: Personality; readonly epsilonRange: Range } {
  const shift = epsilonShift(difficulty);
  const range = PARAM_RANGES.epsilon[p.readDepth];
  if (shift === 0) return { personality: p, epsilonRange: range };
  return { personality: { ...p, epsilon: clampToEnvelope(p.epsilon + shift) }, epsilonRange: shiftRange(range, shift) };
}
