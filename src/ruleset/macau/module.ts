// src/ruleset/macau/module.ts —— 港式的规则模块（TASK-057b §1.2）：由一局引擎（057）与整场层 / 统计 / 辅助显示（057b）组装
//
// 注册在 src/ruleset/registry.ts。事件暂扣、round seed 与顺位用 families 的共用实现（与立直同一份，TASK-057b F4 / §1.3）。
import type { MahjongRuleModule } from '../../families/mahjong/ruleModule.js';
import { assertRoundSeedFresh } from '../../families/mahjong/matchKit.js';
import { deliverStep, EMPTY_DELIVERY } from '../../families/mahjong/eventDelivery.js';
import { init, legalActions, transition, settle, project, projectEvent } from './mappings.js';
import type { MacauRoundSetup } from './mappings.js';
import { createMatch, initialRoundSetup, advanceMatch } from './match.js';
import type { MacauMatchState, MacauAdvanceResult } from './match.js';
import { stepRound, decisionSeat } from './round.js';
import { DEFAULT_MACAU_CONFIG } from './types.js';
import type { MacauExt, MacauRuleConfig, MacauViewExt } from './types.js';
import { analyze } from './analyze.js';
import { tallyRound, emptySums, addTally, placementPoints } from './stats.js';
import type { MacauRoundTally, MacauMetricSums } from './stats.js';

/** 港式自有的类型（ADR-033：ext / viewExt 为港式私有状态与本家投影） */
export interface MacauTypes {
  readonly config: MacauRuleConfig;
  readonly ext: MacauExt;
  readonly viewExt: MacauViewExt;
  readonly match: MacauMatchState;
  readonly setup: MacauRoundSetup;
  readonly advance: MacauAdvanceResult;
  readonly tally: MacauRoundTally;
  readonly sums: MacauMetricSums;
}

export type MacauRuleModule = MahjongRuleModule<MacauTypes>;

export const macauModule: MacauRuleModule = {
  ruleId: 'macau',
  defaultConfig: DEFAULT_MACAU_CONFIG,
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
