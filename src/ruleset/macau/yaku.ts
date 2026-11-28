// src/ruleset/macau/yaku.ts —— 港式番种判定 Y：35 番种元数据 + 谓词（TASK-056 §1.2）
//
// 依据：RULESET_hk_v0.1.md §9（RH-Y1–Y4）、§8 RH-B4 · yaku_macau_v0.1.json（权威番数 / 例牌 / 固定番 / 排除表）
// [ADR-027][ADR-028] 元数据为代码常量，**逐字段转写** yaku_macau_v0.1.json（metadata.test.ts 逐项对账）；
// 判定全部为谓词，输入 (Decomposition, MacauWinContext)（INV-D9 港式口径）。不查表、不读 JSON。
// 组合（例牌 / 固定番 / 封顶）与多分解取最高在 score.ts；本文件只回答"哪些番种成立、各几番"。

import {
  TileType,
  Decomposition,
  DecomposedSet,
  TileCounts,
  Suit,
  suitOf,
  rankOf,
  isHonor,
  isTerminal,
  newCounts,
  flowerSet,
  flowerOrdinal,
  FLOWERS_PER_SET,
  STANDARD_SET_COUNT,
} from '../../families/mahjong/types.js';
import type { MacauYakuId } from '../../families/mahjong/types.js';
import type { MacauWinContext } from './winContext.js';

// [TASK-057，DEC-209 ▢-2] 番种 id 的字面量联合迁到族级（YakuId ＝ RiichiYakuId | MacauYakuId，HandWinner.yaku[].id 用），此处再导出
export type { MacauYakuId };

/** 成立的番种一项。perUnit 番种（正花、一台花）记一项、han ＝ 每单位番 × 单位数（DEC-204 ▢-5） */
export interface MacauYaku {
  readonly id: MacauYakuId;
  readonly han: number;
}

export interface MacauYakuMeta {
  readonly zh: string;
  /** 例牌为 null（一律计 hanCap，RH-Y2） */
  readonly han: number | null;
  readonly limit: boolean;
  /** 花糊 / 大花糊：固定番，成立时不再加任何番（RH-B4，DEC-185 ①） */
  readonly fixed: boolean;
  /** 须无任何副露（含暗杠，RH-K2） */
  readonly concealedOnly: boolean;
  /** 每满足一次计一次 */
  readonly perUnit: boolean;
  readonly excludes: readonly MacauYakuId[];
}

const m = (
  zh: string,
  han: number | null,
  flags: Partial<Pick<MacauYakuMeta, 'fixed' | 'concealedOnly' | 'perUnit'>> = {},
  excludes: readonly MacauYakuId[] = []
): MacauYakuMeta => ({
  zh,
  han,
  limit: han === null,
  fixed: flags.fixed ?? false,
  concealedOnly: flags.concealedOnly ?? false,
  perUnit: flags.perUnit ?? false,
  excludes,
});

/** 逐字段转写自 yaku_macau_v0.1.json（35 条，次序同 JSON） */
export const MACAU_YAKU_META: Readonly<Record<MacauYakuId, MacauYakuMeta>> = {
  allSequences: m('平糊', 1),
  allTriplets: m('对对糊', 3),
  halfFlush: m('混一色', 3),
  fullFlush: m('清一色', 7),
  mixedTerminals: m('混幺九', 1),
  smallDragons: m('小三元', 3),
  bigDragons: m('大三元', 5),
  smallWinds: m('小四喜', 6),
  sevenPairs: m('七对', 4, { concealedOnly: true }, ['concealedHand']),
  dragonTripletHaku: m('三元刻 白', 1),
  dragonTripletHatsu: m('三元刻 发', 1),
  dragonTripletChun: m('三元刻 中', 1),
  seatWindTriplet: m('门风刻', 1),
  roundWindTriplet: m('圈风刻', 1),
  noFlowers: m('无花', 1),
  seatFlower: m('正花', 1, { perUnit: true }),
  // 一台花只排除**同一组**的正花：按组生效，由 seatFlowerCount 实现，不走通用排除（applyExcludes 跳过 perUnit 发起者）
  flowerSet: m('一台花', 2, { perUnit: true }, ['seatFlower']),
  flowerHand: m('花糊', 3, { fixed: true }),
  bigFlowerHand: m('大花糊', 8, { fixed: true }, ['flowerHand']),
  selfDraw: m('自摸', 1),
  concealedHand: m('门前清', 1, { concealedOnly: true }),
  robbingKan: m('抢杠', 1),
  winAfterKan: m('杠上开花', 1),
  doubleKanWin: m('杠上杠自摸', 8, {}, ['selfDraw', 'winAfterKan']),
  lastTileDraw: m('海底捞月', 1),
  allHonors: m('字一色', null),
  pureTerminals: m('清幺九', null),
  nineGates: m('九子连环', null, { concealedOnly: true }),
  thirteenOrphans: m('十三幺', null, { concealedOnly: true }),
  bigWinds: m('大四喜', null),
  fourKans: m('十八罗汉', null),
  concealedTriplets: m('坎坎糊', null, { concealedOnly: true }),
  heavenlyHand: m('天糊', null, { concealedOnly: true }),
  renHand: m('人糊', null, { concealedOnly: true }),
  earthlyHand: m('地糊', null, { concealedOnly: true }),
};

// ───────────────────────────────────────────────────────────────────────
// 分解的派生量
// ───────────────────────────────────────────────────────────────────────

const EAST: TileType = 27;
const NORTH: TileType = 30;
const HAKU: TileType = 31;
const HATSU: TileType = 32;
const CHUN: TileType = 33;
/** [RH-Y3] 九子连环的和前形：同色 1112345678999（按点数 1–9 的张数） */
const NINE_GATES_BASE: readonly number[] = [3, 1, 1, 1, 1, 1, 1, 1, 3];
const RANKS = NINE_GATES_BASE.length;

const isWind = (t: TileType): boolean => t >= EAST && t <= NORTH;
const isDragon = (t: TileType): boolean => t >= HAKU && t <= CHUN;
const isTripletSet = (s: DecomposedSet): boolean => s.kind === 'koutsu' || s.kind === 'kantsu';

/** 分解里的全部牌种（含重复；杠按 4 张）——只用于花色 / 幺九判定 */
function tilesOf(d: Decomposition): TileType[] {
  if (d.kind === 'standard') return [...d.sets.flatMap((s) => s.tiles), d.pair, d.pair];
  if (d.kind === 'chiitoitsu') return d.pairs.flatMap((t) => [t, t]);
  return [...d.tiles, d.pairedType];
}

/** 刻 / 杠的牌种（标准形以外为空） */
function tripletTypes(d: Decomposition): TileType[] {
  return d.kind === 'standard' ? d.sets.filter(isTripletSet).map((s) => s.tiles[0]) : [];
}

/** 和牌后的手牌计数（含副露；杠按 3 张计，与 decompose 输入同口径）——九子连环用 */
function countsOf(d: Decomposition): TileCounts {
  const c = newCounts();
  for (const t of tilesOf(d)) c[t]++;
  if (d.kind === 'standard') for (const s of d.sets) if (s.kind === 'kantsu') c[s.tiles[0]]--;
  return c;
}

interface Shape {
  readonly tiles: readonly TileType[];
  readonly triplets: readonly TileType[];
  readonly numberSuits: ReadonlySet<Suit>;
  readonly hasHonor: boolean;
}

function shapeOf(d: Decomposition): Shape {
  const tiles = tilesOf(d);
  return {
    tiles,
    triplets: tripletTypes(d),
    numberSuits: new Set(tiles.filter((t) => !isHonor(t)).map(suitOf)),
    hasHonor: tiles.some(isHonor),
  };
}

// ───────────────────────────────────────────────────────────────────────
// 谓词（分组：牌型、字牌刻、花、和法、例牌）
// ───────────────────────────────────────────────────────────────────────

type Found = Partial<Record<MacauYakuId, number>>;

/** [RH-Y1][RH-Y4] 牌型番 */
function shapeYaku(d: Decomposition, sh: Shape, out: Found): void {
  const sets = d.kind === 'standard' ? d.sets : [];
  if (sets.length > 0 && sets.every((s) => s.kind === 'shuntsu')) out.allSequences = 1;
  if (sets.length > 0 && sets.every(isTripletSet)) out.allTriplets = 1;
  if (sh.numberSuits.size === 1 && sh.hasHonor) out.halfFlush = 1;
  if (sh.numberSuits.size === 1 && !sh.hasHonor) out.fullFlush = 1;
  if (sh.tiles.every((t) => isHonor(t) || isTerminal(t)) && sh.hasHonor && sh.numberSuits.size > 0) out.mixedTerminals = 1;
  const dragons = sh.triplets.filter(isDragon).length;
  const winds = sh.triplets.filter(isWind).length;
  if (d.kind === 'standard' && dragons === 2 && isDragon(d.pair)) out.smallDragons = 1;
  if (dragons === 3) out.bigDragons = 1;
  if (d.kind === 'standard' && winds === 3 && isWind(d.pair)) out.smallWinds = 1;
  if (d.kind === 'chiitoitsu') out.sevenPairs = 1;
}

/** [RH-Y1] 三元刻、门风刻、圈风刻（刻或杠；门风 = 圈风时各计 1） */
function honorYaku(sh: Shape, ctx: MacauWinContext, out: Found): void {
  if (sh.triplets.includes(HAKU)) out.dragonTripletHaku = 1;
  if (sh.triplets.includes(HATSU)) out.dragonTripletHatsu = 1;
  if (sh.triplets.includes(CHUN)) out.dragonTripletChun = 1;
  if (sh.triplets.includes(ctx.seatWind)) out.seatWindTriplet = 1;
  if (sh.triplets.includes(ctx.roundWind)) out.roundWindTriplet = 1;
}

/** 正花张数：与门风序号相同的花（RH-T3），被一台花覆盖的那一组不计（RH-Y1） */
function seatFlowerCount(ctx: MacauWinContext, completeSets: ReadonlySet<number>): number {
  const ordinal = ctx.seatWind - EAST + 1;
  return ctx.flowers.filter((f) => flowerOrdinal(f) === ordinal && !completeSets.has(flowerSet(f))).length;
}

/** [RH-Y1] 花番：无花、正花（每张 1）、一台花（每组 2） */
function flowerYaku(ctx: MacauWinContext, out: Found): void {
  if (ctx.flowers.length === 0) {
    out.noFlowers = 1;
    return;
  }
  const perSet = new Map<number, number>();
  for (const f of ctx.flowers) perSet.set(flowerSet(f), (perSet.get(flowerSet(f)) ?? 0) + 1);
  const complete = new Set([...perSet].filter(([, n]) => n === FLOWERS_PER_SET).map(([set]) => set));
  const seat = seatFlowerCount(ctx, complete);
  if (complete.size > 0) out.flowerSet = complete.size;
  if (seat > 0) out.seatFlower = seat;
}

/** [RH-Y1][RH-Y4] 和牌方式番 */
function winYaku(ctx: MacauWinContext, out: Found): void {
  const tsumo = ctx.win === 'tsumo';
  const f = ctx.flags;
  if (tsumo) out.selfDraw = 1;
  out.concealedHand = 1; // 门清限定（concealedOnly）：有副露时由 applyExcludes 去掉
  if (f.robbedKan) out.robbingKan = 1;
  if (tsumo && f.afterKan) out.winAfterKan = 1;
  if (tsumo && f.afterDoubleKan) out.doubleKanWin = 1;
  if (tsumo && f.lastTile) out.lastTileDraw = 1;
}

/** [RH-Y3] 九子连环：同色 1112345678999 + 同色任一张；食出铳须和前已是九面听（H-11） */
function isNineGates(d: Decomposition, sh: Shape, ctx: MacauWinContext): boolean {
  if (sh.numberSuits.size !== 1 || sh.hasHonor || ctx.winTile === null) return false;
  const counts = countsOf(d);
  if (ctx.win === 'ron') counts[ctx.winTile]--;
  const base = sh.tiles[0] - rankOf(sh.tiles[0]) + 1;
  let extra = 0;
  for (let r = 0; r < RANKS; r++) {
    const diff = counts[base + r] - NINE_GATES_BASE[r];
    if (diff < 0) return false;
    extra += diff;
  }
  return extra === (ctx.win === 'ron' ? 0 : 1);
}

/** [RH-Y3] 坎坎糊：四组暗刻、不可有杠（concealedOnly 已挡副露）；食出铳须单吊（对碰食出铳的刻视为明刻） */
function isConcealedTriplets(d: Decomposition, ctx: MacauWinContext): boolean {
  if (d.kind !== 'standard' || !d.sets.every((s) => s.kind === 'koutsu')) return false;
  return ctx.win === 'tsumo' || d.winTileRole.asPair;
}

/** [RH-Y2][RH-Y3] 例牌 */
function limitYaku(d: Decomposition, sh: Shape, ctx: MacauWinContext, out: Found): void {
  const f = ctx.flags;
  const tsumo = ctx.win === 'tsumo';
  if (sh.tiles.every(isHonor)) out.allHonors = 1;
  if (sh.tiles.every(isTerminal)) out.pureTerminals = 1;
  if (isNineGates(d, sh, ctx)) out.nineGates = 1;
  if (d.kind === 'kokushi') out.thirteenOrphans = 1;
  if (sh.triplets.filter(isWind).length === STANDARD_SET_COUNT) out.bigWinds = 1;
  if (d.kind === 'standard' && d.sets.every((s) => s.kind === 'kantsu')) out.fourKans = 1;
  if (isConcealedTriplets(d, ctx)) out.concealedTriplets = 1;
  if (tsumo && f.dealerInitialHand && !f.dealerKanBefore) out.heavenlyHand = 1;
  if (tsumo && f.nonDealerFirstDraw && !f.callBefore) out.renHand = 1;
  if (!tsumo && f.dealerFirstDiscard && !f.dealerKanBefore) out.earthlyHand = 1;
}

/**
 * [RH-Y 计分结构 1] 先去掉有副露时不成立的门清限定番种，再剔除被排除的番种；
 * perUnit 发起者（一台花）的排除按组生效，已在 seatFlowerCount 处理。
 */
function applyExcludes(found: Found, ctx: MacauWinContext): Found {
  const out: Found = { ...found };
  if (ctx.melds.length > 0) for (const id of Object.keys(out) as MacauYakuId[]) if (MACAU_YAKU_META[id].concealedOnly) delete out[id];
  for (const id of Object.keys(out) as MacauYakuId[]) {
    const meta = MACAU_YAKU_META[id];
    if (meta.perUnit) continue;
    for (const e of meta.excludes) delete out[e];
  }
  return out;
}

/**
 * Y（INV-D9 港式口径）：一个分解在该语境下成立的全部番种（已按 excludes 剔除）。
 * 例牌的 han 记 config.hanCap；perUnit 番种记一项、han ＝ 每单位番 × 单位数。
 * 例牌 / 固定番 / 封顶的组合不在这里（score.ts combineYaku）。
 */
export function yakuMacau(d: Decomposition, ctx: MacauWinContext): MacauYaku[] {
  const sh = shapeOf(d);
  const found: Found = {};
  shapeYaku(d, sh, found);
  honorYaku(sh, ctx, found);
  flowerYaku(ctx, found);
  winYaku(ctx, found);
  limitYaku(d, sh, ctx, found);
  const out: MacauYaku[] = [];
  for (const [id, units] of Object.entries(applyExcludes(found, ctx)) as [MacauYakuId, number][]) {
    const meta = MACAU_YAKU_META[id];
    out.push({ id, han: meta.han === null ? ctx.config.hanCap : meta.han * units });
  }
  return out;
}
