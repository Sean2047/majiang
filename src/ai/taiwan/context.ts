// src/ai/taiwan/context.ts —— 台式视图 → 和牌事实（TASK-066 §1.2 / §1.3）
//
// 只读 MahjongPlayerView<TaiwanViewExt>（INV-A2）：座位、庄家、门风（台式 π 已按骰定开门给出）、圈风、本家副露、本家亮花均为视图字段。
// 8 个语境标志一律取 false（保守，同立直 / 港式：海底 / 杠上 / 天地胡等不计入估值）；from 取 null（台式计台不读供牌者）。

import type { TileType } from '../../families/mahjong/types.js';
import { toTypeMelds } from '../../families/mahjong/counts.js';
import type { MahjongPlayerView } from '../../families/mahjong/view.js';
import type { TaiwanViewExt } from '../../ruleset/taiwan/types.js';
import { TAIWAN_WIN_FLAGS, type TaiwanWinFacts, type TaiwanWinFlag } from '../../ruleset/taiwan/winContext.js';

export type TaiwanView = MahjongPlayerView<TaiwanViewExt>;

const NO_FLAGS = Object.fromEntries(TAIWAN_WIN_FLAGS.map((f) => [f, false])) as Record<TaiwanWinFlag, boolean>;

/**
 * 台式工具包的入口收窄：view.ext 须为对象且 passWater 为 null 或整数数组（台式 π 的形状，TASK-064 §1.6），否则抛错——
 * 立直 / 港式视图误入台式工具包即实现缺陷，不是可恢复路径。
 */
export function taiwanView(view: MahjongPlayerView<unknown>): TaiwanView {
  const ext = view.ext as Partial<TaiwanViewExt> | null | undefined;
  const pw = typeof ext === 'object' && ext !== null && 'passWater' in ext ? ext.passWater : undefined;
  if (!(pw === null || (Array.isArray(pw) && pw.every(Number.isInteger)))) {
    throw new Error(`taiwan AI: view.ext 不是台式视图（缺 passWater），实为 ${JSON.stringify(view.ext)}`);
  }
  return view as TaiwanView;
}

/** 和 winTile（荣和 / 自摸）的和牌事实 */
export function taiwanFactsFromView(view: TaiwanView, winTile: TileType, win: 'tsumo' | 'ron'): TaiwanWinFacts {
  return {
    seat: view.seat,
    dealer: view.dealer,
    seatWind: view.seatWinds[view.seat],
    roundWind: view.roundWind,
    win,
    from: null,
    winTile,
    melds: toTypeMelds(view.ownMelds),
    flowers: view.flowers[view.seat],
    flags: NO_FLAGS,
  };
}
