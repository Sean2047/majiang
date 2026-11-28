// src/ruleset/taiwan/flowers.ts —— 摸牌、牌墙尾补牌、补花链与配牌补花（TASK-064 §1.1）
//
// 补花不是动作（RT-A1）：由 δ 自动推进，逐张产生 FlowerRevealed；台式补花无和牌机会（八仙不独立胡，RT-B5），故配牌补花一步推进到底。
// 补花链在进入 Phase.Act 前完成（INV-D13 / INV-D11）。可摸张数一律经 wallRemaining()（留牌 16 只经此处生效，REVIEW-TASK-055 I3）。
// 原语（亮花、取尾、配牌补牌）用族层 families/mahjong/flowers.ts（TASK-064 §1.0）；编排台式自写（碰杠链、留牌、RT-M4 记忆）。
// 依据：RULESET_tw_v0.1.md RT-T2（liveTail、留牌）· RT-B1（配牌补花，轮次制）· RT-B2（局中补花）· RT-B3（最后一张是花）· RT-M4（巡）

import type { Seat } from '../../platform/seat.js';
import { TileId, isFlower, typeOf } from '../../families/mahjong/types.js';
import { wallRemaining } from '../../families/mahjong/state.js';
import { GameEvent } from '../../families/mahjong/actions.js';
import { revealFlower, takeTail, dealReplacements } from '../../families/mahjong/flowers.js';
import { TaiwanStep, finishExhaustiveDraw } from './finish.js';
import type { TaiwanExt, TaiwanState } from './types.js';

export const withExt = (state: TaiwanState, patch: Partial<TaiwanExt>): TaiwanState => ({ ...state, ext: { ...state.ext, ...patch } });

/** [RT-M4] 本家的"巡"结束（摸牌含补牌，或以吃 / 碰 / 碰杠取得出牌权）：清空上一巡舍牌种与放过碰的牌种 */
export function endGoAround(state: TaiwanState, seat: Seat): TaiwanState {
  const { lastDiscardType, passedPonTypes } = state.ext;
  if (lastDiscardType[seat] === null && passedPonTypes[seat].length === 0) return state;
  return withExt(state, {
    lastDiscardType: lastDiscardType.map((t, s) => (s === seat ? null : t)),
    passedPonTypes: passedPonTypes.map((p, s) => (s === seat ? [] : p)),
  });
}

/**
 * [RT-B2] 局中：刚摸到（头部或尾部）的牌已发出摸牌事件、尚未入手。非花 ⇒ 并入 hands[seat]、进入 Act（INV-D13）；
 * 花 ⇒ 亮花、记入补牌链（flowerReplacement）→ 尾部补牌，循环至非花。
 */
export function settleDrawnTile(state: TaiwanState, seat: Seat, tile: TileId, events: GameEvent[]): TaiwanStep {
  if (!isFlower(typeOf(tile))) {
    const hands = state.hands.map((h, s) => (s === seat ? [...h, tile] : h));
    return { state: { ...state, hands, phase: { t: 'Act', seat, drawn: tile } }, events };
  }
  let next = revealFlower(state, seat, tile, events).state;
  const chain = next.ext.chain;
  if (chain !== null && chain.seat === seat) next = withExt(next, { chain: { ...chain, flower: true } });
  return replaceFromTail(next, seat, events);
}

/** [RT-B2][RT-B3][RT-K4] 从牌墙尾补一张再结算；可摸 0 ⇒ 不补、不打，荒牌流局 */
export function replaceFromTail(state: TaiwanState, seat: Seat, events: GameEvent[]): TaiwanStep {
  if (wallRemaining(state.wall) <= 0) return finishExhaustiveDraw(state, events);
  const { wall, tile } = takeTail(state.wall);
  events.push({ t: 'ReplacementDrawn', seat, tile, wallRemaining: wallRemaining(wall) });
  return settleDrawnTile(endGoAround({ ...state, wall }, seat), seat, tile, events);
}

/** [RT-F2] 正常摸牌（牌墙头部），建新的补牌链；可摸 0 ⇒ 荒牌流局（RT-D1）。turn 只在这里自增（同立直 TD-A25） */
export function drawFromHead(state: TaiwanState, seat: Seat, events: GameEvent[] = []): TaiwanStep {
  if (wallRemaining(state.wall) <= 0) return finishExhaustiveDraw(state, events);
  const tile = state.wall.tiles[state.wall.drawHead];
  const wall = { ...state.wall, drawHead: state.wall.drawHead + 1 };
  events.push({ t: 'TileDrawn', seat, tile, wallRemaining: wallRemaining(wall) });
  const next = withExt(endGoAround({ ...state, wall, turn: state.turn + 1 }, seat), { chain: { seat, kan: 'none', flower: false } });
  return settleDrawnTile(next, seat, tile, events);
}

// ─────────────────────────────────────────────────────────────────────────
// 配牌补花（RT-B1）：庄家起，一家亮完本轮全部花、从牌墙尾补同张数；补回的花等本轮四家补完、由庄家起下一轮，直到四家手中都无花。
// 无和牌机会（RT-B5），不置 flowerReplacement（X21）。
// ─────────────────────────────────────────────────────────────────────────

/** 亮出 seat 手中全部花（按手牌次序）；返回新状态与亮出张数 */
function revealAllInHand(state: TaiwanState, seat: Seat, events: GameEvent[]): { state: TaiwanState; owed: number } {
  const flowersInHand = state.hands[seat].filter((id) => isFlower(typeOf(id)));
  let next: TaiwanState = { ...state, hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => !isFlower(typeOf(id))) : h)) };
  for (const tile of flowersInHand) next = revealFlower(next, seat, tile, events).state;
  return { state: next, owed: flowersInHand.length };
}

/** 配牌补花结束：庄家进入首个 Act，drawn 为庄家最近拿到的那张（第 17 张或最后一张补牌，INV-D13：必在手中） */
function startPlay(state: TaiwanState): TaiwanState {
  const hand = state.hands[state.dealer];
  return { ...withExt(state, { dealFlowers: null }), phase: { t: 'Act', seat: state.dealer, drawn: hand[hand.length - 1] } };
}

/** [RT-B1] 推进配牌补花（Phase.Deal 的机械步）：逐家亮花 → 补牌，直到四家手中都无花（→ 庄家 Act）；ext.dealFlowers 记进度 */
export function advanceDeal(state: TaiwanState): TaiwanStep {
  const events: GameEvent[] = [];
  let next = state;
  for (;;) {
    const cursor = next.ext.dealFlowers;
    if (cursor === null) throw new Error('taiwan: advanceDeal called after deal flowers finished');
    const r = revealAllInHand(next, cursor.seat, events);
    const replaced = dealReplacements(withExt(r.state, { dealFlowers: { seat: cursor.seat, owed: r.owed } }), cursor.seat, r.owed, events);
    if (replaced === null) return finishExhaustiveDraw(r.state, events); // RT-T2：配牌补花不会触及留牌，防御性分支
    const seat = (cursor.seat + 1) % next.hands.length;
    const done = seat === next.dealer && !replaced.hands.some((h) => h.some((id) => isFlower(typeOf(id))));
    if (done) return { state: startPlay(replaced), events };
    next = withExt(replaced, { dealFlowers: { seat, owed: null } });
  }
}
