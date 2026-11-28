// shell/model —— 渲染器可见类型的唯一来源（TASK-017，INV-A7 / DEC-070 / DEC-071）
//
// 只是引擎导出面的窄化重导出；渲染器（shell/render）只能经本文件拿到引擎类型。
// 只用显式具名导出，禁止 `export *`——清单的增删必须是一次有意识的编辑。
//
// 刻意不导出（由 exports.type-test.ts 守类型面）：MahjongState / MatchState / Phase 及一切引擎内部状态；
// Selector（Agent 契约不属于渲染器）。
export { typeOf, copyOf, isFlower, isRedTileId, rankOf, flowerIdOf } from '../../families/mahjong/index.js';
export type {
  TileId,
  TileType,
  Action,
  GameEvent,
  Settlement,
  HandWinner,
  MahjongPlayerView,
  PublicPhase,
  MahjongHandAnalysis,
} from '../../families/mahjong/index.js';
export type { Seat } from '../../platform/seat.js';
export type { MatchInfo, PauseReason, TableView, StepOutput, ShowdownHand } from './table.js';
