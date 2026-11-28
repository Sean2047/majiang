// src/ai/call.ts —— 鸣牌决策（TASK-028b §1.6；AI_DESIGN AI-4.3 v0）
//
// 纯函数，只读 MahjongPlayerView（INV-A2）。只做响应窗口里的 Pon/Chi（不含任何杠，DEC-091 ①）：
// 以"鸣后进步量"过门槛，且须保守地满足"有役的可能性"。假想视图是局部拷贝，不写回入参。
// ★ 手工 v0：不含防守感知、副露后打点、混一色/三色等副露役（TD 见 ProjectStatus）。
// TASK-058 §1.2：分解口径、B 层 value、鸣牌可否、鸣后禁打改由规则工具包（ruleKit.ts）给出；kit 缺省 ＝ RIICHI_KIT（现行函数本身，逐位不变）。
// TASK-066 §1.4：progressOf 的夹取上限取 kit.shantenCap（缺省 undefined ＝ 现行 6）。
// TASK-073 §1.3：kit.voidCorrection 给出时（川式），不鸣时口径、鸣后候选与进张分母走定缺修正（候选只含合法打法）；缺省路径不变。

import { Action } from '../families/mahjong/actions.js';
import { shanten } from '../families/mahjong/hand.js';
import { TILE_KIND_COUNT, TileId, isRedTileId, typeOf } from '../families/mahjong/types.js';
import type { DecomposeOptions } from '../families/mahjong/decompose.js';
import type { Meld } from '../families/mahjong/state.js';
import { MahjongPlayerView, remainingCounts } from '../families/mahjong/view.js';
import { handCounts, toTypeMelds } from '../ruleset/riichi/winLegality.js';
import type { Candidate } from './decision.js';
import { agariProb } from './agariTable.js';
import { evaluateEfficiency, progressOf, remainingTotal, type DiscardEfficiency } from './efficiency.js';
import { turnsLeftOf } from './fold.js';
import { handAfterDiscard } from './value.js';
import { RIICHI_KIT, type CallAction, type RuleKit } from './ruleKit.js';

/** 门槛换算：callGain ≥ CALL_SCALE × callThreshold（阈值区间 [0.20, 0.80] ⇒ [0.05, 0.20]；一档向听 ≈ 1/7） */
export const CALL_SCALE = 0.2;
/** 增益里 Δvalue（B 层，归一化）与 ΔP_agari（T1）的系数：pilot 上令三个分量标准差相当（规格 §7.5，手工 v0，TD-A49） */
export const CALL_LAMBDA_VALUE = 0.5;
export const CALL_LAMBDA_AGARI = 0.5;
export function isCallAction(a: Action): a is CallAction {
  return a.t === 'Pon' || a.t === 'Chi';
}

/** 响应窗口里被鸣的牌与打牌者；非 Respond 相位返回 null */
function respondOf(view: MahjongPlayerView<unknown>): { tile: TileId; discarder: number } | null {
  return view.phase.t === 'Respond' ? { tile: view.phase.tile, discarder: view.phase.discarder } : null;
}

/** 鸣牌形成的新副露（TileId 实例 + 来源，与引擎同形） */
export function meldOfCall(view: MahjongPlayerView<unknown>, action: CallAction): Meld | null {
  const r = respondOf(view);
  if (!r) return null;
  return {
    kind: action.t === 'Pon' ? 'pon' : 'chi',
    concealed: false,
    tiles: [...action.tiles, r.tile],
    fromSeat: r.discarder,
    calledTile: r.tile,
    addedTile: null,
  };
}

/**
 * 假想视图：ownHand 去掉用掉的两张、副露追加、被鸣的牌在打牌者牌河的记录标 calledBy = 自己（配合 remainingCounts 不重复计数）。
 * 不修改入参；非 Respond 相位返回 null。
 */
export function hypotheticalViewAfter<VX>(view: MahjongPlayerView<VX>, action: CallAction): MahjongPlayerView<VX> | null {
  const r = respondOf(view);
  const meld = meldOfCall(view, action);
  if (!r || !meld) return null;
  const river = view.discards[r.discarder];
  let at = -1;
  for (let i = river.length - 1; i >= 0 && at < 0; i--) if (river[i].tile === r.tile && river[i].calledBy === null) at = i;
  const discards = view.discards.map((ds, s) =>
    s === r.discarder && at >= 0 ? ds.map((d, i) => (i === at ? { ...d, calledBy: view.seat } : d)) : ds,
  );
  return {
    ...view,
    ownHand: view.ownHand.filter((id) => !action.tiles.includes(id)),
    ownMelds: [...view.ownMelds, meld],
    melds: view.melds.map((ms, s) => (s === view.seat ? [...ms, meld] : ms)),
    discards,
    phase: { t: 'Act', seat: view.seat },
  };
}

/** progress 的进张归一化分母基数（川式定缺修正只计数牌，TASK-073 §1.3） */
function totalOf(view: MahjongPlayerView<unknown>, kit: RuleKit): number {
  return kit.voidCorrection ? kit.voidCorrection.remainingTotal(view) : remainingTotal(view);
}

/** 不鸣时的 13 张等价手牌：向听 + 令向听下降的牌种的剩余枚数和 */
function efficiencyNow(view: MahjongPlayerView<unknown>, kit: RuleKit): { shanten: number; ukeire: number } {
  if (kit.voidCorrection) return kit.voidCorrection.now(view); // TASK-073 §1.3：川式定缺修正
  const opts: DecomposeOptions | undefined = kit.handOptions;
  const counts = handCounts(view.ownHand);
  const melds = toTypeMelds(view.ownMelds);
  const current = shanten(counts, melds, opts);
  const remaining = remainingCounts(view);
  let ukeire = 0;
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (remaining[t] <= 0) continue;
    counts[t]++;
    if (shanten(counts, melds, opts) < current) ukeire += remaining[t];
    counts[t]--;
  }
  return { shanten: current, ukeire };
}

/** 不鸣时的 progress：与鸣后"打出一张之后"口径一致 */
export function progressNow(view: MahjongPlayerView<unknown>, kit: RuleKit = RIICHI_KIT): number {
  const e = efficiencyNow(view, kit);
  return progressOf({ tile: 0, shantenAfter: e.shanten, ukeire: e.ukeire }, totalOf(view, kit), kit.shantenCap);
}

/** 鸣后假想视图上，在食い替え允许的弃牌里 progress 最大者（同分取先出现者）；无候选 → null */
function bestDiscardAfterCall(hyp: MahjongPlayerView<unknown>, meld: Meld, kit: RuleKit): { eff: DiscardEfficiency; progress: number } | null {
  const forbidden = new Set(kit.forbiddenAfterCall(meld));
  const sum = totalOf(hyp, kit);
  let best: { eff: DiscardEfficiency; progress: number } | null = null;
  for (const e of kit.voidCorrection ? kit.voidCorrection.discards(hyp) : evaluateEfficiency(hyp, kit.handOptions)) {
    if (forbidden.has(e.tile)) continue;
    const progress = progressOf(e, sum, kit.shantenCap);
    if (best === null || progress > best.progress) best = { eff: e, progress };
  }
  return best;
}

/** 鸣后的 progress：假想视图上，在食い替え允许的弃牌里取 progress 最大者 */
export function progressAfterCall(view: MahjongPlayerView<unknown>, action: CallAction, kit: RuleKit = RIICHI_KIT): number {
  const hyp = hypotheticalViewAfter(view, action);
  const meld = meldOfCall(view, action);
  if (!hyp || !meld) return 0;
  return bestDiscardAfterCall(hyp, meld, kit)?.progress ?? 0;
}

/** 鸣牌增益的三个分量（TASK-028c §1.3）：progress、B 层 value、T1 和了率 */
export interface CallStats {
  readonly progress: number;
  readonly value: number;
  readonly pAgari: number;
}

export function statsNow(view: MahjongPlayerView<unknown>, kit: RuleKit = RIICHI_KIT): CallStats {
  const e = efficiencyNow(view, kit);
  const progress = progressOf({ tile: 0, shantenAfter: e.shanten, ukeire: e.ukeire }, totalOf(view, kit), kit.shantenCap);
  return { progress, value: kit.valueOfHand(view, view.ownHand, false, e.shanten), pAgari: agariProb(e.shanten, e.ukeire, turnsLeftOf(view)) };
}

export function statsAfterCall(view: MahjongPlayerView<unknown>, action: CallAction, kit: RuleKit = RIICHI_KIT): CallStats {
  const hyp = hypotheticalViewAfter(view, action);
  const meld = meldOfCall(view, action);
  const best = hyp && meld ? bestDiscardAfterCall(hyp, meld, kit) : null;
  if (!hyp || !best) return { progress: 0, value: 0, pAgari: 0 };
  const tile = hyp.ownHand.find((id) => typeOf(id) === best.eff.tile);
  const value = tile === undefined ? 0 : kit.valueOfHand(hyp, handAfterDiscard(hyp, tile), false, best.eff.shantenAfter);
  return { progress: best.progress, value, pAgari: agariProb(best.eff.shantenAfter, best.eff.ukeire, turnsLeftOf(hyp)) };
}

/** callGain = Δprogress + λ_v·Δvalue + λ_a·ΔP_agari（§1.3） */
export function callGainOf(now: CallStats, after: CallStats): number {
  return after.progress - now.progress + CALL_LAMBDA_VALUE * (after.value - now.value) + CALL_LAMBDA_AGARI * (after.pAgari - now.pAgari);
}

/** 鸣牌可否（规则工具包；立直 ＝ 有役的保守可能性：役牌刻子 ∨ 断幺可行，判断体在 ruleKit.ts）；非 Respond 相位 false */
export function callAllowed(view: MahjongPlayerView<unknown>, action: CallAction, kit: RuleKit = RIICHI_KIT): boolean {
  const meld = meldOfCall(view, action);
  return meld !== null && kit.callAllowed(view, action, meld);
}

/** 立直的有役保守可能性（TASK-028b；TASK-058 起 ＝ callAllowed 的立直工具包） */
export function yakuPossible(view: MahjongPlayerView<unknown>, action: CallAction): boolean {
  return callAllowed(view, action, RIICHI_KIT);
}

function redCount(action: CallAction): number {
  return action.tiles.filter(isRedTileId).length;
}

/**
 * 在 cands 里选鸣牌：Pass 候选的 axes.progress ＝ progressNow，Pon/Chi 候选的 axes.progress ＝ progressAfter（可解释性）。
 * 通过门槛（callGain ≥ CALL_SCALE×threshold ∧ callGain > 0 ∧ 有役）者里选 callGain 最大，同分取 progressAfter 大、用赤牌少、L 序靠前；无则 -1。
 */
export function pickCall(view: MahjongPlayerView<unknown>, cands: readonly Candidate[], callThreshold: number, kit: RuleKit = RIICHI_KIT): number {
  if (!cands.some((c) => c.action.t === 'Pass')) return -1;
  const need = CALL_SCALE * callThreshold;
  const now = statsNow(view, kit);
  let best = -1;
  let bestGain = 0;
  let bestProgress = 0;
  cands.forEach((c, i) => {
    if (!isCallAction(c.action) || !callAllowed(view, c.action, kit)) return;
    const after = statsAfterCall(view, c.action, kit);
    const gain = callGainOf(now, after);
    if (!(gain >= need && gain > 0)) return;
    const better =
      best < 0 ||
      (gain !== bestGain ? gain > bestGain : after.progress !== bestProgress ? after.progress > bestProgress : redCount(c.action) < redCount(cands[best].action as CallAction));
    if (better) {
      best = i;
      bestGain = gain;
      bestProgress = after.progress;
    }
  });
  return best;
}
