// ruleset/macau 引擎导出面（TASK-057b §1.2；同立直 index.ts 的约定）
//
// 只用显式具名导出，禁止 `export *`；增删须同步 src/headless/engineSurface.test.ts 的期望清单。
// app / shell 经 src/ruleset/registry.ts 取模块；本导出面给注册表与 headless。
// 刻意不导出：计分 / 番种 / 补花 / 结算内部函数与测试辅助（roundKit、testkit）。
export { init, legalActions, transition, settle, project, projectEvent } from './mappings.js';
export type { MacauRoundSetup } from './mappings.js';
export { createMatch, initialRoundSetup, advanceMatch } from './match.js';
export type { MacauMatchState, MacauAdvanceResult } from './match.js';
export { stepRound, decisionSeat } from './round.js';
export type { MacauStepResult } from './round.js';
export { DEFAULT_MACAU_CONFIG } from './types.js';
export type { MacauRuleConfig, MacauExt, MacauViewExt, MacauState } from './types.js';
export { analyze } from './analyze.js';
export { tallyRound, emptySums, addTally, placementPoints, MACAU_METRIC_NAMES } from './stats.js';
export { emptyMeasureSums, addPlacement, addScoreDelta, MACAU_MEASURE_METRIC_NAMES } from './stats.js'; // 价值检验测量（TASK-058b §1.2）
export type { MacauRoundTally, MacauMetricSums, MacauRatioSum, MacauMetricName, MacauMeasureMetricName, MacauMeasureSums } from './stats.js';
export { macauModule } from './module.js';
export type { MacauRuleModule, MacauTypes } from './module.js';
