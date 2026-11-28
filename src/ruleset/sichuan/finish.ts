// src/ruleset/sichuan/finish.ts —— 川式一局的推进与结束：摸牌 / 首部补牌、和牌（血战续打）、流局三步、RoundEnded（TASK-071 §1.4 / §1.5）
//
// 每笔结算追加 settlementLog 时断言 Σ delta ＝ 0（assertSettlementBalanced(x, 0)；INV-B13 川式无供托池，运行期断言 ⇒ 3 级）。
// 和牌：一次荣和（含一炮多响、抢杠多响）或自摸 ＝ 一笔 'Win'；杠上炮再接一笔呼叫转移（settleTransfer，额 0 不发）；
// 事件顺序按 RC-X2 字面：HandWon → ScoreChanged('Win') →（杠上炮）ScoreChanged('Kan') → PlayerFinished × 和者（DEC-257 ▢-5 ②）。
// 和后：已和者 ≥ 座位数 − 1 ⇒ 结束、不流局（X43）；否则可摸 0 ⇒ 流局（X42）；否则下一个未和者摸牌（RC-M3）。
// 依据：RULESET_sc_v0.1.md RC-T2（首部补牌）· RC-M3 · RC-X1 / X2 · RC-W4 · RC-S2 / S4 · RC-D1 / D2 · RC-F3
// 血流（TASK-083 §1.3，isXueliu）：finishWin / finishExhaustiveDraw 各一个分支，血战分支逐字不动——和后不退出、不发 PlayerFinished、
// 自摸和牌张离开暗手存于和牌记录、不因和牌结束本盘、下一摸牌者按 RC-L8；本盘结束时和过的座位记 'won'、ExhaustiveDraw.tenpai 记 true（RC-L7）。

import type { Seat } from '../../platform/seat.js';
import type { TileId } from '../../families/mahjong/types.js';
import { GameEvent, HandWinner } from '../../families/mahjong/actions.js';
import { GameResult, wallRemaining } from '../../families/mahjong/state.js';
import { meldKindOf } from '../../families/mahjong/calls.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { assertSettlementBalanced } from '../../families/mahjong/conservation.js';
import { sichuanExhaustSeat, SichuanEvaluation } from './score.js';
import { SichuanSeatState, settleExhaustive, settleTransfer, settleWin, sichuanPoints } from './settle.js';
import { SichuanWinSituation, evaluateSituation } from './winSituation.js';
import type { SichuanExt, SichuanFirstWin, SichuanLedgerEntry, SichuanState, XueliuWin } from './types.js';
import { isLocked, isXueliu } from './xueliuCore.js';

export type SichuanStep = { state: SichuanState; events: GameEvent[] };

export const withExt = (state: SichuanState, patch: Partial<SichuanExt>): SichuanState => ({ ...state, ext: { ...state.ext, ...patch } });

/** 结算记录追加一条：断言 Σ delta ＝ 0（INV-B13 川式），发 ScoreChanged；返回该条下标 */
export function recordSettlement(state: SichuanState, entry: SichuanLedgerEntry, events: GameEvent[]): { state: SichuanState; index: number } {
  assertSettlementBalanced(entry.settlement, 0);
  events.push({ t: 'ScoreChanged', settlement: entry.settlement });
  const settlementLog = [...state.ext.settlementLog, entry];
  return { state: withExt(state, { settlementLog }), index: settlementLog.length - 1 };
}

/** [RC-M3] 从 base 的下家起按轮序第一个未和者（跳过已和者） */
export function nextLiveSeat(state: SichuanState, base: Seat): Seat {
  const n = state.hands.length;
  for (let k = 1; k <= n; k++) {
    const s = (base + k) % n;
    if (!state.finished[s]) return s;
  }
  throw new Error('sichuan: 已无未和者');
}

// ─────────────────────────────────────────────────────────────────────────
// 摸牌与首部补牌（RC-T2，SC-15 ①：同一端、同一指针）
// ─────────────────────────────────────────────────────────────────────────

/** [RC-F2][RC-D1] 正常摸牌：可摸 0 ⇒ 流局；否则取 tiles[drawHead] 并入手牌（INV-D13），新建摸牌链。turn 只在这里自增（同三套） */
export function drawFromHead(state: SichuanState, seat: Seat, events: GameEvent[]): SichuanStep {
  if (wallRemaining(state.wall) <= 0) return finishExhaustiveDraw(state, events);
  const tile = state.wall.tiles[state.wall.drawHead];
  const wall = { ...state.wall, drawHead: state.wall.drawHead + 1 };
  events.push({ t: 'TileDrawn', seat, tile, wallRemaining: wallRemaining(wall) });
  const next: SichuanState = {
    ...withExt(state, { chain: { seat, afterKan: false, kanIndex: null } }),
    wall,
    turn: state.turn + 1,
    hands: state.hands.map((h, s) => (s === seat ? [...h, tile] : h)),
    phase: { t: 'Act', seat, drawn: tile },
  };
  return { state: next, events };
}

/** [RC-T2][SC-15 ①] 杠后补牌：取牌墙首部（与正常摸牌同一指针）并入手牌，发 ReplacementDrawn；可摸 > 0 由 L 保证（RC-K4） */
export function replaceFromHead(state: SichuanState, seat: Seat, events: GameEvent[]): { state: SichuanState; tile: TileId } {
  if (wallRemaining(state.wall) <= 0) throw new Error('sichuan: 可摸 0 时不应开杠（RC-K4，L 层保证）');
  const tile = state.wall.tiles[state.wall.drawHead];
  const wall = { ...state.wall, drawHead: state.wall.drawHead + 1 };
  events.push({ t: 'ReplacementDrawn', seat, tile, wallRemaining: wallRemaining(wall) });
  return { state: { ...state, wall, hands: state.hands.map((h, s) => (s === seat ? [...h, tile] : h)) }, tile };
}

// ─────────────────────────────────────────────────────────────────────────
// 一局结束（RoundEnded，RC-F3）
// ─────────────────────────────────────────────────────────────────────────

/**
 * [RC-F3][DEC-257 ▢-5 ③] 下盘庄家：本局无人和 ⇒ 庄家不变；首次和牌单家 ⇒ 该和者；首次和牌多家（一炮多响 / 抢杠多响）⇒ 放炮者。
 * 072 的 advanceMatch 复用。
 */
export function sichuanNextDealer(dealer: Seat, firstWin: SichuanFirstWin | null): Seat {
  if (firstWin === null) return dealer;
  if (firstWin.winners.length === 1) return firstWin.winners[0];
  if (firstWin.from === null) throw new Error('sichuan: 多家和必为荣和（自摸恰一位和者）');
  return firstWin.from;
}

/** 本局结束：GameResult.settlements ＝ 结算记录各条；RoundEnded.scores ＝ 快照 + 结算记录逐家之和；continuation 只表庄家是否不变 */
function endRound(state: SichuanState, events: GameEvent[]): SichuanStep {
  const log = state.ext.settlementLog;
  const scores = state.scores.map((v, s) => v + log.reduce((n, e) => n + e.settlement.delta[s], 0));
  const nextDealer = sichuanNextDealer(state.dealer, state.ext.firstWin);
  const continuation = nextDealer === state.dealer ? 'dealerRepeat' : 'rotate';
  events.push({ t: 'RoundEnded', scores, nextDealer, honba: 0, riichiSticks: 0, continuation });
  const result: GameResult = { settlements: log.map((e) => e.settlement) };
  return { state: { ...state, phase: { t: 'Ended', result } }, events };
}

/**
 * [RC-D1][RC-D2] 流局：每个未和者经 sichuanExhaustSeat（暗手计数、副露、定缺门）得花猪 / 听牌 / 未听与查大叫番数；
 * ExhaustiveDraw（tenpai ＝ 状态为听牌，已和者与花猪为 false）→ 至多三笔 ScoreChanged（查花猪 → 查大叫 → 退税）→ RoundEnded。
 */
export function finishExhaustiveDraw(state: SichuanState, events: GameEvent[]): SichuanStep {
  if (isXueliu(state)) return finishExhaustiveDrawXueliu(state, events);
  const seats = state.hands.map((h, s) => {
    if (state.finished[s]) return null;
    const voidSuit = state.voidSuit?.[s] ?? null;
    if (voidSuit === null) throw new Error(`sichuan: seat ${s} 未定缺即流局`);
    return sichuanExhaustSeat(handCounts(h), toTypeMelds(state.melds[s]), voidSuit);
  });
  const states: SichuanSeatState[] = seats.map((x) => (x === null ? 'won' : x.state));
  events.push({ t: 'ExhaustiveDraw', tenpai: states.map((st) => st === 'tenpai'), hands: state.hands });
  let next = state;
  for (const entry of settleExhaustive({ states, tenpaiHan: seats.map((x) => x?.han ?? null) }, state.ext.settlementLog, state.turn, state.config)) {
    next = recordSettlement(next, entry, events).state;
  }
  return endRound(next, events);
}

/**
 * [RC-L6][RC-L7][SC-21 ①] 血流本盘结束（只在牌墙摸完时）：本盘和过的座位 'won'（由和牌记录判，不读 finished），从未和牌者照血战经 sichuanExhaustSeat；
 * ExhaustiveDraw.tenpai 对已和者记 true（锁定手牌恒听牌）；三查 settleExhaustive 原样（已和者不收花猪 / 查大叫、退税照退）。
 */
function finishExhaustiveDrawXueliu(state: SichuanState, events: GameEvent[]): SichuanStep {
  const seats = state.hands.map((h, s) => {
    if (isLocked(state, s)) return null;
    const voidSuit = state.voidSuit?.[s] ?? null;
    if (voidSuit === null) throw new Error(`xueliu: seat ${s} 未定缺即本盘结束`);
    return sichuanExhaustSeat(handCounts(h), toTypeMelds(state.melds[s]), voidSuit);
  });
  const states: SichuanSeatState[] = seats.map((x) => (x === null ? 'won' : x.state));
  events.push({ t: 'ExhaustiveDraw', tenpai: states.map((st) => st === 'tenpai' || st === 'won'), hands: state.hands });
  let next = state;
  for (const entry of settleExhaustive({ states, tenpaiHan: seats.map((x) => x?.han ?? null) }, state.ext.settlementLog, state.turn, state.config)) {
    next = recordSettlement(next, entry, events).state;
  }
  return endRound(next, events);
}

// ─────────────────────────────────────────────────────────────────────────
// 和牌（RC-W4 / RC-X1 / RC-X2 / RC-S2 / RC-S4）
// ─────────────────────────────────────────────────────────────────────────

/** 一次和牌：winners 自摸恰一位；荣和（含抢杠）按从放炮者起的轮序排列 */
export interface SichuanWin {
  readonly winners: readonly Seat[];
  readonly win: 'tsumo' | 'ron';
  readonly from: Seat | null;
  readonly winTile: TileId;
  readonly robbed: boolean;
}

/**
 * [DEC-255 ▢-10] 川式 HandWinner：yaku ＝ evaluateSichuan 明细（根一项、han ＝ 根数）；han ＝ 计分番 min(总番, hanCap)；
 * points ＝ 每个付款者的份额 sichuanPoints(总番)；fu / 宝牌三项 0；liability null；荣和的 hand 含和牌张。
 */
function handWinner(state: SichuanState, sit: SichuanWinSituation, ev: SichuanEvaluation): HandWinner {
  const cap = state.config.hanCap;
  const hand = state.hands[sit.seat];
  return {
    seat: sit.seat,
    from: sit.from,
    winningTile: sit.winTile,
    hand: sit.win === 'ron' ? [...hand, sit.winTile] : hand,
    melds: state.melds[sit.seat].map((m) => ({ kind: meldKindOf(m), tiles: m.tiles })),
    yaku: ev.yaku.map((y) => ({ id: y.id, han: y.han })),
    han: cap === null ? ev.han : Math.min(ev.han, cap),
    fu: 0,
    doraCount: 0,
    uraDoraCount: 0,
    akaCount: 0,
    points: sichuanPoints(ev.han, state.config),
    liability: null,
  };
}

/** 和牌的两笔结算（'Win' 与杠上炮的呼叫转移），均以和牌前的 finished 计（已和者不付不收） */
function settleWinEntries(state: SichuanState, win: SichuanWin, han: readonly number[], events: GameEvent[]): SichuanState {
  const winners = win.winners.map((seat, k) => ({ seat, han: han[k] }));
  let next = recordSettlement(state, settleWin({ from: win.from, winners }, state.finished, state.turn, state.config), events).state;
  const chain = state.ext.chain;
  // [RC-S4] 杠上炮：放炮者打出这张前的所得为杠后补牌（非抢杠）⇒ 把链上最后一杠的所得转给和者（kanIndex null ＝ 该杠不计分，不发）
  if (win.from !== null && !win.robbed && chain !== null && chain.seat === win.from && chain.afterKan) {
    const transfer = settleTransfer(next.ext.settlementLog, chain.kanIndex, win.winners, state.turn);
    if (transfer !== null) next = recordSettlement(next, transfer, events).state;
  }
  return next;
}

/** [RC-X1][RC-W4] 和牌结算并续打。events 为此前已产生、须排在和牌事件之前的事件 */
export function finishWin(state: SichuanState, win: SichuanWin, events: GameEvent[]): SichuanStep {
  if (win.win === 'tsumo' && win.winners.length !== 1) throw new Error('sichuan: 自摸恰一位和者');
  const sits = win.winners.map((seat): SichuanWinSituation => ({ seat, win: win.win, from: win.from, winTile: win.winTile, robbed: win.robbed }));
  const evs = sits.map((sit) => evaluateSituation(state, sit).ev);
  evs.forEach((ev, k) => {
    if (!ev.winnable) throw new Error(`sichuan: seat ${win.winners[k]} 不成和牌形或含定缺门的牌，不应进入结算`);
  });
  const winners = sits.map((sit, k) => handWinner(state, sit, evs[k]));
  events.push({ t: 'HandWon', winners });
  let next = settleWinEntries(state, win, evs.map((ev) => ev.han), events);
  if (isXueliu(state)) return continueAfterWinXueliu(next, win, winners, events);
  for (const seat of win.winners) events.push({ t: 'PlayerFinished', seat });
  next = {
    ...withExt(next, { finishOrder: [...next.ext.finishOrder, ...win.winners], firstWin: next.ext.firstWin ?? { winners: win.winners, from: win.from } }),
    finished: next.finished.map((f, s) => f || win.winners.includes(s)),
  };
  if (next.finished.filter((f) => f).length >= next.hands.length - 1) return endRound(next, events); // [X43] 三家和：不流局
  // [RC-M3] 自摸 ⇒ 和者下家；荣和 ⇒ 从放炮者起按轮序最后一个和者的下家（RC-M3【自定】）；可摸 0 ⇒ 流局（X42，drawFromHead 内）
  const base = win.winners[win.winners.length - 1];
  return drawFromHead(next, nextLiveSeat(next, base), events);
}

/**
 * [RC-L1][RC-L2][RC-L6][RC-L8] 血流和后续打：不发 PlayerFinished、不置 finished（结算掩码因而恒全 false，SC-18 ①）；
 * 每位和者追加和牌记录（锁牌由它派生）；自摸和牌张离开暗手、存于和牌记录（DEC-274 ▢-2 ①）——荣和张照血战留在放炮者（被抢者）牌河；
 * 首次和牌记 firstWin（下盘庄家 RC-F3）；不因和牌结束本盘。下一个摸牌者：自摸 / 单家荣和 ⇒ 和者下家；一炮多响（含抢杠多响）⇒ 放炮者下家（SC-22 ①）；
 * 可摸 0 ⇒ 本盘结束（drawFromHead 内，RC-L6）。
 */
function continueAfterWinXueliu(state: SichuanState, win: SichuanWin, winners: readonly HandWinner[], events: GameEvent[]): SichuanStep {
  const x = state.ext.xueliu!;
  const wins = x.wins.map((ws, s): readonly XueliuWin[] => {
    const w = winners.find((h) => h.seat === s);
    return w === undefined ? ws : [...ws, { tile: win.winTile, from: win.from, at: state.turn, han: w.han }];
  });
  const tsumoSeat = win.win === 'tsumo' ? win.winners[0] : null;
  const next: SichuanState = {
    ...withExt(state, { xueliu: { wins }, firstWin: state.ext.firstWin ?? { winners: win.winners, from: win.from } }),
    hands: tsumoSeat === null ? state.hands : state.hands.map((h, s) => (s === tsumoSeat ? h.filter((id) => id !== win.winTile) : h)),
  };
  const n = state.hands.length;
  const drawer = win.winners.length > 1 ? (win.from! + 1) % n : (win.winners[0] + 1) % n;
  return drawFromHead(next, drawer, events);
}
