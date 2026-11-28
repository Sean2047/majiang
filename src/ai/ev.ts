// src/ai/ev.ts —— 弃牌 EV 统一：discardModel 'ev' 下的三轴点数口径与振听判定（TASK-037 §1.2/§1.4；DEC-128 ①、DEC-131）
//
// 保留 ADR-006 四轴，只换量纲：三条轴都以点数计、除以同一个 EV_NORM，各夹取到 1（ADR-006 的 [0,1]）。
//   progress ＝ min(1, P·Ḡ / N)          速度：按保底收益计的和了期望
//   value    ＝ min(1, P·(G − Ḡ) / N)    打点溢价：超出保底的那部分期望
//   exposure ＝ min(1, Σ_opp danger·L / N)  对全部对手求和，不设威胁门控（D 层的 k/门控在 ev 下没有对应物）
// w 三项相等 ⇒ score ∝ P·G − Σ danger·L（不夹取的范围内）＝ DEC-109 ⑦/TD-A54 的点数 EV。
// 纯函数，只读 MahjongPlayerView（INV-A2）；常数 Ḡ/N 列入 TD-A58 子项，自举/VT-004 后复核。
// TASK-038：G 用未夹取的 E[base]（§1.6，跳满以上的打点溢价进入 G）；生成表组（tableSet b{k}）给出 T1/T2/L 与振听因子 f（§1.4）。

import { waitingTiles } from '../families/mahjong/hand.js';
import { TileId, TileType, typeOf } from '../families/mahjong/types.js';
import type { MahjongPlayerView } from '../families/mahjong/view.js';
import { handCounts, toTypeMelds } from '../ruleset/riichi/winLegality.js';
import { AGARI_TABLE_DEFAULT, agariProb } from './agariTable.js';
import { dangerAgainst, opponentSeats, oppStateOf } from './danger.js';
import type { DangerModel } from './dangerTable.v1.js';
import type { Axes } from './decision.js';
import { G_FLOOR, LOSS_BY_OPP, RON_MULT_DEALER, RON_MULT_NON_DEALER, turnsLeftOf } from './fold.js';
import type { TableSet } from './tableSet.js';
import { expectedBaseOfDiscard, handAfterDiscard, isDealerSeat } from './value.js';

/** 点数 → 轴的归一化分母 N：闲家满贯荣和（DEC-131 ▢-2） */
export const EV_NORM = 8000;
/** 保底收益 Ḡ ＝ G_FLOOR（复用现值，不新增常数，DEC-131 ▢-2） */
export const EV_GAIN_FLOOR = G_FLOOR;

/** 一个对手的放铳风险：danger ∈ [0,1)（T2），loss ＝ 被荣和损失 L（点，按该对手状态查 LOSS_BY_OPP） */
export interface OppRisk {
  readonly danger: number;
  readonly loss: number;
}

/** 一个弃牌候选的 EV 输入：P ＝ 和了率（T1），G ＝ 和了收益（点，含 G_FLOOR），opponents ＝ 逐对手风险（readDepth 0 时为空） */
export interface EvInputs {
  readonly p: number;
  readonly gain: number;
  readonly opponents: readonly OppRisk[];
}

/** 未夹取的三轴（pilot 统计夹取比例用，§1.2） */
export function evRaw({ p, gain, opponents }: EvInputs): { progress: number; value: number; exposure: number } {
  let risk = 0;
  for (const o of opponents) risk += o.danger * o.loss;
  return { progress: (p * EV_GAIN_FLOOR) / EV_NORM, value: (p * (gain - EV_GAIN_FLOOR)) / EV_NORM, exposure: risk / EV_NORM };
}

/** §1.2 三轴（各夹取到 1）；urgency 未实现恒 0 */
export function evAxes(inputs: EvInputs): Axes {
  const r = evRaw(inputs);
  return { progress: Math.min(1, r.progress), value: Math.min(1, r.value), exposure: Math.min(1, r.exposure), urgency: 0 };
}

/**
 * 振听判定（§1.4，纯函数）：打出 discarded 后的听牌 waits 与（自家牌河牌种 ∪ {discarded}）有交集，或处于见逃永久振听。
 * 同巡振听（sameGoAround）不计：引擎在自家摸牌或鸣牌时清除（winLegality.ts clearSameGoAround），弃牌决策点恒已清除；
 * bySelfDiscard 描述的是打牌前的手牌，由本函数按打牌后的 waits 重算，不读。
 */
export function isFuriten(waits: readonly TileType[], riverTypes: readonly TileType[], discarded: TileType, permanent: boolean): boolean {
  return permanent || waits.some((w) => w === discarded || riverTypes.includes(w));
}

/** 候选"打出 tile 后"是否振听；未听牌（shantenAfter ≠ 0）恒 false。待牌含已见满的（振听规则按全部待牌判） */
export function furitenAfterDiscard(view: MahjongPlayerView<unknown>, tile: TileId, shantenAfter: number): boolean {
  if (shantenAfter !== 0) return false;
  const waits = waitingTiles(handCounts(handAfterDiscard(view, tile)), toTypeMelds(view.ownMelds));
  const river = view.discards[view.seat].map((d) => typeOf(d.tile));
  return isFuriten(waits, river, typeOf(tile), view.ownFuriten.permanent);
}

/** ev 的和了收益 G（点，§1.6）：max(Ḡ, 倍率 × E[base])，E[base] 不夹取（fold.gainOf 夹到满贯，供 D 层，不变）。tsumo：振听候选按自摸口径 */
export function evGainOf(view: MahjongPlayerView<unknown>, tile: TileId, shantenAfter: number, tsumo: boolean): number {
  const base = expectedBaseOfDiscard(view, tile, false, shantenAfter, tsumo);
  return Math.max(EV_GAIN_FLOOR, (isDealerSeat(view) ? RON_MULT_DEALER : RON_MULT_NON_DEALER) * base);
}

/**
 * 由 view 求一个弃牌候选的 EV 输入。tables 缺省（'default'）：T1 默认表、T2 ＝ model、L ＝ LOSS_BY_OPP，振听候选 P 不调整；
 * tables 为生成表组：T1/T2/L 取自表组，振听候选 P × f（TASK-038 §1.3，DEC-131 ▢-4 留下的偏差）。
 */
export function evInputs(
  view: MahjongPlayerView<unknown>,
  tile: TileId,
  eff: { readonly shantenAfter: number; readonly ukeire: number },
  readDepth: number,
  remaining: Int8Array | undefined,
  model: DangerModel,
  tables?: TableSet,
): EvInputs {
  const type = typeOf(tile);
  const furiten = furitenAfterDiscard(view, tile, eff.shantenAfter);
  const p0 = agariProb(eff.shantenAfter, eff.ukeire, turnsLeftOf(view), tables?.agari ?? AGARI_TABLE_DEFAULT);
  const p = tables !== undefined && furiten ? p0 * tables.furitenFactor : p0;
  const gain = evGainOf(view, tile, eff.shantenAfter, furiten);
  if (readDepth < 1) return { p, gain, opponents: [] }; // readDepth 0：danger ≡ 0（AI_DESIGN AI-2.3）
  const rem = readDepth >= 2 ? (remaining ?? null) : null;
  const danger = tables === undefined ? model : readDepth >= 2 ? tables.danger : (tables.dangerRd1 ?? tables.danger); // TASK-039 §1.2：按 readDepth 选格
  const loss = tables?.loss ?? LOSS_BY_OPP;
  const opponents = opponentSeats(view).map((opp) => ({ danger: dangerAgainst(view, opp, type, readDepth, rem, danger), loss: loss[oppStateOf(view, opp)] }));
  return { p, gain, opponents };
}
