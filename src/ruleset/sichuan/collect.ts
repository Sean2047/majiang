// src/ruleset/sichuan/collect.ts —— 局前两步：换三张 → 定缺（TASK-071 §1.3 / §1.4；Phase.Collect，ADR-023）
//
// 两步都是强制提交（无 Pass，DEC-198 / M4）：逐家询问（decisionSeat ＝ pending[0]），每次提交只记入 declared、移出 pending，**不发事件**；
// toPublicPhase 裁掉 declared，后提交者看不到先提交者选了什么（RC-C2 的"同时"，⑯ 表）。四家到齐才发 SwapThreeCompleted / 四条 VoidSuitDeclared。
// 换三张候选按**牌种多重集**去重（每个组合取该种 id 最小的实例；DEC-257 ▢-2：上界 124，F08 那手 21）。
// 依据：RULESET_sc_v0.1.md RC-C1（换三张）· RC-C2（定缺）· §0.5.3 ④（庄家首个回合）· SC-01 / SC-02 ①

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType, typeOf, suitOf } from '../../families/mahjong/types.js';
import { Phase } from '../../families/mahjong/state.js';
import { Action, GameEvent } from '../../families/mahjong/actions.js';
import { swapTarget } from './init.js';
import type { SichuanStep } from './finish.js';
import type { SichuanState, SwapTransfer } from './types.js';

type CollectPhase = Extract<Phase, { t: 'Collect' }>;

/** 每门数牌的种数（万 / 筒 / 条各 9 种，编码事实） */
const SUIT_SIZE = 9;
/** [DEC-254 ②] 定缺可选的三门：该门第一张的 TileType（万 0 / 筒 9 / 条 18） */
export const VOID_SUIT_CHOICES: readonly TileType[] = [0, SUIT_SIZE, 2 * SUIT_SIZE];
/** 换三张的张数（RC-C1） */
export const SWAP_COUNT = 3;

/** 一门内按牌种多重集枚举 SWAP_COUNT 张的组合：types 为该门出现的牌种（升序），ids[t] 为该种实例（升序） */
function suitCombos(types: readonly TileType[], ids: ReadonlyMap<TileType, readonly TileId[]>): TileId[][] {
  const out: TileId[][] = [];
  const walk = (from: number, chosen: TileType[]): void => {
    if (chosen.length === SWAP_COUNT) {
      const used = new Map<TileType, number>();
      out.push(
        chosen.map((t) => {
          const k = used.get(t) ?? 0;
          used.set(t, k + 1);
          return ids.get(t)![k];
        })
      );
      return;
    }
    for (let i = from; i < types.length; i++) {
      const t = types[i];
      if (chosen.filter((x) => x === t).length < ids.get(t)!.length) walk(i, [...chosen, t]);
    }
  };
  walk(0, []);
  return out;
}

/** [RC-C1][DEC-257 ▢-2] 换三张候选：每门 ≥ 3 张中按牌种多重集去重的三张组合（门序万 → 筒 → 条） */
export function swapCandidates(hand: readonly TileId[]): Action[] {
  const out: Action[] = [];
  for (const suit of VOID_SUIT_CHOICES) {
    const ids = new Map<TileType, TileId[]>();
    for (const id of [...hand].sort((a, b) => a - b)) {
      if (suitOf(typeOf(id)) !== suitOf(suit)) continue;
      ids.set(typeOf(id), [...(ids.get(typeOf(id)) ?? []), id]);
    }
    const types = [...ids.keys()].sort((a, b) => a - b);
    for (const c of suitCombos(types, ids)) out.push({ t: 'SwapThree', tiles: [c[0], c[1], c[2]] });
  }
  return out;
}

/** Collect 的 L：不在 pending ⇒ []；换三张 ⇒ 候选（13 张分三门必有一门 ≥ 5，恒非空，§0.5.5 M4）；定缺 ⇒ 三门（含手中没有的门，RC-C2） */
export function legalActionsCollect(state: SichuanState, seat: Seat, phase: CollectPhase): Action[] {
  if (!phase.pending.includes(seat)) return [];
  if (phase.kind === 'SwapThree') return swapCandidates(state.hands[seat]);
  return VOID_SUIT_CHOICES.map((suit): Action => ({ t: 'DeclareVoid', suit }));
}

/** [RC-C1] 换三张到齐：每家去掉交出的三张、在手牌末尾接上收到的三张；写 ext.swaps；发 SwapThreeCompleted；转定缺 */
function completeSwap(state: SichuanState, declared: CollectPhase['declared']): SichuanStep {
  const n = state.hands.length;
  const swaps: SwapTransfer[] = [...declared]
    .sort((a, b) => a.seat - b.seat)
    .map(({ seat, action }) => {
      if (action.t !== 'SwapThree') throw new Error('sichuan: SwapThree phase holds a non-SwapThree submission');
      return { from: seat, to: swapTarget(seat, state.ext.swapDirection, n), tiles: [...action.tiles] };
    });
  const hands = state.hands.map((h, seat) => {
    const out = swaps.find((x) => x.from === seat)!.tiles;
    const received = swaps.filter((x) => x.to === seat).flatMap((x) => x.tiles);
    return [...h.filter((id) => !out.includes(id)), ...received];
  });
  const order = state.hands.map((_, k) => (state.dealer + k) % n);
  return {
    state: { ...state, hands, ext: { ...state.ext, swaps }, phase: { t: 'Collect', kind: 'DeclareVoid', pending: order, declared: [] } },
    events: [{ t: 'SwapThreeCompleted', transfers: swaps }],
  };
}

/**
 * [RC-C2][SC-02 ①] 定缺到齐：写 voidSuit、按座位序四条 VoidSuitDeclared；转庄家首个 Act（RC-F2）。
 * [DEC-257 ▢-4] 庄家首个回合的 drawn：第 14 张（tiles[dealtCount]）仍在手中即它，被换出则取手牌末张（收到的三张中的最后一张）——只影响摸切标记，天和不读它。
 */
function completeVoid(state: SichuanState, declared: CollectPhase['declared']): SichuanStep {
  const voidSuit = state.hands.map((_, seat) => {
    const a = declared.find((d) => d.seat === seat)?.action;
    if (a === undefined || a.t !== 'DeclareVoid') throw new Error(`sichuan: seat ${seat} 无定缺提交`);
    return a.suit;
  });
  const events: GameEvent[] = voidSuit.map((suit, seat) => ({ t: 'VoidSuitDeclared', seat, suit }));
  const hand = state.hands[state.dealer];
  const fourteenth = state.wall.tiles[state.wall.layout.dealtCount];
  const drawn = hand.includes(fourteenth) ? fourteenth : hand[hand.length - 1];
  return { state: { ...state, voidSuit, phase: { t: 'Act', seat: state.dealer, drawn } }, events };
}

/** Collect 内一次提交（已校验 ∈ L）：记入 declared、移出 pending；pending 清空即到齐处理 */
export function transitionCollect(state: SichuanState, seat: Seat, action: Action, phase: CollectPhase): SichuanStep {
  const declared = [...phase.declared, { seat, action }];
  const pending = phase.pending.filter((s) => s !== seat);
  if (pending.length > 0) return { state: { ...state, phase: { ...phase, pending, declared } }, events: [] };
  return phase.kind === 'SwapThree' ? completeSwap(state, declared) : completeVoid(state, declared);
}
