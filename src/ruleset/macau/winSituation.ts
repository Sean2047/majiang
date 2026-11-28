// src/ruleset/macau/winSituation.ts —— 由局面构造港式和牌语境 MacauWinContext 并求值（TASK-057 §1.2）
//
// 15 个语境标志按 TASK-056 056-8 的读法从局面推出；R2 I5 ①（首摸是花、和牌张来自补牌时天 / 人糊照常成立）按 DEC-209 ▢-4：
// 补花是摸牌的一部分、不是吃碰杠，故下列判定只看打牌与副露，不看补花。
// 依据：RULESET_hk_v0.1.md RH-W · RH-Y1–Y4 · RH-K3/K4 · RH-B4 · H-10 / H-17

import type { Seat } from '../../platform/seat.js';
import { TileId, TileCounts, typeOf } from '../../families/mahjong/types.js';
import { wallRemaining } from '../../families/mahjong/state.js';
import { seatWindsFor } from '../../families/mahjong/view.js';
import { handCounts } from '../../families/mahjong/counts.js';
import { MacauEvaluation, evaluateMacau } from './score.js';
import type { MacauMeld, MacauWinContext, MacauWinFlag } from './winContext.js';
import type { MacauState } from './types.js';

/** 一次和牌（或和牌机会）的事实：谁、怎么和、和哪张 */
export interface MacauWinSituation {
  readonly seat: Seat;
  readonly win: 'tsumo' | 'ron';
  /** 出铳者；抢杠时为开杠者；自摸（含花糊）为 null */
  readonly from: Seat | null;
  /** 和牌张实例；花糊为触发的那张花（HandWinner.winningTile，DEC-204 ⑥） */
  readonly winTile: TileId;
  /** 抢杠：'added' 抢加杠 / 'closed' 抢暗杠（仅十三幺，RH-K3）；否则 null */
  readonly robbed: 'added' | 'closed' | null;
  /** 花糊（RH-B4） */
  readonly flowerWin: boolean;
}

/** 状态模型副露 → 港式副露（加杠的 fromSeat 沿用原碰供牌者，upgradeToKakan 保证；包牌按此次序，RH-S3） */
function macauMelds(state: MacauState, seat: Seat): MacauMeld[] {
  return state.melds[seat].map((m) => ({ kind: m.kind, concealed: m.concealed, tiles: m.tiles.map(typeOf), from: m.fromSeat }));
}

/** [INV-D13] 自摸的和牌张必须已在 hands[seat]（摸到即并入），否则是引擎缺陷 */
function assertWinTileInHand(state: MacauState, sit: MacauWinSituation): void {
  if (sit.win === 'tsumo' && !sit.flowerWin && !state.hands[sit.seat].includes(sit.winTile)) {
    throw new Error(`INV-D13: tsumo winTile ${sit.winTile} not in hands[${sit.seat}]`);
  }
}

/** 语境标志（hands_macau_v0.1.json notation.context 词表）；全键 Record，漏写即编译错误 */
function winFlags(state: MacauState, sit: MacauWinSituation): Record<MacauWinFlag, boolean> {
  const { seat, win } = sit;
  const tsumo = win === 'tsumo' && !sit.flowerWin;
  const dealer = state.dealer;
  const chain = state.ext.kanChain !== null && state.ext.kanChain.seat === seat ? state.ext.kanChain : null;
  const anyMeld = state.melds.some((ms) => ms.length > 0);
  const pending = state.ext.pendingFlowerWin;
  return {
    robbedKan: sit.robbed !== null,
    robbedConcealedKan: sit.robbed === 'closed',
    afterKan: tsumo && chain !== null,
    afterDoubleKan: tsumo && chain !== null && chain.kans >= 2,
    flowerReplacedAfterKan: tsumo && chain !== null && chain.flower,
    lastTile: !sit.flowerWin && wallRemaining(state.wall) === 0,
    dealerInitialHand: tsumo && seat === dealer && state.discards[dealer].length === 0,
    dealerFirstDiscard: win === 'ron' && sit.robbed === null && sit.from === dealer && state.discards[dealer].length === 1,
    dealerKanBefore: state.melds[dealer].some((m) => m.kind === 'kan' && m.concealed),
    nonDealerFirstDraw: tsumo && seat !== dealer && state.discards[seat].length === 0,
    callBefore: anyMeld,
    firstGoAround: !anyMeld && state.discards[seat].length === 0,
    flowerWin: sit.flowerWin,
    flowerWinPassed: state.ext.flowerWinPassed[seat],
    dealFlowers: sit.flowerWin && pending !== null && pending.stage === 'deal',
  };
}

/** [INV-D9 港式口径] 由局面与和牌事实构造 MacauWinContext */
export function buildMacauWinContext(state: MacauState, sit: MacauWinSituation): MacauWinContext {
  assertWinTileInHand(state, sit);
  return {
    seat: sit.seat,
    dealer: state.dealer,
    seatWind: seatWindsFor(state.dealer, state.hands.length)[sit.seat],
    roundWind: state.roundWind,
    win: sit.win,
    from: sit.from,
    winTile: sit.flowerWin ? null : typeOf(sit.winTile),
    melds: macauMelds(state, sit.seat),
    flowers: state.flowers?.[sit.seat] ?? [],
    flags: winFlags(state, sit),
    config: state.config,
  };
}

/** evaluateMacau 的手牌输入：自摸 / 花糊为 hands[seat]（自摸已含和牌张，INV-D13）；食糊 / 抢杠另加那张牌 */
function winCounts(state: MacauState, sit: MacauWinSituation): TileCounts {
  const hand = state.hands[sit.seat];
  return handCounts(sit.win === 'ron' ? [...hand, sit.winTile] : hand);
}

/** 求值一次和牌（或和牌机会） */
export function evaluateSituation(state: MacauState, sit: MacauWinSituation): { ctx: MacauWinContext; ev: MacauEvaluation } {
  const ctx = buildMacauWinContext(state, sit);
  return { ctx, ev: evaluateMacau(winCounts(state, sit), ctx) };
}
