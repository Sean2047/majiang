// src/ai/opponent.ts —— 浏览器对手：按场抽样人格 + 偏好、按局 resolveParams（TASK-029 §1.6）
//
// 决策宿主（decisionHost.ts）与同步对手（createSampledAiSelector）共用 sampleOpponents/opponentParams，等价性由构造保证。
// roundOrdinal ＝ match.history.length（同局牌墙口径，TASK-021）：宿主经 decide 请求拿到（MatchSession 给出），
// 同步对手经调用方提供的 roundOrdinal() 拿到（MatchSession.roundOrdinal，或 headless runMatch 的局观察者）。
// ε 流状态从 epsilonSeed(matchSeed, seat) 起，跨局连续消耗（S5-INTERFACE-DESIGN §5.2）。
// TASK-039：行为（弃牌模型/表组）按 OpponentTable.aiVersion 解析——宿主、同步对手、牌谱重放、headless 臂取行为的唯一入口是 opponentParams → resolveParams。

import type { Action } from '../families/mahjong/actions.js';
import type { MahjongPlayerView } from '../families/mahjong/view.js';
import type { Seat } from '../platform/seat.js';
import type { Selector } from '../ruleset/riichi/mappings.js';
import { decide } from './decide.js';
import { assertDifficulty, DIFFICULTY_DEFAULT } from './difficulty.js';
import { AI_VERSION, aiBehaviorOf, type ResolvedParams } from './params.js';
import { samplePersonalities, type Personality } from './personality.js';
import { assignPreferences, type PreferenceAssignment } from './preference.js';
import { resolveParams } from './resolve.js';
import { advanceRandom, epsilonSeed } from './rng.js';

/** 一场的对手设定（纯数据，结构化克隆安全） */
export interface OpponentTable {
  readonly matchSeed: number;
  /** 按座位号索引（viewer 座位也有一项，不用） */
  readonly personalities: readonly Personality[];
  readonly preferences: readonly PreferenceAssignment[];
  /** 全桌一个标量（ADR-025 §取代范围、AI-5.2）；按局在 resolveParams 第二步生效，抽样不受影响（TASK-034） */
  readonly difficulty: number;
  /** 行为版本（TASK-039 §1.6，AI_BEHAVIORS 的键）：浏览器开局 ＝ AI_VERSION，牌谱重放 ＝ 记录里的版本 */
  readonly aiVersion: string;
}

/** difficulty 越界或非数、aiVersion 不在 AI_BEHAVIORS 内抛错（宿主 init、牌谱重放、headless 臂都经这里）；抽样与 aiVersion 无关 */
export function sampleOpponents(matchSeed: number, seatCount: number, aiSeats: readonly Seat[], difficulty: number = DIFFICULTY_DEFAULT, aiVersion: string = AI_VERSION): OpponentTable {
  assertDifficulty(difficulty);
  aiBehaviorOf(aiVersion);
  return { matchSeed, personalities: samplePersonalities(matchSeed, seatCount, aiSeats), preferences: assignPreferences(matchSeed, seatCount), difficulty, aiVersion };
}

export function opponentParams(t: OpponentTable, seat: Seat, roundOrdinal: number): ResolvedParams {
  return resolveParams(t.personalities[seat], t.difficulty, t.preferences[seat], t.matchSeed, seat, roundOrdinal, t.aiVersion);
}

/** 按局缓存 resolveParams（同一局内参数不变；换局时重解析，O(局序号)） */
export function paramsCache(t: OpponentTable, seat: Seat): (roundOrdinal: number) => ResolvedParams {
  let ordinal = -1;
  let params: ResolvedParams | null = null;
  return (n) => {
    if (params === null || n !== ordinal) {
      params = opponentParams(t, seat, n);
      ordinal = n;
    }
    return params;
  };
}

export interface SampledSeatContext {
  readonly seatCount: number;
  /** 本场全部 AI 座位（readDepth 约束的作用域）；须与宿主 init 的 seats 相同 */
  readonly aiSeats: readonly Seat[];
  /** 当前局序号（match.history.length）；在本座位被询问时读取 */
  readonly roundOrdinal: () => number;
  /** 全桌难度（缺省 DIFFICULTY_DEFAULT＝恒等）；须与宿主 init 的 difficulty 相同（TASK-034） */
  readonly difficulty?: number;
  /** 行为版本（缺省 AI_VERSION）；牌谱重放传记录里的版本（TASK-039 §1.6） */
  readonly aiVersion?: string;
  /** 本座位已决策次数（缺省 0）：ε 流从这么多步之后起，与宿主 init 的 resumeDecisions[seat] 同义（TASK-042 §1.3） */
  readonly resumeDecisions?: number;
}

/**
 * 按局取参的同步选择器（TASK-031 §1.2）：每次决策用 paramsAt(roundOrdinal()) 的参数对象；
 * ε 流从 epsilonSeed(matchSeed, seat) 起（与 createAiSelector 同）。常量 paramsAt 即固定参数。
 * rngStart（TASK-033 §1.6，跑分的 ε 流盐）：给定时 ε 流从它起；缺省逐位不变。只经 ε 起作用（ε 未生效时 rngState 原样返回）。
 */
export function createScheduledSelector(
  matchSeed: number,
  seat: Seat,
  paramsAt: (roundOrdinal: number) => ResolvedParams,
  roundOrdinal: () => number,
  rngStart?: number
): Selector<MahjongPlayerView<unknown>, Action> {
  let rngState = rngStart ?? epsilonSeed(matchSeed, seat);
  return (view, legalActions) => {
    const d = decide(view, legalActions, paramsAt(roundOrdinal()), rngState);
    rngState = d.rngState;
    return d.action;
  };
}

/** 与决策宿主逐决策等价的同步对手（headless 自对局、牌谱 v3 重放、测试对照） */
export function createSampledAiSelector(matchSeed: number, seat: Seat, ctx: SampledSeatContext): Selector<MahjongPlayerView<unknown>, Action> {
  const table = sampleOpponents(matchSeed, ctx.seatCount, ctx.aiSeats, ctx.difficulty, ctx.aiVersion);
  const rngStart = ctx.resumeDecisions === undefined ? undefined : advanceRandom(epsilonSeed(matchSeed, seat), ctx.resumeDecisions);
  return createScheduledSelector(matchSeed, seat, paramsCache(table, seat), ctx.roundOrdinal, rngStart);
}
