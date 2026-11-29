// src/ruleset/riichi/types.ts
// 迁自 src/core/types.ts（TASK-001a 目录物理拆分，DEC-039）：DATA_MODEL §10 把 WinContext / 符与点数归 src/ruleset/riichi/。
// 纯移动：以下声明与注释逐字保留，未改动任何字段。RuleConfig / RiichiYakuId 暂留 src/families/mahjong/types.ts（见该处注释与 TD-A14）。

import { TileType, RuleConfig, RiichiYakuId } from '../../families/mahjong/types.js';

// ─────────────────────────────────────────────────────────────────────────
// WinContext — 役判定 / 符计算的唯一上下文输入
// [DM-7.2][DM-7.3 INV-D9] 全部是标量：无牌型、无牌河、无他家手牌。
// 役谓词与符计算的签名恰为 (Decomposition, WinContext)，不得出现 MahjongState。
// ─────────────────────────────────────────────────────────────────────────

export const DEFAULT_RULE_CONFIG: RuleConfig = {
  kuitan: true,
  doubleYakuman: false,
  roundUpMangan: false,
  kazoeYakuman: true,
  doubleWindPairFu: 2,

  // [TASK-007 / DEC-053] 补全 RULESET §13 其余 9 行（TD-A12）
  akaDora: { m5: 1, p5: 1, s5: 1 },
  gameLength: 'tonpuusen',
  agariYame: true,
  tobi: true,
  startPoints: 25000,
  returnPoints: 30000,
  uma: [20, 10, -10, -20],
  multiRon: 'headBump',
  kokushiChankanOnAnkan: false, // TASK-106（DEC-351）：窗口未实现（TD-A71），如实关闭；原 true（DEC-048）
  kanDoraTiming: 'afterDiscard',
  abortiveDraws: ['kyuushuKyuuhai', 'sanchahou'],
};

export interface WinContext {
  /** [RS-W1][多处役 contextDeps=menzen] 门清（无副露；暗杠不破坏门清） */
  menzen: boolean;
  tsumo: boolean;
  isDealer: boolean;
  seatWind: TileType; // 27-30
  roundWind: TileType; // 27-30
  /** 和牌张的类型（本层不需要区分赤牌实例；赤宝牌是非役的 dora-like 项，不入 D1-D3） */
  winTile: TileType;

  // [RS-A2/A3][riichi/doubleRiichi/ippatsu contextDeps]
  riichiDeclared: boolean;
  doubleRiichi: boolean;
  ippatsu: boolean;

  // [RS-Y rinshan/chankan/haitei/houtei contextDeps]
  isRinshan: boolean;
  isChankan: boolean;
  isHaitei: boolean; // 自摸最后一张（海底摸月）
  isHoutei: boolean; // 荣和最后一打（河底捞鱼）

  // [RS-Y tenhou/chiihou contextDeps]
  isFirstGoAround: boolean;
  noCallsYet: boolean;

  /** [RS-K3 关联][sanankou.contextDeps] 荣和完成的面子是否按明刻计，已经体现在 Decomposition.sets[].concealed 上；
   *  此处仅保留“本次和牌方式”标量供交叉校验。 */
  ron: boolean;

  // [RULESET RS-Y §8.5][DM-7.2] 宝牌类——非役，只是番数的加法项；由外层（有 wall/discards
  // 可见性的上层）算好后作为标量传入，本层（D/Y，INV-D9）不计算宝牌指示牌本身。
  doraCount: number;
  uraDoraCount: number;
  akaCount: number;

  config: RuleConfig;
}

/** 单条役判定结果 */
export interface YakuResult {
  id: RiichiYakuId;
  han: number;
  /** true = 役满（其倍数已并入 han 按 13 番=1 倍役满的换算，供 D5 消费） */
  isYakuman: boolean;
}
