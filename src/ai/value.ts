// src/ai/value.ts —— B 层：value 轴（TASK-028 §1.2；AI_DESIGN AI-2.2 v0）
//
// 纯函数，只读 MahjongPlayerView（INV-A2）：一个弃牌候选"打出后手牌的期望打点"，归一化到 [0,1]。
// 听牌 → 对每个待牌精确求值（decompose + scoreHand，荣和口径、里宝牌不计），按剩余枚数加权；
// 未听牌 → 只用确定量（宝牌 + 赤宝牌 + 门清立直潜力），不含 expectedYakuHan（形状推定役，S6）。
// 规则配置不在 PlayerView 内：S5 固定规则集，取 DEFAULT_RULE_CONFIG（DEC-097 ▢-2，DEC-068 M2）。
// 三个常量是 v0 手工值，未经自举（TD-A46）。
// TASK-037：听牌求值可选自摸口径（tsumo，缺省 false ＝ 荣和，现行调用路径与结果逐位不变）——只供 ev 路径的振听候选用（§1.4）。
// TASK-038 §1.6：expectedBaseOfDiscard 返回未归一化、未夹取的 E[base]（只供 ev 的 G）；valueOfHand ＝ min(1, 它 / VALUE_NORM)，linear 结果逐位不变。

import { decompose } from '../families/mahjong/decompose.js';
import { waitingTiles } from '../families/mahjong/hand.js';
import { TILES_PER_KIND, TileId, TileType } from '../families/mahjong/types.js';
import { MahjongPlayerView, remainingCounts } from '../families/mahjong/view.js';
import { computeBaseScore, scoreHand } from '../ruleset/riichi/score.js';
import { DEFAULT_RULE_CONFIG, WinContext } from '../ruleset/riichi/types.js';
import { countAka, countDoraHits, handCounts, toTypeMelds } from '../ruleset/riichi/winLegality.js';

/** 未听牌粗估用的符数（v0 手工） */
export const FU_ESTIMATE = 30;
/** 归一化分母：满贯基本点（v0 手工） */
export const VALUE_NORM = 2000;

/** 门清立直潜力：门清时按立直 1 番计 */
const RIICHI_POTENTIAL_HAN = 1;

/** 去掉手牌里的一张（按 TileId），不改入参 */
export function handAfterDiscard(view: MahjongPlayerView<unknown>, tile: TileId): TileId[] {
  const i = view.ownHand.indexOf(tile);
  return i < 0 ? [...view.ownHand] : [...view.ownHand.slice(0, i), ...view.ownHand.slice(i + 1)];
}

/** 一个不是赤牌的实例 id（每种牌最后一张；赤五只占第一个槽）——和牌张的 TileId 占位，赤宝牌由持有牌计，荣和牌不计 */
function plainInstanceOf(t: TileType): TileId {
  return t * TILES_PER_KIND + (TILES_PER_KIND - 1);
}

export function isDealerSeat(view: MahjongPlayerView<unknown>): boolean {
  return view.seatWinds[view.seat] === Math.min(...view.seatWinds);
}

/**
 * 由 view 构造 WinContext（§1.2）：荣和（tsumo 缺省 false；true ＝ 自摸口径，TASK-037 §1.4）、无里宝牌、保守取 doubleRiichi/ippatsu/岭上/海底/天地和 = false。
 * hand 是和牌张之外的暗手牌（13 张等价）。
 */
export function winContextFromView(view: MahjongPlayerView<unknown>, hand: readonly TileId[], winTile: TileType, riichiDeclared: boolean, tsumo = false): WinContext {
  const winId = plainInstanceOf(winTile);
  return {
    menzen: view.ownMelds.every((m) => m.concealed),
    tsumo,
    isDealer: isDealerSeat(view),
    seatWind: view.seatWinds[view.seat],
    roundWind: view.roundWind,
    winTile,
    riichiDeclared,
    doubleRiichi: false,
    ippatsu: false,
    isRinshan: false,
    isChankan: false,
    isHaitei: false,
    isHoutei: false,
    isFirstGoAround: false,
    noCallsYet: false,
    ron: !tsumo,
    doraCount: countDoraHits(hand, view.ownMelds, winId, view.doraIndicators),
    uraDoraCount: 0,
    akaCount: countAka(hand, view.ownMelds, winId, DEFAULT_RULE_CONFIG.akaDora),
    config: DEFAULT_RULE_CONFIG,
  };
}

/** 听牌：Σ remaining[w]·base(w) / Σ remaining[w]（无役的待牌 base=0；全部待牌已见满 → 0） */
function tenpaiExpectedBase(view: MahjongPlayerView<unknown>, hand: readonly TileId[], riichi: boolean, tsumo: boolean): number {
  const counts13 = handCounts(hand);
  const melds = toTypeMelds(view.ownMelds);
  const remaining = remainingCounts(view);
  let weighted = 0;
  let total = 0;
  for (const w of waitingTiles(counts13, melds)) {
    if (remaining[w] <= 0) continue;
    const counts14 = counts13.slice();
    counts14[w] += 1;
    const ev = scoreHand(decompose(counts14, melds, w), winContextFromView(view, hand, w, riichi, tsumo));
    weighted += remaining[w] * (ev ? ev.base : 0);
    total += remaining[w];
  }
  return total > 0 ? weighted / total : 0;
}

/** 未听牌：确定量——手中已持有的宝牌/赤宝牌 + 门清立直潜力，代入 FU_ESTIMATE */
function estimatedBase(view: MahjongPlayerView<unknown>, hand: readonly TileId[], riichi: boolean): number {
  const [first, ...rest] = hand; // 取一张充当"和牌张"位，使计数函数覆盖全部持有牌
  const dora = countDoraHits(rest, view.ownMelds, first, view.doraIndicators);
  const aka = countAka(rest, view.ownMelds, first, DEFAULT_RULE_CONFIG.akaDora);
  const menzen = view.ownMelds.every((m) => m.concealed);
  const potential = menzen || riichi ? RIICHI_POTENTIAL_HAN : 0;
  const han = dora + aka + potential;
  return han === 0 ? 0 : computeBaseScore(han, FU_ESTIMATE, 0, DEFAULT_RULE_CONFIG).base; // 一番都没有（副露无宝牌）→ 无确定打点
}

/** 一手（13 张等价）牌的期望基本点 E[base]（未归一化、不夹取）：shantenAfter 0 ⇒ 听牌精确求值，否则粗估。riichi/tsumo 同 valueOfHand */
export function expectedBaseOfHand(view: MahjongPlayerView<unknown>, hand: readonly TileId[], riichi: boolean, shantenAfter: number, tsumo = false): number {
  const declared = riichi || view.riichi[view.seat].declared;
  return shantenAfter === 0 ? tenpaiExpectedBase(view, hand, declared, tsumo) : estimatedBase(view, hand, declared);
}

/** 一手（13 张等价）牌的 value ∈ [0,1]：shantenAfter 为该手牌的向听（0 ⇒ 听牌，精确求值；否则粗估）。riichi：按已/将宣立直计立直役；tsumo：听牌求值取自摸口径（未听牌粗估不受影响） */
export function valueOfHand(view: MahjongPlayerView<unknown>, hand: readonly TileId[], riichi: boolean, shantenAfter: number, tsumo = false): number {
  return Math.min(1, expectedBaseOfHand(view, hand, riichi, shantenAfter, tsumo) / VALUE_NORM);
}

/**
 * 弃牌候选的 value ∈ [0,1]。shantenAfter 由 A 层给出（已算过，不重复）：0 ⇒ 听牌，精确求值；否则粗估。
 * 立直变体与非立直变体各算各的（riichi 影响立直役）。
 */
export function valueOfDiscard(view: MahjongPlayerView<unknown>, tile: TileId, riichi: boolean, shantenAfter: number, tsumo = false): number {
  return valueOfHand(view, handAfterDiscard(view, tile), riichi, shantenAfter, tsumo);
}

/** 弃牌候选的未夹取 E[base]（TASK-038 §1.6，只供 ev 的 G）：打出 tile 后的手牌按 expectedBaseOfHand 求值 */
export function expectedBaseOfDiscard(view: MahjongPlayerView<unknown>, tile: TileId, riichi: boolean, shantenAfter: number, tsumo = false): number {
  return expectedBaseOfHand(view, handAfterDiscard(view, tile), riichi, shantenAfter, tsumo);
}
