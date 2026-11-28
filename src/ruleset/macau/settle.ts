// src/ruleset/macau/settle.ts —— 港式支付与包牌（TASK-056 §1.4）
//
// 依据：RULESET_hk_v0.1.md RH-S3（全铳 / 自摸 / 包牌，家规 H-15/H-16）· RH-K4（抢杠按出铳，H-09）· RH-W5（一炮多响）· RH-S4（INV-B13）
// 本文件只做"给定和者列表的支付"；谁算和者（一炮多响 / 截糊）由 057 的响应窗口决定。

import type { Seat } from '../../platform/seat.js';
import type { Settlement } from '../../families/mahjong/actions.js';
import { STANDARD_SET_COUNT, TileType } from '../../families/mahjong/types.js';
import type { MacauMeld, MacauWinContext } from './winContext.js';

const HAKU: TileType = 31;
const CHUN: TileType = 33;
/** 大三元包：第三组三元明章 */
const DRAGON_KINDS = CHUN - HAKU + 1;

const isDragonMeld = (mm: MacauMeld): boolean => mm.kind !== 'chi' && mm.tiles[0] >= HAKU && mm.tiles[0] <= CHUN;

/** 一项包牌：在第几组副露成立（形成次序）、由谁包（暗杠 ⇒ null，无人包） */
interface Liable {
  readonly at: number;
  readonly seat: Seat | null;
}

/** 十二张包：第四组明章（暗杠也算明章）的供牌者 */
function twelveTile(melds: readonly MacauMeld[]): Liable | null {
  if (melds.length < STANDARD_SET_COUNT) return null;
  const at = STANDARD_SET_COUNT - 1;
  return { at, seat: melds[at].from };
}

/** 大三元包：第三组三元明章的供牌者 */
function bigDragons(melds: readonly MacauMeld[]): Liable | null {
  let seen = 0;
  for (let i = 0; i < melds.length; i++) {
    if (!isDragonMeld(melds[i])) continue;
    if (++seen === DRAGON_KINDS) return { at: i, seat: melds[i].from };
  }
  return null;
}

/**
 * [RH-S3 包牌，H-15] 包牌者：只在自摸时生效；一局最多一家，两项同时成立只认较后成立的那项（包后不包先）。
 * 第四组 / 第三组为暗杠 ⇒ 该项无人包，不参与"较后"的比较（由另一项照常成立）。
 * 花糊不包牌：花糊不经和牌形、与副露无关，按自摸三家各付 P/2（RH-B4；REVIEW-TASK-056 W1，开发者裁决 2026-10-22）。
 */
export function macauLiability(ctx: MacauWinContext): Seat | null {
  if (ctx.win !== 'tsumo' || ctx.flags.flowerWin) return null;
  const items = [twelveTile(ctx.melds), bigDragons(ctx.melds)].filter((x): x is Liable => x !== null && x.seat !== null);
  if (items.length === 0) return null;
  return items.reduce((a, b) => (b.at > a.at ? b : a)).seat;
}

/** 一位和者的支付输入 */
export interface MacauWinPayment {
  readonly seat: Seat;
  /** 出铳者（抢杠时为开杠者）；自摸（含花糊）为 null */
  readonly from: Seat | null;
  /** 出铳额 P（score.ts evaluateMacau 的 points） */
  readonly points: number;
  readonly liability: Seat | null;
}

/**
 * [RH-S3] 一位和者的逐家点数变化：食糊（含抢杠）出铳者付 P；自摸三家各付 P/2；
 * 包牌（自摸）包牌者一家付 (seatCount − 1) × P/2。庄家不加倍。Σ delta ＝ 0（INV-B13，港式无供托池）。
 */
export function macauWinDelta(w: MacauWinPayment, seatCount: number): number[] {
  const delta = new Array<number>(seatCount).fill(0);
  if (w.from !== null) {
    delta[w.from] -= w.points;
    delta[w.seat] += w.points;
    return delta;
  }
  const half = w.points / 2;
  for (let s = 0; s < seatCount; s++) {
    if (s === w.seat) continue;
    const payer = w.liability ?? s;
    delta[payer] -= half;
    delta[w.seat] += half;
  }
  return delta;
}

/** [RH-W5] 每位和者各一笔 Settlement（kind 'Win'），一炮多响时各自向出铳者收 */
export function settleMacauWins(winners: readonly MacauWinPayment[], at: number, seatCount: number): Settlement[] {
  return winners.map((w) => ({ at, kind: 'Win', delta: macauWinDelta(w, seatCount) }));
}
