// src/ruleset/sichuan/score.ts —— 川式求值入口：定缺门、多分解取最高番（TASK-070 §1.3）；流局三态与查大叫番数（§1.4）
//
// 依据：RULESET_sc_v0.1.md RC-W1（和牌形与定缺门）· RC-W2（无起和门槛）· RC-W3（多解取最高）· RC-C3（花猪）· RC-D3（听牌判定）· RC-D4（查大叫按点和语境）
// · DEC-255 ▢-2 ③（第五张不算待牌）/ ▢-7（并列取法）。
// 无 canWin（RC-W2 无门槛，071 的 L 不调用本文件，F8）、无 points（分数取决于付款者集合，settle.ts）。

import { TileType, TileCounts, Meld, TILE_KIND_COUNT, TILES_PER_KIND, cloneCounts, suitOf } from '../../families/mahjong/types.js';
import { decompose } from '../../families/mahjong/decompose.js';
import { waitingTiles } from '../../families/mahjong/hand.js';
import { SichuanYaku, yakuSichuan } from './yaku.js';
import { SICHUAN_HAND } from './types.js';
import { SICHUAN_WIN_FLAGS, SichuanWinFacts, SichuanWinFlag } from './winContext.js';

/** 一手的计番结果 */
export interface SichuanEvaluation {
  /** 成和牌形且不含定缺门的牌（RC-W1） */
  readonly winnable: boolean;
  /** 所选分解的番种明细（根记一项） */
  readonly yaku: readonly SichuanYaku[];
  /** 总番（基本番 + 加番 + 根；**未封顶**，封顶只在换算分数时用，settle.ts） */
  readonly han: number;
}

const NOT_WINNABLE: SichuanEvaluation = { winnable: false, yaku: [], han: 0 };

interface Scored {
  readonly yaku: readonly SichuanYaku[];
  readonly han: number;
  readonly key: string;
}

/** 并列时的确定性次序键（DEC-255 ▢-7：番种 id 排序后字典序最小），只为确定性，总番相同则收付相同 */
function scored(yaku: readonly SichuanYaku[]): Scored {
  return {
    yaku,
    han: yaku.reduce((n, y) => n + y.han, 0),
    key: yaku
      .map((y) => y.id)
      .sort()
      .join(','),
  };
}

const better = (a: Scored, b: Scored): boolean => (a.han !== b.han ? a.han > b.han : a.key < b.key);

/** 暗手或副露里有定缺门的牌 */
function hasVoidSuit(counts: TileCounts, melds: readonly Meld[], voidSuit: TileType): boolean {
  const v = suitOf(voidSuit);
  for (let t = 0; t < TILE_KIND_COUNT; t++) if (counts[t] > 0 && suitOf(t) === v) return true;
  return melds.some((x) => x.tiles.some((t) => suitOf(t) === v));
}

/**
 * 川式一手的完整求值：定缺门过滤（X41）后对 decompose 的每个分解组合一次，取总番最高者（RC-W3）。
 * @param counts 暗手牌计数（**含**和牌张，不含副露）
 */
export function evaluateSichuan(counts: TileCounts, facts: SichuanWinFacts): SichuanEvaluation {
  if (hasVoidSuit(counts, facts.melds, facts.voidSuit)) return NOT_WINNABLE;
  const ds = decompose(counts, [...facts.melds], facts.winTile, SICHUAN_HAND);
  if (ds.length === 0) return NOT_WINNABLE;
  const best = ds.map((d) => scored(yakuSichuan(d, facts))).reduce((a, b) => (better(b, a) ? b : a));
  return { winnable: true, yaku: best.yaku, han: best.han };
}

// ───────────────────────────────────────────────────────────────────────
// 流局判定（RC-D2 / RC-D3 / RC-D4）
// ───────────────────────────────────────────────────────────────────────

/** 流局时一家的状态（已和者 'won' 由调用方给，不经本文件） */
export type SichuanExhaustState = 'pig' | 'tenpai' | 'noten';

export interface SichuanExhaustSeat {
  readonly state: SichuanExhaustState;
  /** 听牌者的查大叫番数（未封顶）；花猪 / 未听为 null */
  readonly han: number | null;
}

/** [RC-D4] 点和语境：五个语境全假 */
const RON_FLAGS = Object.fromEntries(SICHUAN_WIN_FLAGS.map((f) => [f, false])) as Record<SichuanWinFlag, boolean>;

/** [DEC-255 ▢-2 ③][F4] 暗手 + 自家副露已有 TILES_PER_KIND 张的牌种不算待牌（族层只看暗手） */
function ownCount(counts13: TileCounts, melds: readonly Meld[], t: TileType): number {
  return counts13[t] + melds.reduce((n, x) => n + x.tiles.filter((u) => u === t).length, 0);
}

/**
 * [RC-D3][DEC-255 ▢-2 ③] 川式待牌集合：族层 waitingTiles 去掉第五张（暗手 + 自家副露已有 TILES_PER_KIND 张的牌种）。
 * 流局查叫与血流锁牌家的 L（TASK-083 §1.2）共用。
 * @param counts13 暗手牌计数（不含和牌张）
 */
export function sichuanWaits(counts13: TileCounts, melds: readonly Meld[]): TileType[] {
  return waitingTiles(counts13, [...melds], SICHUAN_HAND).filter((t) => ownCount(counts13, melds, t) < TILES_PER_KIND);
}

/**
 * 流局时一家（未和）的状态与查大叫番数：①暗手含定缺门的牌 ⇒ 花猪（RC-C3，X40）；②听牌集合（去掉第五张）为空 ⇒ 未听；
 * ③否则听牌，番数 ＝ 各待牌按点和语境求值的最大总番（RC-D4，X35）。
 * 手中无定缺门的牌时待牌也不会是定缺门（补一张别门的牌凑不成含该门的组），第 1 步之后不再查待牌的门。
 * @param counts13 暗手牌计数（不含和牌张）
 */
export function sichuanExhaustSeat(counts13: TileCounts, melds: readonly Meld[], voidSuit: TileType): SichuanExhaustSeat {
  if (hasVoidSuit(counts13, [], voidSuit)) return { state: 'pig', han: null };
  const waits = sichuanWaits(counts13, melds);
  if (waits.length === 0) return { state: 'noten', han: null };
  let han = 0;
  for (const t of waits) {
    const c = cloneCounts(counts13);
    c[t]++;
    han = Math.max(han, evaluateSichuan(c, { voidSuit, win: 'ron', winTile: t, melds, flags: RON_FLAGS }).han);
  }
  return { state: 'tenpai', han };
}
