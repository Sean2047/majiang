// ruleset/taiwan 引擎导出面（TASK-065 §1.2；同立直 / 港式 index.ts 的约定）
//
// 只用显式具名导出，禁止 `export *`；增删须同步 src/headless/engineSurface.test.ts 的期望清单。
// 注册表与 headless 经本导出面取台式；会话 / app 自 068 起接入。
// 刻意不导出：计台 / 台种 / 补花 / 结算内部函数与测试辅助（roundKit、testkit）。
export { init, legalActions, transition, settle, project, projectEvent } from './mappings.js';
export type { TaiwanRoundSetup } from './mappings.js';
export { createMatch, initialRoundSetup, advanceMatch } from './match.js';
export type { TaiwanMatchState, TaiwanAdvanceResult } from './match.js';
export { stepRound, decisionSeat } from './round.js';
export type { TaiwanStepResult } from './round.js';
export { DEFAULT_TAIWAN_CONFIG, TAIWAN_LIANZHUANG_CAP } from './types.js';
export type { TaiwanRuleConfig, TaiwanExt, TaiwanViewExt, TaiwanState } from './types.js';
export { analyze } from './analyze.js';
export { tallyRound, emptySums, addTally, placementPoints, TAIWAN_METRIC_NAMES } from './stats.js';
export { TAIWAN_MEASURE_METRIC_NAMES, emptyMeasureSums, addPlacement, addScoreDelta } from './stats.js';
export type { TaiwanRoundTally, TaiwanMetricSums, TaiwanRatioSum, TaiwanMetricName } from './stats.js';
export type { TaiwanMeasureMetricName, TaiwanMeasureSums } from './stats.js';
export { taiwanModule } from './module.js';
export type { TaiwanRuleModule, TaiwanTypes } from './module.js';
