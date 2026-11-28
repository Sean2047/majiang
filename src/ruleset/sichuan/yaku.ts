// src/ruleset/sichuan/yaku.ts —— 川式番种判定 Y：19 番种元数据 + 谓词 + 一个分解内的组合（TASK-070 §1.2）
//
// 依据：RULESET_sc_v0.1.md §10（RC-Y1 计番结构、RC-Y2 基本番、RC-Y3 加番、RC-Y4 天和 / 地和）· §13 SC-08~11 · yaku_sichuan_v0.1.json（权威番数 / 排除表 / 根扣减）
// [ADR-027][ADR-028] 元数据为代码常量，**逐字段转写** yaku_sichuan_v0.1.json（metadata.test.ts 逐项对账）；
// 判定全部为谓词，输入 (Decomposition, SichuanWinContext)（INV-D9 川式口径）。不查表、不读 JSON。
// 多分解取最高在 score.ts；分数换算与收付在 settle.ts。

import { TileType, Decomposition, TILES_PER_KIND, suitOf, rankOf, isTerminal } from '../../families/mahjong/types.js';
import type { SichuanYakuId } from '../../families/mahjong/types.js';
import type { SichuanWinContext } from './winContext.js';

/** 19 个番种 id：TASK-071 起定义在族级 types.ts 并入 YakuId（DEC-255 ▢-5），此处类型再导出 */
export type { SichuanYakuId };

/** 成立的番种一项。根（perUnit）记一项、han ＝ 根数（同港式 DEC-204 ▢-5） */
export interface SichuanYaku {
  readonly id: SichuanYakuId;
  readonly han: number;
}

/** base ＝ 基本番（每手只取番数最大的一项，RC-Y1）；extra ＝ 加番（逐项各加） */
export type SichuanYakuCategory = 'base' | 'extra';

/** contextDeps 的取值：语境标志或和法（JSON 原样） */
export type SichuanContextDep = 'afterKan' | 'dealerInitialHand' | 'nonDealerFirstDraw' | 'noCallBefore' | 'tsumo' | 'ron';

export interface SichuanYakuMeta {
  readonly zh: string;
  readonly category: SichuanYakuCategory;
  readonly han: number;
  /** 每满足一次计一次（根） */
  readonly perUnit: boolean;
  /** 只能门清（副露只能是暗杠） */
  readonly concealedOnly: boolean;
  readonly contextDeps: readonly SichuanContextDep[];
  readonly excludes: readonly SichuanYakuId[];
  /** 该基本番成立时根数的扣减：数字 ＝ 扣几根，'all' ＝ 全部不计（RC-Y2 / SC-11） */
  readonly rootDeduct: number | 'all';
}

const m = (
  zh: string,
  category: SichuanYakuCategory,
  han: number,
  more: Partial<Omit<SichuanYakuMeta, 'zh' | 'category' | 'han'>> = {}
): SichuanYakuMeta => ({
  zh,
  category,
  han,
  perUnit: more.perUnit ?? false,
  concealedOnly: more.concealedOnly ?? false,
  contextDeps: more.contextDeps ?? [],
  excludes: more.excludes ?? [],
  rootDeduct: more.rootDeduct ?? 0,
});

/** 逐字段转写自 yaku_sichuan_v0.1.json（19 条，次序同 JSON；并列取法依此次序，DEC-255 ▢-7） */
export const SICHUAN_YAKU_META: Readonly<Record<SichuanYakuId, SichuanYakuMeta>> = {
  plainHand: m('平和', 'base', 1),
  allTriplets: m('对对和', 'base', 2),
  fullFlush: m('清一色', 'base', 3),
  outsideHand: m('带幺九', 'base', 3),
  sevenPairs: m('七对', 'base', 3, { concealedOnly: true }),
  fullFlushTriplets: m('清对', 'base', 4),
  allTripletsTwoFiveEight: m('将对', 'base', 4),
  fullFlushSevenPairs: m('清七对', 'base', 5, { concealedOnly: true }),
  fullFlushOutside: m('清幺对', 'base', 5),
  eighteenArhats: m('十八罗汉', 'base', 5, { excludes: ['root', 'goldenHook'], rootDeduct: 'all' }),
  dragonSevenPairs: m('龙七对', 'base', 5, { concealedOnly: true, rootDeduct: 1 }),
  heavenlyHand: m('天和', 'base', 6, { concealedOnly: true, contextDeps: ['dealerInitialHand', 'tsumo'], excludes: ['selfDraw'] }),
  earthlyHand: m('地和', 'base', 6, {
    concealedOnly: true,
    contextDeps: ['nonDealerFirstDraw', 'noCallBefore', 'tsumo'],
    excludes: ['selfDraw'],
  }),
  fullFlushDragonSevenPairs: m('清龙七对', 'base', 6, { concealedOnly: true, rootDeduct: 1 }),
  winAfterKan: m('杠上花', 'extra', 1, { contextDeps: ['afterKan', 'tsumo'] }),
  discardAfterKan: m('杠上炮', 'extra', 1, { contextDeps: ['afterKan', 'ron'] }),
  goldenHook: m('金钩钓', 'extra', 1),
  selfDraw: m('自摸', 'extra', 1, { contextDeps: ['tsumo'] }),
  root: m('根', 'extra', 1, { perUnit: true }),
};

const YAKU_ORDER = Object.keys(SICHUAN_YAKU_META) as SichuanYakuId[];

// ───────────────────────────────────────────────────────────────────────
// 分解的派生量
// ───────────────────────────────────────────────────────────────────────

/** 将对的点数（RC-Y2 将对行） */
const TWO_FIVE_EIGHT: readonly number[] = [2, 5, 8];

interface Shape {
  /** 全部牌（含副露；杠四张）：一般形 ＝ 各组 + 对子两张，七对 ＝ 各对两张 */
  readonly tiles: readonly TileType[];
  /** 一般形的四组与对子各自的牌（带幺九按组判）；七对为空 */
  readonly groups: readonly (readonly TileType[])[];
  readonly standard: boolean;
  readonly sevenPairs: boolean;
  /** 一般形：四组都是刻或杠 */
  readonly allTriplets: boolean;
  /** 一般形：四组都是杠 */
  readonly allKans: boolean;
  /** 一般形：四组都来自副露（含暗杠） */
  readonly allMelded: boolean;
  /** 七对：有一种出现两次（四张相同） */
  readonly quadPair: boolean;
}

function shapeOf(d: Decomposition): Shape {
  if (d.kind === 'chiitoitsu') {
    const tiles = d.pairs.flatMap((t) => [t, t]);
    const quadPair = new Set(d.pairs).size < d.pairs.length;
    return { tiles, groups: [], standard: false, sevenPairs: true, allTriplets: false, allKans: false, allMelded: false, quadPair };
  }
  if (d.kind !== 'standard') return { tiles: [], groups: [], standard: false, sevenPairs: false, allTriplets: false, allKans: false, allMelded: false, quadPair: false };
  const groups = [...d.sets.map((s) => s.tiles), [d.pair, d.pair]];
  return {
    tiles: groups.flat(),
    groups,
    standard: true,
    sevenPairs: false,
    allTriplets: d.sets.every((s) => s.kind === 'koutsu' || s.kind === 'kantsu'),
    allKans: d.sets.every((s) => s.kind === 'kantsu'),
    allMelded: d.sets.every((s) => s.fromMeld),
    quadPair: false,
  };
}

/** [RC-Y3 根行] 全部牌里恰有 TILES_PER_KIND 张的种数（杠或不杠均算） */
function rootCount(tiles: readonly TileType[]): number {
  const n = new Map<TileType, number>();
  for (const t of tiles) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n.values()].filter((c) => c === TILES_PER_KIND).length;
}

// ───────────────────────────────────────────────────────────────────────
// 谓词
// ───────────────────────────────────────────────────────────────────────

type Pred = (s: Shape, ctx: SichuanWinContext) => boolean;

const flush = (s: Shape): boolean => s.tiles.length > 0 && new Set(s.tiles.map(suitOf)).size === 1;
const outside = (s: Shape): boolean => s.standard && s.groups.every((g) => g.some(isTerminal));
const distinctPairs = (s: Shape): boolean => s.sevenPairs && !s.quadPair;
const twoFiveEight = (s: Shape): boolean => s.allTriplets && s.tiles.every((t) => TWO_FIVE_EIGHT.includes(rankOf(t)));
const tsumo = (ctx: SichuanWinContext): boolean => ctx.win === 'tsumo';

/** 基本番谓词（平和 ＝ 其余基本番都不成立，见 baseOf） */
const BASE: Readonly<Partial<Record<SichuanYakuId, Pred>>> = {
  allTriplets: (s) => s.allTriplets,
  fullFlush: flush,
  outsideHand: outside,
  sevenPairs: distinctPairs,
  fullFlushTriplets: (s) => flush(s) && s.allTriplets,
  allTripletsTwoFiveEight: twoFiveEight,
  fullFlushSevenPairs: (s) => flush(s) && distinctPairs(s),
  fullFlushOutside: (s) => flush(s) && outside(s),
  eighteenArhats: (s) => s.allKans,
  dragonSevenPairs: (s) => s.quadPair,
  heavenlyHand: (_, ctx) => tsumo(ctx) && ctx.flags.dealerInitialHand,
  earthlyHand: (_, ctx) => tsumo(ctx) && ctx.flags.nonDealerFirstDraw && ctx.flags.noCallBefore,
  fullFlushDragonSevenPairs: (s) => flush(s) && s.quadPair,
};

/** 加番谓词（根另算，见 yakuSichuan） */
const EXTRA: Readonly<Partial<Record<SichuanYakuId, Pred>>> = {
  winAfterKan: (_, ctx) => tsumo(ctx) && ctx.flags.afterKan,
  // [X23] 抢杠的牌不是打出的牌：不算杠上炮
  discardAfterKan: (_, ctx) => ctx.win === 'ron' && ctx.flags.afterKan && !ctx.flags.robbedKan,
  goldenHook: (s) => s.standard && s.allMelded,
  selfDraw: (_, ctx) => tsumo(ctx),
};

/**
 * [RC-Y1][F2] 分解内的基本番：在成立的基本番里取番数最大的一项（不按总番选，H10）；
 * 并列（只有天和 / 地和与清龙七对，6 番，F5）取番种表里靠前的一项（DEC-255 ▢-7）。
 * 有非暗副露时 concealedOnly 的基本番不参与（元数据一致）。
 */
function baseOf(s: Shape, ctx: SichuanWinContext, open: boolean): SichuanYakuId {
  let best: SichuanYakuId = 'plainHand';
  for (const id of YAKU_ORDER) {
    const pred = BASE[id];
    const meta = SICHUAN_YAKU_META[id];
    if (pred === undefined || (open && meta.concealedOnly) || !pred(s, ctx)) continue;
    if (meta.han > SICHUAN_YAKU_META[best].han) best = id;
  }
  return best;
}

/**
 * 一个分解的番种明细（已组合，TASK-070 §1.2）：①基本番取最大一项 ②加上成立的加番 ③根按所取基本番扣减（不减成负数）
 * ④按所取基本番的 excludes 去掉加番 ⑤有非暗副露时去掉 concealedOnly 番种。根数为 0 时不列。
 */
export function yakuSichuan(d: Decomposition, ctx: SichuanWinContext): SichuanYaku[] {
  const s = shapeOf(d);
  const open = ctx.melds.some((x) => !x.concealed);
  const base = baseOf(s, ctx, open);
  const baseMeta = SICHUAN_YAKU_META[base];
  const deduct = baseMeta.rootDeduct === 'all' ? Infinity : baseMeta.rootDeduct;
  const roots = Math.max(0, rootCount(s.tiles) - deduct);
  const out: SichuanYaku[] = [{ id: base, han: baseMeta.han }];
  for (const id of YAKU_ORDER) {
    const pred = EXTRA[id];
    if (pred !== undefined && pred(s, ctx)) out.push({ id, han: SICHUAN_YAKU_META[id].han });
  }
  if (roots > 0) out.push({ id: 'root', han: roots * SICHUAN_YAKU_META.root.han });
  return out.filter((y) => !baseMeta.excludes.includes(y.id) && !(open && SICHUAN_YAKU_META[y.id].concealedOnly));
}
