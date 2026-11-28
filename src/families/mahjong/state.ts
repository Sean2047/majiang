// src/families/mahjong/state.ts
// TASK-001b CREATES #1 — G1-G7：局面状态模型（Round 级，DATA_MODEL_v0.4.md §3-5）
//
// 依据：DATA_MODEL_v0.4.md DM-3.1/3.2（WallLayout/WallState）· DM-4.1-4.8（MahjongState 全套）·
//       DM §5（DerivedCache）· ADR-024 G1/G2/G3/G4/G5（并集预留字段的原始依据）
//
// ★ 本文件的 Meld 是 DATA_MODEL DM-4.4 定义的「状态模型 Meld」（TileId 实例 + 来源信息），
// 与 src/core/types.ts 已有的 Meld（decompose 输入投影，TileType 计数、无来源）不是同一个类型，
// 两者同名不同形是刻意的分层结果，见 types.ts 对应位置的注释。本文件内部不 import types.ts 的 Meld。

import { TileId, TileType, TileMask, RuleConfig } from './types.js';
import { Seat } from '../../platform/seat.js';
import { Action } from './actions.js';
// Settlement 的权威定义在 src/core/actions.ts（逐字搬自 docs/contracts/action-and-event.ts）；
// 这里 re-export 供 GameResult 使用，避免 Phase.Ended.result 与 actions.ts 出现两份 Settlement 定义。
export type { Settlement } from './actions.js';
import type { Settlement } from './actions.js';

// ─────────────────────────────────────────────────────────────────────────
// G1　牌墙（DM-3.1）
// ─────────────────────────────────────────────────────────────────────────

/** [DM-3.1][INV-D12] 牌墙布局参数——136/52/121/122/127/132 等常量一律来自本类型的实例，不得硬编码 */
export interface WallLayout {
  readonly total: number; // 108（四川）/ 136（立直）/ 144（台湾·港式）
  readonly dealtCount: number; // 52（13×4）/ 64（16×4）
  readonly deadWallSize: number; // 14（立直）/ 0（其余三套）
  /** 补牌来源：王牌岭上（立直）/ 活牌尾部（港式 RH-T2）/ 活牌首部（川式 SC-15 ①，TASK-055 F7 只扩类型） */
  readonly replacementSource: 'deadWall' | 'liveTail' | 'liveHead';
  readonly replacementSlots: number; // 岭上张数；liveTail / liveHead 时为 0
  readonly doraIndicatorSlots: number; // 5 / 0
  readonly uraDoraSlots: number; // 5 / 0
  /** [TASK-055 §1.3，DEC-199 ▢-3] 永不摸到的保留张数（台式留牌 16）；立直 0。可摸张数扣除它，见 wallRemaining */
  readonly reserveCount: number;
}

/** [DM-3.1] 立直的具体布局数值——本文件内唯一允许出现这些数字字面量的地方（INV-D12 的落点） */
export const RIICHI_WALL_LAYOUT: WallLayout = {
  total: 136,
  dealtCount: 52,
  deadWallSize: 14,
  replacementSource: 'deadWall',
  replacementSlots: 4,
  doraIndicatorSlots: 5,
  uraDoraSlots: 5,
  reserveCount: 0,
};

/**
 * [RH-T1/T2][TASK-057 §1.1] 港式的布局数值：144 张含花牌、无王牌区，补牌（补花、杠后）取活牌尾部（liveTail），
 * 与正常摸牌共用同一段活牌；无宝牌、无留牌。本文件是这些数字字面量唯一允许出现的地方（INV-D12）。
 */
export const MACAU_WALL_LAYOUT: WallLayout = {
  total: 144,
  dealtCount: 52,
  deadWallSize: 0,
  replacementSource: 'liveTail',
  replacementSlots: 0,
  doraIndicatorSlots: 0,
  uraDoraSlots: 0,
  reserveCount: 0,
};

/**
 * [RT-T1/T2][TASK-064 §1.1] 台式的布局数值：144 张含花牌、配牌 16 × 4、无王牌区，补牌（补花、杠后）取活牌尾部（liveTail）；
 * 留牌 16 永不摸到（可摸张数经 wallRemaining 扣除；初始可摸 ＝ 143 − 65 + 1 − 16 ＝ 63）。本文件是这些数字字面量唯一允许出现的地方（INV-D12）。
 */
export const TAIWAN_WALL_LAYOUT: WallLayout = {
  total: 144,
  dealtCount: 64,
  deadWallSize: 0,
  replacementSource: 'liveTail',
  replacementSlots: 0,
  doraIndicatorSlots: 0,
  uraDoraSlots: 0,
  reserveCount: 16,
};

/**
 * [RC-T1/T2][TASK-071 §1.1] 川式的布局数值：108 张（万筒条 27 种 × 4，无字牌、无花牌）、配牌 13 × 4、无王牌区、无留牌，
 * 杠后补牌取活牌首部（liveHead，SC-15 ①：与正常摸牌同一端）；初始可摸 ＝ 107 − 53 + 1 ＝ 55。本文件是这些数字字面量唯一允许出现的地方（INV-D12）。
 */
export const SICHUAN_WALL_LAYOUT: WallLayout = {
  total: 108,
  dealtCount: 52,
  deadWallSize: 0,
  replacementSource: 'liveHead',
  replacementSlots: 0,
  doraIndicatorSlots: 0,
  uraDoraSlots: 0,
  reserveCount: 0,
};

/** [DM-3.1] 王牌宝牌指示牌起始索引 = total − deadWallSize（立直：122） */
export function doraStart(layout: WallLayout): number {
  return layout.total - layout.deadWallSize;
}

/** [DM-3.1] 里宝牌指示牌起始索引（立直：127） */
export function uraStart(layout: WallLayout): number {
  return doraStart(layout) + layout.doraIndicatorSlots;
}

/** [DM-3.1] 岭上牌起始索引（立直：132） */
export function kanStart(layout: WallLayout): number {
  return layout.total - layout.replacementSlots;
}

export interface WallState {
  readonly layout: WallLayout; // init 后永不修改
  readonly tiles: readonly TileId[]; // 长度 = layout.total，init 后永不修改
  drawHead: number;
  /** liveTail（港式）：补牌取 tiles[liveEnd] 后 liveEnd−−（摸牌端与补牌端共用一段活牌，TASK-057 §1.5） */
  liveEnd: number;
  kanCount: number; // 0–layout.replacementSlots（liveTail 恒 0：补牌不经岭上槽）
  doraRevealed: number; // 1–layout.doraIndicatorSlots（无宝牌的布局恒 0）
}

/** [DM-3.1] 可摸张数 = liveEnd − drawHead + 1 − reserveCount（立直 reserveCount 0，初始 70；TASK-055 §1.3） */
export function wallRemaining(w: WallState): number {
  return w.liveEnd - w.drawHead + 1 - w.layout.reserveCount;
}

// ─────────────────────────────────────────────────────────────────────────
// G2　Meld（状态模型；DM-4.4）
// ─────────────────────────────────────────────────────────────────────────

/**
 * [DM-4.4] 已鸣副露的状态模型表示——TileId 实例 + 来源信息，供符计算 / 食い替え / 包牌三处规则消费。
 * fromSeat/calledTile 是三处规则的必需输入，非显示装饰（RS-U3 符计算 / RS-M2 食い替え / TD-R1 包牌）。
 */
export interface Meld {
  kind: 'chi' | 'pon' | 'kan';
  /** 暗杠 true——决定是否破坏门清、符计算明杠暗杠口径 */
  concealed: boolean;
  tiles: TileId[];
  /** 暗杠为 null */
  fromSeat: Seat | null;
  /** 具体哪一张是鸣来的 */
  calledTile: TileId | null;
  /** 加杠追加的那张，抢杠判定用 */
  addedTile: TileId | null;
}

// ─────────────────────────────────────────────────────────────────────────
// G3　Discard（DM-4.5）
// ─────────────────────────────────────────────────────────────────────────

/**
 * [DM-4.5]【固定】被鸣走的牌必须保留在打牌者的牌河记录中，只置 calledBy，不得删除（INV-D7）。
 * 删除的后果：AI 会在自己打过的牌上荣和，且该缺陷仅在发生过鸣牌之后出现，随机测试很难撞上。
 */
export interface Discard {
  tile: TileId;
  turn: number;
  calledBy: Seat | null;
  isRiichiTile: boolean;
  /** 摸切 true / 手切 false —— AI 读牌用 */
  tsumogiri: boolean;
}

// ─────────────────────────────────────────────────────────────────────────
// G4　RiichiState / FuritenState（DM-4.6）
// ─────────────────────────────────────────────────────────────────────────

export interface RiichiState {
  declared: boolean;
  isDouble: boolean;
  turnDeclared: number;
  /** 鸣牌发生时置 false */
  ippatsuAlive: boolean;
}

/**
 * [DM-4.6]【固定】permanent 一旦置位，本局内任何路径不得清除（INV-B4 的存储形式）。
 * bySelfDiscard 严格说是派生量，因清除时机与另两者耦合，置于权威状态内统一维护——
 * 代价是必须纳入 DerivedCache 重建校验（INV-D5）。
 */
export interface FuritenState {
  /** 派生自 牌河 ∩ 听牌张 */
  bySelfDiscard: boolean;
  /** 同巡，自家摸牌时清除 */
  sameGoAround: boolean;
  /** 见逃永久振听，本局不清除 */
  permanent: boolean;
}

// ─────────────────────────────────────────────────────────────────────────
// G5　Phase（DM-4.7）—— δ 是纯 reducer，一张打牌引发的多家响应过程本身有状态，须显式表达
// ─────────────────────────────────────────────────────────────────────────

/**
 * [DM-4.7][ADR-023]【OPEN_DECISIONS E1 解决后新增】δ 的定义域是 `S × A → S`（字面意义，
 * 不带独立 seat 参数——DM-4.7 与 ADR-023 几乎逐字重复"同时性体现在谁都看不见别人提交了
 * 什么，不体现在 δ 的签名上"）。当一次提交需要携带"是谁提交的"，seat 信息装进 A 本身，
 * 走这个信封类型——与 Phase.Respond/Collect 里已有的 `declared` 惯用形状同源，本次把它
 * 提成命名类型，供 mappings.ts 的 δ 签名复用，不再各自写一份匿名对象类型。
 */
export interface ActionEnvelope {
  seat: Seat;
  action: Action;
}

export type Phase =
  | { t: 'Deal' }
  | { t: 'Draw'; seat: Seat }
  | { t: 'Act'; seat: Seat; drawn: TileId | null }
  | {
      t: 'Respond';
      discarder: Seat;
      tile: TileId;
      pending: Seat[];
      declared: ActionEnvelope[];
    }
  | {
      t: 'Chankan';
      kanSeat: Seat;
      tile: TileId;
      pending: Seat[];
      /** [TASK-005，`DEC-051` 授权] 与 `Respond`/`Collect` 同一惯用形状——头跳裁决（RS-M4）
       *  需要在 `pending` 清空前累积已声明的响应，不能像旧版那样第一个 Ron 就立即结算。 */
      declared: ActionEnvelope[];
    }
  // ── 并集预留（ADR-023）。立直中不可达，但 Phase 是可辨识联合，driver/UI/AI/replay 四处对它做
  //   穷尽匹配，因此四处必须在类型上处理它（走 throw new Error('unreachable') 即可）——
  //   现在加是加一个分支；落地后加是让四处穷尽匹配同时失效（M3 配套要求，不得以死代码为由删除）。
  | {
      t: 'Collect';
      kind: 'SwapThree' | 'DeclareVoid';
      pending: Seat[];
      declared: ActionEnvelope[];
    }
  | { t: 'Ended'; result: GameResult };

// ─────────────────────────────────────────────────────────────────────────
// G6　MahjongState（DM-4.0/4.1）—— Round 级；scores/dealer/roundWind/honba/riichiSticks
// 是 Match 级状态在本局的快照，局内不得直接修改（点数变化只通过 ρ → GameResult.settlements 表达）
// ─────────────────────────────────────────────────────────────────────────

/**
 * C ＝ 规则集配置类型（`DEC-181` ⑤）；X ＝ 规则集私有的局内状态（`ext`，`ADR-033`，`TASK-055` §1.1）。
 * 缺省 C/X 即立直（`RuleConfig` / `undefined`），旧写法 `MahjongState` 逐字不变。
 */
export interface MahjongState<C = RuleConfig, X = undefined> {
  wall: WallState;

  hands: TileId[][]; // [seat] 暗手牌
  melds: Meld[][]; // [seat] 副露
  discards: Discard[][]; // [seat] 牌河，有序

  phase: Phase;

  // ── 以下五项是 Match 级状态在本局的快照，由 RoundSetup 传入（DM-4.0 C2 修复）。
  //    【固定】局内不得直接修改这五项——点数变化只通过 ρ → GameResult.settlements 表达，
  //    由环境层的 advanceMatch 应用回 MatchState（INV-B12 可校验的前提）。
  roundWind: TileType;
  dealer: Seat;
  honba: number;
  riichiSticks: number;
  scores: number[];

  riichi: RiichiState[];
  furiten: FuritenState[];

  // ── 并集预留（ADR-024 G5）。立直中恒为默认值，不得删除。
  //    原【固定】"拒绝通用状态槽"已由 ADR-033 部分取代（TASK-055，DEC-199 ▢-2）：M1 的前提
  //    （两个以上真实实现）已满足，规则集私有状态改放下方有类型的 `ext: X`——仍拒绝
  //    ruleState: Record<string, unknown> 这类无类型槽。以下三个既有字段不动。
  finished: boolean[]; // 血战到底：已和牌但仍参与后续结算；立直中恒 false
  voidSuit?: (TileType | null)[]; // 四川定缺；立直中 undefined
  flowers?: TileType[][]; // 台湾/港式花牌计数；立直中 undefined

  seed: number; // = setup.seed
  turn: number;
  /**
   * [TASK-007 / DEC-053]`RuleConfig`（types.ts）现含 RULESET_riichi_v0.1.md §13 全部 14 项
   * 配置（`TD-A12` 已关闭）。其中 3 项（gameLength/agariYame/startPoints+returnPoints+uma）
   * 在 Round 引擎层无消费点——终局/顺位判定归环境层 `advanceMatch`（尚未实现），按 M3
   * 并集预留模式只声明字段、不产生 Round 内行为分支，见 `RuleConfig` 各字段注释。
   */
  config: C;
  /**
   * [ADR-033，TASK-055 §1.1] 规则集私有的局内状态，类型由各 `ruleset/<id>/types.ts` 定义（港式 `MacauExt` 等）；
   * 立直 `X = undefined`、恒 `undefined`。须结构化克隆安全（INV-D10），由各规则集的 cloneSafety 测试覆盖。
   */
  ext: X;
}

// ─────────────────────────────────────────────────────────────────────────
// G4(结算)　GameResult / Settlement（ADR-024 G4，权威定义在 docs/contracts/action-and-event.ts）
// ─────────────────────────────────────────────────────────────────────────

export interface GameResult {
  readonly settlements: readonly Settlement[]; // 立直中 length 恒为 1
}

// ─────────────────────────────────────────────────────────────────────────
// G7　DerivedCache（DATA_MODEL §5）—— 存在的唯一理由是性能（ADR-015），全部可从 MahjongState 完整重算
// ─────────────────────────────────────────────────────────────────────────

/**
 * 【固定】缓存不进 PlayerView。只有自家部分可经 analyze() 暴露；
 * winMask[other] 是他家听什么牌，泄露即作弊（INV-A2）。
 * ★ handCounts 按 DATA_MODEL §5 原文是**扁平**的单个 Int8Array（seatCount × 34），不是
 * 每座位一条 TileCounts 的数组——本文件第一版曾误写成 `TileCounts[]`，对照 DM 原文改回；
 * 维数固定 34（不是 TASK-002 的 42），因为这里只服务 shanten/winMask 两个只读前 34 项的
 * 消费方（INV-D11），花牌槽在这个缓存里从不需要。
 */
export interface DerivedCache {
  handCounts: Int8Array; // seatCount × 34，扁平
  winMask: TileMask[]; // [seat] 听牌张
  discardMask: TileMask[]; // [seat] 牌河出现过的种类（振听用）
  shanten: Int8Array; // [seat]
}
