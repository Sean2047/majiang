// families/mahjong 引擎导出面（TASK-015，DEC-068 I1④ / DEC-069）
//
// shell 与 app 只能经本文件访问本层（depcruise 规则 shell-only-via-engine-index）。
// 只用显式具名导出，禁止 `export *`——导出面的增删必须是一次有意识的编辑，
// 并同步 src/headless/engineSurface.test.ts 的期望清单。
//
// 刻意不导出：decompose/hand 的算法函数；conservation.ts 的三个 assert*（校验器是 headless/测试工具）。
export { typeOf, copyOf, isFlower, isRedTileId, rankOf, flowerIdOf } from './types.js';
export type { TileId, TileType, RuleConfig } from './types.js';
export { setCountOf, handSizeOf } from './decompose.js'; // 面子数 / 13 张等价张数（TASK-062 ▢-4，DEC-234；纯函数，非分解算法）
export type { DecomposeOptions, SevenPairsRule } from './decompose.js';
export type { Action, GameEvent, Settlement, HandWinner, ProjectEvent } from './actions.js';
export type { MahjongState, Phase, GameResult, Meld, Discard } from './state.js';
export type { MahjongPlayerView, PublicPhase, PublicRiichiState, MahjongHandAnalysis } from './view.js';
export type { Selector, MahjongRuleModule, RuleTypes, HeldEvents } from './ruleModule.js'; // 规则模块接口（TASK-055 §1.2；HeldEvents：TASK-059 会话按接口调用）
