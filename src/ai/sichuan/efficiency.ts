// src/ai/sichuan/efficiency.ts —— 川式 A 层：定缺修正向听与打牌候选（TASK-073 §1.3，DEC-262 ▢-2）
//
// 纯函数，只读川式视图（INV-A2）。定缺门 v 的牌永远不能进和牌（RC-C3），朴素向听因而偏小（F2）。对暗手计数 c（副露另计）：
//   F(c) ＝ max( shanten(N(c), melds, SICHUAN_HAND),  k(c) − [暗手张数 ≡ 2 (mod 3)] )，N ＝ c 去掉 v 门，k ＝ c 中 v 门张数。
// （每张定缺门的牌占一个"空位"、须花一巡打掉；起草探针随机 5000 手 × 递推核对 0 不符，13 / 14 张两种口径，TASK-073 §1.14 表 D。）
// 打牌候选 ＝ 合法打法（手中有 v 门的牌时只取 v 门牌种，F3）；进张按牌集 27 种数牌（字牌剩余置 0，F4）。

import { shanten } from '../../families/mahjong/hand.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { Suit, TILE_KIND_COUNT, TILES_PER_KIND, type Meld, type TileCounts, type TileType, suitOf, totalCount } from '../../families/mahjong/types.js';
import { remainingCounts } from '../../families/mahjong/view.js';
import { SICHUAN_HAND } from '../../ruleset/sichuan/types.js';
import type { DiscardEfficiency } from '../efficiency.js';
import { ownVoid, type SichuanView } from './context.js';

const MELD_SIZE = 3;

/** 定缺修正向听 F（counts 为暗手计数，可为任意张数；14 张口径 ＝ 张数 ≡ 2 (mod 3)） */
export function voidShanten(counts: TileCounts, melds: Meld[], voidSuit: TileType): number {
  const n = counts.slice();
  let k = 0;
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (suitOf(t) !== suitOf(voidSuit)) continue;
    k += n[t];
    n[t] = 0;
  }
  const drawn = totalCount(counts) % MELD_SIZE === MELD_SIZE - 1 ? 1 : 0;
  return Math.max(shanten(n, melds, SICHUAN_HAND), k - drawn);
}

/** 剩余张数（remainingCounts）只计数牌：川式 108 张无字牌（F4） */
export function numberRemaining(view: SichuanView): Int8Array {
  const rem = remainingCounts(view);
  for (let t = 0; t < TILE_KIND_COUNT; t++) if (suitOf(t) >= Suit.Wind) rem[t] = 0;
  return rem;
}

/** progress 的进张归一化分母基数（只计数牌） */
export function sichuanRemainingTotal(view: SichuanView): number {
  return numberRemaining(view).reduce((a, b) => a + b, 0);
}

/** 摸牌 / 鸣牌后（暗手张数 ≡ 2 (mod 3)），对每个合法打法的牌种给出修正向听与进张；否则返回空 */
export function sichuanDiscards(view: SichuanView): DiscardEfficiency[] {
  const counts = handCounts(view.ownHand);
  if (totalCount(counts) % MELD_SIZE !== MELD_SIZE - 1) return [];
  const v = ownVoid(view);
  const melds = toTypeMelds(view.ownMelds);
  const rem = numberRemaining(view);
  const types: TileType[] = [];
  for (let t = 0; t < TILE_KIND_COUNT; t++) if (counts[t] > 0) types.push(t);
  const voids = types.filter((t) => suitOf(t) === suitOf(v));
  const out: DiscardEfficiency[] = [];
  for (const d of voids.length > 0 ? voids : types) {
    counts[d]--;
    const after = voidShanten(counts, melds, v);
    let ukeire = 0;
    for (let t = 0; t < TILE_KIND_COUNT; t++) {
      if (rem[t] <= 0 || counts[t] >= TILES_PER_KIND || t === d) continue;
      counts[t]++;
      if (voidShanten(counts, melds, v) < after) ukeire += rem[t];
      counts[t]--;
    }
    counts[d]++;
    out.push({ tile: d, shantenAfter: after, ukeire });
  }
  return out;
}

/** 不鸣时（13 张等价）：修正向听 + 令其下降的牌种的剩余张数和 */
export function sichuanNow(view: SichuanView): { shanten: number; ukeire: number } {
  const counts = handCounts(view.ownHand);
  const v = ownVoid(view);
  const melds = toTypeMelds(view.ownMelds);
  const current = voidShanten(counts, melds, v);
  const rem = numberRemaining(view);
  let ukeire = 0;
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (rem[t] <= 0 || counts[t] >= TILES_PER_KIND) continue;
    counts[t]++;
    if (voidShanten(counts, melds, v) < current) ukeire += rem[t];
    counts[t]--;
  }
  return { shanten: current, ukeire };
}
