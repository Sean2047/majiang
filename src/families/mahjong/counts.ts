// src/families/mahjong/counts.ts —— 状态模型 → D/Y 层输入的共用转换（TASK-056 §1.5，DEC-181 ⑥ / DEC-204 ▢-3）
//
// 原在 src/ruleset/riichi/winLegality.ts（TASK-003）；港式计分也要用，按"两边逐行相同的机制下沉 families"移到本层。
// 立直原处保留同名再导出，调用点不改。

import { TileId, TileCounts, Meld as TypesMeld, newCounts, typeOf } from './types.js';
import { Meld as StateMeld } from './state.js';

/** 暗手牌（TileId[]）→ TileCounts（42 长）。花牌不在暗手牌里（亮花后另放），故只有前 34 项非零 */
export function handCounts(hand: readonly TileId[]): TileCounts {
  const c = newCounts();
  for (const id of hand) c[typeOf(id)]++;
  return c;
}

/** 状态模型 Meld（TileId 实例 + 来源）→ D/Y 层 Meld（TileType 计数 + concealed，无来源）
 *  ★ 两个同名 Meld 的转换点集中在这里，其余文件一律通过本函数转换，不得各自手写。 */
export function toTypeMelds(melds: readonly StateMeld[]): TypesMeld[] {
  return melds.map((m) => ({
    kind: m.kind,
    concealed: m.concealed,
    tiles: m.tiles.map(typeOf),
  }));
}
