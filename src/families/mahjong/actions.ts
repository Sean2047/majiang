// src/families/mahjong/actions.ts
// TASK-001b CREATES #3 — E1-E3：Action / GameEvent 全集，逐字搬自 docs/contracts/action-and-event.ts
//
// ★★★ 冻结契约（P2 共享资产）★★★
// 本文件的 Action / GameEvent / Settlement / HandWinner / MeldKind / ProjectEvent 六个类型
// 是 docs/contracts/action-and-event.ts（FROZEN，2026-09-19，tsc --strict 通过；v1.1 2026-10-22 TASK-055
// 增 FlowerRevealed 与庄家台字段语义注释，DEC-181 ④ / DEC-199 ▢-4；同版 TASK-056 补港式字段语义注释，DEC-204）的逐字搬入。
// 除下面「与原文件的唯一差异」一节所列的必要调整外，字段名、字段类型、变体数、注释内容
// 全部原样保留。Feature Task 只能填实现，不得新增或修改这两个联合的任何变体与字段；
// 变更须先记 DEC 再走专门的 micro-task（CLAUDE.md §9）。
//
// ── 与原文件的唯一差异（集成到真实类型系统，不是内容变更）──
// 原文件头部重新声明了 Seat/TileType/TileId/YakuId 四个「基础别名」，注释明确写着
// 「权威定义在 DATA_MODEL；此处复述仅为使本文件可独立解析」——即这四行本就不是冻结内容
// 本体，只是让 docs/contracts/ 下的独立文件能脱离本项目单独跑 tsc。现在集成进 src/core/，
// 这四个别名的真正权威定义（types.ts）已经可以直接 import，所以本文件改为 import 而非
// 重新声明，避免两份定义漂移。Action/GameEvent 及其子类型的字段本体一字未改。
//
// ★ YakuId 的类型比原文件更强，不是更改：原文件写 `type YakuId = string`（2026-09-19，
// 早于 TASK-002）；ADR-027 D2（2026-09-20，Accepted）把它升级为 45 条字面量联合（M2 强度
// 1：类型签名即约束），TASK-002 已按此交付。本文件 import 的是升级后的版本——HandWinner.yaku[].id
// 因此比原契约更严格，不会让任何原本合法的用法变得非法，只是多拦一类拼写错误。
// TASK-057（DEC-209 ▢-2）：YakuId 改为各规则集 id 联合之并（RiichiYakuId | MacauYakuId，types.ts），仍是 string 的子类型。
//
// 依据：docs/contracts/action-and-event.ts（FROZEN）

import { TileType, TileId, YakuId } from './types.js';
import { Seat } from '../../platform/seat.js';

// ─────────────────────────────────────────────────────────────
// Action 全集（RS-A1 + ADR-023 预留）
// ─────────────────────────────────────────────────────────────

export type MeldKind = 'pon' | 'chi' | 'kanOpen' | 'kanClosed' | 'kanAdded';

export type Action =
  /** 打牌。唯一的强制动作——凡轮到自己出牌，L 必须且只能返回 Discard 集合，不含 Pass。
   *  riichi 为显式 boolean 而非可选字段：undefined 与 false 的二义是缺陷来源。
   *  riichi: true 的合法性见 RS-A2 五条合取。 */
  | { readonly t: 'Discard'; readonly tile: TileId; readonly riichi: boolean }

  /** 自摸和牌。可放弃（ADR-014：能和 ≠ 会和）。 */
  | { readonly t: 'Tsumo' }

  /** 荣和。目标由 Phase.Respond.discarder / Phase.Chankan.kanSeat 决定，不入 payload。
   *  可放弃，且放弃必有副作用（RS-R2 / INV-B4：写振听）。 */
  | { readonly t: 'Ron' }

  /** 碰。tiles 是自家手中用于组成刻子的两张具体实例——
   *  必须是 TileId 而非 TileType：赤五与普通五的取舍是策略选择（DM-2.2）。 */
  | { readonly t: 'Pon'; readonly tiles: readonly [TileId, TileId] }

  /** 吃。同上，两张具体实例。仅上家打牌时可用。 */
  | { readonly t: 'Chi'; readonly tiles: readonly [TileId, TileId] }

  /** 杠（RS-K1 三类）。tile 为 TileType 即可无歧义：
   *  三类杠都用尽该种牌的全部 4 张（加杠是已碰刻子 + 手中第 4 张），
   *  因此赤牌自动包含，无需再指定实例。 */
  | { readonly t: 'Kan'; readonly kind: 'closed' | 'open' | 'added'; readonly tile: TileType }

  /** 九种九牌流局宣言（RS-D2）。可选动作，不强制。 */
  | { readonly t: 'AbortNineTerminals' }

  /** 放弃。凡非强制机会，L 必须返回它（INV-B5）。
   *  δ(s, Pass) 是正常转移且可能有副作用，不是空操作（ADR-014 / RS-R2）。 */
  | { readonly t: 'Pass' }

  // ── 以下两项为 ADR-023 的并集预留：立直实现中不可达 ──
  // ★ M3 配套声明：它们存在是为了容纳四川规则，本实现中 L 永不返回它们。
  //   后续会话不得以「死代码」为由删除。

  /** 四川换三张：提交三张同花色牌。仅在 Phase.Collect{kind:'SwapThree'} 中合法。 */
  | { readonly t: 'SwapThree'; readonly tiles: readonly [TileId, TileId, TileId] }

  /** 四川定缺：声明整局不使用的花色。仅在 Phase.Collect{kind:'DeclareVoid'} 中合法。
   *  （v1.1a 注释，TASK-071 / DEC-254 ②，不改形状：suit 取该门第一张的 TileType——万 0 / 筒 9 / 条 18。） */
  | { readonly t: 'DeclareVoid'; readonly suit: TileType };

export type ActionType = Action['t'];

// ─────────────────────────────────────────────────────────────
// 结算（ADR-024 G4）
// ─────────────────────────────────────────────────────────────

export interface Settlement {
  /** 发生时的 turn 序号，用于在事件流中定位 */
  readonly at: number;
  readonly kind: 'Kan' | 'Win' | 'Exhaustive' | 'Penalty';
  /** 按座位的点数增减；INV-B13：本数组之和恒为 0 */
  readonly delta: readonly number[];
}

// ─────────────────────────────────────────────────────────────
// GameEvent 完整枚举
//
// ★ 两条设计约束（INV-A7 / EV-5.1）：
//   1. 事件是事实，不是演出指令。没有 PlayAnimation / ShowToast 这类事件。
//   2. 渲染所需信息必须自带。渲染器不得回查 MahjongState / MatchState。
//      判据：凡渲染某事件时需要知道的量，必须在该事件的 payload 里。
//
// ★ 事件流的可见性由 projectEvent 处理，不由 payload 的有无处理。见文末说明。
// ─────────────────────────────────────────────────────────────

export type GameEvent =
  /** 一局开始。scores 为本局开始时的点数快照（DM-4.0：局内不得改这五项）。 */
  | {
      readonly t: 'RoundStarted';
      readonly roundWind: TileType;
      readonly dealer: Seat;
      readonly honba: number;
      readonly riichiSticks: number;
      readonly scores: readonly number[];
      readonly seatWinds: readonly TileType[];
      readonly wallRemaining: number;
    }

  /** 配牌。count 与 tiles.length 分开给：投影后 tiles 可被置空但张数仍需渲染。 */
  | { readonly t: 'HandDealt'; readonly seat: Seat; readonly tiles: readonly TileId[] | null; readonly count: number }

  /** 从牌墙摸牌。 */
  | { readonly t: 'TileDrawn'; readonly seat: Seat; readonly tile: TileId | null; readonly wallRemaining: number }

  /** 从岭上/补牌区摸牌（杠、补花）。与 TileDrawn 分立：渲染动作不同。 */
  | { readonly t: 'ReplacementDrawn'; readonly seat: Seat; readonly tile: TileId | null; readonly wallRemaining: number }

  /** 打牌。fromDraw 区分摸切与手切——渲染必须区分，读牌逻辑也依赖它。
   *  discardIndex 是该家牌河的序号，用于定位（鸣牌后牌仍留在牌河，INV-D7）。 */
  | {
      readonly t: 'TileDiscarded';
      readonly seat: Seat;
      readonly tile: TileId;
      readonly fromDraw: boolean;
      readonly riichiDeclaration: boolean;
      readonly discardIndex: number;
    }

  /** 副露形成。from/calledTile 在暗杠时为 null。 */
  | {
      readonly t: 'MeldCalled';
      readonly seat: Seat;
      readonly kind: MeldKind;
      readonly tiles: readonly TileId[];
      readonly from: Seat | null;
      readonly calledTile: TileId | null;
      readonly meldIndex: number;
    }

  /** 杠的宣言。与 MeldCalled 分立：宣言是可被抢杠的时点（RS-K2 #4），
   *  副露形成是抢杠未发生后的结果。二者之间隔着一个 Chankan 响应窗口。 */
  | {
      readonly t: 'KanDeclared';
      readonly seat: Seat;
      readonly kind: 'closed' | 'open' | 'added';
      readonly tile: TileType;
      readonly kanCount: number;
    }

  /** 立直宣言。scoreAfter 已扣除 1000 供托。 */
  | { readonly t: 'RiichiDeclared'; readonly seat: Seat; readonly isDouble: boolean; readonly scoreAfter: number; readonly riichiSticks: number }

  /** 宝牌指示牌翻开。reason 决定翻牌动画与时机（RS-K5）。 */
  | { readonly t: 'DoraRevealed'; readonly indicator: TileId; readonly index: number; readonly reason: 'initial' | 'kan' }

  /** 放弃某个机会。opportunity 说明放弃的是什么——
   *  渲染上多为静默，但跑分器用它统计「见逃」，是 INV-B4 上移至 3 级的依据。 */
  | { readonly t: 'CallPassed'; readonly seat: Seat; readonly opportunity: 'ron' | 'tsumo' | 'pon' | 'chi' | 'kan' | 'abort' }

  /** 振听成立。三类见 RS-R1。cause 区分「打牌造成」与「放弃荣和造成」。 */
  | { readonly t: 'FuritenSet'; readonly seat: Seat; readonly kind: 'temporary' | 'permanent' | 'riichi'; readonly cause: 'discard' | 'pass' }

  /** 和牌。winners 为数组以容纳多家荣和（RS-M4）；
   *  MVP 默认 headBump 时长度恒为 1，但类型上必须是数组。 */
  | { readonly t: 'HandWon'; readonly winners: readonly HandWinner[] }

  /** 荒牌平局（RS-D1）。tenpai 决定罚符与连庄，hands 供摊牌演出。 */
  | { readonly t: 'ExhaustiveDraw'; readonly tenpai: readonly boolean[]; readonly hands: readonly (readonly TileId[] | null)[] }

  /** 途中流局（RS-D2）。MVP 只产生 kyuushuKyuuhai 与 sanchahou。 */
  | {
      readonly t: 'AbortiveDraw';
      readonly reason: 'kyuushuKyuuhai' | 'sanchahou' | 'suufonRenda' | 'suuchaRiichi' | 'suukaishaan';
      readonly seat: Seat | null;
    }

  /** 点数转移。ADR-024 G4：一局可有多次。立直中恒为一次。 */
  | { readonly t: 'ScoreChanged'; readonly settlement: Settlement }

  /** 一局结束。continuation 是环境层 advanceMatch 的输入。 */
  | {
      readonly t: 'RoundEnded';
      readonly scores: readonly number[];
      readonly nextDealer: Seat;
      readonly honba: number;
      readonly riichiSticks: number;
      readonly continuation: 'dealerRepeat' | 'rotate' | 'end';
    }

  /** 一场结束。 */
  | { readonly t: 'GameEnded'; readonly finalScores: readonly number[]; readonly ranks: readonly number[] }

  // ── 以下三项为 ADR-023 / ADR-024 的并集预留：立直实现中不可达 ──

  /** 换三张完成。transfers[i] 是第 i 家交出的牌流向的座位。
   *  （v1.1a 注释，TASK-071 / DEC-254 ②，不改形状：投影给座位观察者时，from 与 to 都不是该观察者的那两条 tiles 为空数组
   *   ——张数恒 3，渲染按 3 张背面画；spectator 全见。） */
  | {
      readonly t: 'SwapThreeCompleted';
      readonly transfers: readonly { readonly from: Seat; readonly to: Seat; readonly tiles: readonly TileId[] }[];
    }

  /** 定缺声明。 */
  | { readonly t: 'VoidSuitDeclared'; readonly seat: Seat; readonly suit: TileType }

  /** 某家已和牌、退出本局但仍参与后续结算（血战到底的 finished[] 置位）。 */
  | { readonly t: 'PlayerFinished'; readonly seat: Seat }

  // ── 以下一项为 DEC-181 ④ 授权的并集扩展（v1.1，TASK-055）：立直实现中不可达 ──
  // ★ M3 配套声明：它存在是为了容纳港式 / 台式花牌，立直中 δ 永不产生它。
  //   后续会话不得以「死代码」为由删除（同 Phase.Collect）。

  /** 亮花（补花）。tile 为亮出的花牌实例；flowerCount 为亮出后该家面前的花牌数。
   *  补花无选择、不进 L（RH-B1/B2）；随后的补牌仍用 ReplacementDrawn。公开事件。 */
  | { readonly t: 'FlowerRevealed'; readonly seat: Seat; readonly tile: TileId; readonly flowerCount: number };

export type GameEventType = GameEvent['t'];

/** HandWon 的每个赢家。
 *  ★ 全部计分成分必须分项给出，不得只给总点数——
 *    和牌演出要逐项显示役与番，「番数」在此之外的任何状态下不存在（M6）。
 *  ★ 字段语义（v1.1，DEC-199 ▢-4，不改形状）——台式庄家台（RULESET_tw §0.5.3 ⑧）：
 *    yaku 含 { id: 'dealer', han: D } 一项；han 为不含 D 的牌型台合计；points 记闲家一份；
 *    逐家金额以 Settlement.delta 为准，渲染器按 delta 显示。
 *  ★ 字段语义（v1.1 注释补充，TASK-056 / DEC-204 ▢-5 ▢-6，不改形状）——港式（RULESET_hk）：
 *    yaku 为番种明细：按张计的番种（正花、一台花）记一项、han 为合计；例牌只列例牌、各记 hanCap；
 *    han 为计分番（已封顶；例牌＝hanCap）；fu、doraCount、uraDoraCount、akaCount 恒 0；points 为出铳额 P；
 *    liability 为包牌者（只在自摸时，花糊除外——REVIEW-TASK-056 W1）；花糊无和牌张：winningTile 记触发花糊的那张花牌（第 7 / 8 张），
 *    hand 为亮花后的手牌。
 *  ★ 字段语义（v1.1a 注释补充，TASK-071 / DEC-255 ▢-10，不改形状）——川式（RULESET_sc）：
 *    yaku 为番种明细（根记一项、han 为根数）；han 为计分番 min(总番, hanCap)（hanCap 为 null 即总番）；
 *    points 为每个付款者的份额（底分 × 2^(计分番 − 1)）；fu、doraCount、uraDoraCount、akaCount 恒 0；liability 恒 null；
 *    荣和（含抢杠）的 hand 含和牌张；一炮多响 / 抢杠多响时 winners 按从放炮者（被抢者）起的轮序排列。
 *  ★ 字段语义（v1.1b 注释补充，TASK-083 / DEC-274 ▢-6，不改形状）——血流成河（RULESET_sc §15，规则集 xueliu）：
 *    同川式；和后不发 PlayerFinished（一家一盘可多次和牌，每次一个 HandWon）；自摸的 hand 为摸后 14 张，和牌张随后离开暗手（存于和牌记录）；
 *    投影给座位观察者时，他家和者的 hand 为空数组（锁定手牌不公开，SC-20 ②），本家与 'spectator' 照给；其余字段照给。 */
export interface HandWinner {
  readonly seat: Seat;
  /** null = 自摸 */
  readonly from: Seat | null;
  readonly winningTile: TileId;
  readonly hand: readonly TileId[];
  readonly melds: readonly { readonly kind: MeldKind; readonly tiles: readonly TileId[] }[];
  readonly yaku: readonly { readonly id: YakuId; readonly han: number }[];
  readonly han: number;
  readonly fu: number;
  readonly doraCount: number;
  readonly uraDoraCount: number;
  readonly akaCount: number;
  /** 基本点，不含供托与本场 */
  readonly points: number;
  /** 责任支付/包牌（RS-W3）成立时的责任者 */
  readonly liability: Seat | null;
}

// ─────────────────────────────────────────────────────────────
// ★ 事件流的可见性（本次冻结推出的新推论，见同目录 CONTRACT_NOTES.md）
// ─────────────────────────────────────────────────────────────

/**
 * 权威事件流携带全部事实（供 replay、跑分器、守恒律校验）。
 * 渲染器与辅助显示消费的是投影后的事件流。
 *
 * 投影归平台层，与 π 同源（INV-A2 的理由同样适用：屏障不能由被屏障方持有）。
 * 返回 null 表示该事件对该观察者完全不可见。
 *
 * ProjectEvent 与 π 是两个独立函数（输入输出形状不同：π 消费完整 MahjongState，
 * ProjectEvent 消费单个 GameEvent），共享同一份按 Seat 的可见性规则。
 *
 * ★ 此签名 Accepted（OPEN_DECISIONS A10，2026-09-21 裁决，DEC-017）。函数体尚未实现。
 */
export type ProjectEvent = (e: GameEvent, viewer: Seat | 'spectator') => GameEvent | null;
