// src/ruleset/sichuan/stats.ts —— 川式终局表的四项统计与得分列（TASK-072 §1.3，DEC-259 ▢-3；消费方是 075 的终局表）
//
// 四项同港 / 台：和了率、放炮率、自摸率、平均和牌得分。tallyRound 只读事件流；兄弟隔离不能 import 台式，另写一份。
// 口径按"局"：和了率 / 放炮率的分母为本座位打过的全部局（含流局）；血战一局可多次放炮，按局计 0 / 1（与和了率同口径）；
// 自摸率 ＝ 自摸和牌局数 / 和牌局数（一个座位一局至多和一次，RC-X1）。
// [F4] 平均和牌得分 ＝ 本座位那次和牌（含它的 HandWon）紧随的 ScoreChanged('Win') 里自己的 delta 之和 / 和牌局数——
// 血战一局多次结算：先因他家自摸付出的分、和牌后的杠上炮转移（'Kan'）、流局三步都不计入（台式一局至多一位和者，计入全部 'Win' 成立，川式不成立）。
// placementPoints：无马、无返点，得分 ＝ 终局分本身（RC-P1）。测量指标集（终局表四项 + 顺位 / 得分差）由 TASK-074 §1.2 补上（同港 / 台），供价值检验套件用。

import type { Seat } from '../../platform/seat.js';
import { GameEvent } from '../../families/mahjong/actions.js';

export const SICHUAN_METRIC_NAMES = ['agariRate', 'houjuuRate', 'tsumoRate', 'avgAgariGain'] as const;
export type SichuanMetricName = (typeof SICHUAN_METRIC_NAMES)[number];

export interface SichuanRatioSum {
  num: number;
  den: number;
}
export type SichuanMetricSums = Record<SichuanMetricName, SichuanRatioSum>;

/** 价值检验 / duplicate 的测量指标集（TASK-074 §1.2）：终局表四项 + 每场一次的终局顺位与得分差（同港 / 台） */
export const SICHUAN_MEASURE_METRIC_NAMES = [...SICHUAN_METRIC_NAMES, 'avgPlacement', 'avgScoreDelta'] as const;
export type SichuanMeasureMetricName = (typeof SICHUAN_MEASURE_METRIC_NAMES)[number];
export type SichuanMeasureSums = Record<SichuanMeasureMetricName, SichuanRatioSum>;

/** 一个座位、一局的计数 */
export interface SichuanRoundTally {
  readonly won: 0 | 1;
  /** 本局放过炮（一局多次也记 1） */
  readonly dealtIn: 0 | 1;
  /** 本座位自摸和牌 */
  readonly tsumo: 0 | 1;
  /** 本座位那次和牌的 Win 结算里自己的 delta（未和牌恒 0） */
  readonly wonGain: number;
}

const flag = (b: boolean): 0 | 1 => (b ? 1 : 0);

export function tallyRound(events: readonly GameEvent[], seat: Seat): SichuanRoundTally {
  let won = false;
  let dealtIn = false;
  let tsumo = false;
  let gain = 0;
  /** 本座位刚和牌、其 Win 结算尚未出现 */
  let awaitingWin = false;
  for (const e of events) {
    if (e.t === 'HandWon') {
      for (const w of e.winners) {
        if (w.seat === seat) {
          won = true;
          awaitingWin = true;
          if (w.from === null) tsumo = true;
        }
        if (w.from === seat) dealtIn = true;
      }
    } else if (e.t === 'ScoreChanged' && e.settlement.kind === 'Win' && awaitingWin) {
      gain += e.settlement.delta[seat];
      awaitingWin = false;
    }
  }
  return { won: flag(won), dealtIn: flag(dealtIn), tsumo: flag(tsumo), wonGain: won ? gain : 0 };
}

export function emptySums(): SichuanMetricSums {
  const sums = {} as SichuanMetricSums;
  for (const m of SICHUAN_METRIC_NAMES) sums[m] = { num: 0, den: 0 };
  return sums;
}

export function addTally(sums: SichuanMetricSums, t: SichuanRoundTally): void {
  sums.agariRate.num += t.won;
  sums.agariRate.den += 1;
  sums.houjuuRate.num += t.dealtIn;
  sums.houjuuRate.den += 1;
  sums.tsumoRate.num += t.tsumo;
  sums.tsumoRate.den += t.won;
  sums.avgAgariGain.num += t.wonGain;
  sums.avgAgariGain.den += t.won;
}

export function emptyMeasureSums(): SichuanMeasureSums {
  const sums = {} as SichuanMeasureSums;
  for (const m of SICHUAN_MEASURE_METRIC_NAMES) sums[m] = { num: 0, den: 0 };
  return sums;
}

/** 终局顺位（1 起）；每场一次（同港 / 台 addPlacement） */
export function addPlacement(sums: SichuanMeasureSums, rank: number): void {
  sums.avgPlacement.num += rank;
  sums.avgPlacement.den += 1;
}

/** 终局分相对起始分的变化；每场一次（同港 / 台 addScoreDelta） */
export function addScoreDelta(sums: SichuanMeasureSums, delta: number): void {
  sums.avgScoreDelta.num += delta;
  sums.avgScoreDelta.den += 1;
}

/** [RC-P1] 得分 ＝ 终局分（无马、无返点）；ranks 只校验长度（接口与三套同形） */
export function placementPoints(finalScores: readonly number[], ranks: readonly number[]): number[] {
  if (ranks.length !== finalScores.length) throw new Error(`placementPoints: ${finalScores.length} scores, ${ranks.length} ranks`);
  return finalScores.slice();
}
