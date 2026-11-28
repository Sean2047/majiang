// ruleset/riichi 引擎导出面（TASK-015，DEC-068 I1④ / DEC-069）
//
// shell 与 app 只能经本文件访问本层。只用显式具名导出，禁止 `export *`；
// 增删须同步 src/headless/engineSurface.test.ts 的期望清单。
//
// 相对 TASK-015 §1.1 起始清单的偏离：增加 DEFAULT_RULE_CONFIG——createMatch 需要 RuleConfig，
// shell 固定规则集（DEC-068 M2）没有它就无法起局。
//
// 刻意不导出：yaku/score/winLegality/calls/kan/abortiveDraws 内部函数；PRNG（INV-B6/B7 随机源不外泄）；
// replay.ts（S7 存档才需要）。
export {
  project,
  projectEvent,
  legalActions,
  transition,
  settle,
  init,
} from './mappings.js';
export type { Selector, RoundSetup } from './mappings.js';
export { createMatch, initialRoundSetup, advanceMatch, assertRoundSeedFresh } from './match.js';
export type { MatchState, AdvanceMatchResult } from './match.js';
export { stepRound, decisionSeat } from './round.js';
export type { StepResult } from './round.js';
export { deliverStep, EMPTY_DELIVERY } from './eventDelivery.js';
export type { DeliveryState } from './eventDelivery.js';
export { DEFAULT_RULE_CONFIG } from './types.js';
export { analyze } from './analyze.js'; // 辅助显示数据源（TASK-032，INV-B3）
export { tallyRound, emptySums, addTally } from './matchStats.js'; // node7 四项统计（TASK-048，与跑分器同源）
export type { RoundTally, MetricSums, RatioSum } from './matchStats.js';
export { placementPoints } from './placement.js'; // node7 得分列（TASK-048，RS-F4）
export { riichiModule } from './module.js'; // 规则模块（TASK-055 §1.2：由以上函数组装；注册见 src/ruleset/registry.ts）
export type { RiichiRuleModule, RiichiTypes } from './module.js';
