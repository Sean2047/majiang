// src/ai/macau/value.ts —— 港式 B 层：value 轴（TASK-058 §1.3；DEC-215 ▢-5/▢-6）
//
// 纯函数，只读港式视图（INV-A2）。一手（13 张等价）牌的期望分值，归一化到 [0,1]。
// 听牌 → 对每个剩余张数 > 0 的待牌用 evaluateMacau 精确求荣和 / 自摸两种语境，不够番的记 0 分，按剩余枚数加权；
//        另给"可和份额" winnable（门槛修正 §1.4 用）。
// 未听牌 → 番源估计 hanSources：确定番（花、已成番子刻）+ 潜在番（番子对子、混 / 清一色、对对糊、门前清），够起糊门槛才计分。
// 三个常数是 v0 手工值，未经自举（TD-A58 子项）。

import { waitingTiles } from '../../families/mahjong/hand.js';
import type { DecomposeOptions } from '../../families/mahjong/decompose.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { STANDARD_SET_COUNT, TileId, TileType, flowerOrdinal, flowerSet, FLOWERS_PER_SET, isHonor, suitOf, typeOf } from '../../families/mahjong/types.js';
import { remainingCounts } from '../../families/mahjong/view.js';
import { evaluateMacau, macauPoints } from '../../ruleset/macau/score.js';
import { macauContextFromView, type MacauView } from './context.js';

/** [RH-W1][DEC-185 ③] 港式七对口径（同 ruleset/macau/analyze.ts） */
export const MACAU_HAND: DecomposeOptions = { sevenPairs: 'allowQuad' };

/** 听牌估值里自摸的权重（▢-6，手工 v0，TD-A58 子项；058b 自对局可回填实测自摸率） */
export const TSUMO_SHARE = 0.5;

/** 归一化分母：6 番的分值（手工 v0，TD-A58 子项）——三番 8 ⇒ 0.25，清一色 7 番 48 ⇒ 夹到 1 */
export const VALUE_NORM_MACAU = macauPoints(6);

/** 正花序号的起点：东 ＝ 27（与 yaku.ts 同） */
const EAST: TileType = 27;
/** 三元牌白、发、中（TileType 31–33） */
const DRAGONS: readonly TileType[] = [31, 32, 33];
/** 番数：混一色 3、清一色 7、对对糊 3、一台花 2（yaku_macau_v0.1.json） */
const HALF_FLUSH_HAN = 3;
const FULL_FLUSH_HAN = 7;
const ALL_TRIPLETS_HAN = 3;
const FLOWER_SET_HAN = 2;

export interface TenpaiValue {
  /** E[分]：Σ rem·((1−TSUMO_SHARE)·pts_ron + TSUMO_SHARE·pts_tsumo) / Σ rem */
  readonly expected: number;
  /** 可和份额：荣和或自摸任一够番的待牌剩余枚数 / 全部待牌剩余枚数（全部已见满 ⇒ 0） */
  readonly winnable: number;
}

/** 听牌（hand 为 13 张等价暗手）的精确求值 */
export function tenpaiValue(view: MacauView, hand: readonly TileId[]): TenpaiValue {
  const counts13 = handCounts(hand);
  const melds = toTypeMelds(view.ownMelds);
  const remaining = remainingCounts(view);
  let weighted = 0;
  let total = 0;
  let ok = 0;
  for (const w of waitingTiles(counts13, melds, MACAU_HAND)) {
    if (remaining[w] <= 0) continue;
    const counts14 = counts13.slice();
    counts14[w] += 1;
    const ron = evaluateMacau(counts14, macauContextFromView(view, w, 'ron'));
    const tsumo = evaluateMacau(counts14, macauContextFromView(view, w, 'tsumo'));
    const pts = (e: typeof ron): number => (e.canWin && e.points !== null ? e.points : 0);
    weighted += remaining[w] * ((1 - TSUMO_SHARE) * pts(ron) + TSUMO_SHARE * pts(tsumo));
    if (ron.canWin || tsumo.canWin) ok += remaining[w];
    total += remaining[w];
  }
  return total > 0 ? { expected: weighted / total, winnable: ok / total } : { expected: 0, winnable: 0 };
}

/** [RH-T3][RH-Y1] 花番（确定）：无花 1；正花每张 1；一台花每组 2、该组正花不再计 */
export function flowerHan(flowers: readonly TileType[], seatWind: TileType): number {
  if (flowers.length === 0) return 1;
  const perSet = new Map<number, number>();
  for (const f of flowers) perSet.set(flowerSet(f), (perSet.get(flowerSet(f)) ?? 0) + 1);
  const complete = new Set([...perSet].filter(([, n]) => n === FLOWERS_PER_SET).map(([set]) => set));
  const ordinal = seatWind - EAST + 1;
  const seat = flowers.filter((f) => flowerOrdinal(f) === ordinal && !complete.has(flowerSet(f))).length;
  return FLOWER_SET_HAN * complete.size + seat;
}

export interface HanSources {
  /** 确定番：花 + 已成番子刻 */
  readonly certain: number;
  /** 潜在番：番子对子、混 / 清一色、对对糊、门前清 */
  readonly potential: number;
}

/** 未听牌的番源（§1.3 表）：hand 为暗手（可为鸣后 / 打出前的任意张数），副露取 view.ownMelds */
export function hanSources(view: MacauView, hand: readonly TileId[]): HanSources {
  const counts = handCounts(hand);
  const melds = view.ownMelds;
  const meldTriplet = (t: TileType): boolean => melds.some((m) => m.kind !== 'chi' && typeOf(m.tiles[0]) === t);
  // 番子：三元牌、门风、圈风（门风 ＝ 圈风时各计 1，同 yaku.ts honorYaku）
  const yakuhai = [...DRAGONS, view.seatWinds[view.seat], view.roundWind];
  let certain = flowerHan(view.flowers[view.seat], view.seatWinds[view.seat]);
  let potential = 0;
  for (const t of yakuhai) {
    if (meldTriplet(t) || counts[t] >= 3) certain += 1;
    else if (counts[t] === 2) potential += 1;
  }
  const all = [...hand, ...melds.flatMap((m) => m.tiles)].map(typeOf);
  const suits = new Set(all.filter((t) => !isHonor(t)).map(suitOf));
  if (suits.size === 1) potential += all.some(isHonor) ? HALF_FLUSH_HAN : FULL_FLUSH_HAN;
  if (melds.every((m) => m.kind !== 'chi')) {
    let groups = melds.length;
    for (let t = 0; t < counts.length; t++) if (counts[t] >= 2) groups += 1;
    if (groups >= STANDARD_SET_COUNT) potential += ALL_TRIPLETS_HAN;
  }
  if (melds.length === 0) potential += 1; // 门前清：港式须无任何副露（含暗杠，RH-K2）
  return { certain, potential };
}

/** 估计番 ＝ 确定 + 潜在，夹到 hanCap */
export function estimatedHan(view: MacauView, hand: readonly TileId[]): number {
  const s = hanSources(view, hand);
  return Math.min(view.ext.rule.hanCap, s.certain + s.potential);
}

/** 一手（13 张等价）牌的期望分（未归一化）：shantenAfter 0 ⇒ 听牌精确求值，否则番源估计（不够起糊门槛 ⇒ 0） */
export function expectedPointsOfHand(view: MacauView, hand: readonly TileId[], shantenAfter: number): number {
  if (shantenAfter === 0) return tenpaiValue(view, hand).expected;
  const han = estimatedHan(view, hand);
  return han < view.ext.rule.minHan ? 0 : macauPoints(han);
}

/** value ∈ [0,1] ＝ min(1, E / VALUE_NORM_MACAU) */
export function macauValueOfHand(view: MacauView, hand: readonly TileId[], shantenAfter: number): number {
  return Math.min(1, expectedPointsOfHand(view, hand, shantenAfter) / VALUE_NORM_MACAU);
}
