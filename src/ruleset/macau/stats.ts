// src/ruleset/macau/stats.ts —— 港式终局表的四项统计与得分列（TASK-057b ▢-5，DEC-212；消费方是 059 的终局表）
//
// 四项：和了率、放铳率、自摸率（替代立直率——港式无立直）、平均和牌分。tallyRound 只读事件流（与立直 matchStats 同口径）。
// 和了率 / 放铳率的分母为本座位打过的全部局（含流局）；自摸率 ＝ 自摸和牌局数 / 和牌局数（花糊计入自摸——无人出铳）；
// 平均和牌分 ＝ 和牌局里本座位在 Win 结算中的 delta 之和 / 和牌局数（玩家实际拿到的分，同立直 avgAgariGain）。
// placementPoints：无马、无返点，得分 ＝ 终局分本身（DEC-181 ⑧）。
// TASK-058b §1.2（DEC-217 ▢-1）：价值检验的测量指标集 ＝ 上述四项 + avgPlacement + avgScoreDelta（每场一次，口径同立直 matchStats）；
// 终局表四项（MACAU_METRIC_NAMES / emptySums）不变。

import type { Seat } from '../../platform/seat.js';
import { GameEvent } from '../../families/mahjong/actions.js';

export const MACAU_METRIC_NAMES = ['agariRate', 'houjuuRate', 'tsumoRate', 'avgAgariGain'] as const;
export type MacauMetricName = (typeof MACAU_METRIC_NAMES)[number];

export interface MacauRatioSum {
  num: number;
  den: number;
}
export type MacauMetricSums = Record<MacauMetricName, MacauRatioSum>;

/** 价值检验的测量指标集（TASK-058b §1.2）：终局表四项在前、顺序不变，顺位与得分差在后 */
export const MACAU_MEASURE_METRIC_NAMES = [...MACAU_METRIC_NAMES, 'avgPlacement', 'avgScoreDelta'] as const;
export type MacauMeasureMetricName = (typeof MACAU_MEASURE_METRIC_NAMES)[number];
export type MacauMeasureSums = Record<MacauMeasureMetricName, MacauRatioSum>;

/** 一个座位、一局的计数 */
export interface MacauRoundTally {
  readonly won: 0 | 1;
  readonly dealtIn: 0 | 1;
  /** 本座位自摸和牌（含花糊） */
  readonly tsumo: 0 | 1;
  /** 本座位和牌时 Win 结算里自己的 delta 之和（未和牌恒 0） */
  readonly wonGain: number;
}

const flag = (b: boolean): 0 | 1 => (b ? 1 : 0);

export function tallyRound(events: readonly GameEvent[], seat: Seat): MacauRoundTally {
  let won = false;
  let dealtIn = false;
  let tsumo = false;
  let winDelta = 0;
  for (const e of events) {
    if (e.t === 'HandWon') {
      for (const w of e.winners) {
        if (w.seat === seat) {
          won = true;
          if (w.from === null) tsumo = true;
        }
        if (w.from === seat) dealtIn = true;
      }
    } else if (e.t === 'ScoreChanged' && e.settlement.kind === 'Win') {
      winDelta += e.settlement.delta[seat];
    }
  }
  return { won: flag(won), dealtIn: flag(dealtIn), tsumo: flag(tsumo), wonGain: won ? winDelta : 0 };
}

export function emptySums(): MacauMetricSums {
  const sums = {} as MacauMetricSums;
  for (const m of MACAU_METRIC_NAMES) sums[m] = { num: 0, den: 0 };
  return sums;
}

export function addTally(sums: MacauMetricSums, t: MacauRoundTally): void {
  sums.agariRate.num += t.won;
  sums.agariRate.den += 1;
  sums.houjuuRate.num += t.dealtIn;
  sums.houjuuRate.den += 1;
  sums.tsumoRate.num += t.tsumo;
  sums.tsumoRate.den += t.won;
  sums.avgAgariGain.num += t.wonGain;
  sums.avgAgariGain.den += t.won;
}

export function emptyMeasureSums(): MacauMeasureSums {
  const sums = {} as MacauMeasureSums;
  for (const m of MACAU_MEASURE_METRIC_NAMES) sums[m] = { num: 0, den: 0 };
  return sums;
}

/** 终局顺位（1 起）；每场一次（同立直 addPlacement） */
export function addPlacement(sums: MacauMeasureSums, rank: number): void {
  sums.avgPlacement.num += rank;
  sums.avgPlacement.den += 1;
}

/** 终局分相对起始分的变化；每场一次（同立直 addScoreDelta） */
export function addScoreDelta(sums: MacauMeasureSums, delta: number): void {
  sums.avgScoreDelta.num += delta;
  sums.avgScoreDelta.den += 1;
}

/** [DEC-181 ⑧] 得分 ＝ 终局分（无马、无返点）；ranks 只校验长度（接口与立直同形） */
export function placementPoints(finalScores: readonly number[], ranks: readonly number[]): number[] {
  if (ranks.length !== finalScores.length) throw new Error(`placementPoints: ${finalScores.length} scores, ${ranks.length} ranks`);
  return finalScores.slice();
}
