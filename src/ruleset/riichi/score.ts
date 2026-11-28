// src/ruleset/riichi/score.ts
// TASK-002 CREATES #5 — D4-D6：符计算 / 番符→点数 / 多分解取最高点
//
// 依据：RULESET_riichi_v0.1.md §9 符计算(RS-U) · §10 点数(RS-S)

import { Decomposition, StandardDecomposition, DecomposedSet, TileType, WaitShape } from '../../families/mahjong/types.js';
import { WinContext } from './types.js';
import { evaluateYaku, isPinfuShape } from './yaku.js';

function isDragonOrWind(t: TileType): 'dragon' | 'wind' | 'other' {
  if (t >= 31 && t <= 33) return 'dragon';
  if (t >= 27 && t <= 30) return 'wind';
  return 'other';
}
function isTerminalOrHonorType(t: TileType): boolean {
  if (t >= 27) return true; // 字牌
  const r = (t % 9) + 1;
  return r === 1 || r === 9;
}

// ───────────────────────────────────────────────────────────────────────
// D4　符计算（RS-U）
// ───────────────────────────────────────────────────────────────────────

/** [RS-U3] 面子符：顺子 0；刻子/杠子按 明/暗 × 中张/幺九 四象限 */
function setFu(s: DecomposedSet, demotedToOpen: boolean): number {
  if (s.kind === 'shuntsu') return 0;
  const terminal = isTerminalOrHonorType(s.tiles[0]);
  const concealed = s.concealed && !demotedToOpen;
  if (s.kind === 'koutsu') {
    if (concealed) return terminal ? 8 : 4;
    return terminal ? 4 : 2;
  }
  // kantsu
  if (concealed) return terminal ? 32 : 16;
  return terminal ? 16 : 8;
}

/** [RS-U4] 雀头符：三元牌/场风/自风 +2；连风牌（场风=自风）按 config.doubleWindPairFu；其余 0 */
function pairFu(pair: TileType, ctx: WinContext): number {
  const kind = isDragonOrWind(pair);
  if (kind === 'dragon') return 2;
  if (kind === 'wind') {
    const isRound = pair === ctx.roundWind;
    const isSeat = pair === ctx.seatWind;
    if (isRound && isSeat) return ctx.config.doubleWindPairFu;
    if (isRound || isSeat) return 2;
    return 0;
  }
  return 0;
}

/** [RS-U5] 待ち符：両面/双碰 0；嵌張/辺張/単騎 +2 */
function waitFu(shape: WaitShape): number {
  return shape === 'kanchan' || shape === 'penchan' || shape === 'tanki' ? 2 : 0;
}

/** [RS-U3 备注][RS-Y sanankou.contextDeps] 荣和完成的刻子按明刻计——本函数判定是否命中该条件 */
function isRonDemotedKoutsu(decomp: StandardDecomposition, setIndex: number, ctx: WinContext): boolean {
  if (!ctx.tsumo === false) {
    /* no-op, kept for readability */
  }
  return (
    ctx.ron === true &&
    !decomp.winTileRole.asPair &&
    decomp.winTileRole.setIndex === setIndex &&
    decomp.sets[setIndex].kind === 'koutsu'
  );
}

function ceilTo10(n: number): number {
  return Math.ceil(n / 10) * 10;
}

/**
 * [RS-U1-U6] 符计算。chiitoitsu 固定 25 符不进位；kokushi 不计符（役満不依赖符，D5 单独处理）。
 */
export function computeFu(decomp: Decomposition, ctx: WinContext): number {
  if (decomp.kind === 'chiitoitsu') return 25; // [RS-U6] 七対子 25 符固定，不加任何其他符，不进位
  if (decomp.kind === 'kokushi') return 0; // 役満不计符

  const pinfuShape = isPinfuShape(decomp, ctx);
  if (ctx.menzen && ctx.tsumo && pinfuShape) return 20; // [RS-U6] 平和自摸 20 符固定（自摸 +2 不计）

  let fu = 20; // [RS-U1] 底符
  fu += ctx.tsumo ? 2 : ctx.menzen ? 10 : 0; // [RS-U2]

  decomp.sets.forEach((s, idx) => {
    fu += setFu(s, isRonDemotedKoutsu(decomp, idx, ctx));
  });
  fu += pairFu(decomp.pair, ctx); // [RS-U4]
  fu += waitFu(decomp.waitShape); // [RS-U5]

  const rounded = ceilTo10(fu);
  // [RS-U6 第4行] 副露且计算结果为 20 符（喰い平和形）→ 按 30 符计
  if (!ctx.menzen && rounded === 20) return 30;
  return rounded;
}

// ───────────────────────────────────────────────────────────────────────
// D5　番符 → 点数（RS-S）
// ───────────────────────────────────────────────────────────────────────

export type ScoreCategory = 'normal' | 'mangan' | 'haneman' | 'baiman' | 'sanbaiman' | 'yakuman';

export interface PaymentBreakdown {
  nonDealer: { ron: number; tsumo: { fromNonDealer: number; fromDealer: number; total: number } };
  dealer: { ron: number; tsumo: { fromEach: number; total: number } };
}

function ceilTo100(n: number): number {
  return Math.ceil(n / 100) * 100;
}

/** [RS-S2] 由基本点算出全部支付额（庄/闲 × 荣和/自摸），每笔支付向上进位到 100 */
export function paymentsFromBase(base: number): PaymentBreakdown {
  const nonDealerRon = ceilTo100(base * 4);
  const nonDealerTsumoFromNonDealer = ceilTo100(base * 1);
  const nonDealerTsumoFromDealer = ceilTo100(base * 2);
  const dealerRon = ceilTo100(base * 6);
  const dealerTsumoFromEach = ceilTo100(base * 2);
  return {
    nonDealer: {
      ron: nonDealerRon,
      tsumo: {
        fromNonDealer: nonDealerTsumoFromNonDealer,
        fromDealer: nonDealerTsumoFromDealer,
        total: nonDealerTsumoFromNonDealer * 2 + nonDealerTsumoFromDealer,
      },
    },
    dealer: {
      ron: dealerRon,
      tsumo: { fromEach: dealerTsumoFromEach, total: dealerTsumoFromEach * 3 },
    },
  };
}

export interface HanFuScoreResult {
  base: number;
  category: ScoreCategory;
  payments: PaymentBreakdown;
}

/**
 * [RS-S1][RS-S3][RS-S4] 由（合计番数, 符）算出基本点与档位。
 * yakumanMultiplier > 0 时走役満分支（D3 的复合结果），忽略 han/fu。
 * 【固定】roundUpMangan 默认 false——DoD #5 的 143 行黄金表口径正是 disabled（score_table 注记）。
 */
export function computeBaseScore(han: number, fu: number, yakumanMultiplier: number, config: WinContext['config']): { base: number; category: ScoreCategory } {
  if (yakumanMultiplier > 0) {
    return { base: 8000 * yakumanMultiplier, category: 'yakuman' };
  }
  // [RS-S4] 累计役満：13 番以上按役満 8000 基本点计（MVP 默认启用）
  if (han >= 13) {
    return config.kazoeYakuman ? { base: 8000, category: 'yakuman' } : { base: 6000, category: 'sanbaiman' };
  }
  if (han >= 11) return { base: 6000, category: 'sanbaiman' };
  if (han >= 8) return { base: 4000, category: 'baiman' };
  if (han >= 6) return { base: 3000, category: 'haneman' };
  if (han === 5) return { base: 2000, category: 'mangan' };

  // [RS-S1] 基本点 = 符 × 2^(2+番)
  const raw = fu * Math.pow(2, 2 + han);
  // [RS-S3] 切り上げ満貫（デフォルト無効）：1920（4番30符/3番60符）等「差一点满贯」的手也算满貫
  if (config.roundUpMangan && raw >= 1920 && raw < 2000) {
    return { base: 2000, category: 'mangan' };
  }
  if (raw >= 2000) return { base: 2000, category: 'mangan' };
  return { base: raw, category: 'normal' };
}

/** [DoD #5] 供黄金表对账使用：直接由 (han,fu) 得到与 score_table_riichi_v0.1.json 同形状的一行 */
export function scoreTableRow(han: number, fu: number, config: WinContext['config']): HanFuScoreResult {
  const { base, category } = computeBaseScore(han, fu, 0, config);
  return { base, category, payments: paymentsFromBase(base) };
}

// ───────────────────────────────────────────────────────────────────────
// D6　多分解取最高点
// [RS-W2][ADR-027 D1] 一手牌可能有多种合法分解，须全部求值，取点数最高者
// （非番数最高——平和自摸 20 符与非平和 30 符情形下二者不一致）
// ───────────────────────────────────────────────────────────────────────

export interface WinEvaluation {
  decomposition: Decomposition;
  yaku: ReturnType<typeof evaluateYaku>;
  han: number;
  fu: number;
  yakumanMultiplier: number;
  category: ScoreCategory;
  base: number;
  points: number; // 用于比较大小的代表点数（非庄荣和口径；仅供 D6 排序，实际支付见 payments）
  payments: PaymentBreakdown;
}

function totalHanFor(yaku: ReturnType<typeof evaluateYaku>, ctx: WinContext): { han: number; yakumanMultiplier: number } {
  const yakumanMultiplier = yaku.filter((y) => y.isYakuman).reduce((s, y) => s + y.han, 0);
  if (yakumanMultiplier > 0) return { han: 0, yakumanMultiplier };
  const han = yaku.reduce((s, y) => s + y.han, 0) + ctx.doraCount + ctx.uraDoraCount + ctx.akaCount;
  return { han, yakumanMultiplier: 0 };
}

/**
 * 对一个 decomposition 求「有役」情形下的完整评分；无役返回 null（RS-W1「有役」缺失，不成立和牌）。
 */
export function scoreDecomposition(decomp: Decomposition, ctx: WinContext): WinEvaluation | null {
  const yaku = evaluateYaku(decomp, ctx);
  if (yaku.length === 0) return null; // [RS-W1] 宝牌不是役；无役不成立和牌，本函数不代做该裁决，只是不产出候选
  const { han, yakumanMultiplier } = totalHanFor(yaku, ctx);
  const fu = computeFu(decomp, ctx);
  const { base, category } = computeBaseScore(han, fu, yakumanMultiplier, ctx.config);
  const payments = paymentsFromBase(base);
  const points = ctx.isDealer
    ? ctx.tsumo
      ? payments.dealer.tsumo.total
      : payments.dealer.ron
    : ctx.tsumo
    ? payments.nonDealer.tsumo.total
    : payments.nonDealer.ron;
  return { decomposition: decomp, yaku, han, fu, yakumanMultiplier, category, base, points, payments };
}

/** [D6][RS-W2] 对全部分解求值，取点数最高者；全部无役则返回 null */
export function scoreHand(decompositions: Decomposition[], ctx: WinContext): WinEvaluation | null {
  let best: WinEvaluation | null = null;
  for (const d of decompositions) {
    const ev = scoreDecomposition(d, ctx);
    if (ev && (!best || ev.points > best.points)) best = ev;
  }
  return best;
}
