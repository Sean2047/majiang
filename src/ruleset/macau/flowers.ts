// src/ruleset/macau/flowers.ts —— 摸牌、牌墙尾补牌、补花链与花糊机会（TASK-057 §1.1）
//
// 补花不是动作（RH-A1）：由 δ 自动推进，逐张产生 FlowerRevealed；唯一的选择点是花糊机会（RH-B4，L ＝ {Tsumo, Pass}），
// 以 ext.pendingFlowerWin + Phase.Act{ drawn: null } 承载（DEC-209 ▢-3；drawn 取 null 而非触发的花，见规格 §7 057-1：
// 花不进 hands，INV-D13"drawn 必在 hands[seat]"不得被破坏）。补花链在进入可打牌的 Phase.Act 前完成（INV-D13 / INV-D11）。
// 依据：RULESET_hk_v0.1.md RH-T2（liveTail）· RH-B1（配牌补花，轮次制）· RH-B2（局中补花）· RH-B3（最后一张是花）· RH-B4 · RH-R1（摸牌含补牌清过水）

import type { Seat } from '../../platform/seat.js';
import { TileId, FLOWER_KIND_COUNT, isFlower, typeOf } from '../../families/mahjong/types.js';
import { wallRemaining } from '../../families/mahjong/state.js';
import { revealFlower, takeTail, dealReplacements } from '../../families/mahjong/flowers.js';
import { GameEvent } from '../../families/mahjong/actions.js';
import { MacauStep, finishExhaustiveDraw } from './finish.js';
import type { MacauExt, MacauState, PendingFlowerWin } from './types.js';

/** 七花达成花糊（RH-B4）；FLOWER_KIND_COUNT 张为大花糊 */
const FLOWER_HAND_COUNT = FLOWER_KIND_COUNT - 1;

const withExt = (state: MacauState, patch: Partial<MacauExt>): MacauState => ({ ...state, ext: { ...state.ext, ...patch } });

/** [RH-R1] 自家摸牌（含补牌）或吃 / 碰 / 杠时清空本家过水限制 */
export function clearPassedRon(state: MacauState, seat: Seat): MacauState {
  if (state.ext.passedRonTypes[seat].length === 0) return state;
  return withExt(state, { passedRonTypes: state.ext.passedRonTypes.map((p, s) => (s === seat ? [] : p)) });
}

/** [RH-B4] 亮花前后花数 ⇒ 花糊机会：到 8 张为大花糊，到 7 张为花糊；未跨过门槛为 null */
export function flowerWinChance(before: number, after: number): PendingFlowerWin['kind'] | null {
  if (after >= FLOWER_KIND_COUNT && before < FLOWER_KIND_COUNT) return 'eight';
  if (after >= FLOWER_HAND_COUNT && before < FLOWER_HAND_COUNT) return 'seven';
  return null;
}

// revealFlower / takeTail / dealReplacements 已下沉 families/mahjong/flowers.ts（TASK-064 §1.0，台式第二个实现），函数体逐字

/**
 * [RH-B2] 局中：刚摸到（头部或尾部）的牌已发出摸牌事件、尚未入手。非花 ⇒ 并入 hands[seat]、进入 Act（INV-D13）；
 * 花 ⇒ 亮花 →（达到 7 / 8 张：花糊机会，暂停）→ 尾部补牌，循环至非花。杠后补牌途中补到花记入 kanChain（H-17）。
 */
export function settleDrawnTile(state: MacauState, seat: Seat, tile: TileId, events: GameEvent[]): MacauStep {
  if (!isFlower(typeOf(tile))) {
    const hands = state.hands.map((h, s) => (s === seat ? [...h, tile] : h));
    return { state: { ...state, hands, phase: { t: 'Act', seat, drawn: tile } }, events };
  }
  const revealed = revealFlower(state, seat, tile, events);
  let next = revealed.state;
  const chain = next.ext.kanChain;
  if (chain !== null && chain.seat === seat) next = withExt(next, { kanChain: { ...chain, flower: true } });
  const kind = flowerWinChance(revealed.before, revealed.before + 1);
  if (kind !== null) {
    next = withExt(next, { pendingFlowerWin: { seat, kind, tile, stage: 'play' } });
    return { state: { ...next, phase: { t: 'Act', seat, drawn: null } }, events };
  }
  return replaceFromTail(next, seat, events);
}

/** [RH-B2][RH-B3] 从牌墙尾补一张再结算；无牌可补 ⇒ 荒牌流局 */
export function replaceFromTail(state: MacauState, seat: Seat, events: GameEvent[]): MacauStep {
  if (wallRemaining(state.wall) <= 0) return finishExhaustiveDraw(state, events);
  const { wall, tile } = takeTail(state.wall);
  events.push({ t: 'ReplacementDrawn', seat, tile, wallRemaining: wallRemaining(wall) });
  return settleDrawnTile(clearPassedRon({ ...state, wall }, seat), seat, tile, events);
}

/** [RH-F2] 正常摸牌（牌墙头部）；活牌为 0 ⇒ 荒牌流局（RH-D1）。turn 只在这里自增（同立直 TD-A25） */
export function drawFromHead(state: MacauState, seat: Seat, events: GameEvent[] = []): MacauStep {
  if (wallRemaining(state.wall) <= 0) return finishExhaustiveDraw(state, events);
  const tile = state.wall.tiles[state.wall.drawHead];
  const wall = { ...state.wall, drawHead: state.wall.drawHead + 1 };
  events.push({ t: 'TileDrawn', seat, tile, wallRemaining: wallRemaining(wall) });
  const next = withExt(clearPassedRon({ ...state, wall, turn: state.turn + 1 }, seat), { kanChain: null });
  return settleDrawnTile(next, seat, tile, events);
}

// ─────────────────────────────────────────────────────────────────────────
// 配牌补花（RH-B1）：庄家先亮出手中全部花、从牌墙尾补足，然后南西北依次；补回的仍是花，等本轮四家补完再由庄家起下一轮，
// 直到四家手中都无花。花糊机会在一家亮完本轮的花之后、补牌之前（此时手中为庄 14 − k / 闲 13 − k 张，RH-B4）。
// ─────────────────────────────────────────────────────────────────────────

/** 亮出 seat 手中全部花（按手牌次序）；返回新状态、亮出张数与花糊机会 */
function revealAllInHand(state: MacauState, seat: Seat, events: GameEvent[]): { state: MacauState; owed: number } {
  const flowersInHand = state.hands[seat].filter((id) => isFlower(typeOf(id)));
  let next: MacauState = { ...state, hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => !isFlower(typeOf(id))) : h)) };
  const before = next.flowers?.[seat].length ?? 0;
  for (const tile of flowersInHand) next = revealFlower(next, seat, tile, events).state;
  const kind = flowerWinChance(before, before + flowersInHand.length);
  if (kind !== null) {
    const tile = flowersInHand[flowersInHand.length - 1];
    next = withExt(next, { pendingFlowerWin: { seat, kind, tile, stage: 'deal' } });
  }
  return { state: next, owed: flowersInHand.length };
}

/** 配牌补花结束：庄家进入首个 Act，drawn 为庄家最近拿到的那张（第 14 张或最后一张补牌，INV-D13：必在手中） */
function startPlay(state: MacauState): MacauState {
  const hand = state.hands[state.dealer];
  return { ...withExt(state, { dealFlowers: null }), phase: { t: 'Act', seat: state.dealer, drawn: hand[hand.length - 1] } };
}

/**
 * [RH-B1] 推进配牌补花（Phase.Deal 的机械步）：逐家亮花 → 补牌，直到四家手中都无花（→ 庄家 Act）或出现花糊机会（→ 暂停）。
 * ext.dealFlowers 记进度，花糊放弃（Pass）后从同一家的补牌继续。
 */
export function advanceDeal(state: MacauState): MacauStep {
  const events: GameEvent[] = [];
  let next = state;
  for (;;) {
    const cursor = next.ext.dealFlowers;
    if (cursor === null) throw new Error('macau: advanceDeal called after deal flowers finished');
    let owed = cursor.owed;
    if (owed === null) {
      const r = revealAllInHand(next, cursor.seat, events);
      next = withExt(r.state, { dealFlowers: { seat: cursor.seat, owed: r.owed } });
      owed = r.owed;
      if (next.ext.pendingFlowerWin !== null) return { state: { ...next, phase: { t: 'Act', seat: cursor.seat, drawn: null } }, events };
    }
    const replaced = dealReplacements(next, cursor.seat, owed, events);
    if (replaced === null) return finishExhaustiveDraw(next, events);
    const seat = (cursor.seat + 1) % next.hands.length;
    const done = seat === next.dealer && !replaced.hands.some((h) => h.some((id) => isFlower(typeOf(id))));
    if (done) return { state: startPlay(replaced), events };
    next = withExt(replaced, { dealFlowers: { seat, owed: null } });
  }
}
