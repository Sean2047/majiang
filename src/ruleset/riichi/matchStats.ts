// src/ruleset/riichi/matchStats.ts
// TASK-026 CREATES #1 — 七项对局指标的事件→计数纯函数（DEC-079 ①：统计函数放 ruleset/riichi/）。
//
// 依据：docs/tasks/TASK-026-minimal-measurer.md §1.3 · AI_DESIGN AI-9.5
// 原不经 ruleset/riichi/index.ts 导出（▢-2）：headless 直引文件；TASK-048 node7 用到时导出 tallyRound / emptySums / addTally（app 经 index）。
//
// 口径：比率＝Σ分子/Σ分母，分母恒为"本座位打过的全部局"（含流局）；放铳每局至多计 1；
// 副露率不计暗杠（门清不破）；平均和了打点用 HandWinner.points（基本点，DEC-082）。
// TASK-028c §1.4 追加两项（排在末尾，既有七项口径与顺序不变）：
//   houjuuRateVsRiichi：分母＝本座位参与的局中「有对手宣告立直（RiichiDeclared，座位≠本座位）」的局数；分子＝其中本座位放铳的局数。
//     判定时刻＝事件顺序：放铳（HandWon.from＝本座位）发生时，此前已出现他座 RiichiDeclared 才计入分子；局一经 HandWon 即结束，故分子 ⊆ 分母；
//     不含本座位自己的立直，也不含放铳之后才出现的立直（引擎里不可能出现）。
//   avgScoreDelta：每场一次，本座位终局点数 − 起始点数（点，同 avgPlacement 的口径）。
// TASK-028d §1.6 追加 agariRateNoThreat（排在末尾）：分母＝本座位参与、且全局无他座 RiichiDeclared 且他座 MeldCalled（OPEN_MELD_KINDS）累计 < 2 次的局数；
//   分子＝其中本座位和牌的局数。局级后见标签，比逐决策门控（立直 ∨ 单家副露≥2）更严：标签为真的局里门控必从未通过。
// TASK-031 §1.5 追加两项（AI-9.5，排在末尾）：
//   drawTenpaiRate：分母＝荒牌流局（ExhaustiveDraw）局数，分子＝其中 tenpai[本座位] 为真的局数；途中流局（AbortiveDraw）无听牌信息，不进分母。
//   avgHoujuuBasePoints：分子＝Σ HandWinner.points（from＝本座位的全部赢家，基本点，与 avgAgariBasePoints 同口径），
//     分母＝放铳局数（每局至多 1）；双赢家时分子两家相加、分母仍 1。AI-9.5 原名 avgHoujuuPoints（DEC-118 ▢-4 改名）。
// TASK-048 §1.6 追加 avgAgariGain（DEC-160 ③，排在末尾，既有十二项口径与顺序不变）：
//   分子＝本座位和牌的局里，ScoreChanged（settlement.kind 'Win'）中本座位 delta 之和（实际拿到的点，含本场与供托；
//   不含自己的立直棒——那是宣言时另扣的）；分母＝和牌局数（同 avgAgariBasePoints）。node7"平均打点"用它（玩家口径：闲家满贯 8,000，不是基本点 2,000）。

import { GameEvent } from '../../families/mahjong/actions.js';
import { Seat } from '../../platform/seat.js';

export const METRIC_NAMES = [
  'agariRate',
  'houjuuRate',
  'callRate',
  'riichiRate',
  'passedWinRate',
  'avgAgariBasePoints',
  'avgPlacement',
  'houjuuRateVsRiichi',
  'avgScoreDelta',
  'agariRateNoThreat',
  'drawTenpaiRate',
  'avgHoujuuBasePoints',
  'avgAgariGain',
] as const;
export type MetricName = (typeof METRIC_NAMES)[number];

export interface RatioSum {
  num: number;
  den: number;
}
export type MetricSums = Record<MetricName, RatioSum>;

/** 一个座位、一局的计数 */
export interface RoundTally {
  readonly won: 0 | 1;
  readonly wonBasePoints: number;
  readonly dealtIn: 0 | 1;
  readonly called: 0 | 1;
  readonly riichi: 0 | 1;
  readonly passedWin: 0 | 1;
  /** 本局出现了他座的立直宣告 */
  readonly oppRiichi: 0 | 1;
  /** 放铳发生时他座已立直 */
  readonly dealtInVsRiichi: 0 | 1;
  /** 无威胁局：无他座立直 ∧ 他座副露（不含暗杠）合计 < 2 次（整局后见） */
  readonly noThreat: 0 | 1;
  /** 本局以荒牌流局（ExhaustiveDraw）结束 */
  readonly exhaustiveDraw: 0 | 1;
  /** 荒牌流局时本座位听牌 */
  readonly drawTenpai: 0 | 1;
  /** 本座位放铳给出的基本点（多家荣和相加） */
  readonly dealtInBasePoints: number;
  /** 本座位和牌时 Win 结算里自己的 delta 之和（未和牌恒 0） */
  readonly wonGain: number;
}

const OPEN_MELD_KINDS: readonly string[] = ['pon', 'chi', 'kanOpen'];
/** 他座副露累计达到此数即视为有威胁（与 oppStateOf 的 Melds2 同阈值，但此处跨他座合计、取更严） */
const THREAT_OPP_MELDS = 2;

function flag(b: boolean): 0 | 1 {
  return b ? 1 : 0;
}

export function tallyRound(events: readonly GameEvent[], seat: Seat): RoundTally {
  let wonBasePoints = 0;
  let won = false;
  let dealtIn = false;
  let called = false;
  let riichi = false;
  let passedWin = false;
  let oppRiichi = false;
  let dealtInVsRiichi = false;
  let oppMelds = 0;
  let exhaustiveDraw = false;
  let drawTenpai = false;
  let dealtInBasePoints = 0;
  let winDelta = 0;
  for (const e of events) {
    if (e.t === 'HandWon') {
      for (const w of e.winners) {
        if (w.seat === seat) {
          won = true;
          wonBasePoints += w.points;
        }
        if (w.from === seat) {
          dealtIn = true;
          dealtInBasePoints += w.points;
          if (oppRiichi) dealtInVsRiichi = true;
        }
      }
    } else if (e.t === 'MeldCalled') {
      if (OPEN_MELD_KINDS.includes(e.kind)) {
        if (e.seat === seat) called = true;
        else oppMelds++;
      }
    } else if (e.t === 'RiichiDeclared') {
      if (e.seat === seat) riichi = true;
      else oppRiichi = true;
    } else if (e.t === 'CallPassed') {
      if (e.seat === seat && (e.opportunity === 'ron' || e.opportunity === 'tsumo')) passedWin = true;
    } else if (e.t === 'ExhaustiveDraw') {
      exhaustiveDraw = true;
      drawTenpai = e.tenpai[seat];
    } else if (e.t === 'ScoreChanged') {
      if (e.settlement.kind === 'Win') winDelta += e.settlement.delta[seat];
    }
  }
  return { won: flag(won), wonBasePoints, dealtIn: flag(dealtIn), called: flag(called), riichi: flag(riichi), passedWin: flag(passedWin), oppRiichi: flag(oppRiichi), dealtInVsRiichi: flag(dealtInVsRiichi), noThreat: flag(!oppRiichi && oppMelds < THREAT_OPP_MELDS), exhaustiveDraw: flag(exhaustiveDraw), drawTenpai: flag(drawTenpai), dealtInBasePoints, wonGain: won ? winDelta : 0 };
}

export function emptySums(): MetricSums {
  const sums = {} as MetricSums;
  for (const m of METRIC_NAMES) sums[m] = { num: 0, den: 0 };
  return sums;
}

/** 把一局的计数累加进 sums（avgPlacement 不在此处，见 addPlacement） */
export function addTally(sums: MetricSums, t: RoundTally): void {
  const rate = (m: MetricName, hit: number): void => {
    sums[m].num += hit;
    sums[m].den += 1;
  };
  rate('agariRate', t.won);
  rate('houjuuRate', t.dealtIn);
  rate('callRate', t.called);
  rate('riichiRate', t.riichi);
  rate('passedWinRate', t.passedWin);
  sums.avgAgariBasePoints.num += t.wonBasePoints;
  sums.avgAgariBasePoints.den += t.won;
  sums.houjuuRateVsRiichi.num += t.dealtInVsRiichi;
  sums.houjuuRateVsRiichi.den += t.oppRiichi;
  sums.agariRateNoThreat.num += t.noThreat * t.won;
  sums.agariRateNoThreat.den += t.noThreat;
  sums.drawTenpaiRate.num += t.drawTenpai;
  sums.drawTenpaiRate.den += t.exhaustiveDraw;
  sums.avgHoujuuBasePoints.num += t.dealtInBasePoints;
  sums.avgHoujuuBasePoints.den += t.dealtIn;
  sums.avgAgariGain.num += t.wonGain;
  sums.avgAgariGain.den += t.won;
}

/** 名次 1 起，越小越好；每场一次 */
export function addPlacement(sums: MetricSums, rank: number): void {
  sums.avgPlacement.num += rank;
  sums.avgPlacement.den += 1;
}

/** 终局点数相对起始点数的变化（点）；每场一次 */
export function addScoreDelta(sums: MetricSums, delta: number): void {
  sums.avgScoreDelta.num += delta;
  sums.avgScoreDelta.den += 1;
}
