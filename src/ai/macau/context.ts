// src/ai/macau/context.ts —— 港式视图 → 和牌语境（TASK-058 §1.3）
//
// 只读 MahjongPlayerView<MacauViewExt>（INV-A2）：座位、庄家、风位、本家副露、本家亮花、规则门槛均为视图字段。
// 15 个语境标志一律取 false（保守，同立直 value.ts winContextFromView：海底 / 杠上 / 天地人糊等不计入估值）。

import type { TileType } from '../../families/mahjong/types.js';
import { typeOf } from '../../families/mahjong/types.js';
import type { MahjongPlayerView } from '../../families/mahjong/view.js';
import { DEFAULT_MACAU_CONFIG, type MacauViewExt } from '../../ruleset/macau/types.js';
import { MACAU_WIN_FLAGS, type MacauWinContext, type MacauWinFlag } from '../../ruleset/macau/winContext.js';

export type MacauView = MahjongPlayerView<MacauViewExt>;

const NO_FLAGS = Object.fromEntries(MACAU_WIN_FLAGS.map((f) => [f, false])) as Record<MacauWinFlag, boolean>;

/**
 * 港式工具包的入口收窄：view.ext 须带 passedRonTypes 与 rule（港式 π 的形状，TASK-058 ▢-5），否则抛错——
 * 立直视图误入港式工具包即实现缺陷，不是可恢复路径。
 */
export function macauView(view: MahjongPlayerView<unknown>): MacauView {
  const ext = view.ext as Partial<MacauViewExt> | undefined;
  if (!ext || !Array.isArray(ext.passedRonTypes) || !ext.rule || !Number.isInteger(ext.rule.minHan) || !Number.isInteger(ext.rule.hanCap)) {
    throw new Error(`macau AI: view.ext 不是港式视图（缺 passedRonTypes / rule），实为 ${JSON.stringify(view.ext)}`);
  }
  return view as MacauView;
}

/** 本家副露 → 港式副露（按形成先后；from ＝ fromSeat，暗杠 null） */
function meldsOf(view: MacauView): MacauWinContext['melds'] {
  return view.ownMelds.map((m) => ({ kind: m.kind, concealed: m.concealed, tiles: m.tiles.map(typeOf), from: m.fromSeat }));
}

/** 和 winTile（荣和 / 自摸）的语境；from 取 null（包牌与估值无关） */
export function macauContextFromView(view: MacauView, winTile: TileType, win: 'tsumo' | 'ron'): MacauWinContext {
  return {
    seat: view.seat,
    dealer: view.dealer,
    seatWind: view.seatWinds[view.seat],
    roundWind: view.roundWind,
    win,
    from: null,
    winTile,
    melds: meldsOf(view),
    flowers: view.flowers[view.seat],
    flags: NO_FLAGS,
    config: { ...DEFAULT_MACAU_CONFIG, minHan: view.ext.rule.minHan, hanCap: view.ext.rule.hanCap },
  };
}
