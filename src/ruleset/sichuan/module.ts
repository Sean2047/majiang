// src/ruleset/sichuan/module.ts —— 川式的规则模块（TASK-072 §1.2）：由一局引擎（071）与整场层 / 统计 / 辅助显示（072）组装
//
// 注册在 src/ruleset/registry.ts（headless 可取；会话 / app 照旧挡，075 接入）。事件暂扣、round seed 与顺位用 families 的共用实现。
import type { MahjongRuleModule } from '../../families/mahjong/ruleModule.js';
import { assertRoundSeedFresh } from '../../families/mahjong/matchKit.js';
import { deliverStep, EMPTY_DELIVERY } from '../../families/mahjong/eventDelivery.js';
import { init, legalActions, transition, settle, project, projectEvent } from './mappings.js';
import type { SichuanRoundSetup } from './mappings.js';
import { createMatch, initialRoundSetup, advanceMatch } from './match.js';
import type { SichuanMatchState, SichuanAdvanceResult } from './match.js';
import { stepRound, decisionSeat } from './round.js';
import { DEFAULT_SICHUAN_CONFIG } from './types.js';
import type { SichuanExt, SichuanRuleConfig, SichuanViewExt } from './types.js';
import { analyze } from './analyze.js';
import { tallyRound, emptySums, addTally, placementPoints } from './stats.js';
import type { SichuanRoundTally, SichuanMetricSums } from './stats.js';

/** 川式自有的类型（ADR-033：ext / viewExt 为川式私有状态与本家投影） */
export interface SichuanTypes {
  readonly config: SichuanRuleConfig;
  readonly ext: SichuanExt;
  readonly viewExt: SichuanViewExt;
  readonly match: SichuanMatchState;
  readonly setup: SichuanRoundSetup;
  readonly advance: SichuanAdvanceResult;
  readonly tally: SichuanRoundTally;
  readonly sums: SichuanMetricSums;
}

export type SichuanRuleModule = MahjongRuleModule<SichuanTypes>;

export const sichuanModule: SichuanRuleModule = {
  ruleId: 'sichuan',
  defaultConfig: DEFAULT_SICHUAN_CONFIG,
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
