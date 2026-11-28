// src/ai/danger.ts —— C 层：exposure 轴（TASK-027 §1.4；AI_DESIGN AI-2.3 readDepth 1）
//
// 纯函数，只读 MahjongPlayerView（INV-A2）：牌河、副露、立直状态、风位均为公开信息，他家手牌不在其中。
// readDepth 1 的 sujiState 只有"现物 / 无筋"两档（不区分筋/壁，保守取最危险档）；
// readDepth 2（TASK-028 §1.4）加筋 / 壁·片筋两档，优先序 现物 > 筋 > 壁·片筋 > 无筋；不含立直后通し牌与读牌河（readDepth 3）。
// TASK-073 §1.6：dealInProbability / exposureOf 收可选 safeAgainst（川式：他家定缺门的牌对该家危险度 0）；缺省逐位不变。
// TASK-084 §1.4：dangerAgainst / dealInProbability / exposureOf 收可选 oppStateOverride（血流：锁牌对手取 Riichi 档）；返回 null 或不给 ⇒ oppStateOf，缺省逐位不变。

import { Suit, TileType, rankOf, suitOf, typeOf } from '../families/mahjong/types.js';
import { remainingCounts, type MahjongPlayerView } from '../families/mahjong/view.js';
import type { Seat } from '../platform/seat.js';
import { OppState, SujiState, TileClass, TurnBucket, dangerIndex } from './dangerTable.js';
import { DANGER_MODEL_V0, dangerIndexV1, seenBinOf, type DangerModel } from './dangerTable.v1.js';

/** 巡目桶上界（含）：第 1–6 巡 Early，7–11 Mid，12–15 Late，其后 Final */
const TURN_EARLY_MAX = 6;
const TURN_MID_MAX = 11;
const TURN_LATE_MAX = 15;

const MELDS_HEAVY = 2;
const MELDS_LIGHT = 1;

/** 除自己外、未退出本局的座位 */
export function opponentSeats(view: MahjongPlayerView<unknown>): Seat[] {
  const out: Seat[] = [];
  for (let s = 0; s < view.discards.length; s++) if (s !== view.seat && !view.finished[s]) out.push(s);
  return out;
}

/** 立直 ＞ 副露≥2 ＞ 副露1 ＞ 门清无动作；暗杠不破坏门清，不计副露 */
export function oppStateOf(view: MahjongPlayerView<unknown>, opp: Seat): OppState {
  if (view.riichi[opp].declared) return OppState.Riichi;
  const open = view.melds[opp].filter((m) => !m.concealed).length;
  if (open >= MELDS_HEAVY) return OppState.Melds2;
  if (open >= MELDS_LIGHT) return OppState.Melds1;
  return OppState.Closed;
}

const NUMBER_RANK_CLASS: readonly TileClass[] = [
  TileClass.Rank19,
  TileClass.Rank28,
  TileClass.Rank37,
  TileClass.Rank46,
  TileClass.Rank5,
];

/** 字牌：三元牌 ∨ 场风 ∨ 该对手自风 → 役牌，否则客风；数牌按到端点的距离分档 */
export function tileClassOf(type: TileType, view: MahjongPlayerView<unknown>, opp: Seat): TileClass {
  const suit = suitOf(type);
  if (suit === Suit.Dragon) return TileClass.HonorYaku;
  if (suit === Suit.Wind) return type === view.roundWind || type === view.seatWinds[opp] ? TileClass.HonorYaku : TileClass.HonorPlain;
  const rank = rankOf(type);
  const fromEdge = Math.min(rank, 10 - rank) - 1; // 1·9 → 0 … 5 → 4
  return NUMBER_RANK_CLASS[fromEdge];
}

/** 自家牌河长度 + 1 ≈ 当前巡目（全桌同步推进）。view.turn 是全局摸牌计数（mappings.ts TD-A25），不是每家巡目 */
export function turnBucketOf(view: MahjongPlayerView<unknown>): TurnBucket {
  const turnNo = view.discards[view.seat].length + 1;
  if (turnNo <= TURN_EARLY_MAX) return TurnBucket.Early;
  if (turnNo <= TURN_MID_MAX) return TurnBucket.Mid;
  if (turnNo <= TURN_LATE_MAX) return TurnBucket.Late;
  return TurnBucket.Final;
}

/** 筋：同花色点数差 3 */
const SUJI_DISTANCE = 3;
/** 两面形一侧需要的相邻牌数（t±1、t±2） */
const RYANMEN_SIDE_TILES = 2;
const RANK_MIN = 1;
const RANK_MAX = 9;

/** 数牌 type 的筋配对牌：rank 1–3 只有 +3，7–9 只有 −3，4–6 两个都有 */
function sujiPartners(type: TileType): TileType[] {
  const rank = rankOf(type);
  const out: TileType[] = [];
  if (rank - SUJI_DISTANCE >= RANK_MIN) out.push(type - SUJI_DISTANCE);
  if (rank + SUJI_DISTANCE <= RANK_MAX) out.push(type + SUJI_DISTANCE);
  return out;
}

/** 以 type 为待牌的两面形，dir 一侧（−1 左 / +1 右）的状态：open 可能 · structural 该侧位置不存在（端牌固有，已体现在 T2 base 因子里） · wall 所需两张之一已见满（真壁） */
type SideState = 'open' | 'structural' | 'wall';
function ryanmenSide(type: TileType, dir: -1 | 1, remaining: Int8Array): SideState {
  const rank = rankOf(type);
  let wall = false;
  for (let k = 1; k <= RYANMEN_SIDE_TILES; k++) {
    const r = rank + dir * k;
    if (r < RANK_MIN || r > RANK_MAX) return 'structural';
    if (remaining[type + dir * k] === 0) wall = true;
  }
  return wall ? 'wall' : 'open';
}

/** readDepth ≥ 2 的筋/壁判定：数牌才有；返回最安全的适用档（Suji ＞ Kabe ＞ NoSuji） */
function sujiOrKabe(view: MahjongPlayerView<unknown>, opp: Seat, type: TileType, remaining: Int8Array): SujiState {
  if (suitOf(type) >= Suit.Wind) return SujiState.NoSuji;
  const partners = sujiPartners(type);
  const inRiver = partners.filter((p) => view.discards[opp].some((d) => typeOf(d.tile) === p)).length;
  const sides = [ryanmenSide(type, -1, remaining), ryanmenSide(type, 1, remaining)];
  const walls = sides.filter((s) => s === 'wall').length;
  const dead = sides.filter((s) => s !== 'open').length;
  // 结构性不可能本身不降档（TASK-028 §7.7：已被 T2 base 因子体现，再折扣是重复计分）；须至少一侧是真壁
  if (inRiver === partners.length || (dead === RYANMEN_SIDE_TILES && walls > 0)) return SujiState.Suji;
  return inRiver > 0 || walls > 0 ? SujiState.Kabe : SujiState.NoSuji;
}

/** 现物（含被鸣走的，INV-D7）→ readDepth 2 起的筋/壁·片筋 → 无筋（remaining 为 null ＝ readDepth 1 口径）。TASK-038 采集器按 rd2 口径调用 */
export function sujiStateOf(view: MahjongPlayerView<unknown>, opp: Seat, type: TileType, remaining: Int8Array | null): SujiState {
  if (view.discards[opp].some((d) => typeOf(d.tile) === type)) return SujiState.Genbutsu;
  return remaining === null ? SujiState.NoSuji : sujiOrKabe(view, opp, type, remaining);
}

/** type 在 view 中的可见张数：自家手牌 + 全部牌河 + 全部副露（被鸣走的牌留在牌河，INV-D7，故副露里的 calledTile 不再计；不调 remainingCounts——TD-A47、readDepth 1 不付其成本）。INV-D2：只用可见信息 */
export function visibleCopies(view: MahjongPlayerView<unknown>, type: TileType): number {
  let n = 0;
  for (const id of view.ownHand) if (typeOf(id) === type) n++;
  for (const ds of view.discards) for (const d of ds) if (typeOf(d.tile) === type) n++;
  for (const ms of view.melds) for (const m of ms) for (const id of m.tiles) if (id !== m.calledTile && typeOf(id) === type) n++;
  return n;
}

/** 对手状态档的覆盖（TASK-084 §1.4，只血流：锁牌对手 ⇒ OppState.Riichi）；返回 null ＝ 用 oppStateOf */
export type OppStateOverride = (opp: Seat) => OppState | null;

/** 打出 type 被 opp 荣和的危险度 ∈ [0,1)；readDepth 缺省 1（现物/无筋两档）；remaining 仅 readDepth ≥ 2 用，可由调用方复用；model 缺省 v0（TASK-028e：v1 经此参数接入）；oppStateOverride 见 TASK-084 §1.4 */
export function dangerAgainst(
  view: MahjongPlayerView<unknown>,
  opp: Seat,
  type: TileType,
  readDepth: number = 1,
  remaining: Int8Array | null = readDepth >= 2 ? remainingCounts(view) : null,
  model: DangerModel = DANGER_MODEL_V0,
  oppStateOverride?: OppStateOverride,
): number {
  const suji = sujiStateOf(view, opp, type, readDepth >= 2 ? remaining : null);
  const tileClass = tileClassOf(type, view, opp);
  const oppState = oppStateOverride?.(opp) ?? oppStateOf(view, opp); // 对手状态档不受 readDepth 门控（TASK-084 §1.8）
  const turn = turnBucketOf(view);
  if (!model.seenAware) return model.table[dangerIndex(tileClass, suji, oppState, turn)];
  // 可见张数档只对字牌有意义（数牌的壁已由 Kabe 档承担），数牌恒取档 0——与 v1 表"数牌各档同值"一致，且省掉计数
  const seen = suitOf(type) >= Suit.Wind ? seenBinOf(visibleCopies(view, type)) : 0;
  return model.table[dangerIndexV1(tileClass, suji, oppState, turn, seen)];
}

/** n 家都取表内最大危险度时的"至少一家和牌"概率——exposure 的归一化分母（由表推出） */
export function exposureNorm(opponentCount: number, model: DangerModel = DANGER_MODEL_V0): number {
  return 1 - (1 - model.maxSingle) ** opponentCount;
}

/** 牌种 type 对对手 opp 是否绝对安全（TASK-073 §1.6：川式他家定缺门；缺省不给 ＝ 现行路径） */
export type SafeAgainst = (opp: Seat, type: TileType) => boolean;

/** 打出 type 后"至少一家荣和"的原始概率 P = 1 − Π(1 − danger_opp)（未归一，单位概率；D 层用） */
export function dealInProbability(
  view: MahjongPlayerView<unknown>,
  type: TileType,
  readDepth: number = 1,
  remaining?: Int8Array,
  model: DangerModel = DANGER_MODEL_V0,
  safeAgainst?: SafeAgainst,
  oppStateOverride?: OppStateOverride,
): number {
  const rem = readDepth >= 2 ? (remaining ?? remainingCounts(view)) : null;
  let safe = 1;
  for (const opp of opponentSeats(view)) {
    if (safeAgainst?.(opp, type)) continue; // TASK-073 §1.6：该家绝对安全 ⇒ 危险度 0，不查表
    safe *= 1 - dangerAgainst(view, opp, type, readDepth, rem, model, oppStateOverride);
  }
  return 1 - safe;
}

/** exposure ∈ [0,1]：P 按满桌最危险情形归一化并夹取 */
export function exposureOf(
  view: MahjongPlayerView<unknown>,
  type: TileType,
  readDepth: number = 1,
  remaining?: Int8Array,
  model: DangerModel = DANGER_MODEL_V0,
  safeAgainst?: SafeAgainst,
  oppStateOverride?: OppStateOverride,
): number {
  const norm = exposureNorm(view.discards.length - 1, model);
  return Math.min(1, dealInProbability(view, type, readDepth, remaining, model, safeAgainst, oppStateOverride) / norm);
}
