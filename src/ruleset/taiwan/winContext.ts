// src/ruleset/taiwan/winContext.ts —— 台式和牌语境（TASK-063 §1.1）
//
// 调用方给出 TaiwanWinFacts（和牌时的局面摘要）；evaluateTaiwan 补上和前听牌集合 waits 得 TaiwanWinContext
// （INV-D9 台式口径：Y 的输入面＝(Decomposition, TaiwanWinContext)）。纯数据，结构化克隆安全（INV-D10）。
// 依据：RULESET_tw_v0.1.md RT-Y（独听按和前整手的听牌集合判，F1）· RT-S1 · RT-K3/K4 · RT-B2/B3。

import type { Seat } from '../../platform/seat.js';
import type { Meld, TileType } from '../../families/mahjong/types.js';

/**
 * 语境标志——与 hands_taiwan_v0.1.json `notation.context` 词表一一对应（8 个；metadata.test.ts 对账集合相等）。
 * flags 用全键 Record 而不是"出现即真"的列表：064 构造语境时漏写任何一项都是编译错误。
 */
export const TAIWAN_WIN_FLAGS = [
  /** 抢加杠（RT-K3） */
  'robbedKan',
  /** 暗杠 / 加杠后补牌 */
  'afterKan',
  /** 局中补花后补牌（RT-B2；配牌补花不置，DEC-236 ▢-2 ④） */
  'flowerReplacement',
  /** 最后一张可摸牌（含其补牌） */
  'lastTile',
  /** 最后一张舍牌 */
  'lastDiscard',
  /** 庄家起手（补花后、首打前；首打前开过杠即置假，DEC-236 ▢-2 ①） */
  'dealerInitialHand',
  /** 闲家第一次摸牌（含其补花链，DEC-236 ▢-2 ③） */
  'nonDealerFirstDraw',
  /** 此前无人吃 / 碰 / 杠（含暗杠，DEC-236 ▢-2 ②） */
  'noCallBefore',
] as const;

export type TaiwanWinFlag = (typeof TAIWAN_WIN_FLAGS)[number];

export interface TaiwanWinFacts {
  readonly seat: Seat;
  readonly dealer: Seat;
  /** 门风（TileType 27–30；骰定开门，TW-04，与庄家无关，由调用方给） */
  readonly seatWind: TileType;
  /** 圈风（TileType 27–30） */
  readonly roundWind: TileType;
  readonly win: 'tsumo' | 'ron';
  /** 放枪者；抢杠时为加杠者；自摸为 null */
  readonly from: Seat | null;
  /** 和牌张（台式无花糊，恒非 null） */
  readonly winTile: TileType;
  /** 副露与暗杠（台式计台不读供牌者） */
  readonly melds: readonly Meld[];
  /** 本家已亮花牌（TileType 34–41） */
  readonly flowers: readonly TileType[];
  readonly flags: Readonly<Record<TaiwanWinFlag, boolean>>;
}

export interface TaiwanWinContext extends TaiwanWinFacts {
  /** 和前整手的听牌集合（evaluateTaiwan 计算；独听 / 平胡读它，不读所选分解的 waitShape） */
  readonly waits: readonly TileType[];
}
