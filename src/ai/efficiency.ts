// src/ai/efficiency.ts —— A 层牌效（TASK-025 §1.3；AI_DESIGN AI-2.1 的深度 1 子集）
//
// 纯函数：只读 MahjongPlayerView（INV-A2），无随机、无计时。
// 不含 ukeireDepth2 / agariProb（TASK-025 ▢-2：深度 2 属 readDepth≥1 的叠加路径，不改 Baseline）。
// TASK-058：evaluateEfficiency 收可选分解口径 opts（规则工具包的 handOptions；缺省 ＝ 立直现行，逐位不变）。
// TASK-066 §1.4：progressOf 收可选夹取上限 cap（缺省 MAX_SHANTEN_BUCKET，逐位不变；台式 10，分母不变）。

import { evaluateDiscards } from '../families/mahjong/hand.js';
import type { DecomposeOptions } from '../families/mahjong/decompose.js';
import { TILE_KIND_COUNT, TILES_PER_KIND, TileType, newCounts, totalCount } from '../families/mahjong/types.js';
import { MahjongPlayerView, remainingCounts } from '../families/mahjong/view.js';
import { handCounts, toTypeMelds } from '../ruleset/riichi/winLegality.js';

export interface DiscardEfficiency {
  readonly tile: TileType;
  readonly shantenAfter: number;
  /** Σ_{t ∈ 进张牌种} 剩余枚数（由可见信息推导，INV-D2） */
  readonly ukeire: number;
}

/**
 * 向听上限桶：13 张手牌的最大向听数。一般形 2×(4−副露数)；七对 6；国士 13——三者取小，
 * 无副露时 min(8, 6, ·) = 6，有副露只会更小（hand.ts standardShanten/chiitoitsuShanten）。
 */
export const MAX_SHANTEN_BUCKET = 6;

const MELD_SIZE = 3;

/** 摸牌后手牌（暗手牌 + 3×副露 = 满手等价）上，对每个不同牌种的弃牌给出向听与加权进张；否则返回空。opts：分解口径（港式七对 allowQuad） */
export function evaluateEfficiency(view: MahjongPlayerView<unknown>, opts?: DecomposeOptions): DiscardEfficiency[] {
  const counts14 = handCounts(view.ownHand);
  const melds = toTypeMelds(view.ownMelds);
  // 摸牌后/鸣牌后暗手牌张数 ≡ 2 (mod 3)；与副露数无关（每副露 3 张等价）
  if (totalCount(counts14) % MELD_SIZE !== MELD_SIZE - 1) return [];
  const remaining = remainingCounts(view);
  const visibleElsewhere = newCounts();
  for (let t = 0; t < TILE_KIND_COUNT; t++) visibleElsewhere[t] = TILES_PER_KIND - remaining[t] - counts14[t];
  return evaluateDiscards(counts14, melds, visibleElsewhere, opts).map((o) => ({
    tile: o.discard,
    shantenAfter: o.shantenAfter,
    ukeire: o.acceptanceTypes.reduce((sum, t) => sum + remaining[t], 0),
  }));
}

/** 全部未见牌的枚数之和（progress 的进张归一化分母基数） */
export function remainingTotal(view: MahjongPlayerView<unknown>): number {
  const remaining = remainingCounts(view);
  let n = 0;
  for (let t = 0; t < TILE_KIND_COUNT; t++) n += remaining[t];
  return n;
}

/**
 * progress：向听少一级严格更大（与进张无关，因 u < 1；只在 shantenAfter ≤ cap 时成立）；同向听进张加权和越大越大。
 * 这是 INV-B8（偏好不得覆盖向听）在 TASK-029 的结构基础。
 * 值域：立直 / 港式（cap ＝ 6）[0,1]；台式（cap ＝ 10，TASK-066 §1.4）[−4/7, 1]——分母不变，每级向听间隔同为 1/7。
 */
export function progressOf(e: DiscardEfficiency, remainingSum: number, cap: number = MAX_SHANTEN_BUCKET): number {
  const s = Math.min(Math.max(e.shantenAfter, 0), cap);
  const u = e.ukeire / (remainingSum + 1);
  return (MAX_SHANTEN_BUCKET - s + u) / (MAX_SHANTEN_BUCKET + 1);
}
