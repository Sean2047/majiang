// src/ruleset/macau/finish.ts —— 一局的两种结束：和牌（含一炮多响、花糊）与荒牌流局（TASK-057 §1.2 / §1.4）
//
// 和牌即本局结束（港式非血战）。每位和者一笔 Settlement（settleMacauWins）；HandWinner 按 DEC-205 映射。
// 荒牌流局无任何结算（RH-D2）；ExhaustiveDraw.tenpai 按牌形（waitingTiles 非空）计算，只供演出（DEC-209 ▢-6）。
// RoundEnded 只给本局可知的事实：庄家是和者之一 ⇒ 连庄，否则（含流局，H-07 过庄）轮庄；整场是否结束由 057b 的 advanceMatch 定。

import type { Seat } from '../../platform/seat.js';
import { GameEvent, HandWinner } from '../../families/mahjong/actions.js';
import { GameResult } from '../../families/mahjong/state.js';
import { waitingTiles } from '../../families/mahjong/hand.js';
import type { DecomposeOptions } from '../../families/mahjong/decompose.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { meldKindOf } from '../../families/mahjong/calls.js';
import { MACAU_POINT_UNIT, MacauEvaluation } from './score.js';
import { macauLiability, settleMacauWins } from './settle.js';
import { MacauWinSituation, evaluateSituation } from './winSituation.js';
import type { MacauState } from './types.js';

export type MacauStep = { state: MacauState; events: GameEvent[] };

/** [DEC-205] 港式 HandWinner：fu / 宝牌三项恒 0；points ＝ 出铳额 P（表值 × MACAU_POINT_UNIT，DEC-222）；花糊的 winningTile 为触发的花、hand 为亮花后手牌（DEC-204 ⑥） */
function handWinner(state: MacauState, sit: MacauWinSituation, ev: MacauEvaluation, liability: Seat | null): HandWinner {
  if (ev.points === null) throw new Error(`macau: seat ${sit.seat} 不能和（${ev.han} 番），不应进入结算`);
  const hand = state.hands[sit.seat];
  return {
    seat: sit.seat,
    from: sit.from,
    winningTile: sit.winTile,
    hand: sit.win === 'ron' ? [...hand, sit.winTile] : hand,
    melds: state.melds[sit.seat].map((m) => ({ kind: meldKindOf(m), tiles: m.tiles })),
    yaku: ev.yaku.map((y) => ({ id: y.id, han: y.han })),
    han: ev.han,
    fu: 0,
    doraCount: 0,
    uraDoraCount: 0,
    akaCount: 0,
    points: ev.points * MACAU_POINT_UNIT,
    liability,
  };
}

function roundEnded(state: MacauState, dealerWon: boolean, delta: readonly number[]): GameEvent {
  const seatCount = state.hands.length;
  return {
    t: 'RoundEnded',
    scores: state.scores.map((s, i) => s + delta[i]),
    nextDealer: dealerWon ? state.dealer : (state.dealer + 1) % seatCount,
    honba: 0,
    riichiSticks: 0,
    continuation: dealerWon ? 'dealerRepeat' : 'rotate',
  };
}

/**
 * [RH-S3][RH-W5] 和牌结算：sits 为全部和者（一炮多响时多位，按出铳者下家起的座次），各自求值、各一笔 Settlement。
 * 包牌只在自摸时生效（macauLiability）。events 为此前已产生、须排在和牌事件之前的事件。
 */
export function finishWins(state: MacauState, sits: readonly MacauWinSituation[], events: readonly GameEvent[]): MacauStep {
  const seatCount = state.hands.length;
  const winners: HandWinner[] = [];
  const payments = sits.map((sit) => {
    const { ctx, ev } = evaluateSituation(state, sit);
    const liability = macauLiability(ctx);
    winners.push(handWinner(state, sit, ev, liability));
    return { seat: sit.seat, from: sit.from, points: (ev.points as number) * MACAU_POINT_UNIT, liability }; // 先乘后半分：P/2 恒为整数
  });
  const settlements = settleMacauWins(payments, state.turn, seatCount);
  const delta = settlements.reduce((acc, x) => acc.map((v, i) => v + x.delta[i]), new Array<number>(seatCount).fill(0));
  const result: GameResult = { settlements };
  return {
    state: { ...state, phase: { t: 'Ended', result } },
    events: [
      ...events,
      { t: 'HandWon', winners },
      ...settlements.map((settlement): GameEvent => ({ t: 'ScoreChanged', settlement })),
      roundEnded(state, sits.some((s) => s.seat === state.dealer), delta),
    ],
  };
}

/** [RH-W1][DEC-185 ③] 港式七对：同种 4 张可当两对（与 analyze.ts 同口径） */
const MACAU_HAND: DecomposeOptions = { sevenPairs: 'allowQuad' };

/** [RH-D1/D2][RH-B3] 荒牌流局：不计分（settlements 为空），过庄（H-07）。tenpai 只供演出，按港式七对口径（TASK-059 DoD 8） */
export function finishExhaustiveDraw(state: MacauState, events: readonly GameEvent[]): MacauStep {
  const tenpai = state.hands.map((h, s) => waitingTiles(handCounts(h), toTypeMelds(state.melds[s]), MACAU_HAND).length > 0);
  const result: GameResult = { settlements: [] };
  return {
    state: { ...state, phase: { t: 'Ended', result } },
    events: [
      ...events,
      { t: 'ExhaustiveDraw', tenpai, hands: state.hands },
      roundEnded(state, false, new Array<number>(state.hands.length).fill(0)),
    ],
  };
}
