// ruleset/sichuan 引擎导出面（TASK-072 §1.2；同立直 / 港式 / 台式 index.ts 的约定）
//
// 只用显式具名导出，禁止 `export *`；增删须同步 src/headless/engineSurface.test.ts 的期望清单。
// 注册表与 headless 经本导出面取川式；会话 / app 自 075 起接入。血流（xueliuModule，TASK-083）注册为 'xueliu'，会话 / app / AI 宿主仍挡（084 / 085）。
// 刻意不导出：计番 / 番种 / 结算内部函数与测试辅助（roundKit、sequenceKit、testkit）。
export { init, legalActions, transition, settle, project, projectEvent } from './mappings.js';
export type { SichuanRoundSetup } from './mappings.js';
export { createMatch, initialRoundSetup, advanceMatch } from './match.js';
export type { SichuanMatchState, SichuanAdvanceResult } from './match.js';
export { stepRound, decisionSeat } from './round.js';
export type { SichuanStepResult, SichuanAgent } from './round.js';
export { DEFAULT_SICHUAN_CONFIG } from './types.js';
export type { SichuanRuleConfig, SichuanMatchLength, SichuanExt, SichuanViewExt, SichuanState, XueliuExt, XueliuWin } from './types.js';
export { analyze } from './analyze.js';
export { tallyRound, emptySums, addTally, placementPoints, SICHUAN_METRIC_NAMES } from './stats.js';
export { SICHUAN_MEASURE_METRIC_NAMES, emptyMeasureSums, addPlacement, addScoreDelta } from './stats.js';
export type { SichuanRoundTally, SichuanMetricSums, SichuanRatioSum, SichuanMetricName } from './stats.js';
export type { SichuanMeasureMetricName, SichuanMeasureSums } from './stats.js';
export { sichuanModule } from './module.js';
export { xueliuModule } from './xueliuModule.js';
export type { SichuanRuleModule, SichuanTypes } from './module.js';
