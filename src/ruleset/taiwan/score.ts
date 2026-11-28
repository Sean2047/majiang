// src/ruleset/taiwan/score.ts —— 台式求值入口：和前听牌集合、多分解取最高台（TASK-063 §1.3）
//
// 依据：RULESET_tw_v0.1.md RT-W1–W3（成形即可和、0 台亦可、多解取最高台）· RT-Y 补充（独听按和前听牌集合）· RT-B5（八仙不独立胡）· DEC-236 ▢-4 / ▢-7
// 无 canWin（RT-W2 无起和门槛）、无 points（支付取决于付款者是否庄家，settle.ts）。

import { TileCounts, cloneCounts } from '../../families/mahjong/types.js';
import { decompose } from '../../families/mahjong/decompose.js';
import { waitingTiles } from '../../families/mahjong/hand.js';
import { TaiwanYaku, yakuTaiwan } from './yaku.js';
import { TAIWAN_HAND } from './types.js';
import type { TaiwanWinContext, TaiwanWinFacts } from './winContext.js';

/** 一手的计台结果 */
export interface TaiwanEvaluation {
  /** 是否成和牌形（八仙过海不独立胡：无和牌形即 false，X12） */
  readonly winningShape: boolean;
  /** 所选分解的台种明细（不含庄家台） */
  readonly yaku: readonly TaiwanYaku[];
  /** 牌型台合计 T（不含庄家台 D，RT-S1） */
  readonly han: number;
}

interface Scored {
  readonly yaku: readonly TaiwanYaku[];
  readonly han: number;
  readonly key: string;
}

/** 并列时的确定性次序键（DEC-236 ▢-7：台种 id 排序后字典序最小），只为确定性，同台数则收付相同 */
function scored(yaku: readonly TaiwanYaku[]): Scored {
  return {
    yaku,
    han: yaku.reduce((n, y) => n + y.han, 0),
    key: yaku
      .map((y) => y.id)
      .sort()
      .join(','),
  };
}

const better = (a: Scored, b: Scored): boolean => (a.han !== b.han ? a.han > b.han : a.key < b.key);

/**
 * [F1][DEC-236 ▢-4] 和前整手的听牌集合：由求值入口算一次放进语境，调用方（064）无从漏算或用错口径。
 * 至多 TILE_KIND_COUNT 次 decompose（waitingTiles 逐种试探）。
 */
function contextOf(counts: TileCounts, facts: TaiwanWinFacts): TaiwanWinContext {
  const before = cloneCounts(counts);
  before[facts.winTile]--;
  return { ...facts, waits: waitingTiles(before, [...facts.melds], TAIWAN_HAND) };
}

/**
 * 台式一手的完整求值：对 decompose 的每个分解求台，取 T 最高者（RT-W3，TW-07）。
 * @param counts 暗手牌计数（**含**和牌张，不含花牌与副露）
 */
export function evaluateTaiwan(counts: TileCounts, facts: TaiwanWinFacts): TaiwanEvaluation {
  const ds = decompose(counts, [...facts.melds], facts.winTile, TAIWAN_HAND);
  if (ds.length === 0) return { winningShape: false, yaku: [], han: 0 };
  const ctx = contextOf(counts, facts);
  const best = ds.map((d) => scored(yakuTaiwan(d, ctx))).reduce((a, b) => (better(b, a) ? b : a));
  return { winningShape: true, yaku: best.yaku, han: best.han };
}
