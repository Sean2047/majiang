// src/ai/dangerTable.v1.ts —— T2 v1：Riichi 行整格估计 + 字牌可见张数维（TASK-028e §1.1；AI_DESIGN AI-8.2）
//
// Riichi 行（立直对手）由 spike/fit_t2.mjs 用反事实标签拟合（dangerTable.v1.data.ts，生成，勿手改）；
// 非 Riichi 行 ＝ v0 值 × 全局缩放 G（保持 v0 相对其 Riichi 行的比例）。仍是静态表、未经 S6 自举（TD-A45 的一半）。
// 布局：index ＝ (((c·S + s)·O + o)·T + t)·SEEN + seen；SEEN 档只对字牌有意义，数牌各档同值。

import {
  DANGER_TABLE_V0,
  MAX_SINGLE_DANGER,
  OPP_STATE_COUNT,
  OppState,
  SUJI_STATE_COUNT,
  TILE_CLASS_COUNT,
  TURN_BUCKET_COUNT,
  TileClass,
  dangerIndex,
} from './dangerTable.js';
import {
  DANGER_V1_RIICHI_E1,
  DANGER_V1_RIICHI_E2,
  DANGER_V1_SCALE_E1,
  DANGER_V1_SCALE_E2,
} from './dangerTable.v1.data.js';
import { TILES_PER_KIND } from '../families/mahjong/types.js';

/** 可见张数档数：该牌种可见 1 / 2 / 3 / 全部张（含自家手里的） */
export const SEEN_BINS = TILES_PER_KIND;

/** 可见张数 → 档：≤1 → 0，2 → 1，3 → 2，≥ TILES_PER_KIND → SEEN_BINS−1 */
export function seenBinOf(visibleCopies: number): number {
  return Math.min(Math.max(visibleCopies - 1, 0), SEEN_BINS - 1);
}

export function dangerIndexV1(tileClass: TileClass, suji: number, opp: OppState, turn: number, seenBin: number): number {
  return ((((tileClass * SUJI_STATE_COUNT + suji) * OPP_STATE_COUNT + opp) * TURN_BUCKET_COUNT + turn) * SEEN_BINS) + seenBin;
}

/** 危险度表 + 取表方式；seenAware 为 false 的模型（v0）忽略字牌可见张数维 */
export interface DangerModel {
  readonly table: Float32Array;
  readonly seenAware: boolean;
  /** 表内最大单家危险度（exposure 归一化用，由表推出） */
  readonly maxSingle: number;
}

export const DANGER_MODEL_V0: DangerModel = { table: DANGER_TABLE_V0, seenAware: false, maxSingle: MAX_SINGLE_DANGER };

const RIICHI_ROW_INDEX = (c: number, s: number, t: number, seen: number): number => ((c * SUJI_STATE_COUNT + s) * TURN_BUCKET_COUNT + t) * SEEN_BINS + seen;

function buildV1(riichiRow: Float32Array, scale: number): Float32Array {
  const table = new Float32Array(TILE_CLASS_COUNT * SUJI_STATE_COUNT * OPP_STATE_COUNT * TURN_BUCKET_COUNT * SEEN_BINS);
  for (let c = 0; c < TILE_CLASS_COUNT; c++)
    for (let s = 0; s < SUJI_STATE_COUNT; s++)
      for (let o = 0; o < OPP_STATE_COUNT; o++)
        for (let t = 0; t < TURN_BUCKET_COUNT; t++)
          for (let seen = 0; seen < SEEN_BINS; seen++)
            table[dangerIndexV1(c, s, o, t, seen)] = o === OppState.Riichi ? riichiRow[RIICHI_ROW_INDEX(c, s, t, seen)] : DANGER_TABLE_V0[dangerIndex(c, s, o, t)] * scale;
  return table;
}

function modelOf(riichiRow: Float32Array, scale: number): DangerModel {
  const table = buildV1(riichiRow, scale);
  return { table, seenAware: true, maxSingle: table.reduce((m, x) => (x > m ? x : m), 0) };
}

/** 发布表：E2 生态（对手会防守）拟合 */
export const DANGER_MODEL_V1: DangerModel = modelOf(DANGER_V1_RIICHI_E2, DANGER_V1_SCALE_E2);
/** 敏感性对照：E1 生态（对手为 Baseline）拟合 */
export const DANGER_MODEL_V1_E1: DangerModel = modelOf(DANGER_V1_RIICHI_E1, DANGER_V1_SCALE_E1);
