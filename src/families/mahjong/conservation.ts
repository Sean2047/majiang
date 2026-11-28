// src/families/mahjong/conservation.ts
// TASK-001c CREATES #1 — INV-D4 牌的守恒律 · INV-B13 每次结算守恒（含供托池）
//
// 依据：DATA_MODEL_v0.4.md DM-3.1/3.2/3.3（牌墙分区）· DM-4.5（INV-D7）· DM-8.1（守恒律）·
//       ADR-030（INV-B13 校验式）· TASK-001c §1 Q1/Q3
//
// ★ 区间定义按 state.ts + kan.ts 的实际模型推导，不照抄 DM-8.1 草图（草图有两处缺陷，见 TASK-001c §0）：
//   ① 被鸣走的牌同时在牌河（calledBy 置位，INV-D7）与副露里——只数 calledBy === null 的牌河项；
//   ② 草图的 unreachableCount() 从未定义——本实现不需要它：「牌墙中尚未取出」恰为
//      [drawHead, liveEnd] ∪ [liveEnd+1, total) − 已摸岭上 [kanStart, kanStart+kanCount)，
//      被 liveEnd-- 吸收的活牌落在第二段里，仍计入（DM-3.3「守恒律仍成立」）。
// ★ 纯函数、不接入 δ（TASK-001c §4）：调用点是测试 / spike，S3 driver 的 debug 构建再接。

import { TileId, TileType, TILES_PER_KIND, TILE_COUNTS_LENGTH, typeOf, copyOf, isFlower, flowerIdOf } from './types.js';
import { MahjongState, Settlement, WallState, kanStart } from './state.js';

/** [RS-P2][ADR-030] 供托单位点数——一根立直棒的点数。INV-B13 校验式的系数 */
export const KYOUTAKU_UNIT_POINTS = 1000;

/** [ADR-024 G2] 花牌只有 copyOf===0 的那张进牌墙，每种实例数恒为 1 */
const FLOWER_INSTANCES = 1;

/** [DM-2.1] TileId 定义域上界（不含）：42 种 × 每种 4 个 id 槽 = 168 */
const TILE_ID_LIMIT = TILE_COUNTS_LENGTH * TILES_PER_KIND;

/**
 * [INV-D4] 牌的守恒律：wall.tiles 是合法牌集，且其中每个 TileId 恰好位于以下之一——
 * 牌墙未取出部分、hands[s]、melds[s].tiles、discards[s] 中 calledBy === null 的项、已亮花牌 flowers[s]。
 * 违规 throw，信息含 TileId 与所在区。O(layout.total)。
 * 补牌来源三种（DM-3.1）：deadWall（立直，岭上固定区）、liveTail（港 / 台，TASK-057 §1.5：摸牌端与补牌端共用一段活牌，
 * 补牌取 tiles[liveEnd] 后 liveEnd−−）与 liveHead（川式，TASK-071 F1：补牌就是从 drawHead 再摸一张，与正常摸牌同一指针）；
 * 后两者的牌墙未取出部分恰为 [drawHead, liveEnd]，共用同一放置区。
 * [TASK-083 §1.4][DEC-274 ▢-2 ①] extraZones：规则集可声明的额外区（按座位；血流的自摸和牌张，由 MahjongRuleModule.setAsideTiles 给出），
 * 每张记为 setAside[seat] 区；缺省（undefined）时行为与改前逐字相同。
 */
export function assertTileConservation(s: MahjongState<unknown, unknown>, extraZones?: readonly (readonly TileId[])[]): void {
  const L = s.wall.layout;
  const inWall = assertWallTileSet(s.wall.tiles, L.total);

  const where = new Map<TileId, string>();
  const place = (id: TileId, zone: string): void => {
    if (!inWall.has(id)) throw new Error(`INV-D4: tile ${id} in ${zone} is not in wall.tiles`);
    const prev = where.get(id);
    if (prev !== undefined) throw new Error(`INV-D4: tile ${id} in both ${prev} and ${zone}`);
    where.set(id, zone);
  };

  if (L.replacementSource === 'deadWall') placeDeadWallLayout(s.wall, place);
  else placeLiveTailLayout(s.wall, place); // liveTail 与 liveHead（TASK-071 §1.0）
  s.hands.forEach((h, seat) => h.forEach((id) => place(id, `hands[${seat}]`)));
  s.melds.forEach((ms, seat) => ms.forEach((m, k) => m.tiles.forEach((id) => place(id, `melds[${seat}][${k}]`))));
  s.discards.forEach((ds, seat) =>
    ds.forEach((d, k) => {
      if (d.calledBy === null) place(d.tile, `discards[${seat}][${k}]`); // INV-D7：被鸣牌以副露为准
    })
  );
  // 已亮花牌（港 / 台，TASK-057）：flowers 记 TileType，花牌只有 copyOf===0 那一张（ADR-024 G2），id 由 flowerIdOf 还原
  s.flowers?.forEach((fs, seat) => fs.forEach((t, k) => place(flowerIdOf(t), `flowers[${seat}][${k}]`)));
  extraZones?.forEach((zs, seat) => zs.forEach((id, k) => place(id, `setAside[${seat}][${k}]`)));

  if (where.size !== L.total) {
    const missing = s.wall.tiles.filter((id) => !where.has(id));
    throw new Error(`INV-D4: ${missing.length} tile(s) located nowhere: ${missing.slice(0, 8).join(',')}${missing.length > 8 ? ',…' : ''}`);
  }
}

/** wall.tiles 本身：长度、定义域、无重复、每种实例数（花牌 1 张、其余 4 张）。返回 id 集合 */
function assertWallTileSet(tiles: readonly TileId[], total: number): Set<TileId> {
  if (tiles.length !== total) throw new Error(`INV-D4: wall.tiles.length ${tiles.length} ≠ layout.total ${total}`);
  const inWall = new Set<TileId>();
  const perType = new Map<TileType, number>();
  for (const id of tiles) {
    if (!Number.isInteger(id) || id < 0 || id >= TILE_ID_LIMIT) throw new Error(`INV-D4: tile ${id} out of range in wall.tiles`);
    if (inWall.has(id)) throw new Error(`INV-D4: tile ${id} duplicated in wall.tiles`);
    inWall.add(id);
    const t = typeOf(id);
    if (isFlower(t) && copyOf(id) !== 0) throw new Error(`INV-D4: flower tile ${id} has copyOf ≠ 0`);
    perType.set(t, (perType.get(t) ?? 0) + 1);
  }
  for (const [t, n] of perType) {
    const expected = isFlower(t) ? FLOWER_INSTANCES : TILES_PER_KIND;
    if (n !== expected) throw new Error(`INV-D4: type ${t} has ${n} instances in wall.tiles, expected ${expected}`);
  }
  return inWall;
}

/** deadWall（立直）：指针合法性 + 「牌墙中尚未取出」＝[drawHead, liveEnd] ∪ [liveEnd+1, total) − 已摸岭上 */
function placeDeadWallLayout(w: WallState, place: (id: TileId, zone: string) => void): void {
  const L = w.layout;
  const ks = kanStart(L);
  if (w.kanCount < 0 || w.kanCount > L.replacementSlots) throw new Error(`INV-D4: kanCount ${w.kanCount} out of [0, ${L.replacementSlots}]`);
  if (w.drawHead < 0 || w.drawHead > w.liveEnd + 1) throw new Error(`INV-D4: drawHead ${w.drawHead} beyond liveEnd+1 ${w.liveEnd + 1}`);
  // DM-3.1 init：liveEnd = total − deadWallSize − 1；DM-3.2 每次岭上摸牌 liveEnd−−（王牌吸收一张活牌）
  const expectedLiveEnd = L.total - L.deadWallSize - 1 - w.kanCount;
  if (w.liveEnd !== expectedLiveEnd) throw new Error(`INV-D4: liveEnd ${w.liveEnd} ≠ ${expectedLiveEnd} (kanCount ${w.kanCount})`);

  for (let i = w.drawHead; i <= w.liveEnd; i++) place(w.tiles[i], `wall.live[${i}]`);
  for (let i = w.liveEnd + 1; i < L.total; i++) {
    if (i >= ks && i < ks + w.kanCount) continue; // 已摸岭上
    place(w.tiles[i], `wall.dead[${i}]`);
  }
}

/** liveTail（港 / 台）与 liveHead（川式）：无王牌区、不经岭上槽（kanCount 恒 0）；[0, drawHead) 已从头部摸走、(liveEnd, total) 已从尾部补走，未取出部分恰为 [drawHead, liveEnd] */
function placeLiveTailLayout(w: WallState, place: (id: TileId, zone: string) => void): void {
  const L = w.layout;
  if (L.deadWallSize !== 0 || w.kanCount !== 0) throw new Error(`INV-D4: ${L.replacementSource} layout has deadWallSize ${L.deadWallSize} / kanCount ${w.kanCount} (expected 0)`);
  if (w.liveEnd > L.total - 1) throw new Error(`INV-D4: liveEnd ${w.liveEnd} beyond total−1 ${L.total - 1}`);
  if (w.drawHead < 0 || w.drawHead > w.liveEnd + 1) throw new Error(`INV-D4: drawHead ${w.drawHead} beyond liveEnd+1 ${w.liveEnd + 1}`);
  for (let i = w.drawHead; i <= w.liveEnd; i++) place(w.tiles[i], `wall.live[${i}]`);
}

/**
 * [INV-B13][ADR-030] 每次结算守恒（含供托池）：Σ x.delta + kyoutakuDelta × KYOUTAKU_UNIT_POINTS == 0。
 * kyoutakuDelta 由调用方给出（冻结的 Settlement 类型不含该信息）：
 * 和了结算回收供托 = −riichiSticks；其余结算 = 0。
 */
export function assertSettlementBalanced(x: Settlement, kyoutakuDelta: number): void {
  const sum = x.delta.reduce((a, b) => a + b, 0);
  const residual = sum + kyoutakuDelta * KYOUTAKU_UNIT_POINTS;
  if (residual !== 0) {
    throw new Error(`INV-B13: settlement(kind=${x.kind}, at=${x.at}) Σdelta ${sum} + kyoutakuDelta ${kyoutakuDelta}×${KYOUTAKU_UNIT_POINTS} = ${residual} ≠ 0`);
  }
}

/**
 * [INV-B12][TASK-012 §1.4] 点数守恒：一场结束后 Σ(scores[seat]−startPoints) + riichiSticks×1000 == 0。
 *
 * ★ 签名偏离 docs/tasks/TASK-012-driver-selfplay.md §3 MODIFIES #2 的字面写法（原文设想
 * `assertMatchScoreConservation(match: MatchState): void`）——`MatchState` 定义在
 * src/ruleset/riichi/match.ts（ruleset 层），若在本文件（families 层）import 它，会触发
 * .dependency-cruiser.cjs 的 `families-only-platform` 规则（families 只能依赖 platform，
 * ADR-003；`tsPreCompilationDeps: true` 下类型级 import 同样计入）。改为只接收三个原始字段
 * （调用方 src/headless/driver.ts 从 MatchState 解构后传入），校验式与 §1.4 定义逐字一致，
 * 不改变判据内容，只是让实现遵守既有层边界（P13.1 Tier 2 的架构边界优先于 Task 规格的字面签名）。
 */
export function assertMatchScoreConservation(scores: readonly number[], startPoints: number, riichiSticks: number): void {
  const sum = scores.reduce((a, b) => a + b, 0) - startPoints * scores.length + riichiSticks * KYOUTAKU_UNIT_POINTS;
  if (sum !== 0) {
    throw new Error(`INV-B12: Σ(scores−startPoints) ${sum - riichiSticks * KYOUTAKU_UNIT_POINTS} + riichiSticks ${riichiSticks}×${KYOUTAKU_UNIT_POINTS} = ${sum} ≠ 0`);
  }
}

/**
 * [INV-B12][TASK-057b §1.4] 规则无关口径的整场点数守恒：Σ终局分 + 残留供托 × 1000 ＝ Σ起始分 + 起始供托 × 1000。
 * 起始分与起始供托取首局局面（由各规则集的 createMatch 产出，不读 config.startPoints——港式起始 0、无供托），
 * 残留供托取末局 RoundEnded.riichiSticks。起始分各家相同、起始供托 0 时与 assertMatchScoreConservation 同式。
 */
export function assertMatchPointsConserved(startScores: readonly number[], startSticks: number, finalScores: readonly number[], residualSticks: number): void {
  const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
  const before = sum(startScores) + startSticks * KYOUTAKU_UNIT_POINTS;
  const after = sum(finalScores) + residualSticks * KYOUTAKU_UNIT_POINTS;
  if (before !== after) {
    throw new Error(`INV-B12: Σ终局分 ${sum(finalScores)} + 残留供托 ${residualSticks}×${KYOUTAKU_UNIT_POINTS} = ${after} ≠ Σ起始分 ${sum(startScores)} + 起始供托 ${startSticks}×${KYOUTAKU_UNIT_POINTS} = ${before}`);
  }
}
