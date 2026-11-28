// src/ruleset/taiwan/yaku.ts —— 台式台种判定 Y：31 台种元数据 + 谓词（TASK-063 §1.2）
//
// 依据：RULESET_tw_v0.1.md §9（RT-Y 计台结构 / 复合 / 补充、RT-Y1）· §13 TW-08/09/10/11/13/14 · yaku_taiwan_v0.1.json（权威台数 / 排除表）
// [ADR-027][ADR-028] 元数据为代码常量，**逐字段转写** yaku_taiwan_v0.1.json（metadata.test.ts 逐项对账）；
// 判定全部为谓词，输入 (Decomposition, TaiwanWinContext)（INV-D9 台式口径）。不查表、不读 JSON。
// 多分解取最高在 score.ts；庄家台（category 'dealer'）不由谓词产生，见 settle.ts。

import {
  TileType,
  Decomposition,
  DecomposedSet,
  Suit,
  suitOf,
  isHonor,
  flowerSet,
  flowerOrdinal,
  FLOWERS_PER_SET,
  FLOWER_KIND_COUNT,
} from '../../families/mahjong/types.js';
import type { TaiwanWinContext } from './winContext.js';

/** 31 个台种 id（次序同 yaku_taiwan_v0.1.json）：TASK-064（F8，DEC-238）迁到族级 families/mahjong/types.ts 并入 YakuId，此处类型再导出 */
export type { TaiwanYakuId } from '../../families/mahjong/types.js';
import type { TaiwanYakuId } from '../../families/mahjong/types.js';

/** 成立的台种一项。perUnit 台种（三元刻、正花、花杠）记一项、han ＝ 每单位台 × 单位数（同港式 DEC-204 ▢-5） */
export interface TaiwanYaku {
  readonly id: TaiwanYakuId;
  readonly han: number;
}

export type TaiwanYakuCategory = 'dealer' | 'winCondition' | 'honor' | 'flower' | 'shape' | 'special';

export interface TaiwanYakuMeta {
  readonly zh: string;
  readonly category: TaiwanYakuCategory;
  readonly han: number;
  /** 每满足一次计一次 */
  readonly perUnit: boolean;
  /** 副露只能是暗杠（RT-Y1 门清行，TW-09） */
  readonly concealedOnly: boolean;
  readonly excludes: readonly TaiwanYakuId[];
}

const m = (
  zh: string,
  category: TaiwanYakuCategory,
  han: number,
  flags: Partial<Pick<TaiwanYakuMeta, 'perUnit' | 'concealedOnly'>> = {},
  excludes: readonly TaiwanYakuId[] = []
): TaiwanYakuMeta => ({
  zh,
  category,
  han,
  perUnit: flags.perUnit ?? false,
  concealedOnly: flags.concealedOnly ?? false,
  excludes,
});

/** 逐字段转写自 yaku_taiwan_v0.1.json（31 条，次序同 JSON） */
export const TAIWAN_YAKU_META: Readonly<Record<TaiwanYakuId, TaiwanYakuMeta>> = {
  dealer: m('庄家', 'dealer', 1),
  lianzhuang: m('连庄拉庄', 'dealer', 2),
  concealedHand: m('门清', 'winCondition', 1, { concealedOnly: true }),
  selfDraw: m('自摸', 'winCondition', 1),
  concealedSelfDraw: m('门清自摸', 'winCondition', 3, { concealedOnly: true }, ['concealedHand', 'selfDraw']),
  singleWait: m('独听', 'winCondition', 1),
  roundWindTriplet: m('圈风刻', 'honor', 1),
  seatWindTriplet: m('门风刻', 'honor', 1),
  dragonTriplet: m('三元刻', 'honor', 1, { perUnit: true }),
  seatFlower: m('正花', 'flower', 1, { perUnit: true }),
  flowerSet: m('花杠', 'flower', 2, { perUnit: true }),
  eightFlowers: m('八仙过海', 'flower', 8, {}, ['seatFlower', 'flowerSet']),
  lastTileDraw: m('海底捞月', 'winCondition', 1),
  lastDiscard: m('河底捞鱼', 'winCondition', 1),
  winAfterKan: m('杠上开花', 'winCondition', 1),
  robbingKan: m('抢杠', 'winCondition', 1),
  allSequences: m('平胡', 'shape', 2),
  allMelded: m('全求', 'shape', 2, {}, ['singleWait']),
  threeConcealed: m('三暗刻', 'shape', 2),
  fourConcealed: m('四暗刻', 'shape', 5, {}, ['threeConcealed']),
  fiveConcealed: m('五暗刻', 'shape', 8, {}, ['fourConcealed', 'threeConcealed']),
  allTriplets: m('碰碰胡', 'shape', 4),
  halfFlush: m('混一色', 'shape', 4),
  fullFlush: m('清一色', 'shape', 8),
  allHonors: m('字一色', 'shape', 8),
  smallDragons: m('小三元', 'shape', 4, {}, ['dragonTriplet']),
  bigDragons: m('大三元', 'shape', 8, {}, ['dragonTriplet']),
  smallWinds: m('小四喜', 'shape', 8),
  bigWinds: m('大四喜', 'shape', 16, {}, ['roundWindTriplet', 'seatWindTriplet']),
  heavenlyHand: m('天胡', 'special', 24, { concealedOnly: true }, ['concealedSelfDraw', 'concealedHand', 'selfDraw']),
  earthlyHand: m('地胡', 'special', 16, { concealedOnly: true }, ['concealedSelfDraw', 'concealedHand', 'selfDraw']),
};

// ───────────────────────────────────────────────────────────────────────
// 分解的派生量
// ───────────────────────────────────────────────────────────────────────

const EAST: TileType = 27;
const NORTH: TileType = 30;
const HAKU: TileType = 31;
const CHUN: TileType = 33;
/** [F3] 大四喜按风牌**种数**判，不读面子数（台式五面子，港式写法照抄即错） */
const WIND_KIND_COUNT = NORTH - EAST + 1;
/** [RT-Y1] 暗刻台三档：暗刻数门槛 → 台种（三 / 四 / 五只留最高，由 excludes 剔除） */
const CONCEALED_TIERS: readonly (readonly [number, TaiwanYakuId])[] = [
  [3, 'threeConcealed'],
  [4, 'fourConcealed'],
  [5, 'fiveConcealed'],
];

const isWind = (t: TileType): boolean => t >= EAST && t <= NORTH;
const isDragon = (t: TileType): boolean => t >= HAKU && t <= CHUN;
const isTripletSet = (s: DecomposedSet): boolean => s.kind === 'koutsu' || s.kind === 'kantsu';

interface Shape {
  readonly sets: readonly DecomposedSet[];
  readonly pair: TileType | null;
  readonly triplets: readonly TileType[];
  readonly numberSuits: ReadonlySet<Suit>;
  readonly hasHonor: boolean;
}

/** 台式只有一般形（TAIWAN_HAND 关掉七对 / 国士）；其他形给空形，不成立任何牌型台 */
function shapeOf(d: Decomposition): Shape {
  if (d.kind !== 'standard') return { sets: [], pair: null, triplets: [], numberSuits: new Set(), hasHonor: false };
  const tiles = [...d.sets.flatMap((s) => s.tiles), d.pair];
  return {
    sets: d.sets,
    pair: d.pair,
    triplets: d.sets.filter(isTripletSet).map((s) => s.tiles[0]),
    numberSuits: new Set(tiles.filter((t) => !isHonor(t)).map(suitOf)),
    hasHonor: tiles.some(isHonor),
  };
}

/**
 * [RT-Y1 三暗刻行] 暗刻数：本手分解出的刻 + 暗杠；荣和时和牌张所在的刻不算（winTileRole 落在刻上、非作将）。
 * 碰、碰杠、加杠不是暗刻。
 */
function concealedTripletCount(d: Decomposition, ctx: TaiwanWinContext): number {
  if (d.kind !== 'standard') return 0;
  let n = d.sets.filter((s) => (s.kind === 'koutsu' && !s.fromMeld) || (s.kind === 'kantsu' && s.concealed)).length;
  const role = d.winTileRole;
  if (ctx.win === 'ron' && !role.asPair && d.sets[role.setIndex].kind === 'koutsu') n--;
  return n;
}

// ───────────────────────────────────────────────────────────────────────
// 谓词（分组：牌型、字牌刻、花、和法）
// ───────────────────────────────────────────────────────────────────────

type Found = Partial<Record<TaiwanYakuId, number>>;

/** [RT-Y1] 牌型台：平胡、全求、暗刻、碰碰胡、一色、三元 / 四喜 */
function shapeYaku(d: Decomposition, sh: Shape, ctx: TaiwanWinContext, out: Found): void {
  const ron = ctx.win === 'ron';
  const some = sh.sets.length > 0;
  const allSeq = some && sh.sets.every((s) => s.kind === 'shuntsu');
  // [RT-Y 补充] 平胡：五顺（有杠即不成立）+ 数牌将；无花；荣和；非独听（按和前听牌集合）
  if (allSeq && sh.pair !== null && !isHonor(sh.pair) && ctx.flowers.length === 0 && ron && ctx.waits.length > 1) out.allSequences = 1;
  if (some && ron && sh.sets.every((s) => s.fromMeld && !s.concealed)) out.allMelded = 1;
  const concealed = concealedTripletCount(d, ctx);
  for (const [min, id] of CONCEALED_TIERS) if (concealed >= min) out[id] = 1;
  if (some && sh.sets.every(isTripletSet)) out.allTriplets = 1;
  if (sh.numberSuits.size === 1 && sh.hasHonor) out.halfFlush = 1;
  if (sh.numberSuits.size === 1 && !sh.hasHonor) out.fullFlush = 1;
  if (some && sh.numberSuits.size === 0) out.allHonors = 1;
  const dragons = sh.triplets.filter(isDragon).length;
  const winds = new Set(sh.triplets.filter(isWind)).size;
  if (dragons > 0) out.dragonTriplet = dragons;
  if (dragons === 2 && sh.pair !== null && isDragon(sh.pair)) out.smallDragons = 1;
  if (dragons === 3) out.bigDragons = 1;
  if (winds === 3 && sh.pair !== null && isWind(sh.pair)) out.smallWinds = 1;
  if (winds === WIND_KIND_COUNT) out.bigWinds = 1;
}

/** [RT-Y1][TW-08] 圈风刻、门风刻（刻或杠；门风 ＝ 圈风时各计 1） */
function windYaku(sh: Shape, ctx: TaiwanWinContext, out: Found): void {
  if (sh.triplets.includes(ctx.roundWind)) out.roundWindTriplet = 1;
  if (sh.triplets.includes(ctx.seatWind)) out.seatWindTriplet = 1;
}

/** [RT-Y1][TW-10] 花台：正花（每张 1，花杠不排除组内正花）、花杠（每组 2）、八仙过海（取代二者，按 excludes） */
function flowerYaku(ctx: TaiwanWinContext, out: Found): void {
  const ordinal = ctx.seatWind - EAST + 1;
  const seat = ctx.flowers.filter((f) => flowerOrdinal(f) === ordinal).length;
  const perSet = new Map<number, number>();
  for (const f of ctx.flowers) perSet.set(flowerSet(f), (perSet.get(flowerSet(f)) ?? 0) + 1);
  const complete = [...perSet.values()].filter((n) => n === FLOWERS_PER_SET).length;
  if (seat > 0) out.seatFlower = seat;
  if (complete > 0) out.flowerSet = complete;
  if (ctx.flowers.length === FLOWER_KIND_COUNT) out.eightFlowers = 1;
}

/** [RT-Y1][TW-13][TW-14] 和法台：门清 / 自摸 / 门清自摸、独听、杠上开花、海底 / 河底、抢杠、天胡 / 地胡 */
function winYaku(ctx: TaiwanWinContext, out: Found): void {
  const tsumo = ctx.win === 'tsumo';
  const f = ctx.flags;
  // 门清限定（concealedOnly）：有非暗副露时由 applyExcludes 去掉；自摸时门清自摸取代门清与自摸（按 excludes）
  if (tsumo) {
    out.selfDraw = 1;
    out.concealedSelfDraw = 1;
  } else out.concealedHand = 1;
  if (ctx.waits.length === 1) out.singleWait = 1; // [F1] 按和前整手听牌集合，不读所选分解的 waitShape
  if (tsumo && (f.afterKan || f.flowerReplacement)) out.winAfterKan = 1; // X16：只计 1 台
  if (tsumo && f.lastTile) out.lastTileDraw = 1;
  if (!tsumo && f.lastDiscard && !f.robbedKan) out.lastDiscard = 1; // X20（DEC-236 ▢-2 ⑤）：抢杠只计抢杠
  if (!tsumo && f.robbedKan) out.robbingKan = 1;
  if (tsumo && f.dealerInitialHand) out.heavenlyHand = 1;
  if (tsumo && f.nonDealerFirstDraw && f.noCallBefore) out.earthlyHand = 1;
}

/**
 * [RT-Y 复合] 先去掉有非暗副露时不成立的门清限定台种（暗杠不破门清，TW-09），再剔除被排除的台种；
 * perUnit 发起者不作排除（台式 perUnit 台种 excludes 均为空，此行只为与港式同口径）。
 */
function applyExcludes(found: Found, ctx: TaiwanWinContext): Found {
  const out: Found = { ...found };
  if (ctx.melds.some((mm) => !mm.concealed)) {
    for (const id of Object.keys(out) as TaiwanYakuId[]) if (TAIWAN_YAKU_META[id].concealedOnly) delete out[id];
  }
  for (const id of Object.keys(out) as TaiwanYakuId[]) {
    const meta = TAIWAN_YAKU_META[id];
    if (meta.perUnit) continue;
    for (const e of meta.excludes) delete out[e];
  }
  return out;
}

/**
 * Y（INV-D9 台式口径）：一个分解在该语境下成立的全部台种（已按 excludes 剔除）。
 * perUnit 台种记一项、han ＝ 每单位台 × 单位数。不含庄家台（RT-S1，settle.ts）。
 */
export function yakuTaiwan(d: Decomposition, ctx: TaiwanWinContext): TaiwanYaku[] {
  const sh = shapeOf(d);
  const found: Found = {};
  shapeYaku(d, sh, ctx, found);
  windYaku(sh, ctx, found);
  flowerYaku(ctx, found);
  winYaku(ctx, found);
  const out: TaiwanYaku[] = [];
  for (const [id, units] of Object.entries(applyExcludes(found, ctx)) as [TaiwanYakuId, number][]) {
    out.push({ id, han: TAIWAN_YAKU_META[id].han * units });
  }
  return out;
}
