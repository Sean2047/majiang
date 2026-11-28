// shell/model/table.ts —— 桥接层交给渲染器的视图类型（TASK-018 §1.1，INV-A7 / DEC-073）
//
// 只含标量与既有公开类型：不含 MahjongState / MatchState / Phase / RuleConfig，
// 也不用 unknown / any / object / Record<string, unknown> 夹带状态形字段（DoD #14，评审项）。
import type { TileId, TileType, Action, GameEvent, MahjongPlayerView } from '../../families/mahjong/index.js';
import type { Seat } from '../../platform/seat.js';

export interface MatchInfo {
  readonly roundIndex: number;
  readonly roundWind: TileType;
  readonly dealer: Seat;
  readonly honba: number;
  readonly riichiSticks: number;
  readonly scores: readonly number[];
  readonly phase: 'playing' | 'ended';
  readonly finalRanking: readonly number[] | null;
}

export type PauseReason =
  | { readonly t: 'humanDecision'; readonly seat: Seat; readonly legalActions: readonly Action[] }
  /** 非 viewer 的外部决策座位在等待（TASK-024）：只带座位，不带 legalActions——合法动作经 MatchSession.pendingRequest() 交决策者 */
  | { readonly t: 'aiDecision'; readonly seat: Seat }
  /** 一局结束，等待 continueRound()；endsMatch＝继续后整场结束（由桥接层只读预演 advanceMatch 得出：飞人 / 局数用尽 / 和了止め，TASK-020 DEC-080） */
  | { readonly t: 'roundResult'; readonly endsMatch: boolean }
  | { readonly t: 'matchEnded' }; // 整场结束，终态

/** 局末亮牌：一家的最终手牌（TASK-020 §1.6） */
export interface ShowdownHand {
  readonly seat: Seat;
  readonly tiles: readonly TileId[];
}

export interface TableView {
  readonly match: MatchInfo;
  /** 观察者座位的视图（project(state, viewer) 的独立拷贝） */
  readonly view: MahjongPlayerView;
  /** 会话每次返回都处于某个暂停点 */
  readonly pause: PauseReason;
  /** 每家配牌张数（标量；由桥接层从牌墙布局参数推导，渲染器据此推算他家手牌背面张数，DEC-075） */
  readonly handSize: number;
  /** 局末四家手牌：仅 roundResult / matchEnded 暂停点非 null，其余恒为 null——对局进行中他家手牌不得出现在此（INV-A2/B3，TASK-020 §1.6） */
  readonly showdown: readonly ShowdownHand[] | null;
}

export interface StepOutput {
  /** 本次调用期间新产生、已按观察者投影且经 deliverStep 门控的事件，按产生顺序 */
  readonly events: readonly GameEvent[];
  readonly table: TableView;
}
