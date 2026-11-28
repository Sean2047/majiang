// app/sichuanTable.ts —— 川式牌桌与局结果的中性数据（TASK-075 §1.4 / §1.5）：从本盘公开事件与本家视图算出，交渲染器画
//
// 渲染器不认规则集（INV-A6 / A7）：缺门标记、已和者推倒、局内分、中央框附加行、"新"牌与定缺门牌、逐笔表行名、流局四态
// 都在这里按川式口径算好，以 TableExtras / BloodInput（只含字符串、数字、牌 id）交出。
// 数据来源只有两样：本盘已收到的事件（人机会话的 outbox 累积 / 观战会话的帧）与 TableView.view（本家视图，ext 为川式 π 的产物）。
// 逐笔行名由事件次序定（F2：Settlement.kind 只有四种，杠分 / 呼叫转移 / 退税同为 'Kan'）——不读 ext.settlementLog 的标签，
// 观战与牌谱查看走同一个函数。已和者推倒取公开的 HandWon（RC-X2 当即公开），不经 showdown（INV-A10 不变）。
import { suitWord } from '../shell/render/index.js';
import type { BloodInput, TableExtras, WonHandInput } from '../shell/render/index.js';
import type { GameEvent, MahjongPlayerView, Seat, TableView, TileId, TileType } from '../shell/model/index.js';
import { typeOf } from '../shell/model/index.js';
import { text } from '../shell/text/index.js';

/** 称呼：人机对局 ＝ 你 / 下家…；观战与牌谱查看 ＝ 名字 */
export type NameOf = (seat: Seat) => string;

/** 川式本家视图 ext 里本文件读的字段（运行期为川式 π 的产物；形状不符时按缺省） */
interface SichuanExtView {
  readonly voidSuits: readonly (TileType | null)[];
  readonly ownSwap: { readonly in: readonly TileId[] } | null;
}

function extOf(view: MahjongPlayerView): SichuanExtView {
  const ext: unknown = (view as { readonly ext: unknown }).ext; // TableView.view 的 ext 在类型上记为 undefined（INV-A7）
  const rec = typeof ext === 'object' && ext !== null ? (ext as Readonly<Record<string, unknown>>) : {};
  const voids = Array.isArray(rec.voidSuits) ? (rec.voidSuits as unknown[]).map((v) => (typeof v === 'number' ? v : null)) : view.scores.map(() => null);
  const own = rec.ownSwap as { in?: unknown } | null | undefined;
  return { voidSuits: voids, ownSwap: own !== null && own !== undefined && Array.isArray(own.in) ? { in: own.in as TileId[] } : null };
}

/** 有符号分数："+200" / "−200" */
const signed = (n: number): string => `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('en-US')}`;

/** 杠的种类（行名取自 text().sichuanTable.kan，RC-S3） */
type KanKind = 'closed' | 'open' | 'added';

/** 逐笔表（F2）：本盘每个 ScoreChanged 一行，行名由事件次序定——'Kan' 紧随杠 ＝ 刮风 / 下雨，紧随 'Win' ＝ 呼叫转移，流局后 ＝ 退税；
 *  'Win' ＝ "<和者> 和牌"；流局后 'Penalty' ＝ 查花猪、'Exhaustive' ＝ 查大叫 */
export function sichuanSteps(events: readonly GameEvent[], nameOf: NameOf): BloodInput['steps'] {
  const rows: { label: string; delta: readonly number[] }[] = [];
  const t = text().sichuanTable;
  let kan: KanKind | null = null;
  let winners: readonly Seat[] = [];
  let afterWin = false;
  let drawn = false;
  for (const e of events) {
    if (e.t !== 'ScoreChanged') {
      afterWin = false; // 呼叫转移只紧随和牌那一笔
      if (e.t === 'KanDeclared') kan = e.kind;
      else if (e.t === 'HandWon') winners = e.winners.map((w) => w.seat);
      else if (e.t === 'ExhaustiveDraw') drawn = true;
      continue;
    }
    const { kind, delta } = e.settlement;
    let label: string;
    if (kind === 'Win') label = t.win(winners.map(nameOf).join(t.listSep));
    else if (kind === 'Penalty') label = t.pig;
    else if (kind === 'Exhaustive') label = t.noTenpai;
    else label = drawn ? t.refund : afterWin ? t.transfer : kan === null ? t.kanPlain : t.kan[kan];
    rows.push({ label, delta: [...delta] });
    afterWin = kind === 'Win';
  }
  return rows;
}

/** 流局四态（F10）：已和（PlayerFinished）/ 花猪（查花猪那笔付钱）/ 听牌（ExhaustiveDraw.tenpai）/ 未听；只有听牌者摊牌（▢-7）。无流局 ⇒ null */
export function sichuanDraw(events: readonly GameEvent[]): BloodInput['draw'] {
  const drawEv = events.find((e): e is Extract<GameEvent, { t: 'ExhaustiveDraw' }> => e.t === 'ExhaustiveDraw');
  if (drawEv === undefined) return null;
  const finished = new Set(events.flatMap((e) => (e.t === 'PlayerFinished' ? [e.seat] : [])));
  const pig = events.find((e) => e.t === 'ScoreChanged' && e.settlement.kind === 'Penalty');
  const t = text().sichuanTable.draw;
  return drawEv.tenpai.map((tenpai, seat) => {
    if (finished.has(seat)) return { state: t.won, hand: false };
    if (pig?.t === 'ScoreChanged' && (pig.settlement.delta[seat] ?? 0) < 0) return { state: t.pig, hand: false };
    return tenpai ? { state: t.tenpai, hand: true } : { state: t.noTenpai, hand: false };
  });
}

/** 已和者推倒：各家公开的 HandWon（和牌张单列；标记写第几个和与自摸 / 点和） */
function wonOf(events: readonly GameEvent[], seats: number): (WonHandInput | null)[] {
  const out: (WonHandInput | null)[] = Array.from({ length: seats }, () => null);
  let order = 0;
  for (const e of events) {
    if (e.t !== 'HandWon') continue;
    order++;
    for (const w of e.winners) {
      const at = w.hand.indexOf(w.winningTile);
      const t = text().sichuanTable;
      out[w.seat] = { tiles: at < 0 ? w.hand : w.hand.filter((_, i) => i !== at), winningTile: w.winningTile, note: t.wonNote(t.order[order] ?? String(order), w.from === null ? t.tsumo : t.ron) };
    }
  }
  return out;
}

/** 中央框附加行：局前等待 / 换牌方向 / 本家已和 / 最近一笔 */
function centerLinesOf(table: TableView, events: readonly GameEvent[], nameOf: NameOf, watching: boolean): string[] {
  const { view, pause } = table;
  const t = text().sichuanTable;
  const lines: string[] = [];
  if (view.phase.t === 'Collect') {
    const swap = view.phase.kind === 'SwapThree';
    const mine = pause.t === 'humanDecision';
    if (!mine) lines.push(watching ? (swap ? t.swapping : t.voiding) : swap ? t.waitSwap : t.waitVoid);
  }
  const swapped = events.find((e): e is Extract<GameEvent, { t: 'SwapThreeCompleted' }> => e.t === 'SwapThreeCompleted');
  const t0 = swapped?.transfers[0];
  if (t0 !== undefined && !events.some((e) => e.t === 'TileDiscarded')) {
    const dir = (t0.to - t0.from + view.scores.length) % view.scores.length;
    lines.push(t.swapTo(t.directions[dir] ?? ''));
  }
  if (!watching && events.some((e) => e.t === 'PlayerFinished' && e.seat === view.seat) && pause.t !== 'roundResult') lines.push(t.ownWon);
  const steps = sichuanSteps(events, nameOf);
  const last = steps[steps.length - 1];
  if (last !== undefined) {
    const gain = last.delta.flatMap((d, s) => (d > 0 ? [`${nameOf(s)} ${signed(d)}`] : []));
    lines.push(t.lastStep(last.label, gain.join(t.listSep)));
  }
  return lines;
}

/**
 * 川式牌桌的附加数据。watching：观战 / 牌谱查看（无人在场：局前行写"换三张中…"、不出"你已和"）。
 * 局内分：本盘已发生的 ScoreChanged 之和（局初分由视图给）；整场结束（matchEnded）时 ＝ 终局分 − 视图里的局初分。
 */
export function sichuanExtras(table: TableView, events: readonly GameEvent[], nameOf: NameOf, watching: boolean): TableExtras {
  const { view } = table;
  const ext = extOf(view);
  const n = view.scores.length;
  const delta = Array.from({ length: n }, () => 0);
  if (table.pause.t === 'matchEnded') table.match.scores.forEach((v, s) => (delta[s] = v - view.scores[s]));
  else for (const e of events) if (e.t === 'ScoreChanged') e.settlement.delta.forEach((d, s) => (delta[s] += d));
  const ownVoid = ext.voidSuits[view.seat] ?? null;
  const discarded = events.some((e) => e.t === 'TileDiscarded' && e.seat === view.seat);
  return {
    seatMarks: ext.voidSuits.map((v) => (v === null ? text().sichuanTable.noVoid : text().sichuanTable.void(suitWord(v)))), // 信息栏常在（开发者 2026-11-06）：定缺到齐前写"未定缺"
    won: wonOf(events, n),
    scoreDelta: delta,
    centerLines: centerLinesOf(table, events, nameOf, watching),
    freshTiles: discarded || ext.ownSwap === null ? [] : ext.ownSwap.in,
    trailingTiles: ownVoid === null ? [] : view.ownHand.filter((id) => suitWord(typeOf(id)) === suitWord(ownVoid)),
    // G-5：局前两步庄家手里已有第 14 张（RC-F2，定缺到齐后直接进庄家 Act），背面多画一张
    extraBacks: view.scores.map((_, s) => (view.phase.t === 'Collect' && s === view.dealer ? 1 : 0)),
  };
}
