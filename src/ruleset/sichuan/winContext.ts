// src/ruleset/sichuan/winContext.ts —— 川式和牌语境（TASK-070 §1.1）
//
// 调用方给出 SichuanWinFacts（和牌时的局面摘要）；川式谓词不需要和前听牌集合（无独听，F6），
// 故 SichuanWinContext 就是 SichuanWinFacts（INV-D9 川式口径：Y 的输入面＝(Decomposition, SichuanWinContext)）。
// 纯数据，结构化克隆安全（INV-D10）。座位、放炮者不进求值（川式无庄家加分），只进结算（settle.ts）。
// 依据：RULESET_sc_v0.1.md RC-W1（定缺门）· RC-Y2（天和 / 地和）· RC-Y3（杠上花 / 杠上炮 / 抢杠不加番）。

import type { Meld, TileType } from '../../families/mahjong/types.js';

/**
 * 语境标志——与 hands_sichuan_v0.1.json 计番例与结算序列实际用到的 context 值一一对应（5 个；metadata.test.ts 对账集合相等）。
 * flags 用全键 Record 而不是"出现即真"的列表：071 构造语境时漏写任何一项都是编译错误。
 */
export const SICHUAN_WIN_FLAGS = [
  /** 自摸：本次摸牌是杠后补牌；荣和：放炮者打出这张之前的摸牌是杠后补牌（含不计分的面下杠，X16） */
  'afterKan',
  /** 抢杠（按点和计；不加番，不算杠上炮，X22 / X23） */
  'robbedKan',
  /** 庄家起手（换三张、定缺之后、首打前；首打前开过杠即置假，DEC-255 ▢-2 ①） */
  'dealerInitialHand',
  /** 闲家第一次摸牌 */
  'nonDealerFirstDraw',
  /** 此前无人碰 / 杠（含庄家首打前暗杠；此前有人荣和不置假，DEC-255 ▢-2 ②） */
  'noCallBefore',
] as const;

export type SichuanWinFlag = (typeof SICHUAN_WIN_FLAGS)[number];

export interface SichuanWinFacts {
  /** 和者的定缺门：取该门第一张的 TileType（万 0 / 筒 9 / 条 18，同 DeclareVoid.suit 口径，DEC-254 ②） */
  readonly voidSuit: TileType;
  /** 和法；抢杠为 'ron' */
  readonly win: 'tsumo' | 'ron';
  /** 和牌张 */
  readonly winTile: TileType;
  /** 碰与杠（族级 Meld，tiles 为 TileType；川式无吃） */
  readonly melds: readonly Meld[];
  readonly flags: Readonly<Record<SichuanWinFlag, boolean>>;
}

/** [F6] 川式谓词的语境即调用方事实，不另算字段 */
export type SichuanWinContext = SichuanWinFacts;
