// src/ruleset/riichi/mappings.ts
// TASK-001b CREATES #4 — M1-M7：RoundSetup / init / 七个映射的签名（δ/L/π/ρ 为 throw stub；D/Y 复核既有实现；σ 只给类型）
// [TASK-003 MODIFIES，DEC-032] transition/legalActions/settle 三个 stub 换成真实实现——
// 调用 winLegality.ts/calls.ts/kan.ts/abortiveDraws.ts/settlement.ts（TASK-003 CREATES），
// 函数签名本身不变（TASK-001b 已冻结）。project/Selector/D/Y 四处原样保留，不在本次改动范围。
// [TASK-006 MODIFIES] init 的 throw stub 换成真实实现——RoundSetup 与 init 本体迁至 init.ts
// （init() 是 RoundSetup 唯一消费者），本文件 re-export 供既有导入点（如 replay.ts）不变。
// [TD-P6，2026-09-24] `transition`/`legalActions`/`finishWin` 原为单体大函数（超 TestStrategy.md
// ≤30 行阈值），按开发者裁决（≥50 行须拆，<50 行接受现状）拆分为按 Phase.t/Action.t 分派的具名
// 小函数——纯重构，不改变任何行为，逐条对照原逻辑搬运，签名与导出面不变。
//
// 依据：PROJECT_PLAN_v1.0.md §4.1（七个映射）· DATA_MODEL_v0.4.md §3（RoundSetup/init）·
//       TASK-003-remaining-branches.md §3.1（本文件 MODIFIES 的授权来源）

import { MahjongState, GameResult, ActionEnvelope, Meld as StateMeld, FuritenState, WallState, Phase, doraStart, wallRemaining } from '../../families/mahjong/state.js';
import { Action, GameEvent, Settlement } from '../../families/mahjong/actions.js';
import { MahjongPlayerView, PublicRiichiState, seatWindsFor } from '../../families/mahjong/view.js';
import { TileType, TileId, TileCounts, Decomposition, Meld, typeOf } from '../../families/mahjong/types.js';
// [TASK-057，DEC-209 ▢-7] 逐行相同的辅助已下沉 families（打牌候选、响应座位集合、副露种类、PublicPhase 转换）
import { distinctDiscardCandidates, pendingSeatsExcluding, meldKindOf, callLeavesLegalDiscard } from '../../families/mahjong/calls.js';
import { toPublicPhase } from '../../families/mahjong/projection.js';
import { Seat } from '../../platform/seat.js';
import { WinContext, YakuResult } from './types.js';
import { decompose } from '../../families/mahjong/decompose.js';
import { evaluateYaku } from './yaku.js';
import { isTenpai, waitingTiles } from '../../families/mahjong/hand.js';
import { scoreHand } from './score.js';
import {
  handCounts,
  toTypeMelds,
  checkWin,
  canDeclareTsumo,
  canDeclareRon,
  isFuriten,
  refreshFuriten,
  clearSameGoAround,
  applyPassOnRon,
  completesWinningShape,
} from './winLegality.js';
import {
  ponCandidates,
  daiminkanCandidate,
  chiCandidates,
  kuikaeForbiddenTypes,
  resolveResponsePriority,
  resolveMultiRon,
  distanceFromDiscarder,
} from './calls.js';
import {
  canAnkan,
  findPonForKakan,
  canAnkanAfterRiichi,
  drawReplacement,
  hasPendingKanDoraReveal,
  revealOneKanDora,
  buildAnkanMeld,
  buildDaiminkanMeld,
  upgradeToKakan,
  downgradeKakan,
  chankanPendingSeats,
} from './kan.js';
import { canDeclareKyuushuKyuuhai, checkSanchahou } from './abortiveDraws.js';
import {
  computeWinDelta,
  buildWinGameResult,
  buildExhaustiveGameResult,
  buildAbortiveGameResult,
  dealerContinues,
  determineContinuation,
} from './settlement.js';

// ─────────────────────────────────────────────────────────────────────────
// M1　RoundSetup + init（DATA_MODEL §3）—— [TASK-006] 本体迁至 init.ts，此处 re-export
// ─────────────────────────────────────────────────────────────────────────

export type { RoundSetup } from './init.js';
export { init } from './init.js';

// ─────────────────────────────────────────────────────────────────────────
// 内部共用小工具（本文件私有，不导出——都是"怎么把 winLegality/calls/kan/settlement 的
// 纯函数组装成一次完整 transition"的胶水逻辑，不是新的规则判据）
// ─────────────────────────────────────────────────────────────────────────

function seatCountOf(state: MahjongState): number {
  return state.hands.length;
}

/** [RS-A2] 立直宣言的五条件中，前四条与"打哪张"无关，这里先算好；第五条（打出后听牌）逐张判断 */
function riichiEligibleBase(state: MahjongState, seat: Seat): boolean {
  const melds = state.melds[seat];
  const wallRemaining = state.wall.liveEnd - state.wall.drawHead + 1;
  return (
    melds.every((m) => m.concealed) && // 门清
    state.scores[seat] >= 1000 &&
    wallRemaining >= 4 &&
    !state.riichi[seat].declared
  );
}

/** 打出这张后是否听牌（RS-A2 条件 2） */
function tenpaiAfterDiscard(hand14: readonly TileId[], melds: readonly StateMeld[], discard: TileId): boolean {
  const remaining = hand14.filter((id) => id !== discard);
  return isTenpai(handCounts(remaining), toTypeMelds(melds));
}

/** 一个座位当前手牌里最近一次形成的副露——post-call（drawn===null）时唯一确定 kuikae 限制的依据 */
function lastMeld(state: MahjongState, seat: Seat): StateMeld | null {
  const ms = state.melds[seat];
  return ms.length > 0 ? ms[ms.length - 1] : null;
}

/** 清除全桌"因鸣牌/杠而中断"的一发——任何一次鸣牌（含杠）都会打断所有仍存活的一发窗口 */
function breakAllIppatsu(state: MahjongState): MahjongState {
  return { ...state, riichi: state.riichi.map((r) => ({ ...r, ippatsuAlive: false })) };
}

/**
 * [TD-A21 修复] 一发窗口在立直家自己完成"声明后的下一次打牌"时到期——不依赖 `turn` 数值
 * （评审 1 建议：按事件建模），只看"这一打是否就是刚才宣言立直的那一打"。与 `breakAllIppatsu`
 * （鸣牌全局打断）是两条独立生效路径：这里只处理"没人鸣牌、但立直家自己已经打完这一巡还没和"
 * 的情形，`isDeclaringDiscard` 为 true 时（本次打牌正在宣言立直）不得收回刚设的 true。
 */
function expireOwnIppatsuOnDiscard(riichi: MahjongState['riichi'], seat: Seat, isDeclaringDiscard: boolean): MahjongState['riichi'] {
  if (isDeclaringDiscard) return riichi;
  return riichi.map((r, s) => (s === seat && r.ippatsuAlive ? { ...r, ippatsuAlive: false } : r));
}

/** 从活牌摸一张，推进到 nextSeat 的 Act 阶段；活牌已空则转荒牌平局结算
 *  [TASK-012 MODIFIES] 加 export——driver 推进 Phase.Draw 的唯一入口，函数体不变 */
export function drawOrExhaust(state: MahjongState, nextSeat: Seat): { state: MahjongState; events: GameEvent[] } {
  const remaining = state.wall.liveEnd - state.wall.drawHead + 1;
  if (remaining <= 0) {
    return finishExhaustiveDraw(state);
  }
  const tile = state.wall.tiles[state.wall.drawHead];
  const nextWall: WallState = { ...state.wall, drawHead: state.wall.drawHead + 1 };
  const nextHands = state.hands.map((h, s) => (s === nextSeat ? [...h, tile] : h));
  const nextFuriten = state.furiten.map((f, s) => (s === nextSeat ? clearSameGoAround(f) : f));
  const next: MahjongState = {
    ...state,
    wall: nextWall,
    hands: nextHands,
    furiten: nextFuriten,
    // [TD-A25] turn = 全局「正常摸牌机会」计数——只在这里（活牌墙摸牌）自增；
    // 鸣牌（吃/碰/杠）本身不摸活牌、岭上补牌走 drawReplacement（另一条路径），均不触碰它，
    // 因此「鸣牌跳巡如何计」不构成分支：被跳过的座位从未产生摸牌事件，无计数节点。
    turn: state.turn + 1,
    phase: { t: 'Act', seat: nextSeat, drawn: tile },
  };
  const ev: GameEvent = { t: 'TileDrawn', seat: nextSeat, tile, wallRemaining: nextWall.liveEnd - nextWall.drawHead + 1 };
  return { state: next, events: [ev] };
}

function finishExhaustiveDraw(state: MahjongState): { state: MahjongState; events: GameEvent[] } {
  const tenpai = state.hands.map((h, s) => isTenpai(handCounts(h), toTypeMelds(state.melds[s])));
  const result = buildExhaustiveGameResult(state, tenpai);
  const delta = result.settlements[0].delta;
  const continuation = determineContinuation(state.scores, delta, dealerContinues(false, tenpai[state.dealer]), state.config.tobi);
  const next: MahjongState = { ...state, phase: { t: 'Ended', result } };
  const events: GameEvent[] = [
    { t: 'ExhaustiveDraw', tenpai, hands: state.hands },
    { t: 'ScoreChanged', settlement: result.settlements[0] },
    {
      t: 'RoundEnded',
      scores: state.scores.map((s, i) => s + delta[i]),
      nextDealer: continuation === 'dealerRepeat' ? state.dealer : ((state.dealer + 1) % seatCountOf(state)),
      honba: continuation === 'end' ? state.honba : state.honba + 1,
      riichiSticks: state.riichiSticks, // 荒牌流局不回收供托，原样留场（F4/RS-P2）
      continuation,
    },
  ];
  return { state: next, events };
}

function finishAbortiveDraw(
  state: MahjongState,
  reason: 'kyuushuKyuuhai' | 'sanchahou',
  seat: Seat | null
): { state: MahjongState; events: GameEvent[] } {
  const result = buildAbortiveGameResult(state);
  const next: MahjongState = { ...state, phase: { t: 'Ended', result } };
  const events: GameEvent[] = [
    { t: 'AbortiveDraw', reason, seat },
    {
      t: 'RoundEnded',
      scores: state.scores,
      nextDealer: state.dealer, // [RS-D2] 途中流局：庄家续任
      honba: state.honba + 1,
      riichiSticks: state.riichiSticks,
      continuation: 'dealerRepeat',
    },
  ];
  return { state: next, events };
}

// ─────────────────────────────────────────────────────────────────────────
// 和了结算收尾（原单体 finishWin，[TD-P6] 拆为三段：算点数 → 拼 HandWinner → 拼事件+最终状态）
// ─────────────────────────────────────────────────────────────────────────

type WinCheck = ReturnType<typeof checkWin>;
type WinEvaluation = NonNullable<ReturnType<typeof scoreHand>>;

/** 把一次和了的全部计分成分拼成冻结契约要求的 HandWinner（不得只给总点数，见 actions.ts 注释） */
function buildHandWinner(
  state: MahjongState,
  winner: Seat,
  winTile: TileId,
  isTsumo: boolean,
  loser: Seat | null,
  check: WinCheck,
  evaluation: WinEvaluation
) {
  return {
    seat: winner,
    from: isTsumo ? null : loser,
    winningTile: winTile,
    // TD-A19：自摸时 winTile 已随 INV-D13 并入 state.hands[winner]（14 张）；
    // 荣和时索取的牌从不写回 state（不是「摸到」），需在此显式补上，
    // 使 hand 字段口径统一为「摊牌演出所需的完整暗手牌，含和了张」。
    hand: isTsumo ? state.hands[winner] : [...state.hands[winner], winTile],
    melds: state.melds[winner].map((m) => ({ kind: meldKindOf(m), tiles: m.tiles })),
    yaku: evaluation.yaku.map((y) => ({ id: y.id, han: y.han })),
    han: evaluation.han,
    fu: evaluation.fu,
    doraCount: check.ctx.doraCount,
    uraDoraCount: check.ctx.uraDoraCount,
    akaCount: check.ctx.akaCount,
    points: evaluation.base, // 冻结契约：基本点，不含供托与本场（TASK-022，DEC-082）
    liability: null, // RS-W3 包牌 MVP 不实现
  };
}

function buildWinEvents(
  state: MahjongState,
  winner: Seat,
  winTile: TileId,
  isTsumo: boolean,
  loser: Seat | null,
  check: WinCheck,
  evaluation: WinEvaluation,
  settlement: Settlement,
  delta: readonly number[],
  continuation: ReturnType<typeof determineContinuation>
): GameEvent[] {
  return [
    { t: 'HandWon', winners: [buildHandWinner(state, winner, winTile, isTsumo, loser, check, evaluation)] },
    { t: 'ScoreChanged', settlement },
    {
      t: 'RoundEnded',
      scores: state.scores.map((s, i) => s + delta[i]),
      nextDealer: continuation === 'dealerRepeat' ? state.dealer : (state.dealer + 1) % seatCountOf(state),
      honba: continuation === 'end' ? state.honba : continuation === 'dealerRepeat' ? state.honba + 1 : 0,
      riichiSticks: 0, // 供托已随本局和了回收
      continuation,
    },
  ];
}

function finishWin(
  state: MahjongState,
  winner: Seat,
  winTile: TileId,
  isTsumo: boolean,
  loser: Seat | null,
  check: WinCheck
): { state: MahjongState; events: GameEvent[] } {
  const evaluation = scoreHand(check.decompositions, check.ctx);
  if (!evaluation) throw new Error('unreachable: checkWin already confirmed hasYaku');
  const delta = computeWinDelta({
    seatCount: seatCountOf(state),
    winner,
    winnerIsDealer: winner === state.dealer,
    dealer: state.dealer,
    isTsumo,
    loser,
    evaluation,
    honba: state.honba,
    riichiSticks: state.riichiSticks,
  });
  const result = buildWinGameResult(state, delta);
  const continuation = determineContinuation(state.scores, delta, dealerContinues(winner === state.dealer, false), state.config.tobi);
  const next: MahjongState = { ...state, phase: { t: 'Ended', result } };
  const events = buildWinEvents(state, winner, winTile, isTsumo, loser, check, evaluation, result.settlements[0], delta, continuation);
  return { state: next, events };
}

// ─────────────────────────────────────────────────────────────────────────
// M3　L : S × Seat → 2^A —— TASK-003 真实实现（[TD-P6] 按 Phase.t 拆分派）
// ─────────────────────────────────────────────────────────────────────────

/** 摸牌后的打牌候选：立直中仅摸切；否则逐张 + 满足 RS-A2 条件时追加立直宣言变体 */
function discardCandidatesAfterDraw(state: MahjongState, seat: Seat, hand: readonly TileId[], drawn: TileId): Action[] {
  const riichiState = state.riichi[seat];
  if (riichiState.declared) return [{ t: 'Discard', tile: drawn, riichi: false }]; // RS-A2：手牌固定，仅可摸切

  const actions: Action[] = [];
  const canRiichiBase = riichiEligibleBase(state, seat);
  for (const tile of distinctDiscardCandidates(hand)) {
    const wouldTenpai = canRiichiBase && tenpaiAfterDiscard(hand, state.melds[seat], tile);
    actions.push({ t: 'Discard', tile, riichi: false });
    if (wouldTenpai) actions.push({ t: 'Discard', tile, riichi: true });
  }
  return actions;
}

/** 摸牌后的杠候选（E4/E5）：立直中仅暗杠且需满足 RS-K3 三条件；否则枚举暗杠/加杠
 *  [TASK-005，TD-A27][RS-K6] 王牌岭上仅 4 张（`RIICHI_WALL_LAYOUT.replacementSlots`），达到硬
 *  上限后不再提供任何杠候选——检查点选在候选生成侧，不改 `canAnkan`/`findPonForKakan` 的签名，
 *  保持手牌结构判定与 wall 状态判定分离（`ADR-027` 精神）。 */
function kanCandidatesAfterDraw(state: MahjongState, seat: Seat, hand: readonly TileId[], drawn: TileId): Action[] {
  if (state.wall.kanCount >= 4) return [];
  // [RS-K2#1/#2][RS-D1 可摸张数] 每次杠从岭上补 1 张，王牌由活牌末尾补 1 张（liveEnd−1，
  // drawReplacement 已实现该记账，无条件生效）——这要求补牌前"可摸张数"至少为 1，否则
  // 没有活牌可供王牌"借"，assertTileConservation 会炸出 drawHead 越过 liveEnd+1 的非法态
  // （TASK-012 自对局实测撞见：海底牌摸完后（wallRemaining=0）本家仍被提供暗杠/加杠候选）。
  if (wallRemaining(state.wall) <= 0) return [];
  const drawnType = typeOf(drawn);
  const actions: Action[] = [];
  if (state.riichi[seat].declared) {
    if (canAnkanAfterRiichi(hand, state.melds[seat], drawnType, drawn)) {
      actions.push({ t: 'Kan', kind: 'closed', tile: drawnType });
    }
    return actions;
  }
  const seenTypes = new Set(hand.map(typeOf));
  for (const type of seenTypes) {
    if (canAnkan(hand, type)) actions.push({ t: 'Kan', kind: 'closed', tile: type });
    if (findPonForKakan(hand, state.melds[seat], type)) actions.push({ t: 'Kan', kind: 'added', tile: type });
  }
  return actions;
}

function legalActionsAct(state: MahjongState, seat: Seat, phase: Extract<Phase, { t: 'Act' }>): Action[] {
  if (phase.seat !== seat) return [];
  const hand = state.hands[seat];

  if (phase.drawn === null) {
    // [C5][RS-M2] 刚鸣牌完成，必须打牌；食い替え禁止刚鸣走的"同一意义"的牌
    const forbidden = new Set(kuikaeForbiddenTypes(lastMeld(state, seat)!));
    return distinctDiscardCandidates(hand)
      .filter((id) => !forbidden.has(typeOf(id)))
      .map((tile) => ({ t: 'Discard' as const, tile, riichi: false }));
  }

  const actions: Action[] = [...discardCandidatesAfterDraw(state, seat, hand, phase.drawn)];
  if (canDeclareTsumo(state, seat)) actions.push({ t: 'Tsumo' }); // C1/C4：自摸
  actions.push(...kanCandidatesAfterDraw(state, seat, hand, phase.drawn));
  if (canDeclareKyuushuKyuuhai(state, seat, hand)) actions.push({ t: 'AbortNineTerminals' }); // E7
  return actions;
}

// [RS-M2][M4] callLeavesLegalDiscard 已下沉 families/mahjong/calls.ts（TASK-064 §1.0，台式 RT-M3 第二个实现），函数体逐字

function legalActionsRespond(state: MahjongState, seat: Seat, phase: Extract<Phase, { t: 'Respond' }>): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canDeclareRon(state, seat, phase.tile, false)) actions.push({ t: 'Ron' });
  // [RS-M1【固定】] 立直后不可鸣牌（暗杠除外，见 RS-K3——暗杠只在 Act 阶段自己回合内合法，
  // 与本 Respond 窗口无关）。Ron 不受影响（振听才是荣和的唯一限制，见 C1/C4）。
  if (!state.riichi[seat].declared) {
    const pons = ponCandidates(state.hands[seat], phase.tile) as Extract<Action, { t: 'Pon' }>[];
    actions.push(...pons.filter((a) => callLeavesLegalDiscard(state.hands[seat], a, phase.tile, phase.discarder)));
    // [TASK-005，TD-A27][RS-K6] 杠总数硬上限——达到 4 后不再提供大明杠候选
    // [同上 kanCandidatesAfterDraw 注释] 可摸张数为 0 时同样不提供大明杠候选——与自杠同一物理约束
    if (state.wall.kanCount < 4 && wallRemaining(state.wall) > 0) {
      const daiminkan = daiminkanCandidate(state.hands[seat], phase.tile);
      if (daiminkan) actions.push(daiminkan);
    }
    const chis = chiCandidates(state.hands[seat], phase.tile, seat, phase.discarder, seatCountOf(state)) as Extract<
      Action,
      { t: 'Chi' }
    >[];
    actions.push(...chis.filter((a) => callLeavesLegalDiscard(state.hands[seat], a, phase.tile, phase.discarder)));
  }
  return actions;
}

function legalActionsChankan(state: MahjongState, seat: Seat, phase: Extract<Phase, { t: 'Chankan' }>): Action[] {
  if (!phase.pending.includes(seat)) return [];
  const actions: Action[] = [{ t: 'Pass' }];
  if (canDeclareRon(state, seat, phase.tile, true)) actions.push({ t: 'Ron' });
  return actions;
}

export function legalActions(state: MahjongState, seat: Seat): Action[] {
  const phase = state.phase;
  if (phase.t === 'Act') return legalActionsAct(state, seat, phase);
  if (phase.t === 'Respond') return legalActionsRespond(state, seat, phase);
  if (phase.t === 'Chankan') return legalActionsChankan(state, seat, phase);
  // Deal / Draw / Collect(并集预留) / Ended：本任务范围外（无玩家决策点），空集
  return [];
}

// ─────────────────────────────────────────────────────────────────────────
// M2　δ : S × A → S × E* —— TASK-003 真实实现（[TD-P6] 按 Phase.t × Action.t 拆分派）
// ─────────────────────────────────────────────────────────────────────────

// ── Act 阶段的五个动作分支 ──

/** [RS-A2][RS-K5] 立直宣言的记账：isDouble 判定 + riichi 状态更新 + riichiSticks + 事件 */
function applyRiichiDeclaration(state: MahjongState, seat: Seat): { riichi: MahjongState['riichi']; riichiSticks: number; event: GameEvent } {
  const isDouble = state.discards[seat].length === 0 && state.melds.every((ms) => ms.length === 0);
  const riichi = state.riichi.map((r, s) =>
    s === seat ? { declared: true, isDouble, turnDeclared: state.turn, ippatsuAlive: true } : r
  );
  const riichiSticks = state.riichiSticks + 1;
  const event: GameEvent = {
    t: 'RiichiDeclared',
    seat,
    isDouble,
    scoreAfter: state.scores[seat] - 1000,
    riichiSticks,
  };
  return { riichi, riichiSticks, event };
}

/** [RS-K5] 若有大明杠/加杠遗留的延后翻宝牌，随本次打牌一并追平（"afterDiscard"时机的落点） */
function catchUpKanDora(wall: WallState): { wall: WallState; event: GameEvent | null } {
  if (!hasPendingKanDoraReveal(wall)) return { wall, event: null };
  const nextWall = revealOneKanDora(wall);
  const indicatorIndex = nextWall.doraRevealed - 1 + (nextWall.layout.total - nextWall.layout.deadWallSize);
  const event: GameEvent = {
    t: 'DoraRevealed',
    indicator: nextWall.tiles[indicatorIndex],
    index: nextWall.doraRevealed - 1,
    reason: 'kan',
  };
  return { wall: nextWall, event };
}

/** 打牌前半段记账：立直宣言（若有）+ 追平任何延后的槓宝牌翻开，二者共用同一个事件数组 */
function applyDiscardBookkeeping(
  state: MahjongState,
  seat: Seat,
  action: Extract<Action, { t: 'Discard' }>
): { events: GameEvent[]; riichi: MahjongState['riichi']; riichiSticks: number; wall: WallState } {
  const events: GameEvent[] = [];
  let riichi = state.riichi;
  let riichiSticks = state.riichiSticks;
  if (action.riichi) {
    const r = applyRiichiDeclaration(state, seat);
    riichi = r.riichi;
    riichiSticks = r.riichiSticks;
    events.push(r.event);
  }
  const { wall, event: doraEvent } = catchUpKanDora(state.wall);
  if (doraEvent) events.push(doraEvent);
  return { events, riichi, riichiSticks, wall };
}

function applyDiscard(
  state: MahjongState,
  seat: Seat,
  action: Extract<Action, { t: 'Discard' }>,
  phase: Extract<Phase, { t: 'Act' }>
): { state: MahjongState; events: GameEvent[] } {
  const hand = state.hands[seat].filter((id) => id !== action.tile);
  const nextDiscards = state.discards.map((d, s) =>
    s === seat
      ? [...d, { tile: action.tile, turn: state.turn, calledBy: null, isRiichiTile: action.riichi, tsumogiri: action.tile === phase.drawn }]
      : d
  );

  const { events, riichi: riichiAfterBookkeeping, riichiSticks, wall } = applyDiscardBookkeeping(state, seat, action);
  const riichi = expireOwnIppatsuOnDiscard(riichiAfterBookkeeping, seat, action.riichi);
  const nextHands = state.hands.map((h, s) => (s === seat ? hand : h));
  const nextFuriten = state.furiten.map((f, s) => (s === seat ? refreshFuriten(f, hand, state.melds[seat], nextDiscards[seat]) : f));
  const pending = pendingSeatsExcluding(state, seat);

  events.push({
    t: 'TileDiscarded',
    seat,
    tile: action.tile,
    fromDraw: action.tile === phase.drawn,
    riichiDeclaration: action.riichi,
    discardIndex: nextDiscards[seat].length - 1,
  });

  const next: MahjongState = {
    ...state,
    hands: nextHands,
    discards: nextDiscards,
    wall,
    riichi,
    riichiSticks,
    furiten: nextFuriten,
    phase: { t: 'Respond', discarder: seat, tile: action.tile, pending, declared: [] },
  };

  if (pending.length === 0) {
    // 无人在局可响应（其余全部 finished）——直接推进
    const adv = drawOrExhaust(next, (seat + 1) % seatCountOf(next));
    return { state: adv.state, events: [...events, ...adv.events] };
  }
  return { state: next, events };
}

function applyTsumoAction(state: MahjongState, seat: Seat, phase: Extract<Phase, { t: 'Act' }>): { state: MahjongState; events: GameEvent[] } {
  const check = canDeclareTsumo(state, seat);
  if (!check) throw new Error('illegal Tsumo: not offered by legalActions');
  return finishWin(state, seat, phase.drawn as TileId, true, null, check);
}

function applyAnkanClosed(
  state: MahjongState,
  seat: Seat,
  action: Extract<Action, { t: 'Kan' }>,
  phase: Extract<Phase, { t: 'Act' }>
): { state: MahjongState; events: GameEvent[] } {
  const hand = state.hands[seat];
  const riichiState = state.riichi[seat];
  const legal = riichiState.declared
    ? canAnkanAfterRiichi(hand, state.melds[seat], action.tile, phase.drawn as TileId)
    : canAnkan(hand, action.tile);
  if (!legal) throw new Error('illegal Kan(closed): not offered by legalActions');

  const tiles = hand.filter((id) => typeOf(id) === action.tile);
  const meld = buildAnkanMeld(action.tile, tiles);
  const remainingHand = hand.filter((id) => typeOf(id) !== action.tile);
  const { wall: wallAfterDraw, tile: replacement } = drawReplacement(state.wall);
  const wallAfterDora = revealOneKanDora(wallAfterDraw); // RS-K5：暗杠立即翻开

  let next: MahjongState = breakAllIppatsu({
    ...state,
    // [TASK-001c 修复，DEC-043] 岭上牌同普通摸牌一样立即并入 hands（TD-A13 口径）；振听仍按杠后、补牌前的 13 张等价手牌重算
    hands: state.hands.map((h, s) => (s === seat ? [...remainingHand, replacement] : h)),
    melds: state.melds.map((ms, s) => (s === seat ? [...ms, meld] : ms)),
    wall: wallAfterDora,
    phase: { t: 'Act', seat, drawn: replacement },
  });
  next = { ...next, furiten: next.furiten.map((f, s) => (s === seat ? refreshFuriten(f, remainingHand, next.melds[seat], next.discards[seat]) : f)) };

  const events: GameEvent[] = [
    { t: 'KanDeclared', seat, kind: 'closed', tile: action.tile, kanCount: wallAfterDora.kanCount },
    { t: 'ReplacementDrawn', seat, tile: replacement, wallRemaining: wallAfterDora.liveEnd - wallAfterDora.drawHead + 1 },
    {
      t: 'DoraRevealed',
      indicator: wallAfterDora.tiles[wallAfterDora.layout.total - wallAfterDora.layout.deadWallSize + wallAfterDora.doraRevealed - 1],
      index: wallAfterDora.doraRevealed - 1,
      reason: 'kan',
    },
  ];
  return { state: next, events };
}

function applyKakan(state: MahjongState, seat: Seat, action: Extract<Action, { t: 'Kan' }>): { state: MahjongState; events: GameEvent[] } {
  const pon = findPonForKakan(state.hands[seat], state.melds[seat], action.tile);
  if (!pon) throw new Error('illegal Kan(added): not offered by legalActions');
  const addedTile = state.hands[seat].find((id) => typeOf(id) === action.tile)!;
  const upgraded = upgradeToKakan(pon, addedTile);
  const remainingHand = state.hands[seat].filter((id) => id !== addedTile);

  const next: MahjongState = {
    ...state,
    hands: state.hands.map((h, s) => (s === seat ? remainingHand : h)),
    melds: state.melds.map((ms, s) => (s === seat ? ms.map((m) => (m === pon ? upgraded : m)) : ms)),
    phase: { t: 'Chankan', kanSeat: seat, tile: addedTile, pending: chankanPendingSeats(state, seat), declared: [] },
  };
  const events: GameEvent[] = [{ t: 'KanDeclared', seat, kind: 'added', tile: action.tile, kanCount: state.wall.kanCount + 1 }];
  return { state: next, events };
}

function applyAbortNine(state: MahjongState, seat: Seat): { state: MahjongState; events: GameEvent[] } {
  if (!canDeclareKyuushuKyuuhai(state, seat, state.hands[seat])) {
    throw new Error('illegal AbortNineTerminals: not offered by legalActions');
  }
  return finishAbortiveDraw(state, 'kyuushuKyuuhai', seat);
}

function transitionAct(
  state: MahjongState,
  seat: Seat,
  action: Action,
  phase: Extract<Phase, { t: 'Act' }>
): { state: MahjongState; events: GameEvent[] } {
  if (action.t === 'Discard') return applyDiscard(state, seat, action, phase);
  if (action.t === 'Tsumo') return applyTsumoAction(state, seat, phase);
  if (action.t === 'Kan' && action.kind === 'closed') return applyAnkanClosed(state, seat, action, phase);
  if (action.t === 'Kan' && action.kind === 'added') return applyKakan(state, seat, action);
  if (action.t === 'AbortNineTerminals') return applyAbortNine(state, seat);
  throw new Error(`illegal action ${action.t} in Act phase`);
}

// ── Respond 阶段：提交记账 + 窗口清空后的裁决 ──

/**
 * [RS-R2][INV-B4] Respond 窗口内处理一次 Pass 提交的振听副作用——触发条件是
 * `completesWinningShape`（该弃牌是否完成本家和牌形），**不是** `canDeclareRon`
 * （后者还要求有役且当前未振听，J2/`DEC-048`：无役见逃仍构成同巡振听）。
 * `legalRon` 只用于 `CallPassed` 事件的 `opportunity` 描述字段，不影响振听判定。
 */
function handleResponsePass(
  state: MahjongState,
  seat: Seat,
  action: Action,
  phase: Extract<Phase, { t: 'Respond' }>
): { furiten: FuritenState[]; events: GameEvent[] } {
  if (action.t !== 'Pass') return { furiten: state.furiten, events: [] };
  const legalRon = canDeclareRon(state, seat, phase.tile, false);
  const wouldFuriten = completesWinningShape(state, seat, phase.tile, false);
  const events: GameEvent[] = [];
  let furiten = state.furiten;
  if (wouldFuriten) {
    furiten = state.furiten.map((f, s) => (s === seat ? applyPassOnRon(f, state.riichi[seat].declared) : f));
    events.push({ t: 'FuritenSet', seat, kind: state.riichi[seat].declared ? 'permanent' : 'temporary', cause: 'pass' });
  }
  events.push({ t: 'CallPassed', seat, opportunity: legalRon ? 'ron' : 'pon' });
  return { furiten, events };
}

/** 窗口清空时的荣和裁决：三家和了流局优先于头跳；否则按 RS-M4 头跳选出唯一赢家 + 其余触发振听 */
function resolveRonInWindow(
  next: MahjongState,
  phase: Extract<Phase, { t: 'Respond' }>,
  declared: readonly ActionEnvelope[],
  events: GameEvent[]
): { state: MahjongState; events: GameEvent[] } | null {
  const ronSeats = declared.filter((e) => e.action.t === 'Ron').map((e) => e.seat);
  if (next.config.abortiveDraws.includes('sanchahou') && checkSanchahou(ronSeats)) {
    const fin = finishAbortiveDraw(next, 'sanchahou', null);
    return { state: fin.state, events: [...events, ...fin.events] };
  }
  if (ronSeats.length === 0) return null;

  const { winners, furitenLosers } = resolveMultiRon(ronSeats, phase.discarder, seatCountOf(next));
  let withFuriten = next;
  const furitenEvents: GameEvent[] = [];
  for (const loser of furitenLosers) {
    withFuriten = {
      ...withFuriten,
      furiten: withFuriten.furiten.map((f, s) => (s === loser ? applyPassOnRon(f, withFuriten.riichi[loser].declared) : f)),
    };
    furitenEvents.push({
      t: 'FuritenSet',
      seat: loser,
      kind: withFuriten.riichi[loser].declared ? 'permanent' : 'temporary',
      cause: 'pass',
    });
  }
  const winner = winners[0];
  const check = canDeclareRon(withFuriten, winner, phase.tile, false)!;
  const fin = finishWin(withFuriten, winner, phase.tile, false, phase.discarder, check);
  return { state: fin.state, events: [...events, ...furitenEvents, ...fin.events] };
}

/** [E1] Pon/Chi 胜出：形成副露、被鸣走的牌河记录只置 calledBy（INV-D7）、转入打牌者的 Act，打断一发 */
function applyPonOrChi(
  next: MahjongState,
  phase: Extract<Phase, { t: 'Respond' }>,
  caller: Seat,
  callAction: Extract<Action, { t: 'Pon' | 'Chi' }>,
  events: GameEvent[]
): { state: MahjongState; events: GameEvent[] } {
  const meld: StateMeld = {
    kind: callAction.t === 'Pon' ? 'pon' : 'chi',
    concealed: false,
    tiles: [...callAction.tiles, phase.tile],
    fromSeat: phase.discarder,
    calledTile: phase.tile,
    addedTile: null,
  };
  const nextHand = next.hands[caller].filter((id) => !callAction.tiles.includes(id));
  const nextDiscards = next.discards.map((d, s) =>
    s === phase.discarder ? d.map((disc, i) => (i === d.length - 1 ? { ...disc, calledBy: caller } : disc)) : d
  );
  let called: MahjongState = breakAllIppatsu({
    ...next,
    hands: next.hands.map((h, s) => (s === caller ? nextHand : h)),
    melds: next.melds.map((ms, s) => (s === caller ? [...ms, meld] : ms)),
    discards: nextDiscards,
    phase: { t: 'Act', seat: caller, drawn: null },
  });
  // [J3，DEC-048] 副露方本人此前的同巡振听在此清除——碰/吃是"鸣牌"，EMA2016 §3.4.5 "draws or claims a tile"。
  called = {
    ...called,
    furiten: called.furiten.map((f, s) => (s === caller ? refreshFuriten(clearSameGoAround(f), nextHand, called.melds[caller], called.discards[caller]) : f)),
  };
  const meldEvent: GameEvent = {
    t: 'MeldCalled',
    seat: caller,
    kind: callAction.t === 'Pon' ? 'pon' : 'chi',
    tiles: meld.tiles,
    from: phase.discarder,
    calledTile: phase.tile,
    meldIndex: called.melds[caller].length - 1,
  };
  return { state: called, events: [...events, meldEvent] };
}

/** [E1] 大明杠胜出：形成副露 + 立即岭上摸牌（新宝牌延后到该家打牌时追平，RS-K5 afterDiscard） */
function applyDaiminkan(
  next: MahjongState,
  phase: Extract<Phase, { t: 'Respond' }>,
  caller: Seat,
  callAction: Extract<Action, { t: 'Kan' }>,
  events: GameEvent[]
): { state: MahjongState; events: GameEvent[] } {
  const ownTiles = next.hands[caller].filter((id) => typeOf(id) === callAction.tile);
  const meld = buildDaiminkanMeld(callAction.tile, ownTiles, phase.tile, phase.discarder);
  const remainingHand = next.hands[caller].filter((id) => typeOf(id) !== callAction.tile);
  const nextDiscards = next.discards.map((d, s) =>
    s === phase.discarder ? d.map((disc, i) => (i === d.length - 1 ? { ...disc, calledBy: caller } : disc)) : d
  );
  const { wall: wallAfterDraw, tile: replacement } = drawReplacement(next.wall);
  let called: MahjongState = breakAllIppatsu({
    ...next,
    hands: next.hands.map((h, s) => (s === caller ? [...remainingHand, replacement] : h)), // [DEC-043] 岭上牌并入 hands
    melds: next.melds.map((ms, s) => (s === caller ? [...ms, meld] : ms)),
    discards: nextDiscards,
    wall: wallAfterDraw, // 大明杠新槓宝牌 afterDiscard 延后翻开（RS-K5），此处只推进 kanCount/liveEnd
    phase: { t: 'Act', seat: caller, drawn: replacement },
  });
  // [J3，DEC-048] 副露方本人此前的同巡振听在此清除——大明杠是"鸣牌"（claims a tile）。
  called = {
    ...called,
    furiten: called.furiten.map((f, s) => (s === caller ? refreshFuriten(clearSameGoAround(f), remainingHand, called.melds[caller], called.discards[caller]) : f)),
  };
  const kanEvent: GameEvent = { t: 'KanDeclared', seat: caller, kind: 'open', tile: callAction.tile, kanCount: wallAfterDraw.kanCount };
  const drawEvent: GameEvent = { t: 'ReplacementDrawn', seat: caller, tile: replacement, wallRemaining: wallAfterDraw.liveEnd - wallAfterDraw.drawHead + 1 };
  return { state: called, events: [...events, kanEvent, drawEvent] };
}

function applyWinningCall(
  next: MahjongState,
  phase: Extract<Phase, { t: 'Respond' }>,
  best: ActionEnvelope,
  events: GameEvent[]
): { state: MahjongState; events: GameEvent[] } {
  if (best.action.t === 'Pon' || best.action.t === 'Chi') return applyPonOrChi(next, phase, best.seat, best.action, events);
  if (best.action.t === 'Kan') return applyDaiminkan(next, phase, best.seat, best.action, events);
  throw new Error('unreachable: resolveResponsePriority returned a non-call action');
}

function resolveResponseWindow(
  next: MahjongState,
  phase: Extract<Phase, { t: 'Respond' }>,
  declared: readonly ActionEnvelope[],
  events: GameEvent[]
): { state: MahjongState; events: GameEvent[] } {
  const ronResult = resolveRonInWindow(next, phase, declared, events);
  if (ronResult) return ronResult;

  const best = resolveResponsePriority(declared, phase.discarder, seatCountOf(next));
  if (!best) {
    const adv = drawOrExhaust(next, (phase.discarder + 1) % seatCountOf(next));
    return { state: adv.state, events: [...events, ...adv.events] };
  }
  return applyWinningCall(next, phase, best, events);
}

function transitionRespond(
  state: MahjongState,
  seat: Seat,
  action: Action,
  phase: Extract<Phase, { t: 'Respond' }>
): { state: MahjongState; events: GameEvent[] } {
  const { furiten, events } = handleResponsePass(state, seat, action, phase);
  const declared = [...phase.declared, { seat, action }];
  const pending = phase.pending.filter((s) => s !== seat);
  const next: MahjongState = { ...state, furiten, phase: { ...phase, pending, declared } };

  if (pending.length > 0) return { state: next, events };
  return resolveResponseWindow(next, phase, declared, events);
}

// ── Chankan 阶段 ──
//
// [TASK-005，TD-A24，`DEC-051` 授权] `Phase.Chankan` 现与 `Respond`/`Collect` 同一惯用形状
// （`declared: ActionEnvelope[]`）——响应按到达顺序记账，`pending` 未清空前不裁决；清空后按
// RS-M4 头跳（逆时针距 `kanSeat` 最近者胜）从全部 `Ron` 声明里选出唯一胜出者，与
// `resolveRonInWindow` 对 `discarder` 的处理完全同构，只是参照座位换成 `kanSeat`。

/** [TD-A24 子问题②][INV-D4] 抢杠荣和成立：被抢的加杠视为从未完成，把 `kanSeat` 那个 kan
 *  副露还原为碰（RS-K2 #4）——终局状态不得出现"被抢却仍显示已成立"的杠。那张被抢的牌不能
 *  凭空从状态里消失（守恒律），须退回 `kanSeat` 的暗手，与"被 Ron 的舍牌仍留在牌河
 *  （`discards[discarder]`，`calledBy===null`）"是同一守恒原则的镜像——该牌只是"本可成为"
 *  杠的一部分，被抢意味着这个"本可"从未发生。 */
function finishChankanRon(
  state: MahjongState,
  winner: Seat,
  phase: Extract<Phase, { t: 'Chankan' }>,
  check: WinCheck
): { state: MahjongState; events: GameEvent[] } {
  const revertedMelds = state.melds.map((ms, s) =>
    s === phase.kanSeat ? ms.map((m) => (m.kind === 'kan' && m.addedTile === phase.tile ? downgradeKakan(m) : m)) : ms
  );
  const revertedHands = state.hands.map((h, s) => (s === phase.kanSeat ? [...h, phase.tile] : h));
  return finishWin({ ...state, melds: revertedMelds, hands: revertedHands }, winner, phase.tile, false, phase.kanSeat, check);
}

/** [RS-M4] `pending` 已清空的抢杠窗口裁决：有 Ron 声明则头跳选出胜出者（其余 Ron 按放弃处理，
 *  `INV-B4` 写振听）；无人抢杠则加杠成立，转 `finalizeKakan`。 */
function resolveChankanWindow(
  next: MahjongState,
  phase: Extract<Phase, { t: 'Chankan' }>,
  declared: readonly ActionEnvelope[],
  events: GameEvent[]
): { state: MahjongState; events: GameEvent[] } {
  const ronSeats = declared.filter((e) => e.action.t === 'Ron').map((e) => e.seat);
  // [TD-A28] 与 `resolveRonInWindow` 同构：3 家以上同时抢同一加杠，三家和了流局优先于头跳（RS-D2）。
  if (next.config.abortiveDraws.includes('sanchahou') && checkSanchahou(ronSeats)) {
    const fin = finishAbortiveDraw(next, 'sanchahou', null);
    return { state: fin.state, events: [...events, ...fin.events] };
  }
  if (ronSeats.length === 0) return finalizeKakan(next, phase, events);

  const { winners, furitenLosers } = resolveMultiRon(ronSeats, phase.kanSeat, seatCountOf(next));
  let withFuriten = next;
  const furitenEvents: GameEvent[] = [];
  for (const loser of furitenLosers) {
    withFuriten = {
      ...withFuriten,
      furiten: withFuriten.furiten.map((f, s) => (s === loser ? applyPassOnRon(f, withFuriten.riichi[loser].declared) : f)),
    };
    furitenEvents.push({
      t: 'FuritenSet',
      seat: loser,
      kind: withFuriten.riichi[loser].declared ? 'permanent' : 'temporary',
      cause: 'pass',
    });
  }
  const winner = winners[0];
  const check = canDeclareRon(withFuriten, winner, phase.tile, true)!;
  const fin = finishChankanRon(withFuriten, winner, phase, check);
  return { state: fin.state, events: [...events, ...furitenEvents, ...fin.events] };
}

/** 全员 Pass 后，加杠成立：完成岭上摸牌 + 延后的槓宝牌翻开记账，转入杠家的 Act */
function finalizeKakan(
  next: MahjongState,
  phase: Extract<Phase, { t: 'Chankan' }>,
  events: GameEvent[]
): { state: MahjongState; events: GameEvent[] } {
  const { wall: wallAfterDraw, tile: replacement } = drawReplacement(next.wall);
  // [TD-A22 修复] 加杠成立（无人抢杠）与暗杠/大明杠/碰/吃一样，都要打断全桌一发——
  // 此前只有本函数遗漏了这一调用。
  const finalState: MahjongState = breakAllIppatsu({
    ...next,
    hands: next.hands.map((h, s) => (s === phase.kanSeat ? [...h, replacement] : h)), // [DEC-043] 岭上牌并入 hands
    wall: wallAfterDraw,
    phase: { t: 'Act', seat: phase.kanSeat, drawn: replacement },
  });
  const meld = finalState.melds[phase.kanSeat][finalState.melds[phase.kanSeat].length - 1];
  const meldEvent: GameEvent = {
    t: 'MeldCalled',
    seat: phase.kanSeat,
    kind: 'kanAdded',
    tiles: meld.tiles,
    from: meld.fromSeat,
    calledTile: meld.calledTile,
    meldIndex: finalState.melds[phase.kanSeat].length - 1,
  };
  const drawEvent: GameEvent = {
    t: 'ReplacementDrawn',
    seat: phase.kanSeat,
    tile: replacement,
    wallRemaining: wallAfterDraw.liveEnd - wallAfterDraw.drawHead + 1,
  };
  return { state: finalState, events: [...events, meldEvent, drawEvent] };
}

function transitionChankan(
  state: MahjongState,
  seat: Seat,
  action: Action,
  phase: Extract<Phase, { t: 'Chankan' }>
): { state: MahjongState; events: GameEvent[] } {
  if (action.t === 'Ron' && !canDeclareRon(state, seat, phase.tile, true)) {
    throw new Error('illegal Ron(chankan): not offered by legalActions');
  }

  const events: GameEvent[] = [];
  let furiten = state.furiten;
  if (action.t === 'Pass') {
    const wouldFuriten = completesWinningShape(state, seat, phase.tile, true); // [J2，DEC-048] 有役与否不影响振听判定
    if (wouldFuriten) {
      furiten = state.furiten.map((f, s) => (s === seat ? applyPassOnRon(f, state.riichi[seat].declared) : f));
      events.push({ t: 'FuritenSet', seat, kind: state.riichi[seat].declared ? 'permanent' : 'temporary', cause: 'pass' });
    }
    events.push({ t: 'CallPassed', seat, opportunity: 'kan' });
  }

  const declared = [...phase.declared, { seat, action }];
  const pending = phase.pending.filter((s) => s !== seat);
  const next: MahjongState = { ...state, furiten, phase: { ...phase, pending, declared } };
  if (pending.length > 0) return { state: next, events };
  return resolveChankanWindow(next, phase, declared, events);
}

// ── 顶层分派 ──

export function transition(
  state: MahjongState,
  envelope: ActionEnvelope
): { state: MahjongState; events: GameEvent[] } {
  const { seat, action } = envelope;
  const phase = state.phase;

  if (phase.t === 'Act' && phase.seat === seat) return transitionAct(state, seat, action, phase);
  if (phase.t === 'Respond' && phase.pending.includes(seat)) return transitionRespond(state, seat, action, phase);
  if (phase.t === 'Chankan' && phase.pending.includes(seat)) return transitionChankan(state, seat, action, phase);

  throw new Error(`illegal envelope: seat ${seat} action ${action.t} in phase ${phase.t}`);
}

// ─────────────────────────────────────────────────────────────────────────
// M4　π : S × Seat → V —— TASK-010 真实实现（DATA_MODEL DM-6.1，view.ts 头部已核实的
// PublicRiichiState/PublicPhase 裁剪依据）。对全体座位一致的字段直抄；ownHand/ownMelds/
// ownFuriten 三个字段取 hands/melds/furiten[seat]——观察者=所有者由 `seat` 参数本身体现，
// 不需要额外调用 canSeeTile（该原语服务于 ProjectEvent，见下方）。
// ─────────────────────────────────────────────────────────────────────────

export function project(state: MahjongState, seat: Seat): MahjongPlayerView {
  const layout = state.wall.layout;
  const doraIndicators = state.wall.tiles.slice(doraStart(layout), doraStart(layout) + state.wall.doraRevealed);
  return {
    seat,
    ownHand: state.hands[seat],
    ownMelds: state.melds[seat],
    melds: state.melds,
    discards: state.discards,
    doraIndicators: [...doraIndicators],
    wallRemaining: wallRemaining(state.wall),
    scores: state.scores,
    seatWinds: seatWindsFor(state.dealer, state.scores.length),
    roundWind: state.roundWind,
    turn: state.turn,
    honba: state.honba,
    riichiSticks: state.riichiSticks,
    riichi: state.riichi.map((r): PublicRiichiState => ({
      declared: r.declared,
      isDouble: r.isDouble,
      turnDeclared: r.turnDeclared,
      ippatsuAlive: r.ippatsuAlive,
    })),
    finished: state.finished,
    ownFuriten: state.furiten[seat],
    phase: toPublicPhase(state.phase),
    // TASK-055 §1.3：立直无花牌（每座位空数组，座位数取 scores.length，INV-D1）、庄家即本局庄家、无规则集私有投影
    flowers: state.scores.map((): TileType[] => []),
    dealer: state.dealer,
    ext: undefined,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// ProjectEvent : GameEvent × (Seat | 'spectator') → GameEvent | null —— TASK-010 真实实现；
// TASK-057（DEC-209 ▢-7）：与规则无关、与港式逐行相同，函数体与 toPublicPhase 一并下沉
// families/mahjong/projection.ts，此处同名再导出，调用点不改。
// ─────────────────────────────────────────────────────────────────────────

export { projectEvent } from '../../families/mahjong/projection.js';

// ─────────────────────────────────────────────────────────────────────────
// M5　ρ : S → R —— TASK-003 真实实现：Round 已经在 transition() 里把终局结果写进
// Phase.Ended.result（避免在两处各写一遍 F1-F8 的整套计算），本函数是纯提取。
// ─────────────────────────────────────────────────────────────────────────

export function settle(state: MahjongState): GameResult {
  if (state.phase.t !== 'Ended') {
    throw new Error('settle() called before round reached Phase.Ended');
  }
  return state.phase.result;
}

// ─────────────────────────────────────────────────────────────────────────
// M6　σ 类型 —— TASK-055 F3：定义迁到 families/mahjong/ruleModule.ts（与规则无关），此处同名再导出，旧 import 不改
// ─────────────────────────────────────────────────────────────────────────

export type { Selector } from '../../families/mahjong/ruleModule.js';

// ─────────────────────────────────────────────────────────────────────────
// M7　D / Y 签名核对 —— 本次未改动
// ─────────────────────────────────────────────────────────────────────────

export const D: (counts: TileCounts, melds: Meld[], winTile: TileType) => Decomposition[] = decompose;
export const Y: (d: Decomposition, ctx: WinContext) => YakuResult[] = evaluateYaku;
