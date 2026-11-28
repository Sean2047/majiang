// src/ruleset/taiwan/match.ts —— 台式整场层：TaiwanMatchState / createMatch / advanceMatch（TASK-065 §1.1）
//
// 依据：RULESET_tw_v0.1.md RT-F1（局制：东风圈默认、四圈为配置项）· RT-F3（庄家胡 / 流局连庄 n + 1、闲家胡下庄、上限 10，TW-03）·
//       RT-F4（终局：圈数打完即终局，无击飞）· RT-P1（起始 25000 分可低于 0、同分按起家顺；DEC-229）
// 与港式 match.ts 同一结构（M1：第三份同构，不抽基类）：连庄 / 下庄 / 上限由 Round 层写进 RoundEnded（finish.ts taiwanNextRound，F2），
// 本文件只决定圈风推进与是否终局，另把 RoundEnded.honba（连庄次数 n）写回整场状态。无本场、无供托（n 复用 honba 存放，RT-F3）。

import { Seat } from '../../platform/seat.js';
import { TileType } from '../../families/mahjong/types.js';
import { GameResult } from '../../families/mahjong/state.js';
import { GameEvent } from '../../families/mahjong/actions.js';
import { deriveRoundSeed, computeRanks } from '../../families/mahjong/matchKit.js';
import type { TaiwanRoundSetup } from './init.js';
import type { TaiwanRuleConfig } from './types.js';

/** [RT-F1] 圈风 z1-z4（东南西北）＝ TileType 27-30（编码事实，同立直 / 港式 match.ts） */
const WIND_CYCLE: readonly TileType[] = [27, 28, 29, 30];

/** [RT-P1][DEC-229] 起始分：四家都从 25000 开始，可低于 0 */
const START_SCORE = 25000;

export interface TaiwanMatchState {
  readonly matchSeed: number;
  readonly config: TaiwanRuleConfig;
  /** 起家（第一局庄家），整场不变，供同分按起家顺；现恒为 0（RT-F1 首庄为座 0） */
  readonly startingDealer: Seat;
  readonly scores: readonly number[];
  readonly dealer: Seat;
  readonly roundWind: TileType;
  /** 0 起，下庄次数——只在 rotate 时 +1，连庄不变（round seed 取 history.length，含连庄局，INV-B10） */
  readonly roundIndex: number;
  /** [RT-F3] 当前庄家的连庄次数 n（0 … TAIWAN_LIANZHUANG_CAP），取自上一局 RoundEnded.honba */
  readonly honba: number;
  readonly history: readonly GameResult[];
  readonly phase: 'playing' | 'ended';
  readonly finalRanking: readonly number[] | null;
}

export type TaiwanAdvanceResult =
  | { readonly t: 'continue'; readonly match: TaiwanMatchState; readonly setup: TaiwanRoundSetup }
  | { readonly t: 'ended'; readonly match: TaiwanMatchState; readonly event: Extract<GameEvent, { t: 'GameEnded' }> };

export function createMatch(matchSeed: number, config: TaiwanRuleConfig, seatCount: number): TaiwanMatchState {
  const startingDealer: Seat = 0;
  return {
    matchSeed,
    config,
    startingDealer,
    scores: new Array<number>(seatCount).fill(START_SCORE),
    dealer: startingDealer,
    roundWind: WIND_CYCLE[0],
    roundIndex: 0,
    honba: 0,
    history: [],
    phase: 'playing',
    finalRanking: null,
  };
}

/** 由当前 TaiwanMatchState 产出可直接传入 init() 的 TaiwanRoundSetup；round seed 的第二参数是已完成局数（含连庄局，INV-B10） */
export function initialRoundSetup(match: TaiwanMatchState): TaiwanRoundSetup {
  return {
    seed: deriveRoundSeed(match.matchSeed, match.history.length),
    dealer: match.dealer,
    roundWind: match.roundWind,
    scores: match.scores.slice(),
    honba: match.honba,
  };
}

function findRoundEnded(roundEvents: readonly GameEvent[]): Extract<GameEvent, { t: 'RoundEnded' }> {
  const found = roundEvents.find((e): e is Extract<GameEvent, { t: 'RoundEnded' }> => e.t === 'RoundEnded');
  if (found === undefined) throw new Error('advanceMatch: roundEvents 中缺少 RoundEnded 事件');
  return found;
}

function endMatch(match: TaiwanMatchState, scores: readonly number[], history: readonly GameResult[], dealer: Seat): TaiwanAdvanceResult {
  const ranks = computeRanks(scores, match.startingDealer);
  const next: TaiwanMatchState = { ...match, dealer, honba: 0, scores: scores.slice(), history, phase: 'ended', finalRanking: ranks };
  return { t: 'ended', match: next, event: { t: 'GameEnded', finalScores: scores.slice(), ranks } };
}

/**
 * [RT-F1/F3/F4] roundEvents 是该局全部事件；result 只原样追加进 history。
 * dealerRepeat ⇒ 庄家与圈风不变、honba ＝ RoundEnded.honba（n + 1）；rotate ⇒ 下家坐庄、honba 0，庄位轮完一圈（回到起家）⇒ 圈风进一；
 * 第 config.rounds 圈的最后一任庄家下庄 ⇒ 终局（东风圈 4 任、四圈 16 任；座位数取自 scores，INV-D1）。
 */
export function advanceMatch(match: TaiwanMatchState, roundEvents: readonly GameEvent[], result: GameResult): TaiwanAdvanceResult {
  const roundEnded = findRoundEnded(roundEvents);
  const seatCount = match.scores.length;
  const history = [...match.history, result];
  const scores = roundEnded.scores.slice();
  if (roundEnded.continuation === 'end') throw new Error("taiwan advanceMatch: RoundEnded.continuation 'end' 不应出现（台式无击飞，终局由本函数判定）");

  if (roundEnded.continuation === 'dealerRepeat') {
    const next: TaiwanMatchState = { ...match, dealer: roundEnded.nextDealer, honba: roundEnded.honba, scores, history };
    return { t: 'continue', match: next, setup: initialRoundSetup(next) };
  }

  // continuation === 'rotate'（RoundEnded.honba 恒 0）
  const newRoundIndex = match.roundIndex + 1;
  if (newRoundIndex >= seatCount * match.config.rounds) return endMatch(match, scores, history, roundEnded.nextDealer);
  const next: TaiwanMatchState = {
    ...match,
    roundIndex: newRoundIndex,
    roundWind: WIND_CYCLE[Math.floor(newRoundIndex / seatCount) % WIND_CYCLE.length],
    dealer: roundEnded.nextDealer,
    honba: roundEnded.honba,
    scores,
    history,
  };
  return { t: 'continue', match: next, setup: initialRoundSetup(next) };
}
