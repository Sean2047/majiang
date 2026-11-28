// src/ruleset/sichuan/match.ts —— 川式整场层：SichuanMatchState / createMatch / advanceMatch（TASK-072 §1.1）
//
// 依据：RULESET_sc_v0.1.md RC-F1（局制：hands 4 / 8 / 16 盘，默认 8）· RC-F3（首盘庄家座 0；此后由上盘首个和者坐庄 / 一炮多响由放炮者 / 无人和不变）·
//       RC-F4（盘数打满即终局，无击飞）· RC-P1（起始 25000 分可低于 0、同分按起家顺；DEC-229）
// 与台式 match.ts 同一结构（M1：第四份同构，不抽基类），更简单：下盘庄家由 Round 层写进 RoundEnded.nextDealer（finish.ts sichuanNextDealer，F2），
// 本文件只数盘数——每盘（含庄家不变的盘）计一次，不据 continuation 判局数（RC-F3 v0.1d）。无圈风（roundWind 恒东）、无连庄计数、无供托。

import { Seat } from '../../platform/seat.js';
import { GameResult } from '../../families/mahjong/state.js';
import { GameEvent } from '../../families/mahjong/actions.js';
import { deriveRoundSeed, computeRanks } from '../../families/mahjong/matchKit.js';
import type { SichuanRoundSetup } from './init.js';
import type { SichuanMatchLength, SichuanRuleConfig } from './types.js';

/** [RC-P1][DEC-229] 起始分：四家都从 25000 开始，可低于 0 */
const START_SCORE = 25000;

/** [RC-F1] 盘数的定义域（类型之外的运行期断言：配置可能来自 JSON） */
const MATCH_LENGTHS: readonly SichuanMatchLength[] = [4, 8, 16];

export interface SichuanMatchState {
  readonly matchSeed: number;
  readonly config: SichuanRuleConfig;
  /** 起家（首盘庄家），整场不变，供同分按起家顺；恒为 0（RC-F3 首盘庄家为座 0） */
  readonly startingDealer: Seat;
  readonly scores: readonly number[];
  readonly dealer: Seat;
  /** 已完成的盘（round seed 取 history.length，INV-B10；盘数打满即终局） */
  readonly history: readonly GameResult[];
  readonly phase: 'playing' | 'ended';
  readonly finalRanking: readonly number[] | null;
}

export type SichuanAdvanceResult =
  | { readonly t: 'continue'; readonly match: SichuanMatchState; readonly setup: SichuanRoundSetup }
  | { readonly t: 'ended'; readonly match: SichuanMatchState; readonly event: Extract<GameEvent, { t: 'GameEnded' }> };

export function createMatch(matchSeed: number, config: SichuanRuleConfig, seatCount: number): SichuanMatchState {
  if (!MATCH_LENGTHS.includes(config.hands)) throw new Error(`sichuan: hands ${String(config.hands)} 非法（RC-F1 取 4 / 8 / 16）`);
  const startingDealer: Seat = 0;
  return {
    matchSeed,
    config,
    startingDealer,
    scores: new Array<number>(seatCount).fill(START_SCORE),
    dealer: startingDealer,
    history: [],
    phase: 'playing',
    finalRanking: null,
  };
}

/** 由当前 SichuanMatchState 产出可直接传入 init() 的 SichuanRoundSetup；round seed 的第二参数是已完成盘数（INV-B10） */
export function initialRoundSetup(match: SichuanMatchState): SichuanRoundSetup {
  return {
    seed: deriveRoundSeed(match.matchSeed, match.history.length),
    dealer: match.dealer,
    scores: match.scores.slice(),
  };
}

function findRoundEnded(roundEvents: readonly GameEvent[]): Extract<GameEvent, { t: 'RoundEnded' }> {
  const found = roundEvents.find((e): e is Extract<GameEvent, { t: 'RoundEnded' }> => e.t === 'RoundEnded');
  if (found === undefined) throw new Error('advanceMatch: roundEvents 中缺少 RoundEnded 事件');
  return found;
}

/**
 * [RC-F1/F3/F4] roundEvents 是该盘全部事件；result 只原样追加进 history。
 * 下盘庄家 ＝ RoundEnded.nextDealer；已完成盘数 ≥ config.hands ⇒ 终局，顺位按终局分、同分按起家顺（RC-P1）。
 */
export function advanceMatch(match: SichuanMatchState, roundEvents: readonly GameEvent[], result: GameResult): SichuanAdvanceResult {
  const roundEnded = findRoundEnded(roundEvents);
  if (roundEnded.continuation === 'end') throw new Error("sichuan advanceMatch: RoundEnded.continuation 'end' 不应出现（川式无击飞，终局由本函数判定）");
  const history = [...match.history, result];
  const scores = roundEnded.scores.slice();
  const dealer = roundEnded.nextDealer;
  if (history.length >= match.config.hands) {
    const ranks = computeRanks(scores, match.startingDealer);
    const ended: SichuanMatchState = { ...match, dealer, scores, history, phase: 'ended', finalRanking: ranks };
    return { t: 'ended', match: ended, event: { t: 'GameEnded', finalScores: scores.slice(), ranks } };
  }
  const next: SichuanMatchState = { ...match, dealer, scores, history };
  return { t: 'continue', match: next, setup: initialRoundSetup(next) };
}
