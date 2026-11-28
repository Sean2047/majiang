// src/ruleset/sichuan/mappings.ts —— 川式一局的 L / δ / π / ρ（TASK-071 §1.3–§1.6）
//
// 结构参照台式 mappings.ts（按 Phase.t × Action.t 分派的具名小函数）；台式专属逻辑（补花、过水、截胡、吃）一律不搬。
// 和牌合法性 ＝ 成形（isWinningHand，SICHUAN_HAND，RC-W2 无起和门槛）∧ 暗手 / 副露 / 和牌张均无定缺门的牌（SC-04 ①）；evaluateSichuan 只在结算时调。
// 定缺三类过滤（打牌缺门先打、碰杠不给定缺门、和牌不得含定缺门）、RC-M4 / RC-K4（可摸 0）、碰后不得杠 / 自摸（RC-M2）都在 L 层，
// 都是从已有分支里去掉选项，Pass 仍在（INV-B5）；δ 先校验动作 ∈ L。Pass 无副作用（SC-14 ①，不设过胡）。
// [F2] 族层打牌 / 碰候选按"含不含赤牌"拆分，而赤牌 id 16 / 52 / 88 都在川式 108 张内——川式打牌与碰候选都在本文件按牌种去重。
// 依据：RULESET_sc_v0.1.md RC-A · RC-C3 · RC-M · RC-K · RC-W4 · RC-X1 · ADR-014 · INV-B5 / D7 / D13

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType, typeOf, suitOf } from '../../families/mahjong/types.js';
import { ActionEnvelope, GameResult, Meld as StateMeld, Phase, wallRemaining } from '../../families/mahjong/state.js';
import { Action, GameEvent } from '../../families/mahjong/actions.js';
import { MahjongPlayerView, PublicRiichiState, canSeeTile, seatWindsFor } from '../../families/mahjong/view.js';
import { toPublicPhase, projectEvent as familyProjectEvent } from '../../families/mahjong/projection.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { isWinningHand } from '../../families/mahjong/hand.js';
import {
  canAnkan,
  findPonForKakan,
  buildAnkanMeld,
  buildDaiminkanMeld,
  upgradeToKakan,
  downgradeKakan,
  resolveResponsePriority,
  pendingSeatsExcluding,
  distanceFromDiscarder,
} from '../../families/mahjong/calls.js';
import { legalActionsCollect, transitionCollect } from './collect.js';
import { SichuanStep, drawFromHead, finishWin, nextLiveSeat, recordSettlement, replaceFromHead, withExt } from './finish.js';
import { SichuanKan, settleKan } from './settle.js';
import { SICHUAN_HAND, SichuanState, SichuanViewExt } from './types.js';
import { isLocked, lockedKanKeepsWaits, lockedAddedKanKeepsWaits } from './xueliuCore.js';

export { init, initFromWall } from './init.js';
export type { SichuanRoundSetup } from './init.js';

type ActPhase = Extract<Phase, { t: 'Act' }>;
type RespondPhase = Extract<Phase, { t: 'Respond' }>;
type ChankanPhase = Extract<Phase, { t: 'Chankan' }>;
type KanAction = Extract<Action, { t: 'Kan' }>;

// ─────────────────────────────────────────────────────────────────────────
// 定缺门与和牌判定（L 与 δ 共用）
// ─────────────────────────────────────────────────────────────────────────

/** 本家定缺门（定缺到齐之后才有 Act / Respond / Chankan） */
function voidOf(state: SichuanState, seat: Seat): TileType {
  const v = state.voidSuit?.[seat] ?? null;
  if (v === null) throw new Error(`sichuan: seat ${seat} 尚未定缺`);
  return v;
}

/** [RC-C3] 是不是定缺门的牌 */
const isVoidTile = (id: TileId, voidSuit: TileType): boolean => suitOf(typeOf(id)) === suitOf(voidSuit);

/** [RC-W1][SC-04 ①] 本家暗手（荣和另加 tile）成和牌形，且暗手 / 副露 / 和牌张均无定缺门的牌 */
function canWin(state: SichuanState, seat: Seat, tile: TileId, inHand: boolean): boolean {
  const v = voidOf(state, seat);
  const hand = inHand ? state.hands[seat] : [...state.hands[seat], tile];
  if (hand.some((id) => isVoidTile(id, v)) || state.melds[seat].some((m) => m.tiles.some((id) => isVoidTile(id, v)))) return false;
  return isWinningHand(handCounts(hand), toTypeMelds(state.melds[seat]), typeOf(tile), SICHUAN_HAND);
}

// ─────────────────────────────────────────────────────────────────────────
// L : S × Seat → 2^A
// ─────────────────────────────────────────────────────────────────────────

/**
 * [RC-C3][SC-03 ①][F2] 打牌候选：按牌种去重（每种取手牌中第一个实例）；暗手有定缺门的牌 ⇒ 只给定缺门的牌（缺门先打）。
 * 打牌集恒非空：手牌恒 ≥ 1 张（INV-B5）。
 */
function discardActions(state: SichuanState, seat: Seat): Action[] {
  const hand = state.hands[seat];
  const v = voidOf(state, seat);
  const voids = hand.filter((id) => isVoidTile(id, v));
  const seen = new Set<TileType>();
  const out: Action[] = [];
  for (const id of voids.length > 0 ? voids : hand) {
    if (seen.has(typeOf(id))) continue;
    seen.add(typeOf(id));
    out.push({ t: 'Discard', tile: id, riichi: false });
  }
  return out;
}

/** [RC-K1][RC-K4][SC-04 ①] 摸牌 / 补牌后的暗杠、面下杠：可摸 0 ⇒ 不给；定缺门的牌不给；手中有定缺门的牌照样可杠别门（F50） */
function kanActions(state: SichuanState, seat: Seat): Action[] {
  if (wallRemaining(state.wall) <= 0) return [];
  const hand = state.hands[seat];
  const v = voidOf(state, seat);
  const out: Action[] = [];
  for (const type of new Set(hand.map(typeOf))) {
    if (suitOf(type) === suitOf(v)) continue;
    if (canAnkan(hand, type)) out.push({ t: 'Kan', kind: 'closed', tile: type });
    if (findPonForKakan(hand, state.melds[seat], type)) out.push({ t: 'Kan', kind: 'added', tile: type });
  }
  return out;
}

/** [RC-F2][RC-M2] 摸牌 / 补牌后（或庄家首个回合）：打牌、自摸、暗杠、面下杠；碰后（drawn null）只能打牌 */
function legalActionsAct(state: SichuanState, seat: Seat, phase: ActPhase): Action[] {
  if (phase.seat !== seat) return [];
  const actions = discardActions(state, seat);
  if (phase.drawn === null) return actions;
  if (canWin(state, seat, phase.drawn, true)) actions.push({ t: 'Tsumo' });
  actions.push(...kanActions(state, seat));
  return actions;
}

/**
 * [RC-M1][RC-M2][RC-M4] 他家打牌：过、和、碰（至多一个，不按赤牌拆，F2 / DEC-254 ④）、直杠。
 * 定缺门的牌不得碰 / 杠（SC-04 ①）；可摸 0（最后一张舍牌）⇒ 只有和 / 过。
 */
function legalActionsRespond(state: SichuanState, seat: Seat, phase: RespondPhase): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canWin(state, seat, phase.tile, false)) actions.push({ t: 'Ron' });
  if (wallRemaining(state.wall) <= 0 || isVoidTile(phase.tile, voidOf(state, seat))) return actions;
  const own = state.hands[seat].filter((id) => typeOf(id) === typeOf(phase.tile)).sort((a, b) => a - b);
  if (own.length >= 2) actions.push({ t: 'Pon', tiles: [own[0], own[1]] });
  if (own.length >= 3) actions.push({ t: 'Kan', kind: 'open', tile: typeOf(phase.tile) });
  return actions;
}

/** [RC-K3] 只抢面下杠（含不计分的）：过、和 */
function legalActionsChankan(state: SichuanState, seat: Seat, phase: ChankanPhase): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canWin(state, seat, phase.tile, false)) actions.push({ t: 'Ron' });
  return actions;
}

// ── 血流锁牌家（TASK-083 §1.2；RULESET_sc v0.2a RC-L2 / RC-L5；血战中 isLocked 恒假，不进本段）──

/**
 * [RC-L2][RC-L5] 锁牌家摸到 d（含杠后补牌）：Discard(d)（恒在，即放弃自摸与杠）∪ Tsumo（d 是待牌）∪ 用 d 开的暗杠 / 加杠。
 * 不给 d 以外的打牌、不给用锁定手牌原有牌开的杠（LK12 / LK13）。锁牌家不碰 ⇒ drawn 恒非 null。
 */
function lockedActionsAct(state: SichuanState, seat: Seat, phase: ActPhase): Action[] {
  if (phase.seat !== seat) return [];
  const d = phase.drawn;
  if (d === null) throw new Error(`xueliu: 锁牌家 seat ${seat} 无摸到的牌（锁牌家不碰，不应出现）`);
  const actions: Action[] = [{ t: 'Discard', tile: d, riichi: false }];
  if (canWin(state, seat, d, true)) actions.push({ t: 'Tsumo' });
  if (wallRemaining(state.wall) <= 0) return actions; // [RC-K4]
  const type = typeOf(d);
  const locked = state.hands[seat].filter((id) => id !== d);
  if (lockedKanKeepsWaits(locked, state.melds[seat], type)) actions.push({ t: 'Kan', kind: 'closed', tile: type });
  // 加杠：已有该牌种的碰 + 摸到的第四张，且加杠后待牌集合不变（RC-L5 ②；REVIEW-TASK-083 W1，开发者 2026-11-11 裁定 ①）
  if (lockedAddedKanKeepsWaits(locked, state.melds[seat], type)) actions.push({ t: 'Kan', kind: 'added', tile: type });
  return actions;
}

/**
 * [RC-L2][RC-L5][DEC-274 ▢-3 ①] 锁牌家对他家舍牌：Pass ∪ Ron ∪ 直杠（锁定手牌恰 3 张且待牌不变）；不给 Pon。
 * 无可选时 L ＝ [Pass]，仍在 pending（DEC-031 ②：窗口座位集不按 L 过滤，免泄露锁定手牌的待牌）。
 */
function lockedActionsRespond(state: SichuanState, seat: Seat, phase: RespondPhase): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canWin(state, seat, phase.tile, false)) actions.push({ t: 'Ron' });
  if (wallRemaining(state.wall) <= 0 || isVoidTile(phase.tile, voidOf(state, seat))) return actions; // [RC-M4]
  if (lockedKanKeepsWaits(state.hands[seat], state.melds[seat], typeOf(phase.tile))) actions.push({ t: 'Kan', kind: 'open', tile: typeOf(phase.tile) });
  return actions;
}

export function legalActions(state: SichuanState, seat: Seat): Action[] {
  const phase = state.phase;
  if (state.finished[seat]) return []; // [RC-X1] 已和者本局不再有任何选项（pending / 摸牌轮转已跳过，这里是防线）；血流 finished 恒 false
  if (phase.t === 'Collect') return legalActionsCollect(state, seat, phase);
  if (isLocked(state, seat)) {
    if (phase.t === 'Act') return lockedActionsAct(state, seat, phase);
    if (phase.t === 'Respond') return lockedActionsRespond(state, seat, phase);
    if (phase.t === 'Chankan') return legalActionsChankan(state, seat, phase); // [RC-L2] 抢杠窗口：Pass ∪ Ron，与未和者同
    return [];
  }
  if (phase.t === 'Act') return legalActionsAct(state, seat, phase);
  if (phase.t === 'Respond') return legalActionsRespond(state, seat, phase);
  if (phase.t === 'Chankan') return legalActionsChankan(state, seat, phase);
  return []; // Deal / Draw 川式不用；Ended 无决策
}

// ─────────────────────────────────────────────────────────────────────────
// δ : S × A → S × E*
// ─────────────────────────────────────────────────────────────────────────

function sameAction(a: Action, b: Action): boolean {
  if (a.t !== b.t) return false;
  if (a.t === 'Discard' && b.t === 'Discard') return a.tile === b.tile && a.riichi === b.riichi;
  if (a.t === 'Pon' && b.t === 'Pon') return a.tiles[0] === b.tiles[0] && a.tiles[1] === b.tiles[1];
  if (a.t === 'Kan' && b.t === 'Kan') return a.kind === b.kind && a.tile === b.tile;
  if (a.t === 'SwapThree' && b.t === 'SwapThree') return a.tiles.every((id, k) => id === b.tiles[k]);
  if (a.t === 'DeclareVoid' && b.t === 'DeclareVoid') return a.suit === b.suit;
  return a.t === 'Tsumo' || a.t === 'Ron' || a.t === 'Pass';
}

/** KanDeclared.kanCount：桌面已成立的杠 + 本次（同港 / 台口径） */
function kanCountAfter(state: SichuanState): number {
  return state.melds.reduce((n, ms) => n + ms.filter((m) => m.kind === 'kan').length, 0) + 1;
}

/**
 * [RC-S3][RC-K2][SC-15 ①][DEC-257 ▢-5 ①] 杠成立后：首部补牌（ReplacementDrawn）→ 杠分（ScoreChanged('Kan')，不计分的面下杠无此笔）
 * → 摸牌链置 afterKan、kanIndex ＝ 本杠的结算下标（不计分为 null；连杠覆盖为最后一杠，X18）→ 补牌者 Act。
 */
function establishKan(state: SichuanState, kan: SichuanKan, events: GameEvent[]): SichuanStep {
  const seat = kan.actor;
  const replaced = replaceFromHead(state, seat, events);
  const entry = settleKan(kan, state.finished, state.turn, state.config);
  const recorded = entry === null ? { state: replaced.state, index: null } : recordSettlement(replaced.state, entry, events);
  const next = withExt(recorded.state, { chain: { seat, afterKan: true, kanIndex: recorded.index } });
  return { state: { ...next, phase: { t: 'Act', seat, drawn: replaced.tile } }, events };
}

// ── Act ──

/** 打牌：记牌河（摸切 ＝ 打出的就是 drawn）；转响应窗口；摸牌链保留到窗口关闭（荣和时读，F7） */
function applyDiscard(state: SichuanState, seat: Seat, tile: TileId, phase: ActPhase): SichuanStep {
  const discards = state.discards.map((d, s) => (s === seat ? [...d, { tile, turn: state.turn, calledBy: null, isRiichiTile: false, tsumogiri: tile === phase.drawn }] : d));
  const events: GameEvent[] = [{ t: 'TileDiscarded', seat, tile, fromDraw: tile === phase.drawn, riichiDeclaration: false, discardIndex: discards[seat].length - 1 }];
  const next: SichuanState = {
    ...state,
    hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => id !== tile) : h)),
    discards,
    phase: { t: 'Respond', discarder: seat, tile, pending: pendingSeatsExcluding(state, seat), declared: [] },
  };
  return { state: next, events };
}

/** [RC-K1][RC-K3] 暗杠立即成立（不开窗口）；面下杠先开抢杠窗口（含不计分的），无人抢才成立 */
function declareSelfKan(state: SichuanState, seat: Seat, action: KanAction): SichuanStep {
  const hand = state.hands[seat];
  const events: GameEvent[] = [{ t: 'KanDeclared', seat, kind: action.kind, tile: action.tile, kanCount: kanCountAfter(state) }];
  if (action.kind === 'closed') {
    const meld = buildAnkanMeld(action.tile, hand.filter((id) => typeOf(id) === action.tile));
    const next: SichuanState = {
      ...state,
      hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => typeOf(id) !== action.tile) : h)),
      melds: state.melds.map((ms, s) => (s === seat ? [...ms, meld] : ms)),
    };
    events.push({ t: 'MeldCalled', seat, kind: 'kanClosed', tiles: meld.tiles, from: null, calledTile: null, meldIndex: next.melds[seat].length - 1 });
    return establishKan(next, { kind: 'closed', actor: seat }, events);
  }
  const pon = findPonForKakan(hand, state.melds[seat], action.tile)!;
  const added = hand.find((id) => typeOf(id) === action.tile)!;
  const next: SichuanState = {
    ...state,
    hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => id !== added) : h)),
    melds: state.melds.map((ms, s) => (s === seat ? ms.map((m) => (m === pon ? upgradeToKakan(pon, added) : m)) : ms)),
    phase: { t: 'Chankan', kanSeat: seat, tile: added, pending: pendingSeatsExcluding(state, seat), declared: [] },
  };
  return { state: next, events };
}

function transitionAct(state: SichuanState, seat: Seat, action: Action, phase: ActPhase): SichuanStep {
  if (action.t === 'Tsumo') return finishWin(state, { winners: [seat], win: 'tsumo', from: null, winTile: phase.drawn!, robbed: false }, []);
  if (action.t === 'Discard') return applyDiscard(state, seat, action.tile, phase);
  if (action.t === 'Kan') return declareSelfKan(state, seat, action);
  throw new Error(`illegal action ${action.t} in Act phase`);
}

// ── Respond / Chankan：提交记账 + 窗口清空后的裁决 ──

/** CallPassed.opportunity：L 给出过 Ron ⇒ 'ron'；否则碰 > 直杠；抢杠窗口为 'kan'；什么都没给出时同港 / 台记 'pon'（Pass 无副作用，SC-14 ①） */
function passedOpportunity(phase: Phase, legal: readonly Action[]): 'ron' | 'pon' | 'kan' {
  const has = (t: Action['t']): boolean => legal.some((a) => a.t === t);
  if (has('Ron')) return 'ron';
  if (phase.t === 'Chankan') return 'kan';
  return !has('Pon') && has('Kan') ? 'kan' : 'pon';
}

/** 被鸣走的打牌：牌河记录只置 calledBy（INV-D7） */
function calledFromDiscard(state: SichuanState, phase: RespondPhase, caller: Seat): SichuanState {
  const discards = state.discards.map((d, s) => (s === phase.discarder ? d.map((x, i) => (i === d.length - 1 ? { ...x, calledBy: caller } : x)) : d));
  return { ...state, discards };
}

/** [RC-M1][RC-M2] 碰成立：转碰者 Act（drawn null：只能打牌）；摸牌链置 null（碰后打出的牌不是杠后打出，F7） */
function applyPon(state: SichuanState, phase: RespondPhase, caller: Seat, tiles: readonly TileId[], events: GameEvent[]): SichuanStep {
  const meld: StateMeld = { kind: 'pon', concealed: false, tiles: [...tiles, phase.tile], fromSeat: phase.discarder, calledTile: phase.tile, addedTile: null };
  const next: SichuanState = {
    ...withExt(calledFromDiscard(state, phase, caller), { chain: null }),
    hands: state.hands.map((h, s) => (s === caller ? h.filter((id) => !tiles.includes(id)) : h)),
    melds: state.melds.map((ms, s) => (s === caller ? [...ms, meld] : ms)),
    phase: { t: 'Act', seat: caller, drawn: null },
  };
  events.push({ t: 'MeldCalled', seat: caller, kind: 'pon', tiles: meld.tiles, from: phase.discarder, calledTile: phase.tile, meldIndex: next.melds[caller].length - 1 });
  return { state: next, events };
}

/** [RC-K1][RC-S3] 直杠成立：形成副露 → 首部补牌 → 点杠者付杠分 */
function applyOpenKan(state: SichuanState, phase: RespondPhase, caller: Seat, events: GameEvent[]): SichuanStep {
  const type = typeOf(phase.tile);
  const meld = buildDaiminkanMeld(type, state.hands[caller].filter((id) => typeOf(id) === type), phase.tile, phase.discarder);
  const next: SichuanState = {
    ...calledFromDiscard(state, phase, caller),
    hands: state.hands.map((h, s) => (s === caller ? h.filter((id) => typeOf(id) !== type) : h)),
    melds: state.melds.map((ms, s) => (s === caller ? [...ms, meld] : ms)),
  };
  events.push(
    { t: 'KanDeclared', seat: caller, kind: 'open', tile: type, kanCount: kanCountAfter(state) },
    { t: 'MeldCalled', seat: caller, kind: 'kanOpen', tiles: meld.tiles, from: phase.discarder, calledTile: phase.tile, meldIndex: next.melds[caller].length - 1 }
  );
  return establishKan(next, { kind: 'open', actor: caller, from: phase.discarder }, events);
}

/** [RC-W4] 窗口内全部 Ron 成立（一炮多响），按从放炮者起的轮序排列 */
function ronSeats(state: SichuanState, declared: readonly ActionEnvelope[], from: Seat): Seat[] {
  const n = state.hands.length;
  return declared
    .filter((e) => e.action.t === 'Ron')
    .map((e) => e.seat)
    .sort((a, b) => distanceFromDiscarder(a, from, n) - distanceFromDiscarder(b, from, n));
}

/** [RC-M2] 有和 ⇒ 全部成立，碰 / 直杠不成立；否则至多一家碰或直杠；全员 Pass ⇒ 下一个未和者摸牌（可摸 0 ⇒ 流局） */
function resolveResponseWindow(state: SichuanState, phase: RespondPhase, events: GameEvent[]): SichuanStep {
  const winners = ronSeats(state, phase.declared, phase.discarder);
  if (winners.length > 0) return finishWin(state, { winners, win: 'ron', from: phase.discarder, winTile: phase.tile, robbed: false }, events);
  const best = resolveResponsePriority(phase.declared, phase.discarder, state.hands.length);
  if (best === null) return drawFromHead(state, nextLiveSeat(state, phase.discarder), events);
  if (best.action.t === 'Pon') return applyPon(state, phase, best.seat, best.action.tiles, events);
  if (best.action.t === 'Kan') return applyOpenKan(state, phase, best.seat, events);
  throw new Error('unreachable: resolveResponsePriority returned a non-call action');
}

/**
 * [RC-K3] 抢杠窗口清空：有人和 ⇒ 被抢的面下杠还原为碰、不计杠分、不补牌，被抢者为放炮者（抢杠多响同一炮多响）；
 * 被抢的那张记入被抢者牌河（calledBy null，同荣和的舍牌留在牌河）——血战续打，被抢者手牌须回到打牌后的张数（DEC-258 ②，071-1；RULESET_sc v0.1e RC-K3）。
 * 无人抢 ⇒ MeldCalled(kanAdded) → 补牌 → 杠分（"当即"才计，RC-K2）。
 * "当即"：Act.drawn 的牌种 ＝ 该杠牌种 ⇔ 加上去的就是本回合刚摸到的那张 ⇔ 它是牌墙首部最后取出的一张（摸牌与补牌同在首部，F1）。
 */
function resolveChankanWindow(state: SichuanState, phase: ChankanPhase, events: GameEvent[]): SichuanStep {
  const seat = phase.kanSeat;
  const meldIndex = state.melds[seat].findIndex((m) => m.kind === 'kan' && m.addedTile === phase.tile);
  const immediate = state.wall.tiles[state.wall.drawHead - 1] === phase.tile;
  const winners = ronSeats(state, phase.declared, seat);
  if (winners.length === 0) {
    const meld = state.melds[seat][meldIndex];
    events.push({ t: 'MeldCalled', seat, kind: 'kanAdded', tiles: meld.tiles, from: meld.fromSeat, calledTile: meld.calledTile, meldIndex });
    return establishKan(state, { kind: 'added', actor: seat, immediate }, events);
  }
  const robbedDiscard = { tile: phase.tile, turn: state.turn, calledBy: null, isRiichiTile: false, tsumogiri: immediate };
  const next: SichuanState = {
    ...state,
    melds: state.melds.map((ms, s) => (s === seat ? ms.map((m, i) => (i === meldIndex ? downgradeKakan(m) : m)) : ms)),
    discards: state.discards.map((d, s) => (s === seat ? [...d, robbedDiscard] : d)),
  };
  return finishWin(next, { winners, win: 'ron', from: seat, winTile: phase.tile, robbed: true }, events);
}

/** 窗口内一次提交：记入 declared、移出 pending（Pass 发 CallPassed，无其他副作用）；pending 清空即裁决 */
function transitionWindow(state: SichuanState, seat: Seat, action: Action, legal: readonly Action[]): SichuanStep {
  const phase = state.phase as RespondPhase | ChankanPhase;
  const events: GameEvent[] = action.t === 'Pass' ? [{ t: 'CallPassed', seat, opportunity: passedOpportunity(phase, legal) }] : [];
  const p = { ...phase, pending: phase.pending.filter((s) => s !== seat), declared: [...phase.declared, { seat, action }] };
  const next: SichuanState = { ...state, phase: p };
  if (p.pending.length > 0) return { state: next, events };
  return p.t === 'Respond' ? resolveResponseWindow(next, p, events) : resolveChankanWindow(next, p, events);
}

/** δ：动作须在 L 中（不在即抛错——自对局"0 非法动作"的判据由此可检） */
export function transition(state: SichuanState, envelope: ActionEnvelope): SichuanStep {
  const { seat, action } = envelope;
  const phase = state.phase;
  const legal = legalActions(state, seat);
  if (!legal.some((a) => sameAction(a, action))) {
    throw new Error(`illegal envelope: seat ${seat} action ${JSON.stringify(action)} in phase ${phase.t}`);
  }
  if (phase.t === 'Collect') return transitionCollect(state, seat, action, phase);
  if (phase.t === 'Act') return transitionAct(state, seat, action, phase);
  if (phase.t === 'Respond' || phase.t === 'Chankan') return transitionWindow(state, seat, action, legal);
  throw new Error(`unreachable: phase ${phase.t} has no decisions`);
}

// ─────────────────────────────────────────────────────────────────────────
// π : S × Seat → V（TASK-071 §1.6）
// ─────────────────────────────────────────────────────────────────────────

/** [RULESET_sc §0.5.3 ⑩] 川式私有投影：定缺门与方向在到齐后公开；本家换牌只给本家；结算记录与和牌先后公开 */
function viewExt(state: SichuanState, seat: Seat): SichuanViewExt {
  const swaps = state.ext.swaps;
  const out = swaps?.find((x) => x.from === seat) ?? null;
  const got = swaps?.find((x) => x.to === seat) ?? null;
  return {
    voidSuits: state.voidSuit ?? state.hands.map(() => null),
    swapDirection: swaps === null ? null : state.ext.swapDirection,
    ownSwap: out === null || got === null ? null : { out: out.tiles, to: out.to, in: got.tiles, from: got.from },
    settlementLog: state.ext.settlementLog,
    finishOrder: state.ext.finishOrder,
    ...(state.ext.xueliu === undefined ? {} : { wins: state.ext.xueliu.wins }), // [TASK-083 §1.5] 血流：和牌记录（已由 HandWon 公开）
  };
}

/** 他家手牌、牌墙一概不出现（INV-A2）；门风只供显示方位（川式不计门风 / 圈风）；无宝牌、无花牌、无立直 */
export function project(state: SichuanState, seat: Seat): MahjongPlayerView<SichuanViewExt> {
  return {
    seat,
    ownHand: state.hands[seat],
    ownMelds: state.melds[seat],
    melds: state.melds,
    discards: state.discards,
    doraIndicators: [],
    wallRemaining: wallRemaining(state.wall),
    scores: state.scores,
    seatWinds: seatWindsFor(state.dealer, state.scores.length),
    roundWind: state.roundWind,
    turn: state.turn,
    honba: state.honba,
    riichiSticks: state.riichiSticks,
    riichi: state.riichi.map((r): PublicRiichiState => ({ declared: r.declared, isDouble: r.isDouble, turnDeclared: r.turnDeclared, ippatsuAlive: r.ippatsuAlive })),
    finished: state.finished,
    ownFuriten: state.furiten[seat],
    phase: toPublicPhase(state.phase),
    flowers: state.scores.map((): TileType[] => []),
    dealer: state.dealer,
    ext: viewExt(state, seat),
  };
}

/**
 * [F4][DEC-254 ②] 事件投影：SwapThreeCompleted 对座位观察者只保留 from 或 to 是自己的两条的 tiles，其余两条 tiles 置空数组（张数恒 3）；
 * 'spectator' 全见；其余变体转族级 projectEvent（INV-A2）。
 */
export function projectEvent(e: GameEvent, viewer: Seat | 'spectator'): GameEvent | null {
  if (e.t !== 'SwapThreeCompleted') return familyProjectEvent(e, viewer);
  return { ...e, transfers: e.transfers.map((x) => (canSeeTile(x.from, viewer) || canSeeTile(x.to, viewer) ? x : { ...x, tiles: [] })) };
}

// ─────────────────────────────────────────────────────────────────────────
// ρ : S → R —— 结束时 transition 已把结果写进 Phase.Ended.result，这里是纯提取（同三套）
// ─────────────────────────────────────────────────────────────────────────

export function settle(state: SichuanState): GameResult {
  if (state.phase.t !== 'Ended') throw new Error('settle() called before round reached Phase.Ended');
  return state.phase.result;
}
