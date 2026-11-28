// src/ai/resolve.ts —— 参数管线 resolveParams（TASK-029 §1.6；AI_DESIGN AI-5.1/AI-5.5）
//
// 纯函数，顺序固定：人格抽样（场，personality.ts）→ difficulty（场，difficulty.ts：只平移 ε 与其夹取区间，TASK-034）→ 牌型偏好（场，阈值平移）→ AR(1) 抖动（局）。
// TASK-039：输出按 aiVersion 附上弃牌模型与表组（params.ts AI_BEHAVIORS；'s5-029-1' 不写字段，逐位同 S5）。
// 抖动：p(n) = p_base + φ·(p(n−1) − p_base) + σ·ξ(n)，p(0) = p_base；ξ(n) 由 jitterSeed(matchSeed, seat, n) 的独立实例生成
// （每局固定 JITTERED.length 个标准正态，顺序固定）。每次调用从 n=0 递推重算（O(n)，n < 局数），不携带跨局状态。
// AR 状态本身不夹取（夹取会让递推偏置）；输出时夹到 ADR-029 区间，四轴在原始抽样层夹取后再归一化。readDepth 不抖（AI-5.5【固定】）。
// INV-B9：Baseline（BASELINE_PARAMS）不经本函数。

import type { Seat } from '../platform/seat.js';
import { AI_VERSION, aiBehaviorOf, behaviorFields, type AxisWeights, type ResolvedParams } from './params.js';
import { applyDifficulty } from './difficulty.js';
import { AXES, normalizeWeights, PARAM_RANGES, type Personality } from './personality.js';
import { clampTo, shiftThresholds, type PreferenceAssignment } from './preference.js';
import { createRng, jitterSeed, standardNormal } from './rng.js';

/** AR(1) 自相关系数（AI-5.5「φ ≈ 0.6–0.7」取中，手工值） */
export const JITTER_PHI = 0.65;
/** 稳态相对标准差（AI-5.5「p_base 的 10–15%」取中） */
export const JITTER_REL_SD = 0.125;
/** ε 的加性稳态标准差（±2σ ≈ ±0.02，AI-5.5「±0.02」） */
export const EPSILON_ABS_SD = 0.01;

/** 每局按此顺序各取一个 ξ；foldThreshold 在 S5 解析为 null 但照常消耗（S6 解除时抖动流不变） */
export const JITTERED = ['callThreshold', 'foldThreshold', 'commitThreshold', 'w.progress', 'w.value', 'w.exposure', 'w.urgency', 'preferenceStrength', 'epsilon'] as const;
type Jittered = (typeof JITTERED)[number];

const INNOVATION = Math.sqrt(1 - JITTER_PHI * JITTER_PHI);

/** 某座位第 n 局的 ξ(n) 向量（纯函数） */
export function innovations(matchSeed: number, seat: Seat, n: number): Record<Jittered, number> {
  const rng = createRng(jitterSeed(matchSeed, seat, n));
  const xi = {} as Record<Jittered, number>;
  for (const k of JITTERED) xi[k] = standardNormal(rng);
  return xi;
}

/**
 * AR(1) 偏差 d(n) = p(n) − p_base（以"单位稳态 sd"计：d(n) = φ·d(n−1) + √(1−φ²)·ξ(n)，d(0) = 0）。
 * 各参数的实际偏差 = d(n) × 该参数的稳态 sd（相对：JITTER_REL_SD·p_base；ε：EPSILON_ABS_SD）。
 */
export function jitterDeviations(matchSeed: number, seat: Seat, roundOrdinal: number): Record<Jittered, number> {
  const d = Object.fromEntries(JITTERED.map((k) => [k, 0])) as Record<Jittered, number>;
  for (let n = 1; n <= roundOrdinal; n++) {
    const xi = innovations(matchSeed, seat, n);
    for (const k of JITTERED) d[k] = JITTER_PHI * d[k] + INNOVATION * xi[k];
  }
  return d;
}

const rel = (base: number, dev: number): number => base * (1 + JITTER_REL_SD * dev);

/** 参数顺序同 AI-5.1 管线：人格 → difficulty → 偏好；difficulty ∈ [0, 1]，0.5 逐位恒等（TASK-034）；aiVersion 定弃牌模型与表组（TASK-039 §1.6，AI_BEHAVIORS；缺省当前版本） */
export function resolveParams(
  base: Personality,
  difficulty: number,
  preference: PreferenceAssignment,
  matchSeed: number,
  seat: Seat,
  roundOrdinal: number,
  aiVersion: string = AI_VERSION
): ResolvedParams {
  const behavior = behaviorFields(aiBehaviorOf(aiVersion));
  const { personality, epsilonRange } = applyDifficulty(base, difficulty);
  const shifted = shiftThresholds(preference.kind, personality.callThreshold, personality.commitThreshold);
  const d = jitterDeviations(matchSeed, seat, roundOrdinal);
  const raw = {} as Record<keyof AxisWeights, number>;
  for (const axis of AXES) raw[axis] = clampTo(rel(personality.wRaw[axis], d[`w.${axis}`]), PARAM_RANGES.w[axis]);
  return {
    readDepth: personality.readDepth,
    w: normalizeWeights(raw),
    commitThreshold: clampTo(rel(shifted.commitThreshold, d.commitThreshold), PARAM_RANGES.commitThreshold),
    callThreshold: clampTo(rel(shifted.callThreshold, d.callThreshold), PARAM_RANGES.callThreshold),
    foldThreshold: null,
    epsilon: clampTo(personality.epsilon + EPSILON_ABS_SD * d.epsilon, epsilonRange),
    preference: { kind: preference.kind, strength: Math.max(0, rel(preference.strength, d.preferenceStrength)) },
    ...behavior,
  };
}
