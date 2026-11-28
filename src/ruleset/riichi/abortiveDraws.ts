// src/ruleset/riichi/abortiveDraws.ts
// TASK-003 CREATES #4 — E7-E8：九种九牌、三家和了
//
// 依据：RULESET_riichi_v0.1.md §11(RS-D2)
//
// 【MVP 范围,RS-D2 表】只实现九种九牌 + 三家和了；四风连打/四家立直/四杠散了明确延后（TD-R2），
// 不得因为"顺手就写了"而加入本文件（P-1，范围蔓延）。

import { TileId, TileType, typeOf, isTerminalOrHonor } from '../../families/mahjong/types.js';
import { Seat } from '../../platform/seat.js';
import { isFirstGoAround, noCallsYet } from './winLegality.js';
import { MahjongState } from '../../families/mahjong/state.js';

// ─────────────────────────────────────────────────────────────────────────
// E7　九种九牌（RS-D2）—— 首巡、无鸣牌、手中幺九牌种 ≥9；可选动作，不强制
// ─────────────────────────────────────────────────────────────────────────

/** 手牌中幺九牌的**种类数**（去重，非张数）——RS-D2 门槛判据 */
export function terminalHonorKindCount(hand: readonly TileId[]): number {
  const kinds = new Set<TileType>();
  for (const id of hand) {
    const t = typeOf(id);
    if (isTerminalOrHonor(t)) kinds.add(t);
  }
  return kinds.size;
}

/** [RS-D2][TASK-007] `AbortNineTerminals` 是否合法——四条件合取（含 `RuleConfig.abortiveDraws` 是否启用本项，`TD-A12` 已关闭），缺一不可 */
export function canDeclareKyuushuKyuuhai(state: MahjongState, seat: Seat, hand14: readonly TileId[]): boolean {
  return (
    state.config.abortiveDraws.includes('kyuushuKyuuhai') &&
    isFirstGoAround(state, seat) &&
    noCallsYet(state) &&
    terminalHonorKindCount(hand14) >= 9
  );
}

// ─────────────────────────────────────────────────────────────────────────
// E8　三家和了（RS-D2、RS-M4）—— 与 multiRon 配置无关，三家同时可和直接流局
// ─────────────────────────────────────────────────────────────────────────

/** [RS-D2][RS-M4][TASK-007] 同一张打牌上，可荣和的座位达到 3 家（或以上）即三家和了流局，不走头跳分配。
 *  是否启用本判定由调用方按 `RuleConfig.abortiveDraws` 是否含 `'sanchahou'` 决定（本函数自身不接 config，保持纯函数）。 */
export function checkSanchahou(ronSeats: readonly Seat[]): boolean {
  return ronSeats.length >= 3;
}
