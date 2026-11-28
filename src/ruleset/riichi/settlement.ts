// src/ruleset/riichi/settlement.ts
// TASK-003 CREATES #5 — F1-F8：荒牌流局、听牌料、连庄/轮庄、途中流局、本场/供托精算、结算顺序、终局判定
//
// 依据：RULESET_riichi_v0.1.md §11(RS-D) · §12(RS-P) · §2(RS-F3 连庄/终局)
//
// ★ 已裁决（ADR-030，2026-09-24，OPEN_DECISIONS H1 → 读法①）：下述供托处理即定案；INV-B13 已改写为
//   「Σdelta + 该笔引起的供托池变化×1000 == 0」，本文件的供托贷方正好满足该式。以下为原登记说明，保留作历史。
// 供托（kyoutaku）精算与 INV-B13「每次结算守恒」之间的关系：本文件的实现假定供托的
// 借方（-1000）在宣言立直的那一刻即在"外部"（Match 级、跨局持久化的账本）已经实现，
// Round 级的 `scores[]` 依 state.ts G6【固定】声明局内全程不得修改，因此本 Settlement
// 只能表达"贷方"（+riichiSticks×1000 记入和了者）而没有对应座位的借方——这使得供托部分
// 的 delta 不满足严格意义上的逐笔归零。本手点数与本场加算两部分本身仍是精确零和（由
// scoreTableRow/paymentsFromBase 的对称结构保证）。这是本任务对一处底层张力的推导结论，
// 不是回避——张力的根源、两种可能读法、为何选择本读法，见交付说明，供开发者确认。

import { Seat } from '../../platform/seat.js';
import { MahjongState, GameResult } from '../../families/mahjong/state.js';
import { Settlement } from '../../families/mahjong/actions.js';
import { KYOUTAKU_UNIT_POINTS } from '../../families/mahjong/conservation.js';
import { WinEvaluation } from './score.js';

// ─────────────────────────────────────────────────────────────────────────
// F1/F2　荒牌平局与听牌料（RS-D1）
// ─────────────────────────────────────────────────────────────────────────

/** [RS-D1] 可摸张数 = 0 且无人和牌 */
export function isExhaustiveDraw(state: MahjongState): boolean {
  return state.wall.liveEnd - state.wall.drawHead + 1 <= 0;
}

/**
 * [RS-D1【固定】] 听牌料表——0/4 家听牌无罚符；1/2/3 家按表分配。
 * 形式听牌（无役）与振听均计入听牌——本函数只接受调用方已按此口径算好的 tenpai[]，
 * 不在本函数内重新判定"有没有役"（那会越界重判牌型，违反本任务 §0 第 6 条纪律）。
 */
export function exhaustiveDrawPayments(tenpai: readonly boolean[]): number[] {
  const seatCount = tenpai.length;
  const listenerCount = tenpai.filter(Boolean).length;
  const delta = new Array<number>(seatCount).fill(0);
  if (listenerCount === 0 || listenerCount === seatCount) return delta;

  const table: Record<number, { payer: number; receiver: number }> = {
    1: { payer: 1000, receiver: 3000 },
    2: { payer: 1500, receiver: 1500 },
    3: { payer: 3000, receiver: 1000 },
  };
  const { payer, receiver } = table[listenerCount];
  for (let s = 0; s < seatCount; s++) delta[s] = tenpai[s] ? receiver : -payer;
  return delta;
}

// ─────────────────────────────────────────────────────────────────────────
// F3　连庄 / 轮庄（RS-F3）
// ─────────────────────────────────────────────────────────────────────────

/** [RS-D1/RS-F3] 庄家和牌，或庄家听牌流局 → 连庄；否则轮庄 */
export function dealerContinues(dealerWon: boolean, dealerTenpaiOnDraw: boolean): boolean {
  return dealerWon || dealerTenpaiOnDraw;
}

// ─────────────────────────────────────────────────────────────────────────
// F8　终局判定（RS-F3）—— 本任务只能算 Round 内可见的一半：`tobi`。
// `agariYame`（是否为整场最终局 + 庄家是否居首位）需要 Match 级"这是第几局/整场是否
// 已到最后一局"的信息，MahjongState（Round 级快照）不携带这个量——ADR-018 的 Match/Round
// 分层本就把"整场进度"划给环境层的 advanceMatch。本函数因此只判定 tobi，agariYame 分支
// 留空由调用方（环境层）在拿到本函数结果后再行叠加判断，不在本函数内假装能判定。
// ─────────────────────────────────────────────────────────────────────────

/** [RS-F3【配置项】TASK-007 起改读 `RuleConfig.tobi`（`TD-A12` 已关闭），不再硬编码 MVP 默认值 */
export function anySeatBusted(scoresAfterSettlement: readonly number[], tobi: boolean): boolean {
  if (!tobi) return false;
  return scoresAfterSettlement.some((s) => s < 0);
}

export type Continuation = 'dealerRepeat' | 'rotate' | 'end';

/** [F3][F8-tobi] Round 级可判定的 continuation；agariYame 的额外终局条件由环境层叠加 */
export function determineContinuation(
  baseScores: readonly number[],
  delta: readonly number[],
  dealerContinuesFlag: boolean,
  tobi: boolean
): Continuation {
  const after = baseScores.map((s, i) => s + delta[i]);
  if (anySeatBusted(after, tobi)) return 'end';
  return dealerContinuesFlag ? 'dealerRepeat' : 'rotate';
}

// ─────────────────────────────────────────────────────────────────────────
// F5/F6/F7　和了结算：本手点数 → 本场加算 → 供托回收（结算顺序）
// ─────────────────────────────────────────────────────────────────────────

export interface WinDeltaInput {
  seatCount: number;
  winner: Seat;
  winnerIsDealer: boolean;
  dealer: Seat;
  isTsumo: boolean;
  /** 荣和时的放铳者；自摸时忽略（自摸的庄/闲分流改用上面的 dealer 字段） */
  loser: Seat | null;
  evaluation: WinEvaluation;
  honba: number;
  riichiSticks: number;
}

/**
 * [F7 结算顺序：本手点数支付 → 本场加算 → 供托回收] 单一和了者（headBump 后恒为 1 家）
 * 的完整 delta。
 * [RS-P1] 本场：荣和放铳者 +300×本场；自摸每家 +100×本场。
 * [RS-P2][★ 见文件头部开放项] 供托：riichiSticks×1000 全部计入和了者贷方，
 * 本函数不在同一笔里扣任何座位的借方（该借方已在宣言立直的那一刻于 Match 级账本实现，
 * 不在本 Settlement 的表达范围内——这是本文件顶部记录的推导结论）。
 */
export function computeWinDelta(input: WinDeltaInput): number[] {
  const delta = new Array<number>(input.seatCount).fill(0);
  const { payments } = input.evaluation;

  if (input.isTsumo) {
    // [RS-U2][RS-S2][RS-P1] 自摸：每家支付基本点 + 100×本场。
    // 庄家自摸：闲家三家等额支付；闲家自摸：庄家那份 vs 另两名闲家那份不等额（RS-S2）。
    const honbaEach = 100 * input.honba;
    for (let s = 0; s < input.seatCount; s++) {
      if (s === input.winner) continue;
      const pay = input.winnerIsDealer
        ? payments.dealer.tsumo.fromEach
        : s === input.dealer
        ? payments.nonDealer.tsumo.fromDealer
        : payments.nonDealer.tsumo.fromNonDealer;
      delta[s] -= pay + honbaEach;
      delta[input.winner] += pay + honbaEach;
    }
  } else {
    // [RS-U2][RS-S2][RS-P1] 荣和：放铳者单独支付基本点 + 300×本场
    const pay = (input.winnerIsDealer ? payments.dealer.ron : payments.nonDealer.ron) + 300 * input.honba;
    if (input.loser !== null) {
      delta[input.loser] -= pay;
      delta[input.winner] += pay;
    }
  }

  delta[input.winner] += input.riichiSticks * KYOUTAKU_UNIT_POINTS; // [RS-P2][★ 开放项] 供托贷方，见文件头部
  return delta;
}

// ─────────────────────────────────────────────────────────────────────────
// 顶层装配：GameResult（供 mappings.ts 的 transition/settle 直接产出 Phase.Ended.result）
// ─────────────────────────────────────────────────────────────────────────

/** 和了结算（Tsumo/Ron 共用，多家荣和已由 calls.ts 的 resolveMultiRon 收窄为单一 winner） */
export function buildWinGameResult(state: MahjongState, delta: number[]): GameResult {
  const settlement: Settlement = { at: state.turn, kind: 'Win', delta };
  return { settlements: [settlement] };
}

/** [F1/F2] 荒牌平局结算 */
export function buildExhaustiveGameResult(state: MahjongState, tenpai: readonly boolean[]): GameResult {
  const delta = exhaustiveDrawPayments(tenpai);
  const settlement: Settlement = { at: state.turn, kind: 'Exhaustive', delta };
  return { settlements: [settlement] };
}

/** [F4] 途中流局结算——本场 +1、庄家续任、供托留场，均无点数移动（delta 全 0） */
export function buildAbortiveGameResult(state: MahjongState): GameResult {
  const delta = new Array<number>(state.hands.length).fill(0);
  const settlement: Settlement = { at: state.turn, kind: 'Exhaustive', delta };
  return { settlements: [settlement] };
}
