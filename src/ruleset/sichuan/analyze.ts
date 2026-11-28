// src/ruleset/sichuan/analyze.ts —— 川式辅助显示的数据源（TASK-072 §1.3；INV-B3 / INV-D2，结构同台式 analyze.ts）
//
// 签名只收 MahjongPlayerView：显示内容不可能超出视图（INV-B3，类型层）；剩余张数只用 remainingCounts（INV-D2）。
// 与台式的差别：手牌口径 SICHUAN_HAND（四面子一将 + 七对，RC-W1）；定缺口径（DEC-259 ▢-4）——本家定缺门已定（视图 ext.voidSuits）时，
// waits 去掉定缺门的牌种，手中有定缺门的牌时 discardOptions 只列定缺门的牌（缺门先打，SC-03 ①，与 L 一致）；向听照全手算。定缺前（Collect 期间）不过滤。
// TASK-075（REVIEW-TASK-072 I5）：discardOptions 的 waitsAfter / acceptanceCount / acceptanceKinds 同口径去掉定缺门的牌种。
// 不写配牌张数字面量（INV-D1）：按 n mod 3 分情形。兄弟隔离不能 import 台式，另写一份。
// TASK-085 ▢-8：可选 setAside——视图里另有公开、但不在 remainingCounts 四处（手牌 / 副露 / 未鸣牌河 / 宝牌指示牌）的牌（血流自摸和牌张），
//   从剩余张数里再扣；缺省为空，川式血战逐位不变。

import { TILE_KIND_COUNT, TILES_PER_KIND, suitOf, typeOf } from '../../families/mahjong/types.js';
import type { Meld, TileCounts, TileId, TileType } from '../../families/mahjong/types.js';
import { shanten, evaluateDiscards } from '../../families/mahjong/hand.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { remainingCounts } from '../../families/mahjong/view.js';
import type { MahjongHandAnalysis, MahjongPlayerView } from '../../families/mahjong/view.js';
import { SICHUAN_HAND } from './types.js';
import type { SichuanViewExt } from './types.js';

type DiscardOptionView = MahjongHandAnalysis['discardOptions'][number];

/** 是不是定缺门的牌种（未定缺恒假） */
const isVoidType = (t: TileType, voidSuit: TileType | null): boolean => voidSuit !== null && suitOf(t) === suitOf(voidSuit);

/** 等待形（≡ 1）：摸到后向听数下降、且还摸得到（rem > 0）、不是定缺门的牌种，升序 */
function acceptanceOf(counts: TileCounts, melds: Meld[], current: number, rem: Int8Array, voidSuit: TileType | null): TileType[] {
  const out: TileType[] = [];
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (rem[t] <= 0 || isVoidType(t, voidSuit)) continue;
    counts[t]++;
    if (shanten(counts, melds, SICHUAN_HAND) < current) out.push(t);
    counts[t]--;
  }
  return out;
}

/** 摸牌后（≡ 2）：evaluateDiscards 每项 → 手中该牌种最小的 TileId + 进张枚数/种类数；手中有定缺门的牌 ⇒ 只留定缺门的选项 */
function discardOptionsOf(hand: readonly TileId[], counts: TileCounts, melds: Meld[], rem: Int8Array, voidSuit: TileType | null): DiscardOptionView[] {
  const elsewhere = new Int8Array(counts.length);
  for (let t = 0; t < TILE_KIND_COUNT; t++) elsewhere[t] = TILES_PER_KIND - rem[t] - counts[t];
  const sorted = [...hand].sort((a, b) => a - b);
  const voidFirst = hand.some((id) => isVoidType(typeOf(id), voidSuit));
  const usable = (t: TileType): boolean => !isVoidType(t, voidSuit); // REVIEW-TASK-072 I5（TASK-075 DoD 10 ①）：打后进张同 waits 口径，去掉定缺门
  return evaluateDiscards(counts, melds, elsewhere, SICHUAN_HAND)
    .filter((o) => !voidFirst || isVoidType(o.discard, voidSuit))
    .map((o) => {
      const accept = o.acceptanceTypes.filter(usable);
      return {
        tile: sorted.find((id) => typeOf(id) === o.discard)!,
        shantenAfter: o.shantenAfter,
        waitsAfter: o.waitsAfter.filter(usable),
        acceptanceCount: accept.reduce((sum, t) => sum + rem[t], 0),
        acceptanceKinds: accept.length,
      };
    });
}

/** 观察者手牌的向听 / 进张种类 / 剩余张数 / 逐弃牌选项；n mod 3 === 0（不应出现）返回 null。
 *  setAside：另从剩余张数里扣的公开牌（TASK-085 ▢-8，血流自摸和牌张）；缺省无 */
export function analyze(view: MahjongPlayerView<SichuanViewExt>, setAside: readonly TileId[] = []): MahjongHandAnalysis | null {
  const melds = toTypeMelds(view.melds[view.seat]);
  const counts = handCounts(view.ownHand);
  const phase = (view.ownHand.length + 3 * melds.length) % 3;
  if (phase === 0) return null;
  const rem = remainingCounts(view);
  for (const id of setAside) rem[typeOf(id)] = Math.max(0, rem[typeOf(id)] - 1);
  const voidSuit = view.ext.voidSuits[view.seat];
  const s = shanten(counts, melds, SICHUAN_HAND);
  if (phase === 1) return { shanten: s, waits: acceptanceOf(counts, melds, s, rem, voidSuit), remaining: rem, discardOptions: [], estimatedValue: null };
  return { shanten: s, waits: [], remaining: rem, discardOptions: discardOptionsOf(view.ownHand, counts, melds, rem, voidSuit), estimatedValue: null };
}
