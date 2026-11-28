// src/ruleset/taiwan/settle.ts —— 台式庄家台与支付（TASK-063 §1.4）
//
// 依据：RULESET_tw_v0.1.md RT-S1（支付公式，庄家台只计涉庄支付）· RT-S2（底与每台）· RT-S3（一局一笔、INV-B13 无供托池）· RT-W4（截胡）· TW-03（连庄上限）
// DEC-199 ④ 的逐家口径在此成立：同一次自摸三家付额可不同，由 delta 表达；HandWinner 映射在 064 的 finish。

import type { Seat } from '../../platform/seat.js';
import type { Settlement } from '../../families/mahjong/actions.js';
import { TAIWAN_LIANZHUANG_CAP, TaiwanRuleConfig } from './types.js';

/** [RT-S1][TW-03] 庄家台 D ＝ 1 + 2n（庄家 1 + 连庄拉庄 2 × n）；n 须为 0 … TAIWAN_LIANZHUANG_CAP 的整数 */
export function taiwanDealerHan(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > TAIWAN_LIANZHUANG_CAP) throw new Error(`taiwan: 连庄次数 ${n} 超出 0–${TAIWAN_LIANZHUANG_CAP}（TW-03）`);
  return 1 + 2 * n;
}

/** 一位和者的支付输入（台式截胡，一局至多一位，RT-W4） */
export interface TaiwanWinPayment {
  readonly seat: Seat;
  /** 放枪者（抢杠时为加杠者）；自摸为 null */
  readonly from: Seat | null;
  readonly dealer: Seat;
  /** 连庄次数 */
  readonly n: number;
  /** 牌型台 T（evaluateTaiwan 的 han） */
  readonly han: number;
}

/**
 * [RT-S1] 逐家点数变化：付款者 s 付 B + P × (T + D × [和者或 s 是庄家])；荣和（含抢杠）只有放枪者付，自摸其余各家付；
 * 和者得各付额之和。Σ delta ＝ 0（INV-B13 台式：无供托池）。
 */
export function taiwanWinDelta(w: TaiwanWinPayment, seatCount: number, config: TaiwanRuleConfig): number[] {
  const d = taiwanDealerHan(w.n);
  const delta = new Array<number>(seatCount).fill(0);
  const payers = w.from !== null ? [w.from] : [...Array(seatCount).keys()].filter((s) => s !== w.seat);
  for (const s of payers) {
    const dealerInvolved = w.seat === w.dealer || s === w.dealer;
    const pay = config.base + config.perHan * (w.han + (dealerInvolved ? d : 0));
    delta[s] -= pay;
    delta[w.seat] += pay;
  }
  return delta;
}

/** [RT-S3][X27] 一局一笔 Settlement（kind 'Win'） */
export function settleTaiwanWin(w: TaiwanWinPayment, at: number, seatCount: number, config: TaiwanRuleConfig): Settlement {
  return { at, kind: 'Win', delta: taiwanWinDelta(w, seatCount, config) };
}
