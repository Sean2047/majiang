// src/families/mahjong/flowers.ts —— 含花牌墙与补花原语（TASK-064 §1.0，DEC-238 ②）
//
// 原在 src/ruleset/macau/flowers.ts / init.ts（TASK-057）；台式（RT-T1 / RT-B1 / RT-B2）是第二个实现，按"只下沉逐行相同的辅助"
// 移到本层，函数体逐字搬运，签名由 MacauState 泛化为 MahjongState<C, X>。补花链的编排（港式花糊 / 过水 / 杠后链，台式碰杠链 / 留牌）
// 各规则集自写，不在本文件（M1：两份编排夹着不同的规则集状态，硬合成要加回调参数）。

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType, TILE_KIND_COUNT, TILES_PER_KIND, FLOWER_KIND_COUNT, flowerIdOf, typeOf } from './types.js';
import { MahjongState, WallState, wallRemaining } from './state.js';
import { GameEvent } from './actions.js';

/** [RH-T1][RT-T1] 144 张，未洗牌：34 种各 4 张 + 8 种花各 1 张（只占 copyOf===0 的 id 槽，ADR-024 G2） */
export function buildOrderedWall(): TileId[] {
  const tiles: TileId[] = [];
  for (let type = 0; type < TILE_KIND_COUNT; type++) {
    for (let copy = 0; copy < TILES_PER_KIND; copy++) tiles.push(type * TILES_PER_KIND + copy);
  }
  for (let f = 0; f < FLOWER_KIND_COUNT; f++) tiles.push(flowerIdOf(TILE_KIND_COUNT + f));
  return tiles;
}

/** 亮出一张花（该花不在手中）：flowers[seat] 追加、事件 FlowerRevealed（公开）；返回亮花前的花数 */
export function revealFlower<C, X>(state: MahjongState<C, X>, seat: Seat, tile: TileId, events: GameEvent[]): { state: MahjongState<C, X>; before: number } {
  const own = state.flowers?.[seat] ?? [];
  const flowers = state.hands.map((_, s): TileType[] => (s === seat ? [...own, typeOf(tile)] : (state.flowers?.[s] ?? [])));
  events.push({ t: 'FlowerRevealed', seat, tile, flowerCount: own.length + 1 });
  return { state: { ...state, flowers }, before: own.length };
}

/** [RH-T2][RT-T3] 从牌墙尾（liveTail）取一张：tiles[liveEnd]，liveEnd−−；调用方保证可摸张数 > 0 */
export function takeTail(wall: WallState): { wall: WallState; tile: TileId } {
  return { wall: { ...wall, liveEnd: wall.liveEnd - 1 }, tile: wall.tiles[wall.liveEnd] };
}

/** 配牌补花阶段的补牌：补回的花留在手中，等下一轮（RH-B1 / RT-B1）；可摸张数不足 ⇒ null */
export function dealReplacements<C, X>(state: MahjongState<C, X>, seat: Seat, owed: number, events: GameEvent[]): MahjongState<C, X> | null {
  let next = state;
  for (let i = 0; i < owed; i++) {
    if (wallRemaining(next.wall) <= 0) return null;
    const { wall, tile } = takeTail(next.wall);
    events.push({ t: 'ReplacementDrawn', seat, tile, wallRemaining: wallRemaining(wall) });
    next = { ...next, wall, hands: next.hands.map((h, s) => (s === seat ? [...h, tile] : h)) };
  }
  return next;
}
