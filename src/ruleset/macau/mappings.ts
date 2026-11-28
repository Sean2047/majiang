// src/ruleset/macau/mappings.ts —— 港式一局的 L / δ / π / ρ（TASK-057 §1.2–§1.4）
//
// 结构参照立直 mappings.ts（按 Phase.t × Action.t 分派的具名小函数），立直专属逻辑一律不搬：无立直 / 一发 / 宝牌 / 振听 / 食い替え / 途中流局。
// 依据：RULESET_hk_v0.1.md RH-A（动作）· RH-M（鸣牌与响应窗口、海底牌只能食糊）· RH-K（三类杠、抢杠、牌尽不杠）·
//       RH-R1（过水窄版：只在给出过食糊选项而放弃时触发）· RH-W5（一炮多响 / 截糊）· RH-B4（花糊机会）·
//       ADR-014（能和 ≠ 会和，Pass 带副作用）· INV-B4（港式口径）/ B5 / D13

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType, typeOf } from '../../families/mahjong/types.js';
import { ActionEnvelope, GameResult, Meld as StateMeld, Phase, wallRemaining } from '../../families/mahjong/state.js';
import { Action, GameEvent } from '../../families/mahjong/actions.js';
import { MahjongPlayerView, PublicRiichiState, seatWindsFor } from '../../families/mahjong/view.js';
import { toPublicPhase } from '../../families/mahjong/projection.js';
import {
  ponCandidates,
  daiminkanCandidate,
  chiCandidates,
  canAnkan,
  findPonForKakan,
  buildAnkanMeld,
  buildDaiminkanMeld,
  upgradeToKakan,
  downgradeKakan,
  distinctDiscardCandidates,
  distanceFromDiscarder,
  resolveResponsePriority,
  pendingSeatsExcluding,
} from '../../families/mahjong/calls.js';
import { MacauStep, finishWins } from './finish.js';
import { advanceDeal, clearPassedRon, drawFromHead, replaceFromTail } from './flowers.js';
import { MacauWinSituation, evaluateSituation } from './winSituation.js';
import type { MacauState, MacauViewExt } from './types.js';

export { init, initFromWall } from './init.js';
export type { MacauRoundSetup } from './init.js';
export { advanceDeal, drawFromHead };
export { projectEvent } from '../../families/mahjong/projection.js';

type ActPhase = Extract<Phase, { t: 'Act' }>;
type RespondPhase = Extract<Phase, { t: 'Respond' }>;
type ChankanPhase = Extract<Phase, { t: 'Chankan' }>;

// ─────────────────────────────────────────────────────────────────────────
// 和牌判定（L 与 δ 共用）
// ─────────────────────────────────────────────────────────────────────────

/** [RH-W2][RH-R1] 能否食糊 tile：番数达到起糊门槛，且该牌种不在本家过水受限集合；抢暗杠只许十三幺（RH-K3） */
function canRon(state: MacauState, seat: Seat, tile: TileId, from: Seat, robbed: MacauWinSituation['robbed']): boolean {
  if (state.ext.passedRonTypes[seat].includes(typeOf(tile))) return false;
  const { ev } = evaluateSituation(state, { seat, win: 'ron', from, winTile: tile, robbed, flowerWin: false });
  if (robbed === 'closed') return ev.canWin && ev.yaku.some((y) => y.id === 'thirteenOrphans');
  return ev.canWin;
}

function tsumoSituation(seat: Seat, drawn: TileId): MacauWinSituation {
  return { seat, win: 'tsumo', from: null, winTile: drawn, robbed: null, flowerWin: false };
}

/** 抢杠窗口里那张牌属于加杠还是暗杠：加杠的副露已升级（addedTile 即该牌），暗杠的四张仍在手中 */
function robbedKind(state: MacauState, phase: ChankanPhase): 'added' | 'closed' {
  return state.melds[phase.kanSeat].some((m) => m.kind === 'kan' && m.addedTile === phase.tile) ? 'added' : 'closed';
}

// ─────────────────────────────────────────────────────────────────────────
// L : S × Seat → 2^A
// ─────────────────────────────────────────────────────────────────────────

/** 摸牌后的杠候选：暗杠（同种 4 张）、加杠（已碰 + 手中第 4 张）；活牌为 0 时不得开杠（RH-K5） */
function kanCandidates(state: MacauState, seat: Seat): Action[] {
  if (wallRemaining(state.wall) <= 0) return [];
  const hand = state.hands[seat];
  const out: Action[] = [];
  for (const type of new Set(hand.map(typeOf))) {
    if (canAnkan(hand, type)) out.push({ t: 'Kan', kind: 'closed', tile: type });
    if (findPonForKakan(hand, state.melds[seat], type)) out.push({ t: 'Kan', kind: 'added', tile: type });
  }
  return out;
}

function legalActionsAct(state: MacauState, seat: Seat, phase: ActPhase): Action[] {
  if (phase.seat !== seat) return [];
  const pending = state.ext.pendingFlowerWin;
  if (pending !== null && pending.seat === seat) return [{ t: 'Tsumo' }, { t: 'Pass' }]; // [RH-B4] 花糊机会：宣告或放弃
  const discards: Action[] = distinctDiscardCandidates(state.hands[seat]).map((tile) => ({ t: 'Discard', tile, riichi: false }));
  if (phase.drawn === null) return discards; // 吃 / 碰之后只能打牌（港式不设食替限制，RH-M3）
  const actions = [...discards];
  if (evaluateSituation(state, tsumoSituation(seat, phase.drawn)).ev.canWin) actions.push({ t: 'Tsumo' });
  actions.push(...kanCandidates(state, seat));
  return actions;
}

/** [RH-M1/M2] 他家打牌：食糊、碰、大明杠、吃（仅上家）、过；海底牌（活牌已摸完后的打牌）只能食糊（DEC-184 ④） */
function legalActionsRespond(state: MacauState, seat: Seat, phase: RespondPhase): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canRon(state, seat, phase.tile, phase.discarder, null)) actions.push({ t: 'Ron' });
  if (wallRemaining(state.wall) <= 0) return actions;
  const hand = state.hands[seat];
  actions.push(...ponCandidates(hand, phase.tile));
  const kan = daiminkanCandidate(hand, phase.tile);
  if (kan) actions.push(kan);
  actions.push(...chiCandidates(hand, phase.tile, seat, phase.discarder, state.hands.length));
  return actions;
}

function legalActionsChankan(state: MacauState, seat: Seat, phase: ChankanPhase): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canRon(state, seat, phase.tile, phase.kanSeat, robbedKind(state, phase))) actions.push({ t: 'Ron' });
  return actions;
}

export function legalActions(state: MacauState, seat: Seat): Action[] {
  const phase = state.phase;
  if (phase.t === 'Act') return legalActionsAct(state, seat, phase);
  if (phase.t === 'Respond') return legalActionsRespond(state, seat, phase);
  if (phase.t === 'Chankan') return legalActionsChankan(state, seat, phase);
  return []; // Deal / Draw 为机械步；Collect 港式不可达；Ended 无决策
}

// ─────────────────────────────────────────────────────────────────────────
// δ : S × A → S × E*
// ─────────────────────────────────────────────────────────────────────────

function sameAction(a: Action, b: Action): boolean {
  if (a.t !== b.t) return false;
  if (a.t === 'Discard' && b.t === 'Discard') return a.tile === b.tile && a.riichi === b.riichi;
  if ((a.t === 'Pon' || a.t === 'Chi') && (b.t === 'Pon' || b.t === 'Chi')) return a.tiles[0] === b.tiles[0] && a.tiles[1] === b.tiles[1];
  if (a.t === 'Kan' && b.t === 'Kan') return a.kind === b.kind && a.tile === b.tile;
  return a.t === 'Tsumo' || a.t === 'Ron' || a.t === 'Pass';
}

/** [RH-R1][INV-B4 港式口径] 放过了系统给出的食糊选项：该牌种加入本家过水受限集合（同一限制期内可累积多种） */
function markPassedRon(state: MacauState, seat: Seat, type: TileType, events: GameEvent[]): MacauState {
  const own = state.ext.passedRonTypes[seat];
  events.push({ t: 'FuritenSet', seat, kind: 'temporary', cause: 'pass' });
  if (own.includes(type)) return state;
  const passedRonTypes = state.ext.passedRonTypes.map((p, s) => (s === seat ? [...own, type] : p));
  return { ...state, ext: { ...state.ext, passedRonTypes } };
}

/** 港式的杠数（KanDeclared.kanCount）：桌面已成立的杠 + 本次 */
function kanCountAfter(state: MacauState): number {
  return state.melds.reduce((n, ms) => n + ms.filter((m) => m.kind === 'kan').length, 0) + 1;
}

/** [RH-K1][RH-T2] 杠后从牌墙尾补牌：连续开杠计入 kanChain（杠上杠，H-05）；补到花照常补花链（H-17） */
function kanReplacement(state: MacauState, seat: Seat, events: GameEvent[]): MacauStep {
  const prev = state.ext.kanChain;
  const kans = prev !== null && prev.seat === seat ? prev.kans + 1 : 1;
  const next = clearPassedRon({ ...state, ext: { ...state.ext, kanChain: { seat, kans, flower: false } } }, seat);
  return replaceFromTail(next, seat, events);
}

// ── Act ──

/** [RH-B4] 花糊待决：Tsumo 宣告花糊；Pass 放弃（不触发过水，自摸类），配牌阶段回到 Deal、局中继续补花链 */
function transitionFlowerChance(state: MacauState, seat: Seat, action: Action): MacauStep {
  const pending = state.ext.pendingFlowerWin!;
  if (action.t === 'Tsumo') {
    return finishWins(state, [{ seat, win: 'tsumo', from: null, winTile: pending.tile, robbed: null, flowerWin: true }], []);
  }
  const events: GameEvent[] = [{ t: 'CallPassed', seat, opportunity: 'tsumo' }];
  const flowerWinPassed = state.ext.flowerWinPassed.map((p, s) => p || s === seat);
  const next: MacauState = { ...state, ext: { ...state.ext, pendingFlowerWin: null, flowerWinPassed } };
  if (pending.stage === 'deal') return { state: { ...next, phase: { t: 'Deal' } }, events };
  return replaceFromTail(next, seat, events);
}

function applyDiscard(state: MacauState, seat: Seat, tile: TileId, phase: ActPhase): MacauStep {
  const discards = state.discards.map((d, s) => (s === seat ? [...d, { tile, turn: state.turn, calledBy: null, isRiichiTile: false, tsumogiri: tile === phase.drawn }] : d));
  const event: GameEvent = { t: 'TileDiscarded', seat, tile, fromDraw: tile === phase.drawn, riichiDeclaration: false, discardIndex: discards[seat].length - 1 };
  const next: MacauState = {
    ...state,
    hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => id !== tile) : h)),
    discards,
    ext: { ...state.ext, kanChain: null },
    phase: { t: 'Respond', discarder: seat, tile, pending: pendingSeatsExcluding(state, seat), declared: [] },
  };
  return { state: next, events: [event] };
}

/** [RH-K1][RH-K3] 暗杠 / 加杠的宣言：先开抢杠窗口（加杠任何人可抢；暗杠只有十三幺可抢），无人抢才成立 */
function declareSelfKan(state: MacauState, seat: Seat, action: Extract<Action, { t: 'Kan' }>, phase: ActPhase): MacauStep {
  const hand = state.hands[seat];
  const event: GameEvent = { t: 'KanDeclared', seat, kind: action.kind, tile: action.tile, kanCount: kanCountAfter(state) };
  const window = (next: MacauState, tile: TileId): MacauStep => ({
    state: { ...next, phase: { t: 'Chankan', kanSeat: seat, tile, pending: pendingSeatsExcluding(state, seat), declared: [] } },
    events: [event],
  });
  if (action.kind === 'closed') {
    const tile = phase.drawn !== null && typeOf(phase.drawn) === action.tile ? phase.drawn : hand.find((id) => typeOf(id) === action.tile)!;
    return window(state, tile); // 四张仍在手中，窗口结束后才成立暗杠
  }
  const pon = findPonForKakan(hand, state.melds[seat], action.tile)!;
  const added = hand.find((id) => typeOf(id) === action.tile)!;
  const next: MacauState = {
    ...state,
    hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => id !== added) : h)),
    melds: state.melds.map((ms, s) => (s === seat ? ms.map((m) => (m === pon ? upgradeToKakan(pon, added) : m)) : ms)),
  };
  return window(next, added);
}

function transitionAct(state: MacauState, seat: Seat, action: Action, phase: ActPhase): MacauStep {
  if (state.ext.pendingFlowerWin !== null) return transitionFlowerChance(state, seat, action);
  if (action.t === 'Discard') return applyDiscard(state, seat, action.tile, phase);
  if (action.t === 'Tsumo') return finishWins(state, [tsumoSituation(seat, phase.drawn!)], []);
  if (action.t === 'Kan') return declareSelfKan(state, seat, action, phase);
  throw new Error(`illegal action ${action.t} in Act phase`);
}

// ── Respond / Chankan：提交记账 + 窗口清空后的裁决 ──

/**
 * [RH-W5] 食糊裁决：一炮多响（'all'）全部和；截糊（'headBump'）只由出铳者下家起最近的一家和，
 * 其余宣告了食糊的各家视为放过（RH-R1 照常触发，DEC-209 ▢-5）。sits 按出铳者下家起的座次。
 */
function resolveRons(state: MacauState, ronSeats: readonly Seat[], tile: TileId, from: Seat, robbed: MacauWinSituation['robbed'], events: GameEvent[]): MacauStep {
  const seatCount = state.hands.length;
  const ordered = [...ronSeats].sort((a, b) => distanceFromDiscarder(a, from, seatCount) - distanceFromDiscarder(b, from, seatCount));
  const winners = state.config.multiRon === 'all' ? ordered : ordered.slice(0, 1);
  let next = state;
  for (const loser of ordered.slice(winners.length)) {
    next = markPassedRon(next, loser, typeOf(tile), events);
    events.push({ t: 'CallPassed', seat: loser, opportunity: 'ron' });
  }
  const sits = winners.map((seat): MacauWinSituation => ({ seat, win: 'ron', from, winTile: tile, robbed, flowerWin: false }));
  return finishWins(next, sits, events);
}

/** 窗口内一次提交：Pass 时若系统给出过食糊选项 ⇒ 过水（RH-R1）；未给选项不触发 */
function recordResponse(state: MacauState, seat: Seat, action: Action, ronOffered: boolean, tile: TileId, passedWhat: 'pon' | 'kan'): MacauStep {
  const events: GameEvent[] = [];
  let next = state;
  if (action.t === 'Pass') {
    if (ronOffered) next = markPassedRon(next, seat, typeOf(tile), events);
    events.push({ t: 'CallPassed', seat, opportunity: ronOffered ? 'ron' : passedWhat });
  }
  const phase = next.phase as RespondPhase | ChankanPhase;
  const declared: ActionEnvelope[] = [...phase.declared, { seat, action }];
  return { state: { ...next, phase: { ...phase, pending: phase.pending.filter((s) => s !== seat), declared } }, events };
}

/** [RH-M1] 碰 / 吃成立：被鸣走的牌留在牌河只置 calledBy（INV-D7）；转入鸣牌者的 Act（只能打牌）；鸣牌清本家过水（RH-R1） */
function applyPonOrChi(state: MacauState, phase: RespondPhase, caller: Seat, call: Extract<Action, { t: 'Pon' | 'Chi' }>, events: GameEvent[]): MacauStep {
  const kind = call.t === 'Pon' ? 'pon' : 'chi';
  const meld: StateMeld = { kind, concealed: false, tiles: [...call.tiles, phase.tile], fromSeat: phase.discarder, calledTile: phase.tile, addedTile: null };
  const next: MacauState = {
    ...calledFromDiscard(state, phase, caller),
    hands: state.hands.map((h, s) => (s === caller ? h.filter((id) => !call.tiles.includes(id)) : h)),
    melds: state.melds.map((ms, s) => (s === caller ? [...ms, meld] : ms)),
    phase: { t: 'Act', seat: caller, drawn: null },
  };
  events.push({ t: 'MeldCalled', seat: caller, kind, tiles: meld.tiles, from: phase.discarder, calledTile: phase.tile, meldIndex: next.melds[caller].length - 1 });
  return { state: clearPassedRon(next, caller), events };
}

/** 被鸣走的打牌：牌河记录只置 calledBy（INV-D7） */
function calledFromDiscard(state: MacauState, phase: RespondPhase, caller: Seat): MacauState {
  const discards = state.discards.map((d, s) => (s === phase.discarder ? d.map((x, i) => (i === d.length - 1 ? { ...x, calledBy: caller } : x)) : d));
  return { ...state, discards };
}

/** [RH-K1] 大明杠成立：形成副露后从牌墙尾补牌 */
function applyMinkan(state: MacauState, phase: RespondPhase, caller: Seat, call: Extract<Action, { t: 'Kan' }>, events: GameEvent[]): MacauStep {
  const own = state.hands[caller].filter((id) => typeOf(id) === call.tile);
  const next: MacauState = {
    ...calledFromDiscard(state, phase, caller),
    hands: state.hands.map((h, s) => (s === caller ? h.filter((id) => typeOf(id) !== call.tile) : h)),
    melds: state.melds.map((ms, s) => (s === caller ? [...ms, buildDaiminkanMeld(call.tile, own, phase.tile, phase.discarder)] : ms)),
  };
  events.push({ t: 'KanDeclared', seat: caller, kind: 'open', tile: call.tile, kanCount: kanCountAfter(state) });
  return kanReplacement(next, caller, events);
}

function resolveResponseWindow(state: MacauState, phase: RespondPhase, events: GameEvent[]): MacauStep {
  const ronSeats = phase.declared.filter((e) => e.action.t === 'Ron').map((e) => e.seat);
  if (ronSeats.length > 0) return resolveRons(state, ronSeats, phase.tile, phase.discarder, null, events);
  const best = resolveResponsePriority(phase.declared, phase.discarder, state.hands.length);
  if (best === null) return drawFromHead(state, (phase.discarder + 1) % state.hands.length, events);
  if (best.action.t === 'Pon' || best.action.t === 'Chi') return applyPonOrChi(state, phase, best.seat, best.action, events);
  if (best.action.t === 'Kan') return applyMinkan(state, phase, best.seat, best.action, events);
  throw new Error('unreachable: resolveResponsePriority returned a non-call action');
}

function transitionRespond(state: MacauState, seat: Seat, action: Action, phase: RespondPhase, ronOffered: boolean): MacauStep {
  const rec = recordResponse(state, seat, action, ronOffered, phase.tile, 'pon');
  const p = rec.state.phase as RespondPhase;
  if (p.pending.length > 0) return rec;
  return resolveResponseWindow(rec.state, p, rec.events);
}

/** 抢杠窗口无人食糊：杠成立（暗杠此时才形成副露；加杠发出 MeldCalled），再从牌墙尾补牌 */
function finalizeKan(state: MacauState, phase: ChankanPhase, events: GameEvent[]): MacauStep {
  const seat = phase.kanSeat;
  if (robbedKind(state, phase) === 'closed') {
    const type = typeOf(phase.tile);
    const tiles = state.hands[seat].filter((id) => typeOf(id) === type);
    const next: MacauState = {
      ...state,
      hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => typeOf(id) !== type) : h)),
      melds: state.melds.map((ms, s) => (s === seat ? [...ms, buildAnkanMeld(type, tiles)] : ms)),
    };
    return kanReplacement(next, seat, events);
  }
  const meldIndex = state.melds[seat].findIndex((m) => m.kind === 'kan' && m.addedTile === phase.tile);
  const meld = state.melds[seat][meldIndex];
  events.push({ t: 'MeldCalled', seat, kind: 'kanAdded', tiles: meld.tiles, from: meld.fromSeat, calledTile: meld.calledTile, meldIndex });
  return kanReplacement(state, seat, events);
}

/** [RH-K3/K4] 抢杠成立：被抢的加杠还原为碰、那张牌退回开杠者手中（守恒，同立直 finishChankanRon）；暗杠的四张本就在手中 */
function resolveChankanWindow(state: MacauState, phase: ChankanPhase, events: GameEvent[]): MacauStep {
  const ronSeats = phase.declared.filter((e) => e.action.t === 'Ron').map((e) => e.seat);
  if (ronSeats.length === 0) return finalizeKan(state, phase, events);
  const robbed = robbedKind(state, phase);
  let next = state;
  if (robbed === 'added') {
    next = {
      ...state,
      melds: state.melds.map((ms, s) => (s === phase.kanSeat ? ms.map((m) => (m.kind === 'kan' && m.addedTile === phase.tile ? downgradeKakan(m) : m)) : ms)),
      hands: state.hands.map((h, s) => (s === phase.kanSeat ? [...h, phase.tile] : h)),
    };
  }
  return resolveRons(next, ronSeats, phase.tile, phase.kanSeat, robbed, events);
}

function transitionChankan(state: MacauState, seat: Seat, action: Action, phase: ChankanPhase, ronOffered: boolean): MacauStep {
  const rec = recordResponse(state, seat, action, ronOffered, phase.tile, 'kan');
  const p = rec.state.phase as ChankanPhase;
  if (p.pending.length > 0) return rec;
  return resolveChankanWindow(rec.state, p, rec.events);
}

/**
 * δ：动作须在 L 中（不在即抛错——引擎不接受 L 之外的动作，自对局"0 非法动作"的判据由此可检）。
 * Deal / Draw 是机械步，不经 δ（round.ts stepRound 直接推进）。
 */
export function transition(state: MacauState, envelope: ActionEnvelope): MacauStep {
  const { seat, action } = envelope;
  const phase = state.phase;
  const legal = legalActions(state, seat);
  if (!legal.some((a) => sameAction(a, action))) {
    throw new Error(`illegal envelope: seat ${seat} action ${JSON.stringify(action)} in phase ${phase.t}`);
  }
  // [RH-R1] "系统给出过食糊选项"即 L 含 Ron——Pass 的过水副作用以此为准（INV-B4 港式口径）
  const ronOffered = legal.some((a) => a.t === 'Ron');
  if (phase.t === 'Act') return transitionAct(state, seat, action, phase);
  if (phase.t === 'Respond') return transitionRespond(state, seat, action, phase, ronOffered);
  if (phase.t === 'Chankan') return transitionChankan(state, seat, action, phase, ronOffered);
  throw new Error(`unreachable: phase ${phase.t} has no decisions`);
}

// ─────────────────────────────────────────────────────────────────────────
// π : S × Seat → V（TASK-057 §1.3）
// ─────────────────────────────────────────────────────────────────────────

/** 他家手牌、牌墙一概不出现（INV-A2）；花牌公开；过水受限集合只给本家（同立直 ownFuriten）；起糊门槛与上限公开（TASK-058 ▢-5） */
export function project(state: MacauState, seat: Seat): MahjongPlayerView<MacauViewExt> {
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
    flowers: state.flowers ?? state.scores.map((): TileType[] => []),
    dealer: state.dealer,
    ext: { passedRonTypes: state.ext.passedRonTypes[seat], rule: { minHan: state.config.minHan, hanCap: state.config.hanCap } },
  };
}

// ─────────────────────────────────────────────────────────────────────────
// ρ : S → R —— 结束时 transition 已把结果写进 Phase.Ended.result，这里是纯提取（同立直）
// ─────────────────────────────────────────────────────────────────────────

export function settle(state: MacauState): GameResult {
  if (state.phase.t !== 'Ended') throw new Error('settle() called before round reached Phase.Ended');
  return state.phase.result;
}
