// src/ruleset/taiwan/stats.ts —— 台式终局表的四项统计与得分列（TASK-065 §1.3，▢-4；消费方是 068 的终局表）
//
// 四项同港式：和了率、放枪率、自摸率、平均和牌得分。tallyRound 只读事件流（与立直 / 港式同口径）；兄弟隔离不能 import 港式，另写一份。
// 和了率 / 放枪率的分母为本座位打过的全部局（含流局）；自摸率 ＝ 自摸和牌局数 / 和牌局数（台式截胡，一局至多一位和者，RT-W4）；
// 平均和牌得分 ＝ 和牌局里本座位在 Win 结算中的 delta 之和 / 和牌局数（玩家实际拿到的分，含庄家台）。
// placementPoints：无马、无返点，得分 ＝ 终局分本身（RT-P1）。
// 价值检验的测量指标集（TASK-067 §1.2，同港式 TASK-058b 做法）：终局表四项 + 顺位 + 得分差；终局表四项本身不变。

import type { Seat } from '../../platform/seat.js';
import { GameEvent } from '../../families/mahjong/actions.js';

export const TAIWAN_METRIC_NAMES = ['agariRate', 'houjuuRate', 'tsumoRate', 'avgAgariGain'] as const;
export type TaiwanMetricName = (typeof TAIWAN_METRIC_NAMES)[number];

export interface TaiwanRatioSum {
  num: number;
  den: number;
}
export type TaiwanMetricSums = Record<TaiwanMetricName, TaiwanRatioSum>;

/** 价值检验的测量指标集（TASK-067 §1.2）：终局表四项在前、顺序不变，顺位与得分差在后 */
export const TAIWAN_MEASURE_METRIC_NAMES = [...TAIWAN_METRIC_NAMES, 'avgPlacement', 'avgScoreDelta'] as const;
export type TaiwanMeasureMetricName = (typeof TAIWAN_MEASURE_METRIC_NAMES)[number];
export type TaiwanMeasureSums = Record<TaiwanMeasureMetricName, TaiwanRatioSum>;

/** 一个座位、一局的计数 */
export interface TaiwanRoundTally {
  readonly won: 0 | 1;
  readonly dealtIn: 0 | 1;
  /** 本座位自摸和牌 */
  readonly tsumo: 0 | 1;
  /** 本座位和牌时 Win 结算里自己的 delta 之和（未和牌恒 0） */
  readonly wonGain: number;
}

const flag = (b: boolean): 0 | 1 => (b ? 1 : 0);

export function tallyRound(events: readonly GameEvent[], seat: Seat): TaiwanRoundTally {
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

export function emptySums(): TaiwanMetricSums {
  const sums = {} as TaiwanMetricSums;
  for (const m of TAIWAN_METRIC_NAMES) sums[m] = { num: 0, den: 0 };
  return sums;
}

export function addTally(sums: TaiwanMetricSums, t: TaiwanRoundTally): void {
  sums.agariRate.num += t.won;
  sums.agariRate.den += 1;
  sums.houjuuRate.num += t.dealtIn;
  sums.houjuuRate.den += 1;
  sums.tsumoRate.num += t.tsumo;
  sums.tsumoRate.den += t.won;
  sums.avgAgariGain.num += t.wonGain;
  sums.avgAgariGain.den += t.won;
}

export function emptyMeasureSums(): TaiwanMeasureSums {
  const sums = {} as TaiwanMeasureSums;
  for (const m of TAIWAN_MEASURE_METRIC_NAMES) sums[m] = { num: 0, den: 0 };
  return sums;
}

/** 终局顺位（1 起）；每场一次（同立直 / 港式 addPlacement） */
export function addPlacement(sums: TaiwanMeasureSums, rank: number): void {
  sums.avgPlacement.num += rank;
  sums.avgPlacement.den += 1;
}

/** 终局分相对起始分的变化；每场一次（同立直 / 港式 addScoreDelta） */
export function addScoreDelta(sums: TaiwanMeasureSums, delta: number): void {
  sums.avgScoreDelta.num += delta;
  sums.avgScoreDelta.den += 1;
}

/** [RT-P1] 得分 ＝ 终局分（无马、无返点）；ranks 只校验长度（接口与立直 / 港式同形） */
export function placementPoints(finalScores: readonly number[], ranks: readonly number[]): number[] {
  if (ranks.length !== finalScores.length) throw new Error(`placementPoints: ${finalScores.length} scores, ${ranks.length} ranks`);
  return finalScores.slice();
}
