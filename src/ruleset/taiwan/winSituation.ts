// src/ruleset/taiwan/winSituation.ts —— 由局面构造台式和牌事实 TaiwanWinFacts 并求值（TASK-064 §1.5）
//
// 八个语境标志从局面推出（交互表 C 类三行：X21 配牌补花不置 flowerReplacement、X22 庄家首打前开杠即非天胡、X24 noCallBefore 含暗杠）；
// 标志与和法的对应另做断言（DEC-237 ④，REVIEW-TASK-063 I2）。门风取 ext.eastSeat（骰定开门，TW-04），不经 seatWindsFor。
// 依据：RULESET_tw_v0.1.md RT-Y 补充（v0.1c）· RT-K2/K3/K4 · RT-B2/B3 · RT-T3

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType, TileCounts, typeOf } from '../../families/mahjong/types.js';
import { wallRemaining } from '../../families/mahjong/state.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { TaiwanEvaluation, evaluateTaiwan } from './score.js';
import type { TaiwanWinFacts, TaiwanWinFlag } from './winContext.js';
import type { TaiwanState } from './types.js';

/** 东风的 TileType（RS-T1 编码 27–30 ＝ 东南西北，编码事实） */
const EAST: TileType = 27;

/** 一次和牌的事实：谁、怎么和、和哪张 */
export interface TaiwanWinSituation {
  readonly seat: Seat;
  readonly win: 'tsumo' | 'ron';
  /** 放枪者；抢杠时为加杠者；自摸为 null */
  readonly from: Seat | null;
  /** 和牌张实例 */
  readonly winTile: TileId;
  /** 抢加杠（RT-K3：只抢加杠） */
  readonly robbed: boolean;
}

/** [RT-T3][TW-04] 各座位门风：开门座位为东，逆时针南、西、北 */
export function taiwanSeatWinds(eastSeat: Seat, seatCount: number): TileType[] {
  return Array.from({ length: seatCount }, (_, seat) => EAST + ((seat - eastSeat + seatCount) % seatCount));
}

/** 只与自摸同现 / 只与荣和同现的标志（DEC-237 ④） */
const TSUMO_ONLY: readonly TaiwanWinFlag[] = ['dealerInitialHand', 'lastTile', 'afterKan', 'flowerReplacement', 'nonDealerFirstDraw'];
const RON_ONLY: readonly TaiwanWinFlag[] = ['robbedKan', 'lastDiscard'];

/** [DEC-237 ④] 标志与和法须对应：自摸类标志不得与荣和同现、荣和类不得与自摸同现；违反即抛错（构造语境的缺陷） */
export function assertFlagsMatchWin(facts: TaiwanWinFacts): void {
  const wrong = facts.win === 'tsumo' ? RON_ONLY : TSUMO_ONLY;
  const bad = wrong.filter((f) => facts.flags[f]);
  if (bad.length > 0) throw new Error(`taiwan: ${facts.win} 不得带语境 ${bad.join(', ')}`);
}

/** 语境标志（hands_taiwan_v0.1.json notation.context 词表）；全键 Record，漏写即编译错误 */
function winFlags(state: TaiwanState, sit: TaiwanWinSituation): Record<TaiwanWinFlag, boolean> {
  const { seat, win } = sit;
  const tsumo = win === 'tsumo';
  const dealer = state.dealer;
  const chain = state.ext.chain !== null && state.ext.chain.seat === seat ? state.ext.chain : null;
  const lastWall = wallRemaining(state.wall) === 0;
  return {
    robbedKan: !tsumo && sit.robbed,
    afterKan: tsumo && chain !== null && chain.kan === 'self',
    flowerReplacement: tsumo && chain !== null && chain.flower,
    lastTile: tsumo && lastWall,
    lastDiscard: !tsumo && !sit.robbed && lastWall,
    dealerInitialHand: tsumo && seat === dealer && state.discards[dealer].length === 0 && !state.melds[dealer].some((m) => m.kind === 'kan'),
    nonDealerFirstDraw: tsumo && seat !== dealer && state.discards[seat].length === 0 && state.melds[seat].length === 0,
    noCallBefore: state.melds.every((ms) => ms.length === 0),
  };
}

/** [INV-D13] 自摸的和牌张必须已在 hands[seat]（摸到即并入），否则是引擎缺陷 */
function assertWinTileInHand(state: TaiwanState, sit: TaiwanWinSituation): void {
  if (sit.win === 'tsumo' && !state.hands[sit.seat].includes(sit.winTile)) throw new Error(`INV-D13: tsumo winTile ${sit.winTile} not in hands[${sit.seat}]`);
}

/** 由局面与和牌事实构造 TaiwanWinFacts（门风由开门座位推出；花牌取本家已亮花） */
export function buildTaiwanWinFacts(state: TaiwanState, sit: TaiwanWinSituation): TaiwanWinFacts {
  assertWinTileInHand(state, sit);
  const facts: TaiwanWinFacts = {
    seat: sit.seat,
    dealer: state.dealer,
    seatWind: taiwanSeatWinds(state.ext.eastSeat, state.hands.length)[sit.seat],
    roundWind: state.roundWind,
    win: sit.win,
    from: sit.from,
    winTile: typeOf(sit.winTile),
    melds: toTypeMelds(state.melds[sit.seat]),
    flowers: state.flowers?.[sit.seat] ?? [],
    flags: winFlags(state, sit),
  };
  assertFlagsMatchWin(facts);
  return facts;
}

/** evaluateTaiwan 的手牌输入（**含**和牌张）：自摸为 hands[seat]（已含，INV-D13）；荣和 / 抢杠另加那张牌 */
function winCounts(state: TaiwanState, sit: TaiwanWinSituation): TileCounts {
  const hand = state.hands[sit.seat];
  return handCounts(sit.win === 'ron' ? [...hand, sit.winTile] : hand);
}

/** 求值一次和牌（只在结算时调用一次；L 的和牌判定用 isWinningHand，F6） */
export function evaluateSituation(state: TaiwanState, sit: TaiwanWinSituation): { facts: TaiwanWinFacts; ev: TaiwanEvaluation } {
  const facts = buildTaiwanWinFacts(state, sit);
  return { facts, ev: evaluateTaiwan(winCounts(state, sit), facts) };
}
