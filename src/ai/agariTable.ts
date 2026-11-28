// src/ai/agariTable.ts —— T1 静态和了率表（TASK-028b §1.4 v0；TASK-028c §1.2 v1；AI_DESIGN AI-8.1）
//
// v0：手工因子（作基线与先验）。v1（agariTable.v1.ts，spike/fit_t1.mjs 生成）：自对局数据拟合 + 留出集验证，默认取 E2（会防守对手）表，E1 为敏感性对照；
// 仍是静态表、未经 S6 自举（TD-A49）。v0 因子取手工初值，出处未核对（DEC-089 ⑦）。
//   保留整张 Float32Array 形态（5×8×9 = 360），使自举可逐项替换而不改调用方。
// 展开方式：entry = min(AGARI_CAP, S[shanten] × U[ukeire] × R[turnsLeft])，模块加载时一次性算出。

import { AGARI_TABLE_V1_E1, AGARI_TABLE_V1_E2 } from './agariTable.v1.js';

const SHANTEN_FACTOR: readonly number[] = [0.5, 0.28, 0.13, 0.05, 0.015];
const UKEIRE_FACTOR: readonly number[] = [0.45, 0.65, 0.85, 1.0, 1.1, 1.2, 1.3, 1.4];
const TURNS_FACTOR: readonly number[] = [0.08, 0.25, 0.45, 0.65, 0.8, 0.92, 1.0, 1.05, 1.1];
const AGARI_CAP = 0.95;

export const SHANTEN_BUCKETS = SHANTEN_FACTOR.length;
export const UKEIRE_BUCKETS = UKEIRE_FACTOR.length;
export const TURNS_BUCKETS = TURNS_FACTOR.length;
export const AGARI_TABLE_LENGTH = SHANTEN_BUCKETS * UKEIRE_BUCKETS * TURNS_BUCKETS;

/** 进张枚数桶的下界（含）：0–3 · 4–7 · 8–11 · 12–15 · 16–19 · 20–23 · 24–31 · ≥32 */
const UKEIRE_LOWER_BOUNDS: readonly number[] = [0, 4, 8, 12, 16, 20, 24, 32];
/** 剩余巡数每桶宽度：0–1 · 2–3 · … · 16–17（≥16 并入末桶） */
const TURNS_BUCKET_WIDTH = 2;

export function shantenBucketOf(shanten: number): number {
  return Math.min(Math.max(shanten, 0), SHANTEN_BUCKETS - 1);
}

export function ukeireBucketOf(ukeire: number): number {
  let b = 0;
  for (let i = 0; i < UKEIRE_LOWER_BOUNDS.length; i++) if (ukeire >= UKEIRE_LOWER_BOUNDS[i]) b = i;
  return b;
}

export function turnsBucketOf(turnsLeft: number): number {
  return Math.min(Math.max(Math.floor(turnsLeft / TURNS_BUCKET_WIDTH), 0), TURNS_BUCKETS - 1);
}

export function agariIndex(shantenBucket: number, ukeireBucket: number, turnsBucket: number): number {
  return (shantenBucket * UKEIRE_BUCKETS + ukeireBucket) * TURNS_BUCKETS + turnsBucket;
}

function buildTable(): Float32Array {
  const table = new Float32Array(AGARI_TABLE_LENGTH);
  for (let s = 0; s < SHANTEN_BUCKETS; s++)
    for (let u = 0; u < UKEIRE_BUCKETS; u++)
      for (let r = 0; r < TURNS_BUCKETS; r++) table[agariIndex(s, u, r)] = Math.min(AGARI_CAP, SHANTEN_FACTOR[s] * UKEIRE_FACTOR[u] * TURNS_FACTOR[r]);
  return table;
}

export const AGARI_TABLE_V0: Float32Array = buildTable();
export { AGARI_TABLE_V1_E1, AGARI_TABLE_V1_E2 };
/** 默认发布表（DEC-103 ▢-3）：v1 的 E2 表 */
export const AGARI_TABLE_DEFAULT: Float32Array = AGARI_TABLE_V1_E2;

/** 从原始量（向听、加权进张枚数、剩余巡数）直接查表 */
export function agariProb(shanten: number, ukeire: number, turnsLeft: number, table: Float32Array = AGARI_TABLE_DEFAULT): number {
  return table[agariIndex(shantenBucketOf(shanten), ukeireBucketOf(ukeire), turnsBucketOf(turnsLeft))];
}
