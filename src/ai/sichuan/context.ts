// src/ai/sichuan/context.ts —— 川式视图 → 定缺门与和牌事实（TASK-073 §1.2 / §1.5）
//
// 只读 MahjongPlayerView<SichuanViewExt>（INV-A2）：各家定缺门（到齐后公开）、本家副露均为视图字段。
// 5 个语境标志一律取 false（保守，同立直 / 港 / 台：杠上 / 抢杠 / 天地和等不计入估值）。

import type { TileType } from '../../families/mahjong/types.js';
import { toTypeMelds } from '../../families/mahjong/counts.js';
import type { MahjongPlayerView } from '../../families/mahjong/view.js';
import { VOID_SUIT_CHOICES } from '../../ruleset/sichuan/collect.js';
import type { SichuanViewExt } from '../../ruleset/sichuan/types.js';
import { SICHUAN_WIN_FLAGS, type SichuanWinFacts, type SichuanWinFlag } from '../../ruleset/sichuan/winContext.js';

export type SichuanView = MahjongPlayerView<SichuanViewExt>;

const NO_FLAGS = Object.fromEntries(SICHUAN_WIN_FLAGS.map((f) => [f, false])) as Record<SichuanWinFlag, boolean>;

/**
 * 川式工具包的入口收窄：view.ext 须为对象且 voidSuits 为长度 ＝ 座位数、元素为 null 或 0 / 9 / 18 的数组（川式 π 的形状，TASK-071 §1.6），否则抛错——
 * 立直 / 港 / 台视图误入川式工具包即实现缺陷，不是可恢复路径。
 */
export function sichuanView(view: MahjongPlayerView<unknown>): SichuanView {
  const ext = view.ext as Partial<SichuanViewExt> | null | undefined;
  const vs = typeof ext === 'object' && ext !== null && 'voidSuits' in ext ? ext.voidSuits : undefined;
  if (!(Array.isArray(vs) && vs.length === view.discards.length && vs.every((v) => v === null || VOID_SUIT_CHOICES.includes(v)))) {
    throw new Error(`sichuan AI: view.ext 不是川式视图（缺 voidSuits），实为 ${JSON.stringify(view.ext)}`);
  }
  return view as SichuanView;
}

/** 本家定缺门（定缺到齐后才有打牌 / 响应决策；为 null 即调用时机错误，抛错） */
export function ownVoid(view: SichuanView): TileType {
  const v = view.ext.voidSuits[view.seat];
  if (v === null) throw new Error(`sichuan AI: seat ${view.seat} 尚未定缺，不能求定缺修正向听`);
  return v;
}

/** 和 winTile（荣和 / 自摸）的和牌事实 */
export function sichuanFactsFromView(view: SichuanView, winTile: TileType, win: 'tsumo' | 'ron'): SichuanWinFacts {
  return { voidSuit: ownVoid(view), win, winTile, melds: toTypeMelds(view.ownMelds), flags: NO_FLAGS };
}
