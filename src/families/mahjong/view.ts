// src/families/mahjong/view.ts
// TASK-001b CREATES #2 — V1-V3：MahjongPlayerView / remainingCounts() / MahjongHandAnalysis
//
// 依据：DATA_MODEL_v0.4.md DM-6.1（PlayerView）· DM-6.2（剩余张数）· DM-6.3（HandAnalysis）

import { TileId, TileType, TILE_KIND_COUNT, TILES_PER_KIND, typeOf } from './types.js';
import { Seat } from '../../platform/seat.js';
import { Meld, Discard, FuritenState, GameResult } from './state.js';

// ─────────────────────────────────────────────────────────────────────────
// PublicRiichiState / PublicPhase
//
// ★★★ 已知未决，本任务的推导内容——不是直接抄录，须开发者确认 ★★★
// DATA_MODEL_v0.4.md DM-6.1 的 MahjongPlayerView 引用了 PublicRiichiState 与 PublicPhase
// 两个类型名，但 DM 全文（含 archive/DATA_MODEL_v0.3.md 的同一段）都没有给出它们的字段定义——
// 这是源文档本身的缺口，不是本次读漏。按 INV-A2（AI 只能通过 PlayerView 访问局面，且是
// 结构性保证，不是约定）的分量，本任务没有回避的余地，只能给出一个可论证的定义，同时把它
// 标注为待确认，不当作已冻结处理：
//
// - PublicRiichiState：RiichiState 的四个字段（declared/isDouble/turnDeclared/ippatsuAlive）
//   在真实麻将里全部是公开信息（立直宣言本身就是横放弃牌，人人可见；开发者复核确认这四项
//   均可从别处已公开信息导出——discards[seat] 的 isRiichiTile+turn 给出 declared/turnDeclared，
//   全桌 melds/discards 能推出立直前是否已有人鸣牌从而得到 isDouble，立直后是否发生鸣牌给出
//   ippatsuAlive），没有需要向他家隐藏的部分。
//   ★ 但**不写成 `type PublicRiichiState = RiichiState` 类型别名**——开发者复核指出：别名不会在
//   RiichiState 未来加字段时报错，明天若 RiichiState 加一个不公开字段，别名会静默跟着泄露，
//   且没有任何编译期信号。这与 DM-2.1/DM-4.1 一贯的「把约束做进编码，不靠自觉」是同一原则的
//   另一面，因此改成显式声明字段的 interface（字段内容目前与 RiichiState 逐字相同）。
// - PublicPhase：Phase（state.ts G5）里有两处私有信息，若原样暴露会直接违反 INV-A2：
//     · Act.drawn —— 自己刚摸到但还没打出的牌，对其他座位是隐藏信息
//     · Respond.declared / Collect.declared / Chankan.declared（`TASK-005`，`DEC-051` 授权
//       `Phase.Chankan` 加此字段后同理适用）—— 窗口尚未裁决时，其他座位已经私下声明了什么，
//       在裁决前不该被同窗口的其他等待者看到（否则会泄露"对手已经选了 Ron"这类决策先手信息）
//   因此 PublicPhase 是 Phase 去掉这三处字段后的版本，其余变体与字段不变。
//
// ✅ 已裁决（DEC-031，2026-09-23，OPEN_DECISIONS E3）：Respond/Collect 的 `pending: Seat[]`
// 填法定为「打牌者以外仍在局的固定座位集合」，不按 L 过滤——若按 L 过滤成「当前真有合法响应
// 的座位」，"在不在 pending 里"本身就会泄露该座位有没有对应搭子（现实麻将里不会提前知道对家
// 能不能碰），与 Act.drawn 是同一类风险。固定集合填法下，没有合法动作的座位由 driver 按固定
// 处理顺序自动裁定 Pass（不经 decide() 询问），pending 的收缩节奏只反映"处理到第几家"这个与
// 手牌无关的时序信息，不反映谁能响应，与 DATA_MODEL DM-4.7「pending 清空时才裁决」兼容。
// **因此 PublicPhase 保持现状，pending 字段原样暴露，不裁剪。** TASK-003 实现 δ/L 时必须按
// 本裁决的填法生成 pending，这是对该任务的约束，不是可选项。
// 边界（不改变结论）：若某座位已 finished[seat]===true（已退出本局），不计入 pending——这是
// "已不在游戏里"，不是"按 L 过滤"，两者性质不同。
//
// 这些类型只被 view.ts 消费，一旦确认有误，改动半径局限于本文件 + 未来 π 的实现，成本很低——
// 但请在正式实现 π（TASK-003 系列）之前明确确认，而不是让这个假设无声地固化下去。
// ─────────────────────────────────────────────────────────────────────────

/** 字段内容与 RiichiState 逐字相同，但显式声明为独立 interface——RiichiState 未来加字段时
 *  不会静默跟着泄露到这里，任何新增字段都需要一次显式决定是否也在此公开。 */
export interface PublicRiichiState {
  declared: boolean;
  isDouble: boolean;
  turnDeclared: number;
  ippatsuAlive: boolean;
}

export type PublicPhase =
  | { t: 'Deal' }
  | { t: 'Draw'; seat: Seat }
  | { t: 'Act'; seat: Seat } // drawn 字段已省略——见上方说明
  | { t: 'Respond'; discarder: Seat; tile: TileId; pending: Seat[] } // declared 已省略
  | { t: 'Chankan'; kanSeat: Seat; tile: TileId; pending: Seat[] } // declared 已省略
  | { t: 'Collect'; kind: 'SwapThree' | 'DeclareVoid'; pending: Seat[] } // declared 已省略
  | { t: 'Ended'; result: GameResult };

// ─────────────────────────────────────────────────────────────────────────
// TASK-010 — 共享可见性原语（OPEN_DECISIONS A10.2/A10.3：π 与 ProjectEvent 共享同一份
// 按 Seat 的可见性规则）。放在这里而非 ruleset 层，因为 ruleset/riichi 已合法依赖
// families/mahjong（如 mappings.ts 现有对 MahjongPlayerView 的导入），π 与 ProjectEvent
// 两个消费方都能直接导入，不产生新的跨层依赖边。
// ─────────────────────────────────────────────────────────────────────────

/** 'spectator' 可见全部（DEC-017，OPEN_DECISIONS A10.1）；否则只有该信息的所有者本人可见。 */
export function canSeeTile(owner: Seat, viewer: Seat | 'spectator'): boolean {
  return viewer === 'spectator' || viewer === owner;
}

/**
 * 自风推导（庄家恒为东）——`types.ts` RS-T1 编码 `27-30=z1-4(东南西北)`，非规则口径分支，是
 * 编码事实（TASK-010）。`seatCount` 必须传入而非写死 4（INV-D1）；此前没有任何生产代码需要
 * 这个计算（`RoundStarted` 事件的 `seatWinds` 字段从未被写入过），导出于此供 π 与未来 driver
 * 生成 `RoundStarted` 事件时共用，不得各自重新实现一份。
 */
export function seatWindsFor(dealer: Seat, seatCount: number): TileType[] {
  return Array.from({ length: seatCount }, (_, seat) => 27 + ((seat - dealer + seatCount) % seatCount));
}

// ─────────────────────────────────────────────────────────────────────────
// V1　MahjongPlayerView（DM-6.1）
// ─────────────────────────────────────────────────────────────────────────

/**
 * 【固定】不存在 `wall`、`hands[other]`、`uraDora`、`winMask[other]` 任何字段。
 * 这是 INV-A2 的结构性保证：AI 取不到，而非「约定不看」。
 */
export interface MahjongPlayerView<VX = undefined> {
  seat: Seat;
  ownHand: TileId[]; // 仅自己
  ownMelds: Meld[];
  melds: Meld[][]; // 所有人（公开）
  discards: Discard[][]; // 所有人（公开）
  doraIndicators: TileId[]; // 已翻开的
  wallRemaining: number; // 仅计数
  scores: number[];
  seatWinds: TileType[];
  roundWind: TileType;
  turn: number;
  honba: number;
  riichiSticks: number;
  riichi: PublicRiichiState[];
  finished: boolean[];
  ownFuriten: FuritenState; // 仅自己
  phase: PublicPhase;
  /** [TASK-055 §1.3，DEC-181 ④] 各座位已亮出的花牌（公开，港 / 台）；立直恒为 seatCount 个空数组 */
  flowers: TileType[][];
  /** [TASK-055 §1.3，DEC-199 ▢-3] 本局庄家（台式庄家与门风脱钩）；立直 ＝ MahjongState.dealer */
  dealer: Seat;
  /** [ADR-033，TASK-055 §1.1] 规则集私有的投影后信息，由各规则集的 π 构造；立直 `VX = undefined`、恒 `undefined` */
  ext: VX;
}

// ─────────────────────────────────────────────────────────────────────────
// V2　剩余张数由投影推导（DM-6.2）
// ─────────────────────────────────────────────────────────────────────────

/**
 * 【固定】签名只接受 PlayerView，不允许出现 MahjongState（INV-D8）。这使 INV-D2 由类型系统强制。
 * 观察者相关——自家手牌只有自己可见，故每家算出的结果不同。不是全局缓存。
 * ★ 字面量替换：DM-6.2 原文用 `34`/`4` 两处字面量，这里换成 TILE_KIND_COUNT/TILES_PER_KIND——
 * 数值不变，只是不在消费点重复硬编码（INV-D1）。花牌（TileType ≥ 34）不计入：本函数只统计
 * RS-T1 的 34 种牌，跟 TASK-002 decompose/hand/yaku 三层「只读前 34 项」（INV-D11）同一口径。
 */
export function remainingCounts(v: MahjongPlayerView<unknown>): Int8Array {
  const seen = new Int8Array(TILE_KIND_COUNT);
  for (const id of v.ownHand) seen[typeOf(id)]++;
  for (const ms of v.melds) for (const m of ms) for (const id of m.tiles) seen[typeOf(id)]++;
  // 被鸣走的牌（calledBy 置位）留在牌河（INV-D7）但已计入对应副露——只经副露计一次（TASK-028b §1.2）
  for (const ds of v.discards) for (const d of ds) if (d.calledBy === null) seen[typeOf(d.tile)]++;
  for (const id of v.doraIndicators) seen[typeOf(id)]++;
  const out = new Int8Array(TILE_KIND_COUNT);
  for (let t = 0; t < TILE_KIND_COUNT; t++) out[t] = TILES_PER_KIND - seen[t];
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// V3　MahjongHandAnalysis（DM-6.3）—— 麻将族私有类型，同时供玩家辅助显示与 AI 决策核心
// ─────────────────────────────────────────────────────────────────────────

/** 【固定】这是麻将族私有类型。platform 层只负责搬运，不理解其内容。 */
export interface MahjongHandAnalysis {
  shanten: number;
  waits: TileType[];
  remaining: Int8Array;
  discardOptions: Array<{
    tile: TileId;
    shantenAfter: number;
    waitsAfter: TileType[];
    /** 进张枚数：Σ 剩余张数（枚），t ∈ 进张种类（DEC-120 ③，TASK-032） */
    acceptanceCount: number;
    /** 进张种类数（DEC-120 ③ 只增字段：辅助显示的"听牌张"一格要的是种类数） */
    acceptanceKinds: number;
  }>;
  estimatedValue: number | null;
}
