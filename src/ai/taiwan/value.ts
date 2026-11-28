// src/ai/taiwan/value.ts —— 台式 B 层：value 轴（TASK-066 §1.3；DEC-243 ▢-2/▢-3/▢-6）
//
// 纯函数，只读台式视图（INV-A2）。量纲 ＝ 期望牌型台 T（不含底 B、不含庄家台 D：同一次决策里两者对全部可和候选相同，F4）；
// value ＝ min(1, E[T] / VALUE_NORM_TW)。
// 听牌 → 对每个剩余张数 > 0 的待牌用 evaluateTaiwan 精确求荣和 / 自摸两种语境，按 remainingCounts（已扣本家副露与全部可见牌）加权；
//        台式无起和门槛（RT-W2），每个待牌都可和，故无港式的 winnable。
// 未听牌 → 台源估计 taiSources：确定台（花、已成风 / 三元刻）+ 潜在台（番子对、混 / 清一色、碰碰胡、和法期望），口径按台式
//          （暗杠不破门清 TW-09、花杠另加组内正花 TW-10、五面子碰碰胡）；不从 ai/macau 取规则口径。
// 两个常数是 v0 手工值，未经自举（TD-A58 子项）。

import { waitingTiles } from '../../families/mahjong/hand.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { FLOWER_KIND_COUNT, FLOWERS_PER_SET, TileId, TileType, flowerOrdinal, flowerSet, isHonor, suitOf, typeOf } from '../../families/mahjong/types.js';
import { remainingCounts } from '../../families/mahjong/view.js';
import { evaluateTaiwan } from '../../ruleset/taiwan/score.js';
import { TAIWAN_HAND, TAIWAN_SET_COUNT } from '../../ruleset/taiwan/types.js';
import { TAIWAN_YAKU_META, type TaiwanYakuId } from '../../ruleset/taiwan/yaku.js';
import { taiwanFactsFromView, type TaiwanView } from './context.js';

/** 听牌估值与和法期望里自摸的权重（▢-6，手工 v0，TD-A58 子项；同港式 TSUMO_SHARE，本 Task 自对局报台式实测值供回填） */
export const TSUMO_SHARE_TW = 0.5;

/** 归一化分母（台，▢-6，手工 v0，TD-A58 子项）：两台 ⇒ 0.25、混一色 4 ⇒ 0.5、清一色 8 ⇒ 1 */
export const VALUE_NORM_TW = 8;

/** 正花序号的起点：东 ＝ 27（与 yaku.ts 同） */
const EAST: TileType = 27;
/** 三元牌白、发、中（TileType 31–33） */
const DRAGONS: readonly TileType[] = [31, 32, 33];
/** 台数取自台种元数据（yaku_taiwan_v0.1.json 逐字转写），不另写字面量 */
const tai = (id: TaiwanYakuId): number => TAIWAN_YAKU_META[id].han;

export interface TenpaiValue {
  /** E[T]：Σ rem·((1−TS)·T_ron + TS·T_tsumo) / Σ rem（全部待牌已见满 ⇒ 0） */
  readonly expected: number;
  /** 可和张数 Σ rem（已扣本家副露与全部可见牌，DEC-237 ⑤） */
  readonly live: number;
}

/** 听牌（hand 为 16 张等价暗手）的精确求值 */
export function tenpaiValue(view: TaiwanView, hand: readonly TileId[]): TenpaiValue {
  const counts16 = handCounts(hand);
  const melds = toTypeMelds(view.ownMelds);
  const remaining = remainingCounts(view);
  let weighted = 0;
  let live = 0;
  for (const w of waitingTiles(counts16, melds, TAIWAN_HAND)) {
    if (remaining[w] <= 0) continue;
    const counts17 = counts16.slice();
    counts17[w] += 1;
    const ron = evaluateTaiwan(counts17, taiwanFactsFromView(view, w, 'ron')).han;
    const tsumo = evaluateTaiwan(counts17, taiwanFactsFromView(view, w, 'tsumo')).han;
    weighted += remaining[w] * ((1 - TSUMO_SHARE_TW) * ron + TSUMO_SHARE_TW * tsumo);
    live += remaining[w];
  }
  return live > 0 ? { expected: weighted / live, live } : { expected: 0, live: 0 };
}

/** [RT-Y1][TW-10] 花台（确定）：正花每张 1、花杠每组 2 且组内正花另计；八花齐 ⇒ 八仙过海取代二者 */
export function flowerTai(flowers: readonly TileType[], seatWind: TileType): number {
  if (flowers.length === FLOWER_KIND_COUNT) return tai('eightFlowers');
  const ordinal = seatWind - EAST + 1;
  const seat = flowers.filter((f) => flowerOrdinal(f) === ordinal).length;
  const perSet = new Map<number, number>();
  for (const f of flowers) perSet.set(flowerSet(f), (perSet.get(flowerSet(f)) ?? 0) + 1);
  const complete = [...perSet.values()].filter((n) => n === FLOWERS_PER_SET).length;
  return tai('seatFlower') * seat + tai('flowerSet') * complete;
}

export interface TaiSources {
  /** 确定台：花 + 已成风 / 三元刻 */
  readonly certain: number;
  /** 潜在台：番子对、混 / 清一色、碰碰胡、和法期望 */
  readonly potential: number;
}

/** 未听牌的台源（§1.3 表）：hand 为暗手（可为鸣后 / 打出前的任意张数），副露取 view.ownMelds */
export function taiSources(view: TaiwanView, hand: readonly TileId[]): TaiSources {
  const counts = handCounts(hand);
  const melds = view.ownMelds;
  const seatWind = view.seatWinds[view.seat];
  const meldTriplet = (t: TileType): boolean => melds.some((m) => m.kind !== 'chi' && typeOf(m.tiles[0]) === t);
  // 三元刻、圈风刻、门风刻（圈风 ＝ 门风时各计，TW-08）
  const honors: readonly (readonly [TileType, number])[] = [
    ...DRAGONS.map((t) => [t, tai('dragonTriplet')] as const),
    [view.roundWind, tai('roundWindTriplet')],
    [seatWind, tai('seatWindTriplet')],
  ];
  let certain = flowerTai(view.flowers[view.seat], seatWind);
  let potential = 0;
  for (const [t, n] of honors) {
    if (meldTriplet(t) || counts[t] >= 3) certain += n;
    else if (counts[t] === 2) potential += n;
  }
  const all = [...hand, ...melds.flatMap((m) => m.tiles)].map(typeOf);
  const suits = new Set(all.filter((t) => !isHonor(t)).map(suitOf));
  if (suits.size === 1) potential += all.some(isHonor) ? tai('halfFlush') : tai('fullFlush');
  if (melds.every((m) => m.kind !== 'chi')) {
    let groups = melds.length;
    for (let t = 0; t < counts.length; t++) if (counts[t] >= 2) groups += 1;
    if (groups >= TAIWAN_SET_COUNT) potential += tai('allTriplets');
  }
  // 和法期望：暗杠不破门清（TW-09）——荣和门清 1、自摸门清自摸 3；有非暗副露只剩自摸 1
  potential += melds.every((m) => m.concealed)
    ? (1 - TSUMO_SHARE_TW) * tai('concealedHand') + TSUMO_SHARE_TW * tai('concealedSelfDraw')
    : TSUMO_SHARE_TW * tai('selfDraw');
  return { certain, potential };
}

/** 一手（16 张等价）牌的期望牌型台（未归一化）：shantenAfter 0 ⇒ 听牌精确求值，否则台源估计（确定 + 潜在，无上限） */
export function expectedTaiOfHand(view: TaiwanView, hand: readonly TileId[], shantenAfter: number): number {
  if (shantenAfter === 0) return tenpaiValue(view, hand).expected;
  const s = taiSources(view, hand);
  return s.certain + s.potential;
}

/** value ∈ [0,1] ＝ min(1, E[T] / VALUE_NORM_TW) */
export function taiwanValueOfHand(view: TaiwanView, hand: readonly TileId[], shantenAfter: number): number {
  return Math.min(1, expectedTaiOfHand(view, hand, shantenAfter) / VALUE_NORM_TW);
}
