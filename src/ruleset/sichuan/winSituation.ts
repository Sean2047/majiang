// src/ruleset/sichuan/winSituation.ts —— 由局面构造川式和牌事实 SichuanWinFacts 并求值（TASK-071 §1.5）
//
// 五个语境标志全部由局面推出（交互表 C 行：X10–X13、X18、X23、X24），不另设状态字段（F8）；
// 标志与和法的对应在构造处断言（同台式 DEC-237 ④）——不放在 evaluateSichuan：REVIEW-TASK-070 I1 的纯函数例故意给不一致的语境。
// 依据：RULESET_sc_v0.1.md RC-Y2（天和 / 地和，v0.1c 补"首打前开过杠不算天和""此前有人荣和地和照成立"）· RC-Y3（杠上花 / 杠上炮）· RC-K3（抢杠不算杠上炮）

import type { Seat } from '../../platform/seat.js';
import { TileId, TileCounts, typeOf } from '../../families/mahjong/types.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { SichuanEvaluation, evaluateSichuan } from './score.js';
import type { SichuanWinFacts, SichuanWinFlag } from './winContext.js';
import type { SichuanState } from './types.js';
import { isLocked } from './xueliuCore.js';

/** 一位和者的一次和牌事实 */
export interface SichuanWinSituation {
  readonly seat: Seat;
  readonly win: 'tsumo' | 'ron';
  /** 放炮者；抢杠时为面下杠者；自摸为 null */
  readonly from: Seat | null;
  /** 和牌张实例 */
  readonly winTile: TileId;
  /** 抢面下杠（RC-K3） */
  readonly robbed: boolean;
}

/** 只与自摸同现 / 只与荣和同现的标志（afterKan 两种和法都可能，另按来源判） */
const TSUMO_ONLY: readonly SichuanWinFlag[] = ['dealerInitialHand', 'nonDealerFirstDraw'];
const RON_ONLY: readonly SichuanWinFlag[] = ['robbedKan'];

/** [F8] 标志与和法须对应：自摸类不得与荣和同现、抢杠不得与自摸同现、afterKan 不得与 robbedKan 同真；违反即抛错（构造语境的缺陷） */
export function assertFlagsMatchWin(facts: SichuanWinFacts): void {
  const wrong = facts.win === 'tsumo' ? RON_ONLY : TSUMO_ONLY;
  const bad = wrong.filter((f) => facts.flags[f]);
  if (bad.length > 0) throw new Error(`sichuan: ${facts.win} 不得带语境 ${bad.join(', ')}`);
  if (facts.flags.afterKan && facts.flags.robbedKan) throw new Error('sichuan: afterKan 与 robbedKan 不得同真（抢杠不算杠上炮，X23）');
}

/** 某座位当前的摸牌链是否为杠后补牌（链属于该座位才算） */
function afterKanOf(state: SichuanState, seat: Seat | null): boolean {
  const chain = state.ext.chain;
  return seat !== null && chain !== null && chain.seat === seat && chain.afterKan;
}

/** 语境标志（hands_sichuan_v0.1.json context 词表）；全键 Record，漏写即编译错误 */
function winFlags(state: SichuanState, sit: SichuanWinSituation): Record<SichuanWinFlag, boolean> {
  const { seat } = sit;
  const tsumo = sit.win === 'tsumo';
  // [TASK-083 §1.3，DEC-待编号（083-1）] 血流：本盘和过的座位不再是"首个回合"（天和的和牌张离手、不进牌河，否则其后每次自摸都会再算天和 / 地和）；血战 isLocked 恒假
  const firstTurn = state.discards[seat].length === 0 && state.melds[seat].length === 0 && !isLocked(state, seat);
  return {
    // 自摸：本家本次所得为杠后补牌（杠上花）；荣和（非抢杠）：放炮者打出这张前的所得为杠后补牌（杠上炮，含不计分的面下杠，X16）
    afterKan: tsumo ? afterKanOf(state, seat) : !sit.robbed && afterKanOf(state, sit.from),
    robbedKan: !tsumo && sit.robbed,
    // 庄家未打过牌且无副露（首打前开过杠即不成立，X11）
    dealerInitialHand: tsumo && seat === state.dealer && firstTurn,
    // 闲家未打过牌且无副露 ⇔ 本次是第一次正常摸牌（闲家摸牌后只能打、杠或和）
    nonDealerFirstDraw: tsumo && seat !== state.dealer && firstTurn && !afterKanOf(state, seat),
    // 四家副露皆空（含暗杠，X12；此前有人荣和不影响，X13）
    noCallBefore: state.melds.every((ms) => ms.length === 0),
  };
}

/** [INV-D13] 自摸的和牌张必须已在 hands[seat]（摸到即并入），否则是引擎缺陷 */
function assertWinTileInHand(state: SichuanState, sit: SichuanWinSituation): void {
  if (sit.win === 'tsumo' && !state.hands[sit.seat].includes(sit.winTile)) throw new Error(`INV-D13: tsumo winTile ${sit.winTile} not in hands[${sit.seat}]`);
}

/** 由局面与和牌事实构造 SichuanWinFacts（定缺门取 state.voidSuit[seat]） */
export function buildSichuanWinFacts(state: SichuanState, sit: SichuanWinSituation): SichuanWinFacts {
  assertWinTileInHand(state, sit);
  const voidSuit = state.voidSuit?.[sit.seat] ?? null;
  if (voidSuit === null) throw new Error(`sichuan: seat ${sit.seat} 尚未定缺，不应和牌`);
  const facts: SichuanWinFacts = {
    voidSuit,
    win: sit.win,
    winTile: typeOf(sit.winTile),
    melds: toTypeMelds(state.melds[sit.seat]),
    flags: winFlags(state, sit),
  };
  assertFlagsMatchWin(facts);
  return facts;
}

/** evaluateSichuan 的手牌输入（**含**和牌张）：自摸为 hands[seat]（已含，INV-D13）；荣和 / 抢杠另加那张牌 */
function winCounts(state: SichuanState, sit: SichuanWinSituation): TileCounts {
  const hand = state.hands[sit.seat];
  return handCounts(sit.win === 'ron' ? [...hand, sit.winTile] : hand);
}

/** 求值一次和牌（只在结算时调用；L 的和牌判定用 isWinningHand） */
export function evaluateSituation(state: SichuanState, sit: SichuanWinSituation): { facts: SichuanWinFacts; ev: SichuanEvaluation } {
  const facts = buildSichuanWinFacts(state, sit);
  return { facts, ev: evaluateSichuan(winCounts(state, sit), facts) };
}
