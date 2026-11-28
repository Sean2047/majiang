// src/ruleset/macau/match.ts —— 港式整场层：MatchState / createMatch / advanceMatch（TASK-057b §1.1）
//
// 依据：RULESET_hk_v0.1.md RH-F1（局制：东风圈默认、四圈为配置项）· RH-F3（庄家和牌连庄，含一炮多响中庄家是和者之一）·
//       RH-F4（终局：局制走完即终局，无击飞、无和了止め）· RH-P1（起始 25000 分可低于 0、同分按起家顺；DEC-222）· DEC-181 ⑧ · DEC-191 H-07（流局过庄）
// 与立直 match.ts 的分工相同（ADR-018）：连庄 / 轮庄由 Round 层写进 RoundEnded.continuation（DEC-211 057-5，港式只给
// dealerRepeat / rotate），本文件只决定圈风推进与是否终局，不重新推导庄家去留。无本场、无供托（RoundSetup 里也没有这两项）。

import { Seat } from '../../platform/seat.js';
import { TileType } from '../../families/mahjong/types.js';
import { GameResult } from '../../families/mahjong/state.js';
import { GameEvent } from '../../families/mahjong/actions.js';
import { deriveRoundSeed, computeRanks } from '../../families/mahjong/matchKit.js';
import type { MacauRoundSetup } from './init.js';
import type { MacauRuleConfig } from './types.js';

/** [RH-F1] 圈风 z1-z4（东南西北）＝ TileType 27-30（编码事实，同立直 match.ts） */
const WIND_CYCLE: readonly TileType[] = [27, 28, 29, 30];

/** [RH-P1][DEC-222] 起始分：四家都从 25000 开始，可低于 0（取代 DEC-181 ⑧ 的起始 0） */
const START_SCORE = 25000;

export interface MacauMatchState {
  readonly matchSeed: number;
  readonly config: MacauRuleConfig;
  /** 起家（第一局庄家），整场不变，供同分按起家顺；与立直相同，现恒为 0（无座位分配机制） */
  readonly startingDealer: Seat;
  readonly scores: readonly number[];
  readonly dealer: Seat;
  readonly roundWind: TileType;
  /** 0 起，庄位轮转次数——只在 rotate 时 +1，连庄不变（同立直；round seed 取 history.length，含连庄局，TD-A43） */
  readonly roundIndex: number;
  readonly history: readonly GameResult[];
  readonly phase: 'playing' | 'ended';
  readonly finalRanking: readonly number[] | null;
}

export type MacauAdvanceResult =
  | { readonly t: 'continue'; readonly match: MacauMatchState; readonly setup: MacauRoundSetup }
  | { readonly t: 'ended'; readonly match: MacauMatchState; readonly event: Extract<GameEvent, { t: 'GameEnded' }> };

export function createMatch(matchSeed: number, config: MacauRuleConfig, seatCount: number): MacauMatchState {
  const startingDealer: Seat = 0;
  return {
    matchSeed,
    config,
    startingDealer,
    scores: new Array<number>(seatCount).fill(START_SCORE),
    dealer: startingDealer,
    roundWind: WIND_CYCLE[0],
    roundIndex: 0,
    history: [],
    phase: 'playing',
    finalRanking: null,
  };
}

/** 由当前 MacauMatchState 产出可直接传入 init() 的 MacauRoundSetup；round seed 的第二参数是已完成局数（含连庄局，INV-B10） */
export function initialRoundSetup(match: MacauMatchState): MacauRoundSetup {
  return {
    seed: deriveRoundSeed(match.matchSeed, match.history.length),
    dealer: match.dealer,
    roundWind: match.roundWind,
    scores: match.scores.slice(),
  };
}

function findRoundEnded(roundEvents: readonly GameEvent[]): Extract<GameEvent, { t: 'RoundEnded' }> {
  const found = roundEvents.find((e): e is Extract<GameEvent, { t: 'RoundEnded' }> => e.t === 'RoundEnded');
  if (found === undefined) throw new Error('advanceMatch: roundEvents 中缺少 RoundEnded 事件');
  return found;
}

function endMatch(match: MacauMatchState, scores: readonly number[], history: readonly GameResult[], dealer: Seat): MacauAdvanceResult {
  const ranks = computeRanks(scores, match.startingDealer);
  const next: MacauMatchState = { ...match, dealer, scores: scores.slice(), history, phase: 'ended', finalRanking: ranks };
  return { t: 'ended', match: next, event: { t: 'GameEnded', finalScores: scores.slice(), ranks } };
}

/**
 * [RH-F1/F3/F4] roundEvents 是该局全部事件；result 只原样追加进 history。
 * dealerRepeat ⇒ 庄家与圈风不变；rotate ⇒ 下家坐庄（含流局过庄），庄位轮完一圈（回到起家）⇒ 圈风进一；
 * 第 config.rounds 圈的最后一任庄家轮庄 ⇒ 终局（东风圈 4 任、四圈 16 任；座位数取自 scores，INV-D1）。
 */
export function advanceMatch(match: MacauMatchState, roundEvents: readonly GameEvent[], result: GameResult): MacauAdvanceResult {
  const roundEnded = findRoundEnded(roundEvents);
  const seatCount = match.scores.length;
  const history = [...match.history, result];
  const scores = roundEnded.scores.slice();
  if (roundEnded.continuation === 'end') throw new Error("macau advanceMatch: RoundEnded.continuation 'end' 不应出现（港式无击飞，终局由本函数判定）");

  if (roundEnded.continuation === 'dealerRepeat') {
    const next: MacauMatchState = { ...match, dealer: roundEnded.nextDealer, scores, history };
    return { t: 'continue', match: next, setup: initialRoundSetup(next) };
  }

  // continuation === 'rotate'
  const newRoundIndex = match.roundIndex + 1;
  if (newRoundIndex >= seatCount * match.config.rounds) return endMatch(match, scores, history, roundEnded.nextDealer);
  const next: MacauMatchState = {
    ...match,
    roundIndex: newRoundIndex,
    roundWind: WIND_CYCLE[Math.floor(newRoundIndex / seatCount) % WIND_CYCLE.length],
    dealer: roundEnded.nextDealer,
    scores,
    history,
  };
  return { t: 'continue', match: next, setup: initialRoundSetup(next) };
}
