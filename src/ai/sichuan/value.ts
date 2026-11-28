// src/ai/sichuan/value.ts —— 川式 B 层：value 轴（TASK-073 §1.5；DEC-262 ▢-5 / ▢-6 / ▢-11）
//
// 纯函数，只读川式视图（INV-A2）。量纲 ＝ 每个付款者的底分倍数 m ＝ 2^(番 − 1) 的期望（RC-S1；不乘付款者人数：同一次决策的全部候选，
// 自摸 / 荣和的付款者集合相同）；value ＝ min(1, E[m] / VALUE_NORM_SC)。按不封顶估值（视图无 hanCap，F7）。
// 听牌（修正向听 0，必无定缺门的牌）→ 对每个剩余张数 > 0 的待牌用 evaluateSichuan 精确求荣和 / 自摸两种语境，按 remainingCounts 加权。
// 未听牌 → 番源估计 fanSources：只看去掉定缺门的暗手 N 与副露（清一色 / 对对和 / 七对及组合取最大、根、自摸期望）；
//          带幺九、将对、龙七对减根、金钩钓、杠上花 / 炮、天地和依赖和牌张或语境，不估（听牌后由精确求值覆盖）。
// 两个常数是 v0 手工值，未经自举（TD-A58 子项）。

import { waitingTiles } from '../../families/mahjong/hand.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { STANDARD_SET_COUNT, TILE_KIND_COUNT, TILES_PER_KIND, type TileId, suitOf, typeOf } from '../../families/mahjong/types.js';
import { remainingCounts } from '../../families/mahjong/view.js';
import { evaluateSichuan } from '../../ruleset/sichuan/score.js';
import { SICHUAN_HAND } from '../../ruleset/sichuan/types.js';
import { SICHUAN_YAKU_META, type SichuanYakuId } from '../../ruleset/sichuan/yaku.js';
import { ownVoid, sichuanFactsFromView, type SichuanView } from './context.js';

/** 听牌估值与番源估计里自摸的权重（▢-6，手工 v0，TD-A58 子项；港 / 台同值，本 Task 自对局报川式实测自摸率供回填） */
export const TSUMO_SHARE_SC = 0.5;

/** 归一化分母（底分倍数，▢-6，手工 v0，TD-A58 子项）：4 番 ＝ 8；平和荣 / 摸各半 ⇒ 1.5 / 8，清一色 ⇒ 6 / 8，清七对 ⇒ 夹到 1 */
export const VALUE_NORM_SC = 8;

/** 七对估计的门槛：Σ⌊N[t]/2⌋ ≥ 5（七对一向听以内，allowQuad 口径） */
const CHIITOI_EST_PAIRS = 5;

/** 番数取自番种元数据（yaku_sichuan_v0.1.json 逐字转写），不另写字面量 */
const han = (id: SichuanYakuId): number => SICHUAN_YAKU_META[id].han;

/** 每付款者的底分倍数（RC-S1：n 番 ＝ 底分 × 2^(n − 1)） */
const multiplier = (n: number): number => 2 ** (n - 1);

/** 听牌（hand 为 13 张等价暗手）的精确求值：E[m]（全部待牌已见满 ⇒ 0） */
export function tenpaiValue(view: SichuanView, hand: readonly TileId[]): number {
  const counts13 = handCounts(hand);
  const melds = toTypeMelds(view.ownMelds);
  const remaining = remainingCounts(view);
  let weighted = 0;
  let live = 0;
  for (const w of waitingTiles(counts13, melds, SICHUAN_HAND)) {
    if (remaining[w] <= 0) continue;
    const counts14 = counts13.slice();
    counts14[w] += 1;
    const ron = evaluateSichuan(counts14, sichuanFactsFromView(view, w, 'ron'));
    const tsumo = evaluateSichuan(counts14, sichuanFactsFromView(view, w, 'tsumo'));
    if (!ron.winnable || !tsumo.winnable) continue;
    weighted += remaining[w] * ((1 - TSUMO_SHARE_SC) * multiplier(ron.han) + TSUMO_SHARE_SC * multiplier(tsumo.han));
    live += remaining[w];
  }
  return live > 0 ? weighted / live : 0;
}

export interface FanSources {
  /** 基本番 B（清一色 / 对对和 / 七对及组合取最大，都不成立 ⇒ 平和；RC-Y1 取最大不相加） */
  readonly base: number;
  /** 根 R：N 与副露中四张同种的牌种数（杠或不杠均算，RC-Y3） */
  readonly roots: number;
}

/** 未听牌的番源（§1.5 表）：hand 为暗手（任意张数），副露取 view.ownMelds；定缺门的牌不参与 */
export function fanSources(view: SichuanView, hand: readonly TileId[]): FanSources {
  const v = ownVoid(view);
  const n = handCounts(hand.filter((id) => suitOf(typeOf(id)) !== suitOf(v)));
  const melds = view.ownMelds;
  const all = n.slice();
  for (const m of melds) for (const id of m.tiles) all[typeOf(id)]++;
  const suits = new Set<number>();
  let pairUnits = 0;
  let pairTypes = 0;
  let roots = 0;
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (all[t] > 0) suits.add(suitOf(t));
    if (all[t] >= TILES_PER_KIND) roots++;
    pairUnits += Math.floor(n[t] / 2);
    if (n[t] >= 2) pairTypes++;
  }
  const flush = suits.size === 1;
  const toitoi = melds.length + pairTypes >= STANDARD_SET_COUNT; // 川式副露只有碰 / 杠
  const chiitoi = melds.length === 0 && pairUnits >= CHIITOI_EST_PAIRS;
  const candidates = [han('plainHand')];
  if (flush) candidates.push(han('fullFlush'));
  if (toitoi) candidates.push(han('allTriplets'));
  if (chiitoi) candidates.push(han('sevenPairs'));
  if (flush && toitoi) candidates.push(han('fullFlushTriplets'));
  if (flush && chiitoi) candidates.push(han('fullFlushSevenPairs'));
  return { base: Math.max(...candidates), roots };
}

/** 一手（13 张等价）牌的 E[m]（未归一化）：修正向听 0 ⇒ 听牌精确求值，否则番源估计（自摸期望，无上限） */
export function expectedMultiplierOfHand(view: SichuanView, hand: readonly TileId[], shantenAfter: number): number {
  if (shantenAfter === 0) return tenpaiValue(view, hand);
  const s = fanSources(view, hand);
  const n = s.base + s.roots * han('root');
  return (1 - TSUMO_SHARE_SC) * multiplier(n) + TSUMO_SHARE_SC * multiplier(n + han('selfDraw'));
}

/** value ∈ [0,1] ＝ min(1, E[m] / VALUE_NORM_SC) */
export function sichuanValueOfHand(view: SichuanView, hand: readonly TileId[], shantenAfter: number): number {
  return Math.min(1, expectedMultiplierOfHand(view, hand, shantenAfter) / VALUE_NORM_SC);
}
