// src/ruleset/taiwan/finish.ts —— 一局的两种结束：和牌（截胡，一局至多一位和者）与荒牌流局（TASK-064 §1.4 / §1.5）
//
// 和牌一笔 Settlement（settleTaiwanWin，INV-B13 台式 Σ delta ＝ 0）；HandWinner 按 DEC-199 ④ 映射（庄家台一项、points 记闲家一份，DEC-238 ⑤）。
// 荒牌流局不查听、不结算（RT-D1）：tenpai 恒全 false（DEC-238 ⑧）。RoundEnded 按 RT-F3 填全（含上限 10）：taiwanNextRound，065 的 advanceMatch 复用。

import type { Seat } from '../../platform/seat.js';
import { GameEvent, HandWinner } from '../../families/mahjong/actions.js';
import { GameResult } from '../../families/mahjong/state.js';
import { meldKindOf } from '../../families/mahjong/calls.js';
import { TaiwanEvaluation } from './score.js';
import { settleTaiwanWin, taiwanDealerHan } from './settle.js';
import { TaiwanWinSituation, evaluateSituation } from './winSituation.js';
import { TAIWAN_LIANZHUANG_CAP, TaiwanState } from './types.js';

export type TaiwanStep = { state: TaiwanState; events: GameEvent[] };

/** 下一局的庄家与连庄次数（RoundEnded 的 nextDealer / honba / continuation） */
export interface TaiwanNextRound {
  readonly nextDealer: Seat;
  readonly honba: number;
  readonly continuation: 'dealerRepeat' | 'rotate';
}

/**
 * [RT-F3][TW-03] keep ＝ 庄家和牌或荒牌流局：n < 上限 ⇒ 连庄、n + 1；否则（闲家和，或 n 已达上限时庄家和 / 流局）⇒ 下家坐庄、n 归 0。
 * 整场是否结束由 065 的 advanceMatch 定（本函数只给本局可知的事实）。
 */
export function taiwanNextRound(dealer: Seat, n: number, keep: boolean, seatCount: number): TaiwanNextRound {
  if (keep && n < TAIWAN_LIANZHUANG_CAP) return { nextDealer: dealer, honba: n + 1, continuation: 'dealerRepeat' };
  return { nextDealer: (dealer + 1) % seatCount, honba: 0, continuation: 'rotate' };
}

function roundEnded(state: TaiwanState, keep: boolean, delta: readonly number[]): GameEvent {
  const next = taiwanNextRound(state.dealer, state.honba, keep, state.hands.length);
  return { t: 'RoundEnded', scores: state.scores.map((s, i) => s + delta[i]), nextDealer: next.nextDealer, honba: next.honba, riichiSticks: 0, continuation: next.continuation };
}

/**
 * [DEC-199 ④][DEC-238 ⑤] 台式 HandWinner：yaku ＝ 牌型台明细，任一笔支付涉庄（和者是庄家或某付款者是庄家）再加一项 { id: 'dealer', han: D }；
 * han ＝ T（不含 D）；points ＝ 一位闲家付款者的付额 B + P × (T + D × [和者是庄家])（逐家金额以 Settlement.delta 为准）；fu / 宝牌三项 0。
 */
function handWinner(state: TaiwanState, sit: TaiwanWinSituation, ev: TaiwanEvaluation, payers: readonly Seat[]): HandWinner {
  const { base, perHan } = state.config;
  const d = taiwanDealerHan(state.honba);
  const winnerIsDealer = sit.seat === state.dealer;
  const dealerInvolved = winnerIsDealer || payers.includes(state.dealer);
  const hand = state.hands[sit.seat];
  return {
    seat: sit.seat,
    from: sit.from,
    winningTile: sit.winTile,
    hand: sit.win === 'ron' ? [...hand, sit.winTile] : hand,
    melds: state.melds[sit.seat].map((m) => ({ kind: meldKindOf(m), tiles: m.tiles })),
    yaku: [...ev.yaku.map((y) => ({ id: y.id, han: y.han })), ...(dealerInvolved ? [{ id: 'dealer' as const, han: d }] : [])],
    han: ev.han,
    fu: 0,
    doraCount: 0,
    uraDoraCount: 0,
    akaCount: 0,
    points: base + perHan * (ev.han + (winnerIsDealer ? d : 0)),
    liability: null,
  };
}

/** [RT-S1][RT-S3] 和牌结算：一局一笔 Settlement('Win')。events 为此前已产生、须排在和牌事件之前的事件 */
export function finishWin(state: TaiwanState, sit: TaiwanWinSituation, events: readonly GameEvent[]): TaiwanStep {
  const seatCount = state.hands.length;
  const { ev } = evaluateSituation(state, sit);
  if (!ev.winningShape) throw new Error(`taiwan: seat ${sit.seat} 不成和牌形，不应进入结算`);
  const payment = { seat: sit.seat, from: sit.from, dealer: state.dealer, n: state.honba, han: ev.han };
  const settlement = settleTaiwanWin(payment, state.turn, seatCount, state.config);
  const payers = sit.from !== null ? [sit.from] : [...Array(seatCount).keys()].filter((s) => s !== sit.seat);
  const result: GameResult = { settlements: [settlement] };
  return {
    state: { ...state, phase: { t: 'Ended', result } },
    events: [...events, { t: 'HandWon', winners: [handWinner(state, sit, ev, payers)] }, { t: 'ScoreChanged', settlement }, roundEnded(state, sit.seat === state.dealer, settlement.delta)],
  };
}

/** [RT-D1][RT-B3][RT-K4] 荒牌流局：不查听（tenpai 恒全 false）、不结算（settlements 为空、无 ScoreChanged）；庄家续庄（上限 10，RT-F3） */
export function finishExhaustiveDraw(state: TaiwanState, events: readonly GameEvent[]): TaiwanStep {
  const result: GameResult = { settlements: [] };
  return {
    state: { ...state, phase: { t: 'Ended', result } },
    events: [...events, { t: 'ExhaustiveDraw', tenpai: state.hands.map(() => false), hands: state.hands }, roundEnded(state, true, new Array<number>(state.hands.length).fill(0))],
  };
}
