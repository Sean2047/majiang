// app/xueliuTable.ts —— 血流牌桌与局结果的中性数据（TASK-085 §1.3–§1.5）：从本盘公开事件与本家视图算出，交渲染器画
//
// 与川式血战（sichuanTable.ts）同法：缺门、局内分、"新"牌、定缺门右排、局前等待行、最近一笔、逐笔行名（sichuanSteps 原样复用，§1.12 表 D）。
// 三处不同（§1.12 表 B，血战做法的前提在血流不成立）：
//   ①他家和后不推倒（锁定手牌不公开，SC-20 ②；HandWon.hand 对他家为 []）——不给 won，背面照常；
//   ②"已和"不取 PlayerFinished（血流不发）——取视图 ext.wins（公开字段，TASK-083 π）：信息栏第二行"和 n 次"、和牌张条（每次和牌那张，点和带角标）；
//   ③本盘结束四态：已和取本盘 HandWon，其余三态只在从未和牌者中判（RC-L7）；已和者与听牌者摊牌（▢-6）。
// 只读 XueliuWin 的 tile / from（at / han 不读，台账 085 ⑦）。
import type { BloodInput, TableExtras, WinTileInput } from '../shell/render/index.js';
import type { GameEvent, MahjongPlayerView, TableView } from '../shell/model/index.js';
import { sichuanExtras, sichuanSteps } from './sichuanTable.js';
import type { NameOf } from './sichuanTable.js';
import { text } from '../shell/text/index.js';

/** 视图 ext.wins 的一项里本文件读的字段（运行期为血流 π 的产物 XueliuWin） */
interface WinView {
  readonly tile: number;
  readonly from: number | null;
}

/** 本家视图里各家的和牌记录（ext.wins，公开）；形状不符 ⇒ 各家空 */
export function winsOfView(view: MahjongPlayerView): readonly (readonly WinView[])[] {
  const ext: unknown = (view as { readonly ext: unknown }).ext; // TableView.view 的 ext 在类型上记为 undefined（INV-A7）
  const wins = typeof ext === 'object' && ext !== null ? (ext as Readonly<Record<string, unknown>>).wins : undefined;
  if (!Array.isArray(wins) || wins.length !== view.scores.length) return view.scores.map(() => []);
  return wins.map((ws: unknown) => (Array.isArray(ws) ? (ws as WinView[]).filter((w) => typeof w.tile === 'number') : []));
}

/** 本家已和（锁牌）时中央框的提示（§1.3） */
export const lockHint = (n: number): string => text().xueliuTable.lockHint(n);

/**
 * 血流牌桌的附加数据：川式血战的附加数据去掉推倒（won），加信息栏第二行"和 n 次"、和牌张条与本家锁牌提示。
 * watching：观战 / 牌谱查看（不出本家锁牌提示）。
 */
export function xueliuExtras(table: TableView, events: readonly GameEvent[], nameOf: NameOf, watching: boolean): TableExtras {
  const { won: _won, centerLines = [], ...base } = sichuanExtras(table, events, nameOf, watching);
  const wins = winsOfView(table.view);
  const own = wins[table.view.seat]?.length ?? 0;
  const live = table.pause.t === 'humanDecision' || table.pause.t === 'aiDecision';
  const lines = [...centerLines];
  if (!watching && own > 0 && live) lines.splice(lines.length - (sichuanSteps(events, nameOf).length > 0 ? 1 : 0), 0, lockHint(own)); // 在"最近一笔"之前
  const winTiles: (readonly WinTileInput[])[] = wins.map((ws) => ws.map((w) => ({ tile: w.tile, called: w.from !== null })));
  return { ...base, centerLines: lines, infoNotes: wins.map((ws) => (ws.length > 0 ? text().xueliuTable.wins(ws.length) : null)), winTiles };
}

/** 本盘结束四态（§1.5 ④）：已和 n 次（本盘 HandWon）/ 花猪（查花猪那笔付钱）/ 听牌 / 未听；已和者与听牌者摊牌（▢-6）。无 ExhaustiveDraw ⇒ null */
export function xueliuDraw(events: readonly GameEvent[]): BloodInput['draw'] {
  const drawEv = events.find((e): e is Extract<GameEvent, { t: 'ExhaustiveDraw' }> => e.t === 'ExhaustiveDraw');
  if (drawEv === undefined) return null;
  const wins = drawEv.tenpai.map((_, seat) => events.reduce((n, e) => n + (e.t === 'HandWon' ? e.winners.filter((w) => w.seat === seat).length : 0), 0));
  const pigs = events.filter((e): e is Extract<GameEvent, { t: 'ScoreChanged' }> => e.t === 'ScoreChanged' && e.settlement.kind === 'Penalty');
  const t = text().sichuanTable.draw;
  return drawEv.tenpai.map((tenpai, seat) => {
    if (wins[seat] > 0) return { state: text().xueliuTable.wonTimes(wins[seat]), hand: true };
    if (pigs.some((p) => (p.settlement.delta[seat] ?? 0) < 0)) return { state: t.pig, hand: false };
    return tenpai ? { state: t.tenpai, hand: true } : { state: t.noTenpai, hand: false };
  });
}

/** 血流局结果数据：逐笔同川式（行名规则不变），本盘结束四态按血流 */
export const xueliuBlood = (events: readonly GameEvent[], nameOf: NameOf): BloodInput => ({ steps: sichuanSteps(events, nameOf), draw: xueliuDraw(events) });
