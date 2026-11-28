// src/ruleset/macau/types.ts —— 港式配置类型与私有状态类型（TASK-055 §1.7，DEC-181 ⑤）
//
// 只有类型与默认值；港式规则行为在 056（番种计分）/ 057（一局引擎）实现，ruleset/macau/index.ts 随 057b 接入注册时建。
// 依据：RULESET_hk_v0.1.md RH-W2（起糊）· RH-S2（上限）· RH-W5（一炮多响）· RH-F1（局制）· RH-R1（过水）。
import type { TileId, TileType } from '../../families/mahjong/types.js';
import type { Seat } from '../../platform/seat.js';
import type { MahjongState } from '../../families/mahjong/state.js';

/** 港式规则配置（RULESET_hk 【配置项】四条） */
export interface MacauRuleConfig {
  /** [RH-W2] 起糊门槛：和牌须番数 ≥ minHan（计入花番，RH-W4） */
  readonly minHan: number;
  /** [RH-S2] 番数上限：超过按 hanCap 计；例牌一律计 hanCap */
  readonly hanCap: number;
  /** [RH-W5] 一炮多响 'all'（都和）/ 截糊 'headBump'（出铳者下家起最近一家） */
  readonly multiRon: 'all' | 'headBump';
  /** [RH-F1] 局制：1 ＝ 东风圈，4 ＝ 四圈 */
  readonly rounds: 1 | 4;
}

/** 默认值：三番起糊、十番封顶、一炮多响、东风圈（RH-W2/S2/W5/F1，DEC-181 ⑧） */
export const DEFAULT_MACAU_CONFIG: MacauRuleConfig = {
  minHan: 3,
  hanCap: 10,
  multiRon: 'all',
  rounds: 1,
};

/**
 * [RH-B4][TASK-057 §1.2，DEC-209 ▢-3] 花糊待决：某家亮花后花数达到 7 / 8，可宣告花糊（Tsumo）或放弃（Pass）。
 * 该座位处于 Phase.Act{ drawn: null }，L ＝ { Tsumo, Pass }；tile 为触发的那张花（HandWinner.winningTile，DEC-204 ⑥）。
 * stage：'deal' ＝ 配牌补花阶段（RH-B1），'play' ＝ 局中补花（RH-B2）。
 */
export interface PendingFlowerWin {
  readonly seat: Seat;
  readonly kind: 'seven' | 'eight';
  readonly tile: TileId;
  readonly stage: 'deal' | 'play';
}

/**
 * [RH-B1] 配牌补花的进度：轮到 seat；owed 为 null ＝ 本座位本轮尚未亮花，数字 ＝ 已亮出、尚待从牌墙尾补的张数。
 * 一轮从庄家起按座次；一轮结束（回到庄家）时四家手中都无花即结束。
 */
export interface DealFlowerCursor {
  readonly seat: Seat;
  readonly owed: number | null;
}

/** 当前行动座位的杠后补牌链：kans ＝ 连续开杠次数（杠上杠，H-05）；flower ＝ 补牌途中补到过花（H-17）。打牌即清空 */
export interface KanChain {
  readonly seat: Seat;
  readonly kans: number;
  readonly flower: boolean;
}

/**
 * 港式私有的局内状态（MahjongState.ext，ADR-033）。纯数据，结构化克隆安全（INV-D10）。
 * [RH-R1] 过水（窄版）：按座位，限制期内不得食糊的牌种（放过食糊选项时加入；自家下一次摸牌含补牌、或吃 / 碰 / 杠时清空）。
 */
export interface MacauExt {
  readonly passedRonTypes: readonly (readonly TileType[])[];
  /** [RH-B4] 花糊待决（TASK-057） */
  readonly pendingFlowerWin: PendingFlowerWin | null;
  /** [RH-B4] 曾放弃花糊机会的座位（语境标志 flowerWinPassed） */
  readonly flowerWinPassed: readonly boolean[];
  /** [RH-B1] 配牌补花进度；null ＝ 已完成（TASK-057） */
  readonly dealFlowers: DealFlowerCursor | null;
  /** 杠后补牌链（TASK-057） */
  readonly kanChain: KanChain | null;
}

/** 港式的局面类型 */
export type MacauState = MahjongState<MacauRuleConfig, MacauExt>;

/**
 * [TASK-057 §1.3] π 给本家的私有投影：本家过水受限的牌种（同立直 ownFuriten，只给本家）。
 * [TASK-058 §1.3，DEC-215 ▢-5 (a)] rule：起糊门槛与番数上限——规则是公开信息（INV-A2 不受影响），AI 值层据此算门槛，059 开放配置项时自动跟上。
 */
export interface MacauViewExt {
  readonly passedRonTypes: readonly TileType[];
  readonly rule: Pick<MacauRuleConfig, 'minHan' | 'hanCap'>;
}
