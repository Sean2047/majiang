// src/ruleset/sichuan/settle.ts —— 川式分数换算与本局结算记录：杠、和、呼叫转移、流局三步（TASK-070 §1.5）
//
// 依据：RULESET_sc_v0.1.md RC-S1（换算与封顶）· RC-S2（点和 / 自摸 / 抢杠）· RC-S3（刮风下雨）· RC-S4（呼叫转移）· RC-S5（守恒）
// · RC-K2（面下杠"当即"）· RC-X1（已和者不付不收，退税例外）· RC-D2（查花猪 / 查大叫 / 退税）· §0.5.6 时间线 · SC-06 / 12 / 13 ①
// · DEC-255 ▢-3（底分配置）/ ▢-4（带标签的结算记录）。
// [F3] 直杠与呼叫转移的 delta 形状相同，只有 Settlement[] 分不出哪笔是杠、哪笔已被转走——结算记录逐条带标签与来源。
// INV-B13 川式口径：无供托池，每条 settlement.delta 之和为 0；driver 侧断言随 071 / 072 接入。
// "当即"（RC-K2）与"该次杠"（RC-S4）由 071 判后传入；本文件不读局面。

import type { Seat } from '../../platform/seat.js';
import type { Settlement } from '../../families/mahjong/actions.js';
import type { SichuanLedgerEntry, SichuanLedgerTag, SichuanRuleConfig } from './types.js';

/** [RC-S3] 刮风下雨（按底分的倍数）：直杠点杠者付 2、面下杠（当即）每家付 1、暗杠每家付 2 */
export const SICHUAN_KAN_POINTS = { open: 2, added: 1, closed: 2 } as const;

/** [RC-D2][SC-12 ①] 查花猪：每个花猪付 48（按底分的倍数），由非花猪的未和者均分（1 / 2 / 3 家均能整除） */
export const SICHUAN_FLOWER_PIG = 48;

/** [RC-S1] 分数 ＝ 底分 × 2^(min(番, 封顶) − 1)；番 < 1 抛错 */
export function sichuanPoints(han: number, config: SichuanRuleConfig): number {
  if (!Number.isInteger(han) || han < 1) throw new Error(`sichuan: 番数 ${han} 须为 ≥ 1 的整数（RC-S1）`);
  const capped = config.hanCap === null ? han : Math.min(han, config.hanCap);
  return config.base * 2 ** (capped - 1);
}

export type { SichuanLedgerTag, SichuanLedgerEntry } from './types.js';

const KIND: Readonly<Record<SichuanLedgerTag, Settlement['kind']>> = {
  kanOpen: 'Kan',
  kanAdded: 'Kan',
  kanClosed: 'Kan',
  transfer: 'Kan',
  refund: 'Kan',
  ron: 'Win',
  tsumo: 'Win',
  checkTenpai: 'Exhaustive',
  flowerPig: 'Penalty',
};

const KAN_TAGS: readonly SichuanLedgerTag[] = ['kanOpen', 'kanAdded', 'kanClosed'];

function entry(tag: SichuanLedgerTag, actor: Seat | null, sources: readonly number[], at: number, delta: number[]): SichuanLedgerEntry {
  return { tag, actor, sources, settlement: { at, kind: KIND[tag], delta } };
}

const zeros = (n: number): number[] => new Array<number>(n).fill(0);
const nonZero = (delta: readonly number[]): boolean => delta.some((v) => v !== 0);

/** 未和的他家 */
const othersLive = (finished: readonly boolean[], seat: Seat): Seat[] => finished.flatMap((f, s) => (f || s === seat ? [] : [s]));

// ───────────────────────────────────────────────────────────────────────
// 杠与和
// ───────────────────────────────────────────────────────────────────────

/** 一次成立的杠（被抢的杠 071 不调用，RC-K3）。immediate：面下杠是否"当即"（RC-K2，071 判） */
export type SichuanKan =
  | { readonly kind: 'open'; readonly actor: Seat; readonly from: Seat }
  | { readonly kind: 'added'; readonly actor: Seat; readonly immediate: boolean }
  | { readonly kind: 'closed'; readonly actor: Seat };

/** [RC-S3][RC-K2][X25][X44] 杠分；不计分的面下杠返回 null */
export function settleKan(kan: SichuanKan, finished: readonly boolean[], at: number, config: SichuanRuleConfig): SichuanLedgerEntry | null {
  const delta = zeros(finished.length);
  const pay = (s: Seat, units: number): void => {
    delta[s] -= units * config.base;
    delta[kan.actor] += units * config.base;
  };
  if (kan.kind === 'open') {
    pay(kan.from, SICHUAN_KAN_POINTS.open);
    return entry('kanOpen', kan.actor, [], at, delta);
  }
  if (kan.kind === 'added' && !kan.immediate) return null;
  const units = kan.kind === 'added' ? SICHUAN_KAN_POINTS.added : SICHUAN_KAN_POINTS.closed;
  for (const s of othersLive(finished, kan.actor)) pay(s, units);
  return entry(kan.kind === 'added' ? 'kanAdded' : 'kanClosed', kan.actor, [], at, delta);
}

/** 一位和者与其总番（evaluateSichuan 的 han，未封顶） */
export interface SichuanWinner {
  readonly seat: Seat;
  readonly han: number;
}

/**
 * [RC-S2][RC-W4][X21][X25] 一次和牌（含一炮多响）一笔 'Win'：from 非 null ＝ 荣和（含抢杠），放炮者对每位和者各付；
 * from 为 null ＝ 自摸，须恰一位和者，每个未和的他家各付。
 */
export function settleWin(
  win: { readonly from: Seat | null; readonly winners: readonly SichuanWinner[] },
  finished: readonly boolean[],
  at: number,
  config: SichuanRuleConfig
): SichuanLedgerEntry {
  const delta = zeros(finished.length);
  if (win.from === null && win.winners.length !== 1) throw new Error(`sichuan: 自摸须恰一位和者（得 ${win.winners.length}）`);
  for (const w of win.winners) {
    const p = sichuanPoints(w.han, config);
    for (const s of win.from === null ? othersLive(finished, w.seat) : [win.from]) {
      delta[s] -= p;
      delta[w.seat] += p;
    }
  }
  return entry(win.from === null ? 'tsumo' : 'ron', null, [], at, delta);
}

/**
 * [RC-S4][SC-06 ①][X17–X19] 呼叫转移：把 kanIndex 那次杠的所得全部转给从杠者起按座位号递增（模座位数）第一个在 winners 里的座位。
 * kanIndex ＝ 放炮者打出这张之前最近一次杠的条目下标，那次杠不计分为 null（071 给）⇒ 不结算（X16）。
 */
export function settleTransfer(
  ledger: readonly SichuanLedgerEntry[],
  kanIndex: number | null,
  winners: readonly Seat[],
  at: number
): SichuanLedgerEntry | null {
  if (kanIndex === null) return null;
  const kan = ledger[kanIndex];
  if (kan === undefined || !KAN_TAGS.includes(kan.tag) || kan.actor === null) throw new Error(`sichuan: 条目 ${kanIndex} 不是杠（呼叫转移）`);
  const actor = kan.actor;
  const n = kan.settlement.delta.length;
  const amount = kan.settlement.delta[actor];
  const to = [...Array(n).keys()].map((k) => (actor + 1 + k) % n).find((s) => winners.includes(s));
  if (to === undefined) throw new Error('sichuan: 呼叫转移无和者');
  const delta = zeros(n);
  delta[actor] -= amount;
  delta[to] += amount;
  return nonZero(delta) ? entry('transfer', actor, [kanIndex], at, delta) : null;
}

// ───────────────────────────────────────────────────────────────────────
// 流局三步（RC-D2）
// ───────────────────────────────────────────────────────────────────────

/** 流局时各座位的状态（已和者为 'won'） */
export type SichuanSeatState = 'won' | 'tenpai' | 'noten' | 'pig';

export interface SichuanExhaustInput {
  readonly states: readonly SichuanSeatState[];
  /** 听牌者的查大叫番数（sichuanExhaustSeat 的 han，未封顶）；其余 null */
  readonly tenpaiHan: readonly (number | null)[];
}

const seatsIn = (states: readonly SichuanSeatState[], want: readonly SichuanSeatState[]): Seat[] =>
  states.flatMap((st, s) => (want.includes(st) ? [s] : []));

/** [X30] 查花猪：每个花猪付 48 × 底，由非花猪的未和者均分；无人可收则不付 */
function flowerPigDelta(states: readonly SichuanSeatState[], config: SichuanRuleConfig): number[] {
  const delta = zeros(states.length);
  const receivers = seatsIn(states, ['tenpai', 'noten']);
  if (receivers.length === 0) return delta;
  const total = SICHUAN_FLOWER_PIG * config.base;
  for (const pig of seatsIn(states, ['pig'])) {
    delta[pig] -= total;
    for (const r of receivers) delta[r] += total / receivers.length;
  }
  return delta;
}

/** [X29] 查大叫：每个未听者（花猪除外）向每个听牌者付其番数的分 */
function checkTenpaiDelta(input: SichuanExhaustInput, config: SichuanRuleConfig): number[] {
  const delta = zeros(input.states.length);
  for (const t of seatsIn(input.states, ['tenpai'])) {
    const han = input.tenpaiHan[t];
    for (const s of seatsIn(input.states, ['noten'])) {
      if (han === null || han === undefined) throw new Error(`sichuan: 听牌者 ${t} 缺查大叫番数`);
      const p = sichuanPoints(han, config);
      delta[s] -= p;
      delta[t] += p;
    }
  }
  return delta;
}

/** [X26–X28][X31][X32] 退税：未听者与花猪的、未被呼叫转移的杠条目原路退回（含退给已和者） */
function refundSources(states: readonly SichuanSeatState[], ledger: readonly SichuanLedgerEntry[]): number[] {
  const refunders = seatsIn(states, ['noten', 'pig']);
  const transferred = new Set(ledger.filter((e) => e.tag === 'transfer').flatMap((e) => e.sources));
  return ledger.flatMap((e, i) => (KAN_TAGS.includes(e.tag) && e.actor !== null && refunders.includes(e.actor) && !transferred.has(i) ? [i] : []));
}

/**
 * [RC-D2][X33][X34] 流局三步，依次至多三笔：查花猪（'Penalty'）→ 查大叫（'Exhaustive'）→ 退税（'Kan'）；某步 delta 全 0 则不发。
 * 三家和时 071 不调用（X43）。at 为三条共用的 turn 序号。
 */
export function settleExhaustive(
  input: SichuanExhaustInput,
  ledger: readonly SichuanLedgerEntry[],
  at: number,
  config: SichuanRuleConfig
): SichuanLedgerEntry[] {
  const out: SichuanLedgerEntry[] = [];
  const pig = flowerPigDelta(input.states, config);
  if (nonZero(pig)) out.push(entry('flowerPig', null, [], at, pig));
  const tenpai = checkTenpaiDelta(input, config);
  if (nonZero(tenpai)) out.push(entry('checkTenpai', null, [], at, tenpai));
  const sources = refundSources(input.states, ledger);
  const refund = zeros(input.states.length);
  for (const i of sources) ledger[i].settlement.delta.forEach((v, s) => (refund[s] -= v));
  if (nonZero(refund)) out.push(entry('refund', null, sources, at, refund));
  return out;
}
