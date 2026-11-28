// src/ruleset/sichuan/xueliuCore.ts —— 血流成河（规则集 xueliu）的局内辅助：判别、和牌记录、锁牌家的 L、自摸和牌张存放区（TASK-083 §1.1–§1.4）
//
// 血流与血战共用 ruleset/sichuan 的一局引擎（DEC-270 ②）；两者只差"和后去留"及其带来的收付、结束与行牌口径（RULESET_sc v0.2 §15）。
// 判别只经 isXueliu（ext.xueliu 存在即血流，DEC-274 ▢-4）；血战路径从不出现该键。
// 本文件只依赖族层与 types / score（不 import mappings / finish，免循环）。
// 依据：RULESET_sc_v0.1.md RC-L1 / L2 / L5 · DEC-274 ▢-2 / ▢-3 · DEC-031 ② · ADR-014 · INV-B5

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType, Meld, typeOf } from '../../families/mahjong/types.js';
import type { Meld as StateMeld } from '../../families/mahjong/state.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { sichuanWaits } from './score.js';
import type { SichuanState, XueliuWin } from './types.js';

/** [DEC-274 ▢-4] 是否血流局面（全文件只经这一个函数判） */
export const isXueliu = (state: SichuanState): boolean => state.ext.xueliu !== undefined;

/** 座位 seat 本盘的和牌记录（血战恒空） */
export const winsOf = (state: SichuanState, seat: Seat): readonly XueliuWin[] => state.ext.xueliu?.wins[seat] ?? [];

/** [RC-L2] 锁牌家 ＝ 血流中本盘和过至少一次的座位 */
export const isLocked = (state: SichuanState, seat: Seat): boolean => winsOf(state, seat).length > 0;

/** 把川式局面标记为血流（xueliuModule.init 与测试辅助用）：写入空的和牌记录 */
export function asXueliu(state: SichuanState): SichuanState {
  return { ...state, ext: { ...state.ext, xueliu: { wins: state.hands.map((): XueliuWin[] => []) } } };
}

/**
 * [DEC-274 ▢-2 ①] 自摸和牌张的存放区（按座位）：和牌记录中 from === null 的 tile。血战返回 undefined（族层守恒行为与改前逐字相同）。
 * 供 MahjongRuleModule.setAsideTiles 与 roundKit.checkStep 传给 assertTileConservation。
 */
export function xueliuSetAside(state: SichuanState): readonly (readonly TileId[])[] | undefined {
  const x = state.ext.xueliu;
  if (x === undefined) return undefined;
  return x.wins.map((ws) => ws.filter((w) => w.from === null).map((w) => w.tile));
}

/** 锁定手牌的待牌集合（RC-D3 口径，第五张不算，同血战流局查叫 sichuanWaits） */
export function lockWaits(hand: readonly TileId[], melds: readonly StateMeld[]): TileType[] {
  return sichuanWaits(handCounts(hand), toTypeMelds(melds));
}

const sameSet = (a: readonly TileType[], b: readonly TileType[]): boolean => a.length === b.length && a.every((t) => b.includes(t));

/**
 * [RC-L5][SC-19 ①] 锁牌家用"摸到的那张 / 他家舍牌"开暗杠或直杠：锁定手牌里该牌种恰 3 张，且开杠后待牌集合不变。
 * （锁定手牌里原有的四张不得开杠——调用方只对摸到 / 舍出的牌种问；加杠见 lockedAddedKanKeepsWaits。）
 * @param locked 锁定手牌（13 张口径的暗手，不含摸到的那张）
 */
export function lockedKanKeepsWaits(locked: readonly TileId[], melds: readonly StateMeld[], type: TileType): boolean {
  const own = locked.filter((id) => typeOf(id) === type);
  if (own.length !== 3) return false;
  const before = lockWaits(locked, melds);
  const rest = locked.filter((id) => typeOf(id) !== type);
  const kan: Meld = { kind: 'kan', concealed: false, tiles: [type, type, type, type] };
  const after = sichuanWaits(handCounts(rest), [...toTypeMelds(melds), kan]);
  return sameSet(before, after);
}

/**
 * [RC-L5 ②][REVIEW-TASK-083 W1，开发者 2026-11-11 裁定 ①] 锁牌家用摸到的第四张加杠：须已有该牌种的碰，且加杠后待牌集合不变。
 * 锁定手牌不动，但该牌种持有数 3 → 4，按 RC-D3（第五张不算待牌）它可能退出待牌集合——与暗杠 / 直杠同口径比较。
 * @param locked 锁定手牌（13 张口径的暗手，不含摸到的那张）
 */
export function lockedAddedKanKeepsWaits(locked: readonly TileId[], melds: readonly StateMeld[], type: TileType): boolean {
  const typed = toTypeMelds(melds);
  const k = typed.findIndex((m) => m.kind === 'pon' && m.tiles[0] === type);
  if (k < 0) return false;
  const kan: Meld = { kind: 'kan', concealed: false, tiles: [type, type, type, type] };
  const after = sichuanWaits(handCounts(locked), typed.map((m, j) => (j === k ? kan : m)));
  return sameSet(lockWaits(locked, melds), after);
}
