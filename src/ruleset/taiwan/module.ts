// src/ruleset/taiwan/module.ts —— 台式的规则模块（TASK-065 §1.2）：由一局引擎（064）与整场层 / 统计 / 辅助显示（065）组装
//
// 注册在 src/ruleset/registry.ts（headless 可取；会话 / app 照旧挡，068 接入）。事件暂扣、round seed 与顺位用 families 的共用实现。
import type { MahjongRuleModule } from '../../families/mahjong/ruleModule.js';
import { assertRoundSeedFresh } from '../../families/mahjong/matchKit.js';
import { deliverStep, EMPTY_DELIVERY } from '../../families/mahjong/eventDelivery.js';
import { init, legalActions, transition, settle, project, projectEvent } from './mappings.js';
import type { TaiwanRoundSetup } from './mappings.js';
import { createMatch, initialRoundSetup, advanceMatch } from './match.js';
import type { TaiwanMatchState, TaiwanAdvanceResult } from './match.js';
import { stepRound, decisionSeat } from './round.js';
import { DEFAULT_TAIWAN_CONFIG } from './types.js';
import type { TaiwanExt, TaiwanRuleConfig, TaiwanViewExt } from './types.js';
import { analyze } from './analyze.js';
import { tallyRound, emptySums, addTally, placementPoints } from './stats.js';
import type { TaiwanRoundTally, TaiwanMetricSums } from './stats.js';

/** 台式自有的类型（ADR-033：ext / viewExt 为台式私有状态与本家投影） */
export interface TaiwanTypes {
  readonly config: TaiwanRuleConfig;
  readonly ext: TaiwanExt;
  readonly viewExt: TaiwanViewExt;
  readonly match: TaiwanMatchState;
  readonly setup: TaiwanRoundSetup;
  readonly advance: TaiwanAdvanceResult;
  readonly tally: TaiwanRoundTally;
  readonly sums: TaiwanMetricSums;
}

export type TaiwanRuleModule = MahjongRuleModule<TaiwanTypes>;

export const taiwanModule: TaiwanRuleModule = {
  ruleId: 'taiwan',
  defaultConfig: DEFAULT_TAIWAN_CONFIG,
  init,
  legalActions,
  transition,
  settle,
  project,
  projectEvent,
  createMatch,
  initialRoundSetup,
  advanceMatch,
  assertRoundSeedFresh,
  stepRound,
  decisionSeat,
  deliverStep,
  EMPTY_DELIVERY,
  analyze,
  tallyRound,
  emptySums,
  addTally,
  placementPoints,
};
