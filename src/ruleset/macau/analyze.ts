// src/ruleset/macau/analyze.ts —— 港式辅助显示的数据源（TASK-057b ▢-4；INV-B3 / INV-D2，结构同立直 analyze.ts）
//
// 签名只收 MahjongPlayerView：显示内容不可能超出视图（INV-B3，类型层）；剩余张数只用 remainingCounts（INV-D2）。
// 与立直的唯一差别：七对口径 'allowQuad'（同种 4 张当两对，RH-W1 / DEC-185 ③），向听、听牌张、逐弃牌选项都按它算。
// 花牌不在暗手牌里（亮花后另放，INV-D11），故不必过滤。不写配牌张数字面量（INV-D1）：按 n mod 3 分情形。

import { TILE_KIND_COUNT, TILES_PER_KIND, typeOf } from '../../families/mahjong/types.js';
import type { Meld, TileCounts, TileId, TileType } from '../../families/mahjong/types.js';
import { shanten, evaluateDiscards } from '../../families/mahjong/hand.js';
import type { DecomposeOptions } from '../../families/mahjong/decompose.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { remainingCounts } from '../../families/mahjong/view.js';
import type { MahjongHandAnalysis, MahjongPlayerView } from '../../families/mahjong/view.js';
import type { MacauViewExt } from './types.js';

type DiscardOptionView = MahjongHandAnalysis['discardOptions'][number];

/** [RH-W1][DEC-185 ③] 港式七对口径 */
const MACAU_HAND: DecomposeOptions = { sevenPairs: 'allowQuad' };

/** 等待形（≡ 1）：摸到后向听数下降、且还摸得到（rem > 0）的牌种，升序 */
function acceptanceOf(counts: TileCounts, melds: Meld[], current: number, rem: Int8Array): TileType[] {
  const out: TileType[] = [];
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (rem[t] <= 0) continue;
    counts[t]++;
    if (shanten(counts, melds, MACAU_HAND) < current) out.push(t);
    counts[t]--;
  }
  return out;
}

/** 摸牌后（≡ 2）：evaluateDiscards 每项 → 手中该牌种最小的 TileId + 进张枚数/种类数 */
function discardOptionsOf(hand: readonly TileId[], counts: TileCounts, melds: Meld[], rem: Int8Array): DiscardOptionView[] {
  const elsewhere = new Int8Array(counts.length);
  for (let t = 0; t < TILE_KIND_COUNT; t++) elsewhere[t] = TILES_PER_KIND - rem[t] - counts[t];
  const sorted = [...hand].sort((a, b) => a - b);
  return evaluateDiscards(counts, melds, elsewhere, MACAU_HAND).map((o) => ({
    tile: sorted.find((id) => typeOf(id) === o.discard)!,
    shantenAfter: o.shantenAfter,
    waitsAfter: o.waitsAfter,
    acceptanceCount: o.acceptanceTypes.reduce((sum, t) => sum + rem[t], 0),
    acceptanceKinds: o.acceptanceTypes.length,
  }));
}

/** 观察者手牌的向听 / 进张种类 / 剩余张数 / 逐弃牌选项；n mod 3 === 0（不应出现）返回 null */
export function analyze(view: MahjongPlayerView<MacauViewExt>): MahjongHandAnalysis | null {
  const melds = toTypeMelds(view.melds[view.seat]);
  const counts = handCounts(view.ownHand);
  const phase = (view.ownHand.length + 3 * melds.length) % 3;
  if (phase === 0) return null;
  const rem = remainingCounts(view);
  const s = shanten(counts, melds, MACAU_HAND);
  if (phase === 1) return { shanten: s, waits: acceptanceOf(counts, melds, s, rem), remaining: rem, discardOptions: [], estimatedValue: null };
  return { shanten: s, waits: [], remaining: rem, discardOptions: discardOptionsOf(view.ownHand, counts, melds, rem), estimatedValue: null };
}
