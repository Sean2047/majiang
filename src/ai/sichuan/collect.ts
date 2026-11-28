// src/ai/sichuan/collect.ts —— 局前两步：换三张 / 定缺的 AI 选择（TASK-073 §1.4，DEC-262 ▢-3）
//
// 两步都确定性（不读随机数；decide 的 ε 流照常每次消耗 1 个、不作用于这两步，INV-B7 不变）；只读视图（ownHand，ownMelds 恒空）。
// F_v(h) ＝ 手 h 在定缺 v 下的修正向听（efficiency.ts voidShanten）、k_v(h) ＝ h 中 v 门张数。
// 定缺：取 (F_v(hand), k_v(hand), v) 字典序最小的 v（门序 万 → 筒 → 条）。
// 换三张：对每个候选 c、h′ ＝ hand − c，取 (min_v F_v(h′), 该 v 的 k_v(h′), −spread(c), L 序) 最小者；
//   spread ＝ 三张两两点数差之和（同门；越分散越少给下家现成的对子 / 搭子）。收到的三张未知，不估；不读 ext.swapDirection（到齐前为 null）。

import type { Action } from '../../families/mahjong/actions.js';
import { handCounts } from '../../families/mahjong/counts.js';
import { TILE_KIND_COUNT, type TileCounts, type TileType, rankOf, suitOf, typeOf } from '../../families/mahjong/types.js';
import { VOID_SUIT_CHOICES } from '../../ruleset/sichuan/collect.js';
import { voidShanten } from './efficiency.js';
import type { SichuanView } from './context.js';

/** 定缺规则的键：(F, k, 门) */
interface VoidKey {
  readonly f: number;
  readonly k: number;
  readonly suit: TileType;
}

function suitCount(counts: TileCounts, suit: TileType): number {
  let k = 0;
  for (let t = 0; t < TILE_KIND_COUNT; t++) if (suitOf(t) === suitOf(suit)) k += counts[t];
  return k;
}

const lessVoid = (a: VoidKey, b: VoidKey): boolean => (a.f !== b.f ? a.f < b.f : a.k !== b.k ? a.k < b.k : a.suit < b.suit);

/** 暗手计数 counts 下的最优定缺（无副露：局前两步时恒空） */
export function bestVoid(counts: TileCounts): VoidKey {
  let best: VoidKey | null = null;
  for (const suit of VOID_SUIT_CHOICES) {
    const key = { f: voidShanten(counts, [], suit), k: suitCount(counts, suit), suit };
    if (best === null || lessVoid(key, best)) best = key;
  }
  return best!;
}

/** 三张两两点数差之和 */
export function spreadOf(tiles: readonly number[]): number {
  const r = tiles.map((id) => rankOf(typeOf(id)));
  let s = 0;
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) s += Math.abs(r[i] - r[j]);
  return s;
}

/** Collect 相位的选择：返回 L 中的下标；L 不是局前两步 ⇒ -1 */
export function pickCollect(view: SichuanView, legal: readonly Action[]): number {
  const counts = handCounts(view.ownHand);
  if (legal.length > 0 && legal.every((a) => a.t === 'DeclareVoid')) {
    const suit = bestVoid(counts).suit;
    return legal.findIndex((a) => a.t === 'DeclareVoid' && a.suit === suit);
  }
  if (legal.length === 0 || !legal.every((a) => a.t === 'SwapThree')) return -1;
  let best = -1;
  let bestKey: [number, number, number] | null = null;
  legal.forEach((a, i) => {
    if (a.t !== 'SwapThree') return;
    for (const id of a.tiles) counts[typeOf(id)]--;
    const v = bestVoid(counts);
    for (const id of a.tiles) counts[typeOf(id)]++;
    const key: [number, number, number] = [v.f, v.k, -spreadOf(a.tiles)];
    if (bestKey === null || key[0] < bestKey[0] || (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])))) {
      best = i;
      bestKey = key;
    }
  });
  return best;
}
