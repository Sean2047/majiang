// src/ruleset/macau/score.ts —— 港式番种组合、多分解取最高、起糊与番 → 分（TASK-056 §1.2 / §1.3）
//
// 依据：RULESET_hk_v0.1.md RH-Y 计分结构 · RH-W1–W4 · RH-B4 · RH-S1/S2 · DEC-185 ① · DEC-204 ▢-7

import { TileCounts, FLOWER_KIND_COUNT } from '../../families/mahjong/types.js';
import { decompose } from '../../families/mahjong/decompose.js';
import { MACAU_YAKU_META, MacauYaku, yakuMacau } from './yaku.js';
import type { MacauWinContext } from './winContext.js';

/**
 * [RH-S1 家规 H-02] 半辣上：番 → 分（出铳额 P）。0–10 番逐字转写 yaku_macau_v0.1.json `pointsByHan`（metadata.test.ts 对账）；
 * 11–13 番按 RH-S1 的规律延展（每两番翻倍、奇数番为前一偶数番的 1.5 倍），供 hanCap > 10 的配置；超出抛错。
 */
export const MACAU_POINTS_BY_HAN: readonly number[] = [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384];

/**
 * [RH-S1][DEC-222] 计分单位【固定】：出铳额 P ＝ 表值 × MACAU_POINT_UNIT（3 番 800、8 番 6400、10 番 12800）。
 * 表值（macauPoints / MacauEvaluation.points）保持 RH-S1 原数——黄金数据与港式 AI 值层按表值；只在 finish.ts 写入 HandWinner 与支付时乘（TASK-059b §1.1）。
 */
export const MACAU_POINT_UNIT = 100;

export function macauPoints(han: number): number {
  const p = MACAU_POINTS_BY_HAN[han];
  if (!Number.isInteger(han) || p === undefined) throw new Error(`macau: 番数 ${han} 超出换算表（0–${MACAU_POINTS_BY_HAN.length - 1}，RH-S1）`);
  return p;
}

/** 一手的计分结果（番种明细、计分番、能否和、出铳额） */
export interface MacauEvaluation {
  /** 是否成和牌形（花糊恒 true：不需要和牌形，RH-W1） */
  readonly winningShape: boolean;
  /** 计分的番种明细：例牌只列例牌（各记 hanCap）；固定番只列固定番；否则为全部成立的番种 */
  readonly yaku: readonly MacauYaku[];
  /** 计分番：已封顶；例牌为 hanCap */
  readonly han: number;
  readonly limit: boolean;
  /** han ≥ minHan（花番计入，RH-W4）；不能和时仍给出番种明细 */
  readonly canWin: boolean;
  /** 表值（RH-S1 原数；出铳额 ＝ 表值 × MACAU_POINT_UNIT，DEC-222）；不能和为 null */
  readonly points: number | null;
}

interface Combined {
  readonly yaku: readonly MacauYaku[];
  readonly han: number;
  readonly limit: boolean;
}

/**
 * [RH-Y 计分结构 2–4] 组合：例牌成立 ⇒ 只计 hanCap、不加任何番（多种例牌仍只计一次）；
 * 固定番（花糊）成立 ⇒ 只有它，且**不被 hanCap 封顶**（RH-S2 例外，DEC-208 ①）；否则 Σ 番，超过 hanCap 按 hanCap。
 */
export function combineYaku(list: readonly MacauYaku[], hanCap: number): Combined {
  const limits = list.filter((y) => MACAU_YAKU_META[y.id].limit);
  if (limits.length > 0) return { yaku: limits, han: hanCap, limit: true };
  const fixed = list.filter((y) => MACAU_YAKU_META[y.id].fixed);
  if (fixed.length > 0) return { yaku: fixed, han: fixed.reduce((n, y) => n + y.han, 0), limit: false };
  return { yaku: list, han: Math.min(hanCap, list.reduce((n, y) => n + y.han, 0)), limit: false };
}

/** 并列时的确定性次序键（DEC-204 ▢-7：例牌 > 总番 > 番种 id 字典序），只为确定性，分值相同 */
function idKey(c: Combined): string {
  return c.yaku
    .map((y) => y.id)
    .sort()
    .join(',');
}

function better(a: Combined, b: Combined): boolean {
  if (a.limit !== b.limit) return a.limit;
  if (a.han !== b.han) return a.han > b.han;
  return idKey(a) < idKey(b);
}

/** 七花达成花糊（RH-B4）：FLOWER_KIND_COUNT 张为大花糊 */
const FLOWER_HAND_COUNT = FLOWER_KIND_COUNT - 1;

/** [RH-B4] 花糊不经分解：固定番，不另加任何番，按自摸支付 */
function evaluateFlowerWin(ctx: MacauWinContext): Combined {
  const n = ctx.flowers.length;
  if (ctx.win !== 'tsumo' || n < FLOWER_HAND_COUNT) throw new Error(`macau: 花糊须为自摸且花数 ≥ ${FLOWER_HAND_COUNT}（实为 ${ctx.win}、${n} 张）`);
  const id = n === FLOWER_KIND_COUNT ? 'bigFlowerHand' : 'flowerHand';
  return combineYaku([{ id, han: MACAU_YAKU_META[id].han ?? 0 }], ctx.config.hanCap);
}

function bestDecomposition(counts: TileCounts, ctx: MacauWinContext): Combined | null {
  if (ctx.winTile === null) throw new Error('macau: 非花糊的和牌须有和牌张');
  let best: Combined | null = null;
  for (const d of decompose(counts, [...ctx.melds], ctx.winTile, { sevenPairs: 'allowQuad' })) {
    const c = combineYaku(yakuMacau(d, ctx), ctx.config.hanCap);
    if (best === null || better(c, best)) best = c;
  }
  return best;
}

/**
 * 港式一手的完整求值（RH-W1–W4）：对 decompose 的每个分解求番，取最高（RH-W3）；花糊走固定番分支。
 * 花糊不受起糊门槛约束（RH-W2 例外，DEC-208 ①）：minHan 大于 3 时仍可宣告。
 * @param counts 暗手牌计数（**含**和牌张，不含花牌与副露）；花糊时为亮花后的手牌（不参与求值）
 */
export function evaluateMacau(counts: TileCounts, ctx: MacauWinContext): MacauEvaluation {
  const best = ctx.flags.flowerWin ? evaluateFlowerWin(ctx) : bestDecomposition(counts, ctx);
  if (best === null) return { winningShape: false, yaku: [], han: 0, limit: false, canWin: false, points: null };
  const canWin = ctx.flags.flowerWin || best.han >= ctx.config.minHan;
  return { winningShape: true, ...best, canWin, points: canWin ? macauPoints(best.han) : null };
}
