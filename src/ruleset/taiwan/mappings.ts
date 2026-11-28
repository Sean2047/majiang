// src/ruleset/taiwan/mappings.ts —— 台式一局的 L / δ / π / ρ（TASK-064 §1.3–§1.6）
//
// 结构参照港式 mappings.ts（按 Phase.t × Action.t 分派的具名小函数）；港式专属逻辑（花糊、起糊门槛、一炮多响、牌尽不杠）一律不搬。
// 和牌合法性只看成形（isWinningHand，RT-W2 无起和门槛，F6）；evaluateTaiwan 只在结算时调一次。
// 四类鸣牌限制（RT-M3 吃碰后禁打与边界、RT-M4 同巡、RT-M5 可摸 < 4、RT-K2 碰杠补牌不得自摸）与过水（RT-R1）都在 L 层，
// （过水的成立：L 含 Ron / Tsumo 而提交了别的动作，DEC-239 ④ / DEC-238 ④；只改提交的副作用，不加 L 分支）
// 都是从已有分支里去掉选项，Pass 仍在（INV-B5）；δ 先校验动作 ∈ L。
// 依据：RULESET_tw_v0.1.md RT-A · RT-M · RT-K · RT-R1 · RT-W4（截胡）· ADR-014 · INV-B4（台式口径）/ B5 / D13

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType, typeOf } from '../../families/mahjong/types.js';
import { ActionEnvelope, GameResult, Meld as StateMeld, Phase, wallRemaining } from '../../families/mahjong/state.js';
import { Action, GameEvent } from '../../families/mahjong/actions.js';
import { MahjongPlayerView, PublicRiichiState } from '../../families/mahjong/view.js';
import { toPublicPhase } from '../../families/mahjong/projection.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { isWinningHand, waitingTiles } from '../../families/mahjong/hand.js';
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
  resolveResponsePriority,
  pendingSeatsExcluding,
  kuikaeForbiddenTypes,
  callLeavesLegalDiscard,
  resolveMultiRon,
} from '../../families/mahjong/calls.js';
import { TaiwanStep, finishWin } from './finish.js';
import { advanceDeal, drawFromHead, endGoAround, replaceFromTail, withExt } from './flowers.js';
import { taiwanSeatWinds } from './winSituation.js';
import { TAIWAN_CALL_MIN_WALL, TAIWAN_HAND, TaiwanState, TaiwanViewExt } from './types.js';

export { init, initFromWall } from './init.js';
export type { TaiwanRoundSetup } from './init.js';
export { advanceDeal, drawFromHead };
export { projectEvent } from '../../families/mahjong/projection.js';

type ActPhase = Extract<Phase, { t: 'Act' }>;
type RespondPhase = Extract<Phase, { t: 'Respond' }>;
type ChankanPhase = Extract<Phase, { t: 'Chankan' }>;
type CallAction = Extract<Action, { t: 'Pon' | 'Chi' }>;

// ─────────────────────────────────────────────────────────────────────────
// 和牌判定（L 与 δ 共用；只看成形，F6）
// ─────────────────────────────────────────────────────────────────────────

/** 本家暗手（荣和另加 tile）是否成五面子一将 */
function completes(state: TaiwanState, seat: Seat, tile: TileId, inHand: boolean): boolean {
  const hand = state.hands[seat];
  return isWinningHand(handCounts(inHand ? hand : [...hand, tile]), toTypeMelds(state.melds[seat]), typeOf(tile), TAIWAN_HAND);
}

const inPassWater = (state: TaiwanState, seat: Seat): boolean => state.ext.passWater[seat] !== null;

/** [RT-R1] 能否荣和 tile（他家舍牌或被抢的加杠）：成形 ∧ 不在过水 */
function canRon(state: TaiwanState, seat: Seat, tile: TileId): boolean {
  return !inPassWater(state, seat) && completes(state, seat, tile, false);
}

/** [RT-R1][RT-K2] 能否自摸 drawn：成形 ∧ 不在过水 ∧ 不在碰杠补牌链上（含其补花，X15） */
function canTsumo(state: TaiwanState, seat: Seat, drawn: TileId): boolean {
  const chain = state.ext.chain;
  if (chain !== null && chain.seat === seat && chain.kan === 'open') return false;
  return !inPassWater(state, seat) && completes(state, seat, drawn, true);
}

// ─────────────────────────────────────────────────────────────────────────
// L : S × Seat → 2^A
// ─────────────────────────────────────────────────────────────────────────

const discardsOf = (tiles: readonly TileId[]): Action[] => tiles.map((tile) => ({ t: 'Discard', tile, riichi: false }));

/** 摸牌 / 补牌后的杠候选：暗杠、加杠。不设可摸门槛（RT-K4：最后一张可摸牌摸进后仍可杠，成立后不补、流局；F3） */
function kanCandidates(state: TaiwanState, seat: Seat): Action[] {
  const hand = state.hands[seat];
  const out: Action[] = [];
  for (const type of new Set(hand.map(typeOf))) {
    if (canAnkan(hand, type)) out.push({ t: 'Kan', kind: 'closed', tile: type });
    if (findPonForKakan(hand, state.melds[seat], type)) out.push({ t: 'Kan', kind: 'added', tile: type });
  }
  return out;
}

function legalActionsAct(state: TaiwanState, seat: Seat, phase: ActPhase): Action[] {
  if (phase.seat !== seat) return [];
  const hand = state.hands[seat];
  if (phase.drawn === null) {
    // [RT-M3] 吃 / 碰之后：只能打牌（不得杠、不得自摸），去掉所成副露的禁打牌种；非空由候选侧 callLeavesLegalDiscard 保证
    const melds = state.melds[seat];
    const forbidden = new Set(kuikaeForbiddenTypes(melds[melds.length - 1]));
    return discardsOf(distinctDiscardCandidates(hand).filter((id) => !forbidden.has(typeOf(id))));
  }
  const actions = discardsOf(distinctDiscardCandidates(hand));
  if (canTsumo(state, seat, phase.drawn)) actions.push({ t: 'Tsumo' });
  actions.push(...kanCandidates(state, seat));
  return actions;
}

/** [RT-M4] 同巡不得吃自己上一巡舍牌的同种或絡牌：所成副露的禁打集合含该牌种即剔除（DEC-238 ⑥ ①） */
function chiRepeatsOwnDiscard(state: TaiwanState, seat: Seat, chi: CallAction, phase: RespondPhase): boolean {
  const own = state.ext.lastDiscardType[seat];
  if (own === null) return false;
  const meld: StateMeld = { kind: 'chi', concealed: false, tiles: [...chi.tiles, phase.tile], fromSeat: phase.discarder, calledTile: phase.tile, addedTile: null };
  return kuikaeForbiddenTypes(meld).includes(own);
}

/** [RT-M1/M2] 他家打牌：胡、碰、碰杠、吃（仅上家）、过。可摸 < 4 ⇒ 只有胡 / 过（RT-M5；可摸 0 即最后一张舍牌） */
function legalActionsRespond(state: TaiwanState, seat: Seat, phase: RespondPhase): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canRon(state, seat, phase.tile)) actions.push({ t: 'Ron' });
  if (wallRemaining(state.wall) < TAIWAN_CALL_MIN_WALL) return actions;
  const hand = state.hands[seat];
  const leaves = (a: CallAction): boolean => callLeavesLegalDiscard(hand, a, phase.tile, phase.discarder);
  if (!state.ext.passedPonTypes[seat].includes(typeOf(phase.tile))) actions.push(...(ponCandidates(hand, phase.tile) as CallAction[]).filter(leaves)); // RT-M4 碰 · RT-M3 边界
  const kan = daiminkanCandidate(hand, phase.tile);
  if (kan) actions.push(kan); // 碰杠不受 RT-M4 同巡碰限制（DEC-238 ⑥ ③）
  const chis = chiCandidates(hand, phase.tile, seat, phase.discarder, state.hands.length) as CallAction[];
  actions.push(...chis.filter((a) => leaves(a) && !chiRepeatsOwnDiscard(state, seat, a, phase)));
  return actions;
}

/** [RT-K3] 只抢加杠：Ron ⇔ 成形 ∧ 不在过水 */
function legalActionsChankan(state: TaiwanState, seat: Seat, phase: ChankanPhase): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canRon(state, seat, phase.tile)) actions.push({ t: 'Ron' });
  return actions;
}

export function legalActions(state: TaiwanState, seat: Seat): Action[] {
  const phase = state.phase;
  if (phase.t === 'Act') return legalActionsAct(state, seat, phase);
  if (phase.t === 'Respond') return legalActionsRespond(state, seat, phase);
  if (phase.t === 'Chankan') return legalActionsChankan(state, seat, phase);
  return []; // Deal / Draw 为机械步；Collect 台式不可达；Ended 无决策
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

const setSeat = <T>(xs: readonly T[], seat: Seat, v: T): T[] => xs.map((x, s) => (s === seat ? v : x));

/** [RT-R1][INV-B4 台式口径] 放过系统给出的和牌选项：过水成立，记下听牌集合 W（成立时固定，此后不随牌形重算） */
function setPassWater(state: TaiwanState, seat: Seat, w: readonly TileType[], events: GameEvent[]): TaiwanState {
  events.push({ t: 'FuritenSet', seat, kind: 'temporary', cause: 'pass' });
  return withExt(state, { passWater: setSeat(state.ext.passWater, seat, w) });
}

/** 本家 16 张（去掉 exclude）的听牌集合 */
function waitsOf(state: TaiwanState, seat: Seat, exclude: TileId | null): TileType[] {
  const hand = exclude === null ? state.hands[seat] : state.hands[seat].filter((id) => id !== exclude);
  return waitingTiles(handCounts(hand), toTypeMelds(state.melds[seat]), TAIWAN_HAND);
}

/** 港式同口径的杠数（KanDeclared.kanCount）：桌面已成立的杠 + 本次 */
function kanCountAfter(state: TaiwanState): number {
  return state.melds.reduce((n, ms) => n + ms.filter((m) => m.kind === 'kan').length, 0) + 1;
}

/** [RT-R1][RT-K1][RT-K4] 暗杠 / 加杠成立：解除过水、补牌链置 'self'（可自摸，afterKan）、尾部补牌；可摸 0 ⇒ 不补、不打、流局 */
function establishSelfKan(state: TaiwanState, seat: Seat, events: GameEvent[]): TaiwanStep {
  const next = withExt(state, { passWater: setSeat(state.ext.passWater, seat, null), chain: { seat, kan: 'self', flower: false } });
  return replaceFromTail(next, seat, events);
}

// ── Act ──

/**
 * [RT-R1] 打牌：打出牌种 ∉ W ⇒ 解除过水（∈ W 不解除）；记本巡舍牌种（RT-M4）；补牌链清空；转响应窗口。
 * passWaterAfter：放弃自摸在本次刚成立的过水（DEC-238 ④：这张打牌不计入解除），否则 undefined。
 */
function applyDiscard(state: TaiwanState, seat: Seat, tile: TileId, phase: ActPhase, events: GameEvent[], passWaterAfter?: readonly TileType[]): TaiwanStep {
  const type = typeOf(tile);
  const w = state.ext.passWater[seat];
  const released = w !== null && !w.includes(type);
  const discards = state.discards.map((d, s) => (s === seat ? [...d, { tile, turn: state.turn, calledBy: null, isRiichiTile: false, tsumogiri: tile === phase.drawn }] : d));
  events.push({ t: 'TileDiscarded', seat, tile, fromDraw: tile === phase.drawn, riichiDeclaration: false, discardIndex: discards[seat].length - 1 });
  const next: TaiwanState = {
    ...withExt(state, {
      passWater: passWaterAfter !== undefined ? setSeat(state.ext.passWater, seat, passWaterAfter) : released ? setSeat(state.ext.passWater, seat, null) : state.ext.passWater,
      lastDiscardType: setSeat(state.ext.lastDiscardType, seat, type),
      chain: null,
    }),
    hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => id !== tile) : h)),
    discards,
    phase: { t: 'Respond', discarder: seat, tile, pending: pendingSeatsExcluding(state, seat), declared: [] },
  };
  return { state: next, events };
}

/** [RT-K1][RT-K3] 暗杠立即成立（不可抢）；加杠先开抢杠窗口，无人抢才成立 */
function declareSelfKan(state: TaiwanState, seat: Seat, action: Extract<Action, { t: 'Kan' }>, events: GameEvent[]): TaiwanStep {
  const hand = state.hands[seat];
  events.push({ t: 'KanDeclared', seat, kind: action.kind, tile: action.tile, kanCount: kanCountAfter(state) });
  if (action.kind === 'closed') {
    const tiles = hand.filter((id) => typeOf(id) === action.tile);
    const next: TaiwanState = {
      ...state,
      hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => typeOf(id) !== action.tile) : h)),
      melds: state.melds.map((ms, s) => (s === seat ? [...ms, buildAnkanMeld(action.tile, tiles)] : ms)),
    };
    return establishSelfKan(next, seat, events);
  }
  const pon = findPonForKakan(hand, state.melds[seat], action.tile)!;
  const added = hand.find((id) => typeOf(id) === action.tile)!;
  const next: TaiwanState = {
    ...state,
    hands: state.hands.map((h, s) => (s === seat ? h.filter((id) => id !== added) : h)),
    melds: state.melds.map((ms, s) => (s === seat ? ms.map((m) => (m === pon ? upgradeToKakan(pon, added) : m)) : ms)),
    phase: { t: 'Chankan', kanSeat: seat, tile: added, pending: pendingSeatsExcluding(state, seat), declared: [] },
  };
  return { state: next, events };
}

/**
 * [RT-R1][DEC-238 ④] L 含 Tsumo 而选了打牌 / 杠 ＝ 放弃自摸：过水成立，W ＝ 去掉摸到那张后的听牌集合，发 FuritenSet + CallPassed('tsumo')。
 * 同时打出的那张不计入解除（过水持续到下一次打出 W 外的牌）；选的是暗 / 加杠则杠成立时照转移表解除。
 */
function transitionAct(state: TaiwanState, seat: Seat, action: Action, phase: ActPhase, tsumoOffered: boolean): TaiwanStep {
  if (action.t === 'Tsumo') return finishWin(state, { seat, win: 'tsumo', from: null, winTile: phase.drawn!, robbed: false }, []);
  const events: GameEvent[] = [];
  const w = tsumoOffered ? waitsOf(state, seat, phase.drawn) : undefined;
  if (w !== undefined) {
    events.push({ t: 'FuritenSet', seat, kind: 'temporary', cause: 'pass' }, { t: 'CallPassed', seat, opportunity: 'tsumo' });
  }
  if (action.t === 'Discard') return applyDiscard(state, seat, action.tile, phase, events, w);
  if (action.t === 'Kan') return declareSelfKan(w !== undefined ? withExt(state, { passWater: setSeat(state.ext.passWater, seat, w) }) : state, seat, action, events);
  throw new Error(`illegal action ${action.t} in Act phase`);
}

// ── Respond / Chankan：提交记账 + 窗口清空后的裁决 ──

/** 本次 L 给出了什么（"给出过 Ron / Pon"以 L 为准，DEC-238 ⑥ ②） */
interface Offered {
  readonly ron: boolean;
  readonly pon: boolean;
  readonly passed: 'pon' | 'chi' | 'kan';
}

/**
 * 窗口内一次提交。[RT-R1][DEC-239 ④] 给出过 Ron 而提交的不是 Ron（Pass、吃、碰、碰杠皆是）⇒ 提交时即成立过水（W ＝ 当时 16 张的听牌集合），
 * 不论该鸣牌之后是否成立；鸣牌成立则鸣后那次打牌照转移表判解除（applyDiscard）。Pass 时：给出过 Pon ⇒ 记入本巡放过碰的牌种（RT-M4）、发 CallPassed。
 */
function recordResponse(state: TaiwanState, seat: Seat, action: Action, offered: Offered, tile: TileId): TaiwanStep {
  const events: GameEvent[] = [];
  let next = state;
  if (offered.ron && action.t !== 'Ron') next = setPassWater(next, seat, waitsOf(state, seat, null), events);
  if (action.t === 'Pass') {
    if (offered.pon) next = withExt(next, { passedPonTypes: setSeat(next.ext.passedPonTypes, seat, [...next.ext.passedPonTypes[seat], typeOf(tile)]) });
    events.push({ t: 'CallPassed', seat, opportunity: offered.ron ? 'ron' : offered.passed });
  }
  const phase = next.phase as RespondPhase | ChankanPhase;
  const declared: ActionEnvelope[] = [...phase.declared, { seat, action }];
  return { state: { ...next, phase: { ...phase, pending: phase.pending.filter((s) => s !== seat), declared } }, events };
}

/** 被鸣走的打牌：牌河记录只置 calledBy（INV-D7） */
function calledFromDiscard(state: TaiwanState, phase: RespondPhase, caller: Seat): TaiwanState {
  const discards = state.discards.map((d, s) => (s === phase.discarder ? d.map((x, i) => (i === d.length - 1 ? { ...x, calledBy: caller } : x)) : d));
  return { ...state, discards };
}

/** [RT-M1] 碰 / 吃成立：转入鸣牌者的 Act（只能打牌，RT-M3）；本家的巡结束（RT-M4）；不改过水（RT-R1 转移表） */
function applyPonOrChi(state: TaiwanState, phase: RespondPhase, caller: Seat, call: CallAction, events: GameEvent[]): TaiwanStep {
  const kind = call.t === 'Pon' ? 'pon' : 'chi';
  const meld: StateMeld = { kind, concealed: false, tiles: [...call.tiles, phase.tile], fromSeat: phase.discarder, calledTile: phase.tile, addedTile: null };
  const next: TaiwanState = {
    ...calledFromDiscard(state, phase, caller),
    hands: state.hands.map((h, s) => (s === caller ? h.filter((id) => !call.tiles.includes(id)) : h)),
    melds: state.melds.map((ms, s) => (s === caller ? [...ms, meld] : ms)),
    phase: { t: 'Act', seat: caller, drawn: null },
  };
  events.push({ t: 'MeldCalled', seat: caller, kind, tiles: meld.tiles, from: phase.discarder, calledTile: phase.tile, meldIndex: next.melds[caller].length - 1 });
  return { state: endGoAround(next, caller), events };
}

/** [RT-K1][RT-K2] 碰杠成立：形成副露、补牌链置 'open'（该链上不得自摸）、尾部补牌；不解除过水（RT-R1） */
function applyMinkan(state: TaiwanState, phase: RespondPhase, caller: Seat, call: Extract<Action, { t: 'Kan' }>, events: GameEvent[]): TaiwanStep {
  const own = state.hands[caller].filter((id) => typeOf(id) === call.tile);
  const next: TaiwanState = {
    ...calledFromDiscard(state, phase, caller),
    hands: state.hands.map((h, s) => (s === caller ? h.filter((id) => typeOf(id) !== call.tile) : h)),
    melds: state.melds.map((ms, s) => (s === caller ? [...ms, buildDaiminkanMeld(call.tile, own, phase.tile, phase.discarder)] : ms)),
  };
  events.push({ t: 'KanDeclared', seat: caller, kind: 'open', tile: call.tile, kanCount: kanCountAfter(state) });
  return replaceFromTail(withExt(endGoAround(next, caller), { chain: { seat: caller, kan: 'open', flower: false } }), caller, events);
}

/** [RT-W4] 截胡：放枪者下家起轮序最近的一家胡（resolveMultiRon），其余宣告者不另处理（本局结束） */
function ronWinner(state: TaiwanState, declared: readonly ActionEnvelope[], from: Seat): Seat | null {
  const ronSeats = declared.filter((e) => e.action.t === 'Ron').map((e) => e.seat);
  if (ronSeats.length === 0) return null;
  return resolveMultiRon(ronSeats, from, state.hands.length).winners[0];
}

/** [RT-M2] 胡 > 碰 / 碰杠 > 吃；全员 Pass ⇒ 下家摸牌（可摸 0 ⇒ 荒牌流局） */
function resolveResponseWindow(state: TaiwanState, phase: RespondPhase, events: GameEvent[]): TaiwanStep {
  const winner = ronWinner(state, phase.declared, phase.discarder);
  if (winner !== null) return finishWin(state, { seat: winner, win: 'ron', from: phase.discarder, winTile: phase.tile, robbed: false }, events);
  const best = resolveResponsePriority(phase.declared, phase.discarder, state.hands.length);
  if (best === null) return drawFromHead(state, (phase.discarder + 1) % state.hands.length, events);
  if (best.action.t === 'Pon' || best.action.t === 'Chi') return applyPonOrChi(state, phase, best.seat, best.action, events);
  if (best.action.t === 'Kan') return applyMinkan(state, phase, best.seat, best.action, events);
  throw new Error('unreachable: resolveResponsePriority returned a non-call action');
}

/** [RT-K3] 抢杠窗口清空：有人胡 ⇒ 被抢的加杠还原为碰、那张牌退回开杠者手中（守恒），按荣和结算；否则加杠成立（MeldCalled）再补牌 */
function resolveChankanWindow(state: TaiwanState, phase: ChankanPhase, events: GameEvent[]): TaiwanStep {
  const seat = phase.kanSeat;
  const winner = ronWinner(state, phase.declared, seat);
  const meldIndex = state.melds[seat].findIndex((m) => m.kind === 'kan' && m.addedTile === phase.tile);
  if (winner === null) {
    const meld = state.melds[seat][meldIndex];
    events.push({ t: 'MeldCalled', seat, kind: 'kanAdded', tiles: meld.tiles, from: meld.fromSeat, calledTile: meld.calledTile, meldIndex });
    return establishSelfKan(state, seat, events);
  }
  const next: TaiwanState = {
    ...state,
    melds: state.melds.map((ms, s) => (s === seat ? ms.map((m, i) => (i === meldIndex ? downgradeKakan(m) : m)) : ms)),
    hands: state.hands.map((h, s) => (s === seat ? [...h, phase.tile] : h)),
  };
  return finishWin(next, { seat: winner, win: 'ron', from: seat, winTile: phase.tile, robbed: true }, events);
}

function transitionWindow(state: TaiwanState, seat: Seat, action: Action, offered: Offered): TaiwanStep {
  const phase = state.phase as RespondPhase | ChankanPhase;
  const rec = recordResponse(state, seat, action, offered, phase.tile);
  const p = rec.state.phase as RespondPhase | ChankanPhase;
  if (p.pending.length > 0) return rec;
  return p.t === 'Respond' ? resolveResponseWindow(rec.state, p, rec.events) : resolveChankanWindow(rec.state, p, rec.events);
}

/** CallPassed.opportunity：给出过 Ron ⇒ 'ron'；否则按 L 给出的鸣牌（碰 > 碰杠 > 吃；抢杠窗口为 'kan'；什么都没给出时同港式记 'pon'） */
function offeredOf(phase: Phase, legal: readonly Action[]): Offered {
  const has = (t: Action['t']): boolean => legal.some((a) => a.t === t);
  const passed = phase.t === 'Chankan' ? 'kan' : has('Pon') ? 'pon' : has('Kan') ? 'kan' : has('Chi') ? 'chi' : 'pon';
  return { ron: has('Ron'), pon: has('Pon'), passed };
}

/**
 * δ：动作须在 L 中（不在即抛错——自对局"0 非法动作"的判据由此可检）。"给出过 Ron / Tsumo / Pon"以本次 L 为准。
 * Deal / Draw 是机械步，不经 δ（round.ts stepRound 直接推进）。
 */
export function transition(state: TaiwanState, envelope: ActionEnvelope): TaiwanStep {
  const { seat, action } = envelope;
  const phase = state.phase;
  const legal = legalActions(state, seat);
  if (!legal.some((a) => sameAction(a, action))) {
    throw new Error(`illegal envelope: seat ${seat} action ${JSON.stringify(action)} in phase ${phase.t}`);
  }
  if (phase.t === 'Act') return transitionAct(state, seat, action, phase, legal.some((a) => a.t === 'Tsumo'));
  if (phase.t === 'Respond' || phase.t === 'Chankan') return transitionWindow(state, seat, action, offeredOf(phase, legal));
  throw new Error(`unreachable: phase ${phase.t} has no decisions`);
}

// ─────────────────────────────────────────────────────────────────────────
// π : S × Seat → V（TASK-064 §1.6）
// ─────────────────────────────────────────────────────────────────────────

/** 他家手牌、牌墙一概不出现（INV-A2）；门风由开门座位推（TW-04）；花牌、连庄次数公开；过水的 W 只给本家 */
export function project(state: TaiwanState, seat: Seat): MahjongPlayerView<TaiwanViewExt> {
  return {
    seat,
    ownHand: state.hands[seat],
    ownMelds: state.melds[seat],
    melds: state.melds,
    discards: state.discards,
    doraIndicators: [],
    wallRemaining: wallRemaining(state.wall),
    scores: state.scores,
    seatWinds: taiwanSeatWinds(state.ext.eastSeat, state.scores.length),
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
    ext: { passWater: state.ext.passWater[seat] },
  };
}

// ─────────────────────────────────────────────────────────────────────────
// ρ : S → R —— 结束时 transition 已把结果写进 Phase.Ended.result，这里是纯提取（同立直 / 港式）
// ─────────────────────────────────────────────────────────────────────────

export function settle(state: TaiwanState): GameResult {
  if (state.phase.t !== 'Ended') throw new Error('settle() called before round reached Phase.Ended');
  return state.phase.result;
}
