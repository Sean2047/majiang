// src/ai/fold.ts —— D 层：押し引き，弃攻判定（TASK-028b §1.5；AI_DESIGN AI-2.4 的 v0 简化）
//
// TASK-028d 重设计（§1.2/§1.3）：威胁门控 threatOf + 逐候选 attackOf/riskOf/kOf（decide.foldCheck 取 argmax(attack − k·risk)）；
// 下方 evPush/shouldFold/lossOf 为 028b 旧口径，保留作对照与回归，不再被 decide 调用。
//
// 纯函数，只读 MahjongPlayerView（INV-A2）。（旧口径）对 AI 本来要打的牌 t* 估 EV_push（单位：点），
// EV_push ≤ FOLD_SCALE × foldThreshold ⇒ 弃攻（改打最安全的牌，由 decide 选）。
// v0 简化（AI_DESIGN v0.1k 勘误）：①他家和牌项在 EV_push/EV_fold 中相互抵消不计；②不听罚符省略（EV_fold ≡ 0）；
// ③max_t 简化为 AI 自己的最优牌 t*。★ 全部常量手工初值，未经自举（TD 见 ProjectStatus）。

import { TileId, TileType, typeOf } from '../families/mahjong/types.js';
import type { MahjongPlayerView } from '../families/mahjong/view.js';
import { agariProb } from './agariTable.js';
import { dangerAgainst, dealInProbability, opponentSeats, oppStateOf } from './danger.js';
import { DANGER_MODEL_V0, type DangerModel } from './dangerTable.v1.js';
import { OppState } from './dangerTable.js';
import { VALUE_NORM, isDealerSeat, valueOfDiscard } from './value.js';

/** 阈值 → 点数的换算系数：弃攻 ⟺ EV_push ≤ FOLD_SCALE × foldThreshold（阈值区间 [0.20, 0.80] ⇒ [200, 800] 点） */
export const FOLD_SCALE = 1000;
/** 荣和打点 ≈ 基本点 × 倍率：庄 6 / 闲 4 */
export const RON_MULT_DEALER = 6;
export const RON_MULT_NON_DEALER = 4;
/** 未听牌时 B 层只有确定量、系统性偏低；下限避免"一有威胁就弃" */
export const G_FLOOR = 2000;
/** 被荣和损失 L，按最危险对手的状态：立直 · 副露≥2 · 副露1 · 门清无动作 */
export const LOSS_BY_OPP: Readonly<Record<OppState, number>> = {
  [OppState.Riichi]: 5200,
  [OppState.Melds2]: 4000,
  [OppState.Melds1]: 3000,
  [OppState.Closed]: 4000,
};

/** 剩余巡数 ≈ 牌山余量 / 座位数（座位数取自 view，INV-D1） */
export function turnsLeftOf(view: MahjongPlayerView<unknown>): number {
  return Math.floor(view.wallRemaining / view.seatWinds.length);
}

/** 和了时的期望收益 G（点）：max(G_FLOOR, 倍率 × E[base])，E[base] 为 B 层反归一化（随 value 夹取，≤ VALUE_NORM）。tsumo：听牌按自摸口径求 E[base]（TASK-037 ev 振听候选；缺省 false ＝ 现行） */
export function gainOf(view: MahjongPlayerView<unknown>, tile: TileId, shantenAfter: number, tsumo = false): number {
  const base = valueOfDiscard(view, tile, false, shantenAfter, tsumo) * VALUE_NORM;
  return Math.max(G_FLOOR, (isDealerSeat(view) ? RON_MULT_DEALER : RON_MULT_NON_DEALER) * base);
}

/** 打出 type 被荣和时的损失 L：取对 type 危险度最高的对手（同分取座位小者）的状态查表；无对手 → 0 */
export function lossOf(view: MahjongPlayerView<unknown>, type: TileType, readDepth: number, remaining: Int8Array | undefined, model: DangerModel = DANGER_MODEL_V0): number {
  const rem = readDepth >= 2 ? (remaining ?? null) : null;
  let worst = -1;
  let loss = 0;
  for (const opp of opponentSeats(view)) {
    const d = dangerAgainst(view, opp, type, readDepth, rem, model);
    if (d > worst) {
      worst = d;
      loss = LOSS_BY_OPP[oppStateOf(view, opp)];
    }
  }
  return loss;
}

/** EV_push(t) = P_agari·G − P_dealIn·L（点） */
export function evPush(
  view: MahjongPlayerView<unknown>,
  tile: TileId,
  eff: { readonly shantenAfter: number; readonly ukeire: number },
  readDepth: number,
  remaining: Int8Array | undefined,
  model: DangerModel = DANGER_MODEL_V0,
): number {
  const type = typeOf(tile);
  const pAgari = agariProb(eff.shantenAfter, eff.ukeire, turnsLeftOf(view));
  const pDealIn = dealInProbability(view, type, readDepth, remaining, model);
  return pAgari * gainOf(view, tile, eff.shantenAfter) - pDealIn * lossOf(view, type, readDepth, remaining, model);
}

/** 弃攻判定：EV_push ≤ FOLD_SCALE × foldThreshold */
export function shouldFold(ev: number, foldThreshold: number): boolean {
  return ev <= FOLD_SCALE * foldThreshold;
}

// ── TASK-028d：威胁门控 + 逐候选押し引き（手工 v0 常量，TD-A49） ──

/** 押し引き权重 k 的区间：foldThreshold 0.20 ↦ K_MIN（偏押）、0.80 ↦ K_MAX（偏引）；线性插值 */
export const K_MIN = 0.5;
export const K_MAX = 2;
const FOLD_THRESHOLD_LO = 0.2;
const FOLD_THRESHOLD_HI = 0.8;

/** 构成威胁的对手状态：立直 ∨ 副露≥2（门控与 risk 求和同一口径） */
function isThreatState(s: OppState): boolean {
  return s === OppState.Riichi || s === OppState.Melds2;
}

/** 威胁对手：oppStateOf ∈ {Riichi, Melds2}（座位升序） */
export function threatOpponents(view: MahjongPlayerView<unknown>): number[] {
  return opponentSeats(view).filter((opp) => isThreatState(oppStateOf(view, opp)));
}

/** 威胁门控：有他家立直 ∨ 有他家副露 ≥ 2；不通过 ⇒ D 层不介入 */
export function threatOf(view: MahjongPlayerView<unknown>): boolean {
  return opponentSeats(view).some((opp) => isThreatState(oppStateOf(view, opp)));
}

/** foldThreshold → 押し引き权重 k（线性，不夹取） */
export function kOf(foldThreshold: number): number {
  return K_MIN + ((K_MAX - K_MIN) * (foldThreshold - FOLD_THRESHOLD_LO)) / (FOLD_THRESHOLD_HI - FOLD_THRESHOLD_LO);
}

/** attack_j = P_agari(j)·G(j)（点） */
export function attackOf(view: MahjongPlayerView<unknown>, tile: TileId, eff: { readonly shantenAfter: number; readonly ukeire: number }): number {
  return agariProb(eff.shantenAfter, eff.ukeire, turnsLeftOf(view)) * gainOf(view, tile, eff.shantenAfter);
}

/** risk_j = Σ_{威胁对手} danger_opp(type)·LOSS_BY_OPP[oppState]（点） */
export function riskOf(view: MahjongPlayerView<unknown>, type: TileType, readDepth: number, remaining: Int8Array | undefined, model: DangerModel = DANGER_MODEL_V0): number {
  const rem = readDepth >= 2 ? (remaining ?? null) : null;
  let risk = 0;
  for (const opp of threatOpponents(view)) risk += dangerAgainst(view, opp, type, readDepth, rem, model) * LOSS_BY_OPP[oppStateOf(view, opp)];
  return risk;
}
