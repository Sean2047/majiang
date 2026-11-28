// src/ai/preference.ts —— 牌型偏好（TASK-029 §1.5；AI_DESIGN AI-5.4；ADR-029 C5）
//
// 偏好是"牌效相近时的倾向性权重"，不是计划：decide 只在 shantenAfter 与不加偏好时的选择相同的候选之间重排
// （preferenceTolerance = 0，INV-B8，自校验在 decide.ts）。affinity v0 是手牌计数特征，归一到 [0,1]（手工定义，KNOWLEDGE TD）。
// 方向按场固定（preferenceRng，与 samplingRng 分开实例），强度按局抖动（resolve.ts）。

import type { Meld } from '../families/mahjong/state.js';
import { isHonor, isTerminalOrHonor, rankOf, suitOf, Suit, TILE_KIND_COUNT, typeOf, type TileId } from '../families/mahjong/types.js';
import { createRng, preferenceSeed } from './rng.js';
import { PARAM_RANGES } from './personality.js';
import { HAND_PREFERENCES, type HandPreference } from './params.js';

export { HAND_PREFERENCES };
export type { HandPreference };

export interface PreferenceAssignment {
  readonly kind: HandPreference;
  /** score 单位；0 ＝ 不起作用 */
  readonly strength: number;
}

/** 偏好强度基值 v0（score 单位，手工值，KNOWLEDGE TD）：progress 轴的典型差距量级之下，只在牌效相近时起作用 */
export const PREFERENCE_STRENGTH = 0.05;

/** 和了形的块数（4 面子 + 1 雀头）与七对子的对子数——affinity 归一化的分母 */
const BLOCKS_PER_HAND = 5;
const CHIITOI_PAIRS = 7;
/** 三色：一个起点 r 覆盖 3 门 × 3 个连续点数 */
const SANSHOKU_SPAN = 3;
const NUMBER_SUITS = [Suit.Man, Suit.Pin, Suit.Sou] as const;
const RANKS_PER_SUIT = 9;
/** speed（断幺速攻）的中张点数范围 */
const SIMPLE_LO = 2;
const SIMPLE_HI = 8;

/** 打出一张后的手牌构成：暗手计数 + 副露（affinity 的输入） */
export interface HandShape {
  readonly concealed: Int8Array;
  readonly melds: readonly Meld[];
}

export function shapeAfterDiscard(ownHand: readonly TileId[], melds: readonly Meld[], discard: TileId): HandShape {
  const concealed = new Int8Array(TILE_KIND_COUNT);
  let removed = false;
  for (const id of ownHand) {
    if (!removed && id === discard) {
      removed = true;
      continue;
    }
    const t = typeOf(id);
    if (t < TILE_KIND_COUNT) concealed[t]++;
  }
  return { concealed, melds };
}

/** 暗手 + 副露的全部牌种计数 */
function allCounts(h: HandShape): Int8Array {
  const all = Int8Array.from(h.concealed);
  for (const m of h.melds) for (const id of m.tiles) if (typeOf(id) < TILE_KIND_COUNT) all[typeOf(id)]++;
  return all;
}

function total(c: Int8Array): number {
  return c.reduce((a, b) => a + b, 0);
}

function share(c: Int8Array, pred: (t: number) => boolean): number {
  const n = total(c);
  if (n === 0) return 0;
  let k = 0;
  for (let t = 0; t < TILE_KIND_COUNT; t++) if (pred(t)) k += c[t];
  return k / n;
}

/**
 * affinity v0（§1.5，全部 ∈ [0,1]；副露手的口径＝暗手 + 副露全部牌一起计）：
 * flush＝最多一门数牌 + 字牌占比；speed＝2–8 数牌占比；toitoi＝（暗手对子/刻子种数 + 碰/杠副露数）/5；
 * chiitoi＝暗手对子种数/7（有副露 ⇒ 0）；chanta＝幺九/字牌占比；sanshoku＝max_r 三门 r..r+2 九种牌出现种数/9；riichi/neutral＝0。
 */
export function affinity(kind: HandPreference, h: HandShape): number {
  switch (kind) {
    case 'flush': {
      const c = allCounts(h);
      return Math.max(...NUMBER_SUITS.map((s) => share(c, (t) => isHonor(t) || suitOf(t) === s)));
    }
    case 'speed':
      return share(allCounts(h), (t) => !isHonor(t) && rankOf(t) >= SIMPLE_LO && rankOf(t) <= SIMPLE_HI);
    case 'chanta':
      return share(allCounts(h), isTerminalOrHonor);
    case 'toitoi': {
      let sets = h.melds.filter((m) => m.kind !== 'chi').length;
      for (let t = 0; t < TILE_KIND_COUNT; t++) if (h.concealed[t] >= 2) sets++;
      return Math.min(1, sets / BLOCKS_PER_HAND);
    }
    case 'chiitoi': {
      if (h.melds.length > 0) return 0;
      let pairs = 0;
      for (let t = 0; t < TILE_KIND_COUNT; t++) if (h.concealed[t] >= 2) pairs++;
      return Math.min(1, pairs / CHIITOI_PAIRS);
    }
    case 'sanshoku': {
      const c = allCounts(h);
      let best = 0;
      for (let r = 0; r + SANSHOKU_SPAN <= RANKS_PER_SUIT; r++) {
        let seen = 0;
        for (const s of NUMBER_SUITS) for (let i = 0; i < SANSHOKU_SPAN; i++) if (c[s * RANKS_PER_SUIT + r + i] > 0) seen++;
        best = Math.max(best, seen);
      }
      return best / (NUMBER_SUITS.length * SANSHOKU_SPAN);
    }
    case 'riichi':
    case 'neutral':
      return 0;
  }
}

/** affinity 恒 0 的偏好：decide 不必为它们算重排 */
export function reordersDiscards(kind: HandPreference): boolean {
  return kind !== 'neutral' && kind !== 'riichi';
}

/** 阈值平移量 v0（手工值，KNOWLEDGE TD）：riichi 偏门清立直、speed/toitoi 偏鸣牌；不涉及向听 */
export const THRESHOLD_SHIFT: Readonly<Record<HandPreference, { readonly call: number; readonly commit: number }>> = {
  neutral: { call: 0, commit: 0 },
  flush: { call: 0, commit: 0 },
  speed: { call: -0.15, commit: 0 },
  riichi: { call: 0.15, commit: -0.1 },
  sanshoku: { call: 0, commit: 0 },
  toitoi: { call: -0.15, commit: 0 },
  chiitoi: { call: 0, commit: 0 },
  chanta: { call: 0, commit: 0 },
};

export function clampTo(x: number, range: readonly [number, number]): number {
  return Math.min(range[1], Math.max(range[0], x));
}

/** 偏好对阈值的平移，夹到 ADR-029 区间 */
export function shiftThresholds(kind: HandPreference, callThreshold: number, commitThreshold: number): { callThreshold: number; commitThreshold: number } {
  const d = THRESHOLD_SHIFT[kind];
  return {
    callThreshold: clampTo(callThreshold + d.call, PARAM_RANGES.callThreshold),
    commitThreshold: clampTo(commitThreshold + d.commit, PARAM_RANGES.commitThreshold),
  };
}

/**
 * 场级偏好分配：preferenceRng 对座位 0..seatCount-1 依次不放回抽取（部分 Fisher-Yates），viewer 座位也消耗——
 * 任何 viewer 下 AI 座位的偏好两两不同，且不随 viewer 变（ADR-029 约束 1）。
 */
export function assignPreferences(matchSeed: number, seatCount: number): PreferenceAssignment[] {
  if (seatCount > HAND_PREFERENCES.length) throw new Error(`assignPreferences: ${seatCount} seats > ${HAND_PREFERENCES.length} preferences`);
  const rng = createRng(preferenceSeed(matchSeed));
  const pool: HandPreference[] = [...HAND_PREFERENCES];
  return Array.from({ length: seatCount }, (_, i) => {
    const j = i + Math.floor(rng.next() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
    return { kind: pool[i], strength: PREFERENCE_STRENGTH };
  });
}
