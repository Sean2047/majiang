// src/ruleset/riichi/winLegality.ts
// TASK-003 CREATES #1 — C1-C4：和了合法性三重合取 + 振听三类 + `Pass` 副作用
//
// 依据：RULESET_riichi_v0.1.md §4(RS-W)/§5(RS-R) · ADR-027（D 层不重判牌型/役，只调用）
//
// 本文件同时提供全任务共用的基础设施（buildWinContext；handCounts/toTypeMelds 自 TASK-056 起在 families/mahjong/counts.ts，此处再导出），
// calls.ts/kan.ts/abortiveDraws.ts/settlement.ts 均从本文件 import，不重复实现——
// P7 的 5 文件上限不含"再开一个 helpers.ts"的余地，本文件天然是概念上最基础的一个。

import {
  TileId,
  TileType,
  TileCounts,
  Decomposition,
  RuleConfig,
  typeOf,
  isRedTileId,
  RED_IDS,
  TILE_KIND_COUNT,
} from '../../families/mahjong/types.js';
import { WinContext } from './types.js';
import { decompose } from '../../families/mahjong/decompose.js';
import { evaluateYaku } from './yaku.js';
import { waitingTiles } from '../../families/mahjong/hand.js';
import { seatWindsFor } from '../../families/mahjong/view.js';
import {
  MahjongState,
  Meld as StateMeld,
  Discard,
  FuritenState,
  WallState,
  kanStart,
} from '../../families/mahjong/state.js';

// ─────────────────────────────────────────────────────────────────────────
// 共用转换：状态模型（TileId 实例）→ D/Y 层输入（TileType 计数 / 投影 Meld）
// ─────────────────────────────────────────────────────────────────────────

// handCounts / toTypeMelds 已下沉 families/mahjong/counts.ts（TASK-056 §1.5，DEC-204 ▢-3）；此处同名再导出，调用点不改。
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
export { handCounts, toTypeMelds };

/**
 * [RS-T3][TASK-007] 赤牌计数：手牌 + 副露 + 和牌张中 RED_IDS 的出现次数，按花色分别受
 * `akaDora` 配置门控（非役，供 WinContext.akaCount）。此前本函数无条件计数全部 RED_IDS，
 * 相当于恒定按 `{1,1,1}` 处理，与彼时 RULESET 表格默认值 `{0,0,0}` 不一致——本任务发现的
 * 真实缺陷；MVP 默认值已同步改判为 `{1,1,1}`（`REVIEW-DISPOSITION.md` #17），故该缺陷不
 * 影响默认场景下的最终数值，但非默认 `akaDora` 配置下此前从未真正生效。
 */
export function countAka(
  hand: readonly TileId[],
  melds: readonly StateMeld[],
  winTile: TileId,
  akaDora: RuleConfig['akaDora']
): number {
  const enabled = (id: TileId): boolean => {
    if (id === RED_IDS[0]) return akaDora.m5 === 1;
    if (id === RED_IDS[1]) return akaDora.p5 === 1;
    if (id === RED_IDS[2]) return akaDora.s5 === 1;
    return false;
  };
  let n = 0;
  for (const id of hand) if (isRedTileId(id) && enabled(id)) n++;
  for (const m of melds) for (const id of m.tiles) if (isRedTileId(id) && enabled(id)) n++;
  if (isRedTileId(winTile) && enabled(winTile)) n++;
  return n;
}

// ─────────────────────────────────────────────────────────────────────────
// 宝牌指示牌 → 宝牌（RULESET 全文未显式给出映射公式——这是标准立直麻将的通用规则，
// 非本项目的设计取舍，不构成 M7 意义上的"规则歧义"，故不升级裁决；数牌同花色 +1 循环，
// 风牌东南西北循环，三元牌白发中循环，与花色/字牌边界判定同一套 suitOf/rankOf 口径）
// ─────────────────────────────────────────────────────────────────────────

/** 单个宝牌指示牌 → 它指向的宝牌种类（标准立直规则，通用知识，非项目内设计决定） */
export function doraFromIndicator(indicatorType: TileType): TileType {
  if (indicatorType < 27) {
    // 数牌：花色内 +1 循环（9 → 1）
    const suitBase = Math.floor(indicatorType / 9) * 9;
    const rank0 = indicatorType - suitBase; // 0-8
    return suitBase + ((rank0 + 1) % 9);
  }
  if (indicatorType < 31) {
    // 风牌 z1-z4（东南西北）循环
    return 27 + ((indicatorType - 27 + 1) % 4);
  }
  // 三元牌 z5-z7（白发中）循环
  return 31 + ((indicatorType - 31 + 1) % 3);
}

/** 统计某座位手牌+副露+和牌张中，命中给定宝牌指示牌集合所指向种类的张数（doraCount / uraDoraCount 共用） */
export function countDoraHits(
  hand: readonly TileId[],
  melds: readonly StateMeld[],
  winTile: TileId,
  indicators: readonly TileId[]
): number {
  const doraTypes = indicators.map((id) => doraFromIndicator(typeOf(id)));
  let n = 0;
  const all: TileId[] = [...hand, winTile];
  for (const m of melds) all.push(...m.tiles);
  for (const id of all) if (doraTypes.includes(typeOf(id))) n++;
  return n;
}

// ─────────────────────────────────────────────────────────────────────────
// 局面派生标量（isRinshan / isHaitei / isChankan 等）—— 全部从既有字段推导，
// 不要求 MahjongState 新增字段（state.ts 是 TASK-001b 冻结交付，本任务只 MODIFIES mappings.ts）
// ─────────────────────────────────────────────────────────────────────────

/** [RS-K2 #1] 当前这一张摸到的牌是否来自岭上（王牌补充区），而非活牌——
 *  用 TileId 在 wall.tiles 中的固定物理位置判定，不需要 Phase 新增"是否岭上"字段。 */
export function drawnFromReplacement(wall: WallState, drawnId: TileId): boolean {
  const idx = wall.tiles.indexOf(drawnId);
  return idx >= kanStart(wall.layout);
}

/** [RS-Y haitei] 自摸时可摸张数已归零，且这一张不是岭上摸来的（rinshan 与 haitei 互斥，标准规则） */
export function isHaiteiDraw(wall: WallState, drawnId: TileId): boolean {
  return wall.liveEnd - wall.drawHead + 1 === 0 && !drawnFromReplacement(wall, drawnId);
}

/** [RS-Y houtei] 荣和时可摸张数已归零（这一打是本局最后一次可能的打牌） */
export function isHouteiDiscard(wall: WallState): boolean {
  return wall.liveEnd - wall.drawHead + 1 === 0;
}

/** [RS-Y tenhou/chiihou contextDeps][与 yaku.ts predicate 逐字对齐] 该座位是否仍在本局首巡（自己尚未打过牌） */
export function isFirstGoAround(state: MahjongState, seat: number): boolean {
  return state.discards[seat].length === 0;
}

/** [RS-Y tenhou/chiihou contextDeps][RS-D2 九种九牌] 全局是否仍无任何鸣牌 */
export function noCallsYet(state: MahjongState): boolean {
  return state.melds.every((ms) => ms.length === 0);
}

// ─────────────────────────────────────────────────────────────────────────
// WinContext 构造 —— 本任务（有 wall/discards 可见性的"外层"）负责填宝牌类标量，
// D/Y 层（INV-D9）本身不计算宝牌指示牌（见 types.ts WinContext.doraCount 注释）
// ─────────────────────────────────────────────────────────────────────────

export interface WinSituation {
  seat: number;
  winTile: TileId;
  tsumo: boolean;
  /** Chankan 响应窗口中荣和；ron 类和了的一个特例（win via 他家加杠而非弃牌） */
  isChankan: boolean;
  /** 立直后一发是否仍存活——由调用方（transition，持有 RiichiState 变化历史）传入，
   *  本函数不重新判定"其间是否被鸣牌打断"，那是 RiichiState.ippatsuAlive 的存量语义 */
  ippatsu: boolean;
}

/**
 * 和牌张之外的暗手牌。[TASK-001c 修复，DEC-043] 摸到的牌立即并入 hands[seat]（TD-A13 口径，drawOrExhaust
 * 与三类杠的岭上摸牌一致），所以自摸时 winTile 已在 hands 里，须先剔除一张，否则下游 [...hand, winTile]
 * 会重复计入（原缺陷：真实摸牌后自摸手 15 张、分解失败；摸到的宝牌/赤牌重复计数）。荣和时 winTile 是他家的牌，不在 hands 里。
 */
function handExcludingWinTile(state: MahjongState, sit: WinSituation): TileId[] {
  const hand = state.hands[sit.seat];
  if (!sit.tsumo) return [...hand];
  const i = hand.indexOf(sit.winTile);
  if (i < 0) throw new Error(`tsumo winTile ${sit.winTile} not in hands[${sit.seat}]`);
  return [...hand.slice(0, i), ...hand.slice(i + 1)];
}

/** [DM-7.2][RS-Y 8.5][TASK-007] 构造役判定 / 符计算的唯一输入 WinContext。config 沿用
 *  state.config——`RuleConfig` 现含 RULESET §13 全部 14 项（`TD-A12` 已关闭），`akaCount`
 *  按 `state.config.akaDora` 分花色门控，不再恒定处理全部 RED_IDS。 */
export function buildWinContext(state: MahjongState, sit: WinSituation): WinContext {
  const hand = handExcludingWinTile(state, sit);
  const melds = state.melds[sit.seat];
  const riichi = state.riichi[sit.seat];
  const seatWind = seatWindsFor(state.dealer, state.hands.length)[sit.seat]; // INV-D1：座位数取自 state，不写字面量

  const doraIndicatorIds: TileId[] = [];
  const doraStartIdx = state.wall.layout.total - state.wall.layout.deadWallSize;
  for (let i = 0; i < state.wall.doraRevealed; i++) doraIndicatorIds.push(state.wall.tiles[doraStartIdx + i]);

  const uraIndicatorIds: TileId[] = [];
  if (riichi.declared) {
    const uraStartIdx = doraStartIdx + state.wall.layout.doraIndicatorSlots;
    for (let i = 0; i < state.wall.doraRevealed; i++) uraIndicatorIds.push(state.wall.tiles[uraStartIdx + i]);
  }

  return {
    menzen: melds.every((m) => m.concealed),
    tsumo: sit.tsumo,
    isDealer: sit.seat === state.dealer,
    seatWind,
    roundWind: state.roundWind,
    winTile: typeOf(sit.winTile),
    riichiDeclared: riichi.declared,
    doubleRiichi: riichi.isDouble,
    ippatsu: sit.ippatsu,
    isRinshan: sit.tsumo ? drawnFromReplacement(state.wall, sit.winTile) : false,
    isChankan: sit.isChankan,
    isHaitei: sit.tsumo ? isHaiteiDraw(state.wall, sit.winTile) : false,
    isHoutei: !sit.tsumo && !sit.isChankan ? isHouteiDiscard(state.wall) : false,
    isFirstGoAround: isFirstGoAround(state, sit.seat),
    noCallsYet: noCallsYet(state),
    ron: !sit.tsumo,
    doraCount: countDoraHits(hand, melds, sit.winTile, doraIndicatorIds),
    uraDoraCount: riichi.declared ? countDoraHits(hand, melds, sit.winTile, uraIndicatorIds) : 0,
    akaCount: countAka(hand, melds, sit.winTile, state.config.akaDora),
    config: state.config,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// C1/C4　能和的三重合取（RS-W1）—— 和牌形 ∧ 有役 ∧ ¬振听
// ─────────────────────────────────────────────────────────────────────────

export interface WinCheck {
  winningShape: boolean;
  hasYaku: boolean;
  decompositions: Decomposition[]; // 全部「和牌形」分解（供 settlement.ts 的 scoreHand 复用，不重新 decompose）
  ctx: WinContext;
}

/** [RS-W1][ADR-027] 判定能否以 winTile 和牌——不判振听（振听是否禁和取决于 Ron/Tsumo，见下方两个函数） */
export function checkWin(state: MahjongState, sit: WinSituation): WinCheck {
  const hand = handExcludingWinTile(state, sit);
  const melds = state.melds[sit.seat];
  const counts14 = handCounts([...hand, sit.winTile]);
  const typeMelds = toTypeMelds(melds);
  const decompositions = decompose(counts14, typeMelds, typeOf(sit.winTile));
  const ctx = buildWinContext(state, sit);
  const hasYaku = decompositions.some((d) => evaluateYaku(d, ctx).length > 0);
  return { winningShape: decompositions.length > 0, hasYaku, decompositions, ctx };
}

/** [RS-R] 三类振听的合取：任一为真即振听 */
export function isFuriten(f: FuritenState): boolean {
  return f.bySelfDiscard || f.sameGoAround || f.permanent;
}

/** [C1][RS-W1] 自摸候选是否合法——振听不禁自摸（RS-R3，C4） */
export function canDeclareTsumo(state: MahjongState, seat: number): WinCheck | null {
  const drawn = state.phase.t === 'Act' ? state.phase.drawn : null;
  if (state.phase.t !== 'Act' || state.phase.seat !== seat || drawn === null) return null;
  const check = checkWin(state, { seat, winTile: drawn, tsumo: true, isChankan: false, ippatsu: state.riichi[seat].ippatsuAlive });
  return check.winningShape && check.hasYaku ? check : null;
}

/** [C1][C4][RS-W1] 荣和候选是否合法——振听禁荣和（含 Chankan 场景，isChankan 由调用方传入） */
export function canDeclareRon(
  state: MahjongState,
  seat: number,
  winTile: TileId,
  isChankan: boolean
): WinCheck | null {
  if (isFuriten(state.furiten[seat])) return null;
  const check = checkWin(state, { seat, winTile, tsumo: false, isChankan, ippatsu: state.riichi[seat].ippatsuAlive });
  return check.winningShape && check.hasYaku ? check : null;
}

// ─────────────────────────────────────────────────────────────────────────
// C2/C3　振听三类的维护 —— 舍张振听（结构性，随牌河/听牌重算）+ 同巡/见逃（事件驱动）
// ─────────────────────────────────────────────────────────────────────────

/** [RS-R1 舍张振听] 自家听牌张集合是否与自家牌河有交集——每次牌河或手牌结构变化后重算 */
export function recomputeSelfDiscardFuriten(waits: readonly TileType[], ownDiscards: readonly Discard[]): boolean {
  if (waits.length === 0) return false;
  const discardedTypes = new Set(ownDiscards.map((d) => typeOf(d.tile)));
  return waits.some((w) => discardedTypes.has(w));
}

/** 供 transition() 在"手牌结构可能已变化"的时点（摸牌后、打牌后、副露/杠后）调用，重算 bySelfDiscard。
 *  只重算这一项；sameGoAround/permanent 是事件驱动的，不在本函数的职责内（见下方两个 setter）。 */
export function refreshFuriten(
  f: FuritenState,
  hand: readonly TileId[],
  melds: readonly StateMeld[],
  discards: readonly Discard[]
): FuritenState {
  const waits = waitingTiles(handCounts(hand), toTypeMelds(melds));
  return { ...f, bySelfDiscard: recomputeSelfDiscardFuriten(waits, discards) };
}

/**
 * [RS-R1 同巡振听][J3，`DEC-048`] 自家下次摸牌**或鸣牌**时清除——EMA2016 §3.4.5
 * "ends when the player draws or claims a tile"。调用点：① 活牌/岭上摸牌（`drawOrExhaust`
 * 等）；② 本家作为副露方成立碰/吃/大明杠时（`applyPonOrChi`/`applyDaiminkan`，对副露方
 * 自己的 `FuritenState` 调用）。暗杠/加杠不单独调用——杠的合法性前置条件要求紧邻自己
 * 当次 Act 阶段的摸牌，该次摸牌已经走①清除过，杠动作本身不产生第二次独立的清除时机
 * （见 `TASK-004-rule-event-timing.md` §1.6 的推导记录）。函数名不再带"OnDraw"后缀，
 * 因为触发面已扩大到"摸牌或鸣牌"，旧名字面已不准确（M6）。
 */
export function clearSameGoAround(f: FuritenState): FuritenState {
  return { ...f, sameGoAround: false };
}

/**
 * [C3][RS-R2][INV-B4] `apply(state, Pass)` 在弃牌完成本家和牌形时的副作用——这是 M4 的直接考点。
 * 【固定，RS-R4 第 4 条，`DEC-048` J2 改判】是否触发振听只看"这张牌是否完成本家和牌形"，
 * 与"是否有役"无关——EMA2016 §3.4.5 "temporarily furiten, even if the passed tile gives
 * him no yaku"。调用方必须用 `completesWinningShape(...)`（不是 `canDeclareRon(...)`，后者
 * 还要求有役且当前未振听）判断是否该调用本函数。立直中放弃 → 永久；非立直 → 同巡。
 */
export function applyPassOnRon(f: FuritenState, riichiDeclared: boolean): FuritenState {
  return riichiDeclared ? { ...f, permanent: true } : { ...f, sameGoAround: true };
}

/**
 * [J2，`DEC-048`] 该弃牌 / 加杠张是否完成本家和牌形——不检查有役与否，也不检查当前是否
 * 已振听（振听状态本身正是由这个判定的历史结果驱动的，不能反过来依赖它）。
 * 是"这次放弃是否构成见逃"的唯一依据（RS-R4 第 4 条）；与 `canDeclareRon` 的区别：
 * 后者额外要求 `hasYaku` 与 `¬isFuriten`，回答的是"现在能不能真的荣和"，不是本函数
 * 回答的"这张牌本身是不是一个和了机会"。
 */
export function completesWinningShape(state: MahjongState, seat: number, winTile: TileId, isChankan: boolean): boolean {
  const check = checkWin(state, { seat, winTile, tsumo: false, isChankan, ippatsu: state.riichi[seat].ippatsuAlive });
  return check.winningShape;
}
