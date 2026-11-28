// src/families/mahjong/ruleModule.ts —— 规则模块接口（TASK-055 §1.2，DEC-181 ⑥ / DEC-199）
//
// 一套麻将规则对外提供的全部入口，形状取自立直导出面（src/ruleset/riichi/index.ts）。只有类型、没有实现：
// 各规则集在 src/ruleset/<id>/ 组装自己的模块，注册在 src/ruleset/registry.ts；app 与 shell 按 ruleId 取模块。
// M1：第一个实现（立直）+ 三份完整规格（港 / 台 / 川）之上抽取，DEC-181 ⑥ 已授权；相同机制下沉 families 在 056/057 做。
//
// 规则集自有的类型（配置、ext、Match 级状态、局起始参数、统计）经 RuleTypes 捆绑传入，
// 本层不认识其中任何一个（families 不得依赖 ruleset，ADR-003）。

import type { Seat } from '../../platform/seat.js';
import type { Action, GameEvent, ProjectEvent } from './actions.js';
import type { ActionEnvelope, GameResult, MahjongState, Phase } from './state.js';
import type { MahjongHandAnalysis, MahjongPlayerView } from './view.js';
import type { TileId } from './types.js';

/** σ 的类型：与规则无关的"视图 + 合法动作 → 动作"（TASK-055 F3：自 ruleset/riichi/mappings.ts 迁来，立直导出面保留同名再导出） */
export type Selector<V, A> = (view: V, legalActions: readonly A[]) => A;

/** 一套规则自有的类型（捆绑传入，免得接口带八个类型参数） */
export interface RuleTypes {
  /** 规则配置（立直 RuleConfig） */
  readonly config: unknown;
  /** MahjongState.ext（立直 undefined，ADR-033） */
  readonly ext: unknown;
  /** MahjongPlayerView.ext（立直 undefined，ADR-033） */
  readonly viewExt: unknown;
  /** Match 级状态（立直 MatchState） */
  readonly match: unknown;
  /** 一局的起始参数（立直 RoundSetup） */
  readonly setup: unknown;
  /** advanceMatch 的结果（立直 AdvanceMatchResult） */
  readonly advance: unknown;
  /** 一局的统计（立直 RoundTally） */
  readonly tally: unknown;
  /** 统计累加器（立直 MetricSums） */
  readonly sums: unknown;
}

/** 单步推进的结果（与立直 round.ts StepResult 同形） */
export type RuleStepResult<C, X> =
  | { readonly t: 'advanced'; readonly state: MahjongState<C, X>; readonly events: GameEvent[] }
  | { readonly t: 'awaiting'; readonly seat: Seat };

/** 响应窗口内暂扣的事件（实现见 eventDelivery.ts，TASK-057b 自立直下沉） */
export interface HeldEvents {
  readonly held: readonly GameEvent[];
}

export interface MahjongRuleModule<T extends RuleTypes> {
  /** 规则集 id（与 src/ruleset/registry.ts 的 RuleId 一致） */
  readonly ruleId: string;
  readonly defaultConfig: T['config'];

  // ── Round 级映射（PROJECT_PLAN §4.1）──
  init(setup: T['setup'], config: T['config']): MahjongState<T['config'], T['ext']>;
  legalActions(state: MahjongState<T['config'], T['ext']>, seat: Seat): Action[];
  transition(state: MahjongState<T['config'], T['ext']>, env: ActionEnvelope): { state: MahjongState<T['config'], T['ext']>; events: GameEvent[] };
  settle(state: MahjongState<T['config'], T['ext']>): GameResult;
  project(state: MahjongState<T['config'], T['ext']>, seat: Seat): MahjongPlayerView<T['viewExt']>;
  readonly projectEvent: ProjectEvent;

  // ── Match 级（环境层）──
  createMatch(matchSeed: number, config: T['config'], seatCount: number): T['match'];
  initialRoundSetup(match: T['match']): T['setup'];
  advanceMatch(match: T['match'], roundEvents: readonly GameEvent[], result: GameResult): T['advance'];
  assertRoundSeedFresh(seen: Set<number>, matchSeed: number, seed: number): void;

  // ── 单步推进与事件投递 ──
  stepRound(
    state: MahjongState<T['config'], T['ext']>,
    agents: readonly (Selector<MahjongPlayerView<T['viewExt']>, Action> | undefined)[],
  ): RuleStepResult<T['config'], T['ext']>;
  decisionSeat(state: MahjongState<T['config'], T['ext']>): Seat | null;
  deliverStep(state: HeldEvents, before: Phase, after: Phase, events: readonly GameEvent[]): { delivered: GameEvent[]; held: HeldEvents };
  readonly EMPTY_DELIVERY: HeldEvents;

  // ── 辅助显示与统计 ──
  analyze(view: MahjongPlayerView<T['viewExt']>): MahjongHandAnalysis | null;
  tallyRound(events: readonly GameEvent[], seat: Seat): T['tally'];
  emptySums(): T['sums'];
  addTally(sums: T['sums'], t: T['tally']): void;
  placementPoints(finalScores: readonly number[], ranks: readonly number[], config: T['config']): number[];

  // ── 牌的守恒（可选；TASK-083 §1.4，DEC-274 ▢-2 ①）──
  /** 规则集声明的额外守恒区（按座位的 TileId；血流的自摸和牌张）；未定义 ⇒ 驱动按五区核验（立直 / 港 / 台 / 川式血战） */
  setAsideTiles?(state: MahjongState<T['config'], T['ext']>): readonly (readonly TileId[])[] | undefined;
}
