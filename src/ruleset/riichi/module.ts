// src/ruleset/riichi/module.ts —— 立直的规则模块（TASK-055 §1.2）：由现有函数组装，不改实现
//
// 注册在 src/ruleset/registry.ts；app 与 shell 经注册按 ruleId 取用。立直导出面（index.ts）的既有具名导出原样保留。
import type { MahjongRuleModule } from '../../families/mahjong/ruleModule.js';
import type { RuleConfig } from '../../families/mahjong/types.js';
import { init, legalActions, transition, settle, project, projectEvent } from './mappings.js';
import type { RoundSetup } from './mappings.js';
import { createMatch, initialRoundSetup, advanceMatch, assertRoundSeedFresh } from './match.js';
import type { MatchState, AdvanceMatchResult } from './match.js';
import { stepRound, decisionSeat } from './round.js';
import { deliverStep, EMPTY_DELIVERY } from './eventDelivery.js';
import { DEFAULT_RULE_CONFIG } from './types.js';
import { analyze } from './analyze.js';
import { tallyRound, emptySums, addTally } from './matchStats.js';
import type { RoundTally, MetricSums } from './matchStats.js';
import { placementPoints } from './placement.js';

/** 立直自有的类型：ext / viewExt 恒 undefined（ADR-033） */
export interface RiichiTypes {
  readonly config: RuleConfig;
  readonly ext: undefined;
  readonly viewExt: undefined;
  readonly match: MatchState;
  readonly setup: RoundSetup;
  readonly advance: AdvanceMatchResult;
  readonly tally: RoundTally;
  readonly sums: MetricSums;
}

export type RiichiRuleModule = MahjongRuleModule<RiichiTypes>;

export const riichiModule: RiichiRuleModule = {
  ruleId: 'riichi',
  defaultConfig: DEFAULT_RULE_CONFIG,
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
