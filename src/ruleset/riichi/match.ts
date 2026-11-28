// src/ruleset/riichi/match.ts
// TASK-011 CREATES #1 — MatchState / advanceMatch：Match 级续局/连庄/轮庄/终局判定
//
// 依据：ADR-018（Match/Round 两级生命周期）· RULESET_riichi_v0.1.md RS-F1-F4 ·
//       ENVIRONMENT_v0.3.md EV-1.1-1.4 · settlement.ts F8 节头部注释（本文件的直接交接点）
//
// ★ MatchState 不在 docs/contracts/action-and-event.ts 冻结范围内（该契约只冻结
//   Action/GameEvent/Settlement/HandWinner）。本文件按 M1 只实现当前 driver（TASK-012）
//   真正需要的子集；venueId/seats/difficulty/chemistry/preferences/jitterStates 等字段
//   留给 TASK-012/S4/S5/S6 按需追加到本类型，不得另建平行类型（`docs/tasks/TASK-011-*.md` §1.1/§6）。

import { Seat } from '../../platform/seat.js';
import { TileType, RuleConfig } from '../../families/mahjong/types.js';
import { GameResult } from '../../families/mahjong/state.js';
import { GameEvent } from '../../families/mahjong/actions.js';
import { KYOUTAKU_UNIT_POINTS } from '../../families/mahjong/conservation.js';
import { RoundSetup } from './init.js';
import { deriveRoundSeed, computeRanks } from '../../families/mahjong/matchKit.js';

/** [RS-T1] 风牌 z1-z4（东南西北）＝ TileType 27-30；编码事实而非规则口径分支（`replay.ts` 同一先例） */
const WIND_CYCLE: readonly TileType[] = [27, 28, 29, 30];

// ─────────────────────────────────────────────────────────────────────────
// MatchState（EV-1.2 右缩尺寸，§1.1）
// ─────────────────────────────────────────────────────────────────────────

export interface MatchState {
  matchSeed: number;
  config: RuleConfig;
  /** 起家（kyoku 1 庄家），整场不变，供终局顺位并列 tie-break；当前恒为 0（无座位分配机制） */
  startingDealer: Seat;
  scores: number[];
  dealer: Seat;
  roundWind: TileType;
  /** 0 起，全局 kyoku 计数——只在 rotate 时 +1，dealerRepeat 不变 */
  roundIndex: number;
  honba: number;
  riichiSticks: number;
  /** 血战到底预留（ADR-024 G5 同源），立直中恒全 false */
  finished: boolean[];
  history: GameResult[];
  phase: 'playing' | 'ended';
  finalRanking: number[] | null;
}

export type AdvanceMatchResult =
  | { t: 'continue'; match: MatchState; setup: RoundSetup }
  | { t: 'ended'; match: MatchState; event: Extract<GameEvent, { t: 'GameEnded' }> };

// roundSeed 派生（INV-B10）、同场种子互异自校验与终局顺位（RS-F4）：TASK-057b 下沉 families/mahjong/matchKit.ts（港式同用），此处再导出
export { deriveRoundSeed, computeRanks, assertRoundSeedFresh } from '../../families/mahjong/matchKit.js';

// ─────────────────────────────────────────────────────────────────────────
// createMatch / initialRoundSetup
// ─────────────────────────────────────────────────────────────────────────

/** [RS-F4] `startPoints` 本任务是其第一个真实消费方（Round 引擎层此前无消费点，`TD-A12` 备注） */
export function createMatch(matchSeed: number, config: RuleConfig, seatCount: number): MatchState {
  const startingDealer: Seat = 0;
  return {
    matchSeed,
    config,
    startingDealer,
    scores: new Array<number>(seatCount).fill(config.startPoints),
    dealer: startingDealer,
    roundWind: WIND_CYCLE[0],
    roundIndex: 0,
    honba: 0,
    riichiSticks: 0,
    finished: new Array<boolean>(seatCount).fill(false),
    history: [],
    phase: 'playing',
    finalRanking: null,
  };
}

/** 由当前 `MatchState` 产出可直接传入 `init()` 的 `RoundSetup`（DoD #13） */
export function initialRoundSetup(match: MatchState): RoundSetup {
  return {
    seed: deriveRoundSeed(match.matchSeed, match.history.length),
    dealer: match.dealer,
    roundWind: match.roundWind,
    honba: match.honba,
    riichiSticks: match.riichiSticks,
    scores: match.scores.slice(),
    finished: match.finished.slice(),
  };
}

// ─────────────────────────────────────────────────────────────────────────
// advanceMatch（§1.2/§1.3）
// ─────────────────────────────────────────────────────────────────────────

function findRoundEnded(roundEvents: readonly GameEvent[]): Extract<GameEvent, { t: 'RoundEnded' }> {
  const found = roundEvents.find((e): e is Extract<GameEvent, { t: 'RoundEnded' }> => e.t === 'RoundEnded');
  if (found === undefined) {
    throw new Error('advanceMatch: roundEvents 中缺少 RoundEnded 事件');
  }
  return found;
}

/**
 * [ADR-030][TASK-012 新发现] "立直宣言者的 −1000 借方在 Match 级账本实现"（ADR-030 Decision
 * 原文）——Round 级 `state.scores` 五项快照【固定】局内不得直接改（`state.ts` G6），
 * `RiichiDeclared` 因此只把 `riichiSticks`（供托池）算加了，从未有任何调用方把对应的借方
 * 记到宣言者自己的分数上；`RoundEnded.scores` 只是 `state.scores（未扣）+ delta`。
 * `TASK-012` 用批量自对局撞出 `INV-B12`（点数守恒）零星失败——Σscores 恰好多出"本局宣言
 * 次数 × 1000"——定位到本函数：`advanceMatch` 是唯一同时持有 `roundEvents`（含
 * `RiichiDeclared`）与该局终值 `scores` 的位置，是补这笔借方的唯一恰当落点。 */
function applyRiichiDeclarationDebits(scores: readonly number[], roundEvents: readonly GameEvent[]): number[] {
  const out = scores.slice();
  for (const e of roundEvents) {
    if (e.t === 'RiichiDeclared') out[e.seat] -= KYOUTAKU_UNIT_POINTS;
  }
  return out;
}

/**
 * [TD-A36] 终局快照须与"继续"分支同样把 `dealer`/`honba`/`riichiSticks` 同步为该局
 * `RoundEnded` 的终值——`riichiSticks` 是 `INV-B12`/`INV-B13` 在 Match 级的权威输入，
 * 留着终局前的旧值会让 `TASK-012` 的终局守恒自校验读到错误的供托数。
 */
function endMatch(
  match: MatchState,
  roundEnded: Extract<GameEvent, { t: 'RoundEnded' }>,
  finalScores: readonly number[],
  history: GameResult[]
): AdvanceMatchResult {
  const ranks = computeRanks(finalScores, match.startingDealer);
  const next: MatchState = {
    ...match,
    dealer: roundEnded.nextDealer,
    honba: roundEnded.honba,
    riichiSticks: roundEnded.riichiSticks,
    scores: finalScores.slice(),
    history,
    phase: 'ended',
    finalRanking: ranks,
  };
  return { t: 'ended', match: next, event: { t: 'GameEnded', finalScores: finalScores.slice(), ranks } };
}

/**
 * [ADR-018][RS-F1/F3] `roundEvents` 是该局 `transition()` 全程产出的完整事件数组（driver 天然
 * 持有）。`result` 只被原样追加进 `match.history`，供未来跑分器逐局回放；本函数不读取
 * `result.settlements` 的字段做判断——判断所需的一切（`nextDealer`/`honba`/`riichiSticks`/
 * `continuation`/`scores`）已在 `RoundEnded` 事件里由 Round 层算好，本函数不重新推导
 * （`TD-A28` 警示过的双份实现反模式）。
 */
export function advanceMatch(
  match: MatchState,
  roundEvents: readonly GameEvent[],
  result: GameResult
): AdvanceMatchResult {
  const roundEnded = findRoundEnded(roundEvents);
  const seatCount = match.scores.length; // INV-D1：不写字面量 4
  const totalHands = match.config.gameLength === 'hanchan' ? seatCount * 2 : seatCount;
  const history = [...match.history, result];
  // [ADR-030][TASK-012 新发现] 补上 RoundEnded.scores 缺失的立直宣言借方，见 applyRiichiDeclarationDebits 注释
  const scores = applyRiichiDeclarationDebits(roundEnded.scores, roundEvents);

  // [F8-tobi] Round 层已判定"任一家点数 < 0"，Match 层直接终局，不再检查 agariYame/局制余量
  if (roundEnded.continuation === 'end') {
    return endMatch(match, roundEnded, scores, history);
  }

  if (roundEnded.continuation === 'dealerRepeat') {
    const isLastHand = match.roundIndex === totalHands - 1;
    const dealerWon = roundEvents.some(
      (e) => e.t === 'HandWon' && e.winners.some((w) => w.seat === match.dealer)
    );
    const dealerIsFirst = computeRanks(scores, match.startingDealer)[match.dealer] === 1;
    // [RS-F3] "最终局庄家和牌且为一位时结束"——非最终局／非"和了"（听牌流局连庄）／非居首位／
    // 配置关闭，均不触发（§1.5：现有冻结契约下唯一可实现的自动停止方式，非产品口径分支）
    if (isLastHand && dealerWon && match.config.agariYame && dealerIsFirst) {
      return endMatch(match, roundEnded, scores, history);
    }
    const next: MatchState = {
      ...match,
      dealer: roundEnded.nextDealer,
      honba: roundEnded.honba,
      riichiSticks: roundEnded.riichiSticks,
      scores: scores.slice(),
      history,
    };
    return { t: 'continue', match: next, setup: initialRoundSetup(next) };
  }

  // continuation === 'rotate'
  const newRoundIndex = match.roundIndex + 1;
  if (newRoundIndex >= totalHands) {
    // [RS-F1] 下一个 kyoku 超出局制范围——东风战东 4 轮庄 / 半庄南 4 轮庄 = 整场结束
    return endMatch(match, roundEnded, scores, history);
  }
  const windIdx = Math.floor(newRoundIndex / seatCount) % WIND_CYCLE.length;
  const next: MatchState = {
    ...match,
    roundIndex: newRoundIndex,
    roundWind: WIND_CYCLE[windIdx],
    dealer: roundEnded.nextDealer,
    honba: roundEnded.honba,
    riichiSticks: roundEnded.riichiSticks,
    scores: scores.slice(),
    history,
  };
  return { t: 'continue', match: next, setup: initialRoundSetup(next) };
}
