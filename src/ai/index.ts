// ai 引擎导出面（TASK-015，DEC-069）
//
// shell 与 app 只能经本文件访问本层。只用显式具名导出，禁止 `export *`；
// 增删须同步 src/headless/engineSurface.test.ts 的期望清单。
// 刻意不导出：decideRandom/seedRandomState（宿主内部算术）、后续 S5 AI 决策核心的内部模块
// （decide/createAiSelector 是 TASK-025 的名字，本任务不预占）。
// TASK-029 阶段 0：增 createOpponentSelector（浏览器对手的同步等价物，牌谱 v3 重放用）与 AI_VERSION；阶段 4：增 SampledSeatContext 类型。
// TASK-058：增 AI_VERSION_BY_RULE（各规则集的当前行为版本；app 侧接线随 059）。
// TASK-034：增 DIFFICULTY_DEFAULT（浏览器侧 init 恒传，牌谱 v3 补值）与 DIFFICULTY_LEVELS（三档，供 TASK-035 难度入口）。
export { createRandomAgent } from './randomAgent.js';
export { createDecisionHost, createOpponentSelector } from './decisionHost.js';
export { AI_VERSION, AI_VERSION_BY_RULE, AI_BEHAVIORS, isKnownAiVersion } from './params.js';
export { DIFFICULTY_DEFAULT, DIFFICULTY_LEVELS } from './difficulty.js';
export type { DecisionHost } from './decisionHost.js';
export type { SampledSeatContext } from './opponent.js';
export type { HostRequest, HostResponse } from './hostProtocol.js';
export type { DecisionTrace } from './decision.js';
