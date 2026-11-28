// src/ruleset/macau/winContext.ts —— 港式和牌语境 MacauWinContext（TASK-056 §1.1）
//
// 和牌判定所需的、分解之外的全部事实（INV-D9 港式口径：Y 的输入面＝(Decomposition, MacauWinContext)）。
// 纯数据，结构化克隆安全（INV-D10）。057 由局面构造；本 Task 的测试由 hands_macau_v0.1.json 构造（testkit.ts）。
// 依据：RULESET_hk_v0.1.md RH-W / RH-Y / RH-S / RH-K4 / RH-B4。

import type { Seat } from '../../platform/seat.js';
import type { TileType, Meld as TypesMeld } from '../../families/mahjong/types.js';
import type { MacauRuleConfig } from './types.js';

/**
 * 语境标志——与 hands_macau_v0.1.json `notation.context` 词表一一对应（15 个；metadata.test.ts 对账集合相等）。
 * flags 用全键 Record 而不是"出现即真"的列表：057 构造语境时漏写任何一项都是编译错误。
 */
export const MACAU_WIN_FLAGS = [
  /** 抢杠（RH-K3/K4） */
  'robbedKan',
  /** 抢暗杠（仅十三幺，RH-K3） */
  'robbedConcealedKan',
  /** 杠后补牌 */
  'afterKan',
  /** 连续两次杠后补牌（杠上杠，H-05） */
  'afterDoubleKan',
  /** 杠后补牌途中补到花（H-17：再补牌自摸仍算杠上开花） */
  'flowerReplacedAfterKan',
  /** 活牌最后一张 */
  'lastTile',
  /** 庄家配牌（补花后）即和 */
  'dealerInitialHand',
  /** 和庄家第一张打出牌 */
  'dealerFirstDiscard',
  /** 庄家此前开过暗杠（天糊 / 地糊不算） */
  'dealerKanBefore',
  /** 闲家自己第一次摸牌 */
  'nonDealerFirstDraw',
  /** 此前有人吃 / 碰 / 杠（含暗杠；人糊不算） */
  'callBefore',
  /** 首巡 */
  'firstGoAround',
  /** 亮花达 7 / 8 张时宣告花糊（RH-B4） */
  'flowerWin',
  /** 曾放弃花糊机会 */
  'flowerWinPassed',
  /** 配牌补花阶段 */
  'dealFlowers',
] as const;

export type MacauWinFlag = (typeof MACAU_WIN_FLAGS)[number];

/**
 * 港式副露（含暗杠），D 层 Meld 加供牌者。
 * `from`：吃 / 碰 / 大明杠为供牌者；**加杠沿用原碰的供牌者**（RH-S3）；暗杠为 null。
 * 包牌（十二张包 / 大三元包）只读 `from` 与先后次序，故加杠不另设 addedFrom 字段。
 */
export interface MacauMeld extends TypesMeld {
  readonly from: Seat | null;
}

export interface MacauWinContext {
  readonly seat: Seat;
  readonly dealer: Seat;
  /** 门风（TileType 27–30） */
  readonly seatWind: TileType;
  /** 圈风（TileType 27–30） */
  readonly roundWind: TileType;
  readonly win: 'tsumo' | 'ron';
  /** 出铳者；抢杠时为开杠者；自摸为 null */
  readonly from: Seat | null;
  /** 和牌张；花糊为 null（RH-B4） */
  readonly winTile: TileType | null;
  /** 副露与暗杠，**按形成先后**（包牌的"第四组 / 第三组"按此次序） */
  readonly melds: readonly MacauMeld[];
  /** 本家已亮花牌（TileType 34–41） */
  readonly flowers: readonly TileType[];
  readonly flags: Readonly<Record<MacauWinFlag, boolean>>;
  readonly config: MacauRuleConfig;
}
