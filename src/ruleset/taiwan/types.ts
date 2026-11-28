// src/ruleset/taiwan/types.ts —— 台式配置、手牌口径常量（TASK-063 §1.5）与一局引擎的私有状态类型（TASK-064 §1.2）
//
// 只有类型、默认值与常量；局制 rounds 由 TASK-065 增补（F4）。
// 依据：RULESET_tw_v0.1.md RT-W1（五面子一将、无七对 / 国士）· RT-S2（底与每台）· RT-F1（局制）· RT-F3 / TW-03（连庄上限）· DEC-233 ⑤。

import type { DecomposeOptions } from '../../families/mahjong/decompose.js';
import type { TileType } from '../../families/mahjong/types.js';
import type { MahjongState } from '../../families/mahjong/state.js';
import type { Seat } from '../../platform/seat.js';

/** 台式规则配置（RULESET_tw 【配置项】RT-S2） */
export interface TaiwanRuleConfig {
  /** [RT-S2] 底 B */
  readonly base: number;
  /** [RT-S2] 每台 P */
  readonly perHan: number;
  /** [RT-F1] 局制：1 ＝ 东风圈（默认）、4 ＝ 四圈（TASK-065 F4） */
  readonly rounds: 1 | 4;
}

/**
 * 默认值：底 300、每台 100（RT-S2 v0.1c；TW-01 比例 3 : 1 不变，DEC-233 ⑤ 分值 ×100，DEC-236 ▢-3）。
 * 黄金数据（hands_taiwan_v0.1.json）按底 3 / 每台 1 写，测试传 { base: 3, perHan: 1 } 逐例比对。
 */
export const DEFAULT_TAIWAN_CONFIG: TaiwanRuleConfig = {
  base: 300,
  perHan: 100,
  rounds: 1,
};

/** [RT-W1] 一般形面子数：五面子一将（十六张） */
export const TAIWAN_SET_COUNT = 5;

/** [RT-W1][TASK-062] 台式手牌口径：五面子、无七对、无国士 */
export const TAIWAN_HAND: DecomposeOptions = { setCount: TAIWAN_SET_COUNT, sevenPairs: 'none', thirteenOrphans: false };

/** [RT-F3][TW-03] 连庄次数 n 的上限 */
export const TAIWAN_LIANZHUANG_CAP = 10;

// ─────────────────────────────────────────────────────────────────────────
// 一局引擎的私有状态（TASK-064 §1.2；RULESET_tw §0.5.3 ③–⑦）
// ─────────────────────────────────────────────────────────────────────────

/** [RT-M5] 可摸张数低于此值时不得吃 / 碰 / 碰杠（T9 十九(3)；计数取鸣牌时点，DEC-233 ③ 确认【自定】） */
export const TAIWAN_CALL_MIN_WALL = 4;

/**
 * [RT-B1] 配牌补花的进度：轮到 seat；owed 为 null ＝ 本座位本轮尚未亮花，数字 ＝ 已亮出、尚待从牌墙尾补的张数。
 * 台式配牌补花无和牌机会（RT-B5），一步推进到底；字段形状同港式，台式自定义一份（兄弟隔离）。
 */
export interface DealFlowerCursor {
  readonly seat: Seat;
  readonly owed: number | null;
}

/**
 * 本次摸牌 / 补牌链（RT-K2 碰杠补牌不得自摸；和牌语境 afterKan / flowerReplacement）：
 * kan ＝ 'none' 摸牌建链、'open' 碰杠补牌、'self' 暗杠 / 加杠补牌（碰杠后再暗 / 加杠覆盖为 'self'，F24）；flower ＝ 链上补到过花。本家打牌即清空。
 */
export interface DrawChain {
  readonly seat: Seat;
  readonly kan: 'none' | 'open' | 'self';
  readonly flower: boolean;
}

/**
 * 台式私有的局内状态（MahjongState.ext，ADR-033）。纯数据，结构化克隆安全（INV-D10）。
 * 吃碰后禁打（RT-M3）不进 ext（由最后一组副露推出）；可摸 < 4 禁鸣（RT-M5）由 wallRemaining 判。
 */
export interface TaiwanExt {
  /** [RT-T3][TW-04] 骰定开门：门风为东的座位（与庄家无关） */
  readonly eastSeat: Seat;
  /** [RT-R1] 过水中则为成立时记下的听牌集合 W（固定，不随牌形重算），否则 null */
  readonly passWater: readonly (readonly TileType[] | null)[];
  /** [RT-M4] 本巡自己的舍牌种（吃的限制）；本家摸牌（含补牌）或吃 / 碰 / 碰杠成立时清空 */
  readonly lastDiscardType: readonly (TileType | null)[];
  /** [RT-M4] 本巡放过碰的牌种（碰的限制）；清空时机同上 */
  readonly passedPonTypes: readonly (readonly TileType[])[];
  /** 当前行动座位的摸牌 / 补牌链 */
  readonly chain: DrawChain | null;
  /** [RT-B1] 配牌补花进度；null ＝ 已完成 */
  readonly dealFlowers: DealFlowerCursor | null;
}

/** 台式的局面类型 */
export type TaiwanState = MahjongState<TaiwanRuleConfig, TaiwanExt>;

/** [TASK-064 §1.6] π 给本家的私有投影：本家过水中的听牌集合 W（068 过水提示读它；只给本家，INV-A2） */
export interface TaiwanViewExt {
  readonly passWater: readonly TileType[] | null;
}
