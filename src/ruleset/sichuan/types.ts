// src/ruleset/sichuan/types.ts —— 川式配置与手牌口径常量（TASK-070 §1.6）
//
// 只有类型、默认值与常量；一局引擎的私有状态（SichuanExt / SichuanViewExt）由 TASK-071 增补，盘数（hands）由 TASK-072 增补。
// 依据：RULESET_sc_v0.1.md RC-W1（四面子一将 + 七对，含四张相同的七对计两对，无国士）· RC-S1（底分与封顶）· RC-F1（盘数）· DEC-233 ▢-5 / DEC-255 ▢-3 / DEC-259 ▢-2。

import type { DecomposeOptions } from '../../families/mahjong/decompose.js';
import type { TileId, TileType } from '../../families/mahjong/types.js';
import type { MahjongState } from '../../families/mahjong/state.js';
import type { Seat } from '../../platform/seat.js';
import type { Settlement } from '../../families/mahjong/actions.js';

/** [RC-F1] 一场的盘数 */
export type SichuanMatchLength = 4 | 8 | 16;

/** 川式规则配置（RULESET_sc 【配置项】RC-S1 / RC-F1） */
export interface SichuanRuleConfig {
  /** [RC-S1] 底分：分数 ＝ 底分 × 2^(番 − 1)；杠分（RC-S3）与花猪（RC-D2）按底分的倍数 */
  readonly base: number;
  /** [RC-S1][SC-07] 番数封顶（截断总番）；null ＝ 不封顶 */
  readonly hanCap: number | null;
  /** [RC-F1][DEC-259 ▢-2] 一场的盘数（每盘计一次，连庄盘同样计数）；盘数打满即终局（RC-F4）。与 MahjongState.hands（手牌）不在同一对象上 */
  readonly hands: SichuanMatchLength;
}

/**
 * 默认值：底分 100、不封顶（RC-S1 v0.1c；DEC-233 ▢-5 四套统一 × 100，DEC-255 ▢-3）、8 盘（RC-F1，DEC-259 ▢-2）。
 * 黄金数据（yaku_sichuan / hands_sichuan_v0.1.json）按底分 1 写，测试传 { base: 1, hanCap: null } 逐例比对。
 */
export const DEFAULT_SICHUAN_CONFIG: SichuanRuleConfig = {
  base: 100,
  hanCap: null,
  hands: 8,
};

/** [RC-W1] 川式手牌口径：一般形四面子（缺省）、七对含四张相同计两对、无国士 */
export const SICHUAN_HAND: DecomposeOptions = { sevenPairs: 'allowQuad', thirteenOrphans: false };

// ─────────────────────────────────────────────────────────────────────────
// 一局引擎的私有状态（TASK-071 §1.2 / §1.6；RULESET_sc §0.5.3 ②⑤⑦⑩）
// ─────────────────────────────────────────────────────────────────────────

/** 结算记录的标签 ＝ hands_sichuan_v0.1.json sequences 的步类型（TASK-070 定义于 settle.ts；071 移到本文件以免 types ↔ settle 循环依赖，settle.ts 再导出） */
export type SichuanLedgerTag = 'kanOpen' | 'kanAdded' | 'kanClosed' | 'ron' | 'tsumo' | 'transfer' | 'flowerPig' | 'checkTenpai' | 'refund';

/** 本局结算记录的一条（存为 ext.settlementLog；GameResult.settlements 取各条的 settlement） */
export interface SichuanLedgerEntry {
  readonly tag: SichuanLedgerTag;
  /** 杠者（kan* / transfer）；其余 null */
  readonly actor: Seat | null;
  /** transfer：被转走的杠条目下标（一个）；refund：被退回的各杠条目下标；其余空 */
  readonly sources: readonly number[];
  readonly settlement: Settlement;
}

/** [RC-C1] 换牌方向：顺时针交下家（座位 s → s + 1）/ 逆时针交上家（s → s − 1）/ 对家 */
export type SwapDirection = 'toNext' | 'toPrev' | 'toOpposite';

/** 换三张的一条（SwapThreeCompleted.transfers 的一项） */
export interface SwapTransfer {
  readonly from: Seat;
  readonly to: Seat;
  readonly tiles: readonly TileId[];
}

/**
 * 本次摸牌 / 补牌链（F7）：afterKan ＝ 本次所得为杠后补牌；kanIndex ＝ 链上最后一次杠在 settlementLog 的下标（该杠不计分为 null，连杠取最后一杠，X18）。
 * 正常摸牌时重建；碰成立时整体置 null（碰后打出的牌不是杠后打出）；本家打牌后保留到该张的响应窗口关闭（荣和时读，杠上炮 / 呼叫转移）。
 */
export interface SichuanDrawChain {
  readonly seat: Seat;
  readonly afterKan: boolean;
  readonly kanIndex: number | null;
}

/** 本局首次和牌（下盘庄家，RC-F3） */
export interface SichuanFirstWin {
  readonly winners: readonly Seat[];
  readonly from: Seat | null;
}

/**
 * 川式私有的局内状态（MahjongState.ext，ADR-033）。纯数据，结构化克隆安全（INV-D10）。
 * 定缺门用既有 MahjongState.voidSuit（定缺到齐时写入）；不设过胡状态（SC-14 ①）。
 */
export interface SichuanExt {
  /** [RC-C1] 本局换牌方向（init 内由 round seed 定；换三张到齐前不进 π） */
  readonly swapDirection: SwapDirection;
  /** 换三张结果（按 from 座位序）；到齐前 null */
  readonly swaps: readonly SwapTransfer[] | null;
  /** 本局结算记录（DEC-255 ▢-4）；Ended 时 GameResult.settlements ＝ 各条的 settlement。只追加 */
  readonly settlementLog: readonly SichuanLedgerEntry[];
  /** 和牌先后（一炮多响按从放炮者起的轮序） */
  readonly finishOrder: readonly Seat[];
  /** 本局首次和牌；无人和为 null */
  readonly firstWin: SichuanFirstWin | null;
  readonly chain: SichuanDrawChain | null;
  /**
   * [TASK-083 §1.1][DEC-274 ▢-4] 血流成河（规则集 xueliu）的局内状态：**存在即血流**，只由 xueliuModule.init 写入；
   * 血战路径从不出现该键（判别只经 isXueliu）。
   */
  readonly xueliu?: XueliuExt;
}

/** [RC-L1][RC-L2] 血流的一次和牌记录（一炮多响每位和者各一条） */
export interface XueliuWin {
  /** 和牌张 id（自摸：离开暗手、存放于此（DEC-274 ▢-2 ①）；荣和：仍在放炮者牌河） */
  readonly tile: TileId;
  /** 放炮者（抢杠为被抢者）；自摸为 null */
  readonly from: Seat | null;
  /** 和牌时的 turn */
  readonly at: number;
  /** 计分番（HandWinner.han，已封顶） */
  readonly han: number;
}

/** [TASK-083 §1.1] 血流私有状态：按座位的和牌记录。已和者（锁牌家）⇔ wins[s].length > 0；锁牌与待牌由它与局面现算，不另存 */
export interface XueliuExt {
  readonly wins: readonly (readonly XueliuWin[])[];
}

/** 川式的局面类型 */
export type SichuanState = MahjongState<SichuanRuleConfig, SichuanExt>;

/** [RULESET_sc §0.5.3 ⑩] π 给本家的川式私有投影 */
export interface SichuanViewExt {
  /** 各家定缺门（该门第一张的 TileType）；定缺到齐前全 null（SC-02 ① 到齐即公开） */
  readonly voidSuits: readonly (TileType | null)[];
  /** 换牌方向；换三张到齐前 null（提交后公开，RC-C1） */
  readonly swapDirection: SwapDirection | null;
  /** 本家交出与收到的三张（只给本家，INV-A2）；换三张到齐前 null */
  readonly ownSwap: { readonly out: readonly TileId[]; readonly to: Seat; readonly in: readonly TileId[]; readonly from: Seat } | null;
  /** 本局结算记录（每条都已由 ScoreChanged 公开） */
  readonly settlementLog: readonly SichuanLedgerEntry[];
  readonly finishOrder: readonly Seat[];
  /** [TASK-083 §1.1] 血流各家和牌记录（和牌张与来源已由 HandWon 公开）；只在血流投影里出现 */
  readonly wins?: readonly (readonly XueliuWin[])[];
}
