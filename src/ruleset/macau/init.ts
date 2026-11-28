// src/ruleset/macau/init.ts —— 港式一局的初始化（TASK-057 §1.1）
//
// 牌集 144（34 种 × 4 + 8 种花 × 1，RH-T1）按 round seed 洗牌（与立直同一派生公式，families/mahjong/shuffle.ts；INV-B6/B10），
// 配牌 13 × 4、庄家再摸第 14 张（RH-T2），其余为活牌：正常摸牌取头部、补牌取尾部（liveTail）。
// init 只发牌，不补花：配牌补花（RH-B1）可能出现花糊机会（可放弃的选择点），由 Phase.Deal 的机械步推进（flowers.ts advanceDeal）。
// 布局数值一律来自 MACAU_WALL_LAYOUT（INV-D12）；座位数取自 setup.scores.length（INV-D1）。

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType } from '../../families/mahjong/types.js';
import { MACAU_WALL_LAYOUT, WallState, RiichiState, FuritenState } from '../../families/mahjong/state.js';
import { shuffleWall } from '../../families/mahjong/shuffle.js';
import { buildOrderedWall } from '../../families/mahjong/flowers.js';
import { MACAU_POINTS_BY_HAN } from './score.js';
import type { MacauRuleConfig, MacauState } from './types.js';

/** 港式一局的起始参数（Match 级状态在本局的快照，由环境层传入；港式无本场、无供托，RH-F3） */
export interface MacauRoundSetup {
  /** 派生自 matchSeed（EV-1.4），本函数只消费 */
  readonly seed: number;
  readonly dealer: Seat;
  readonly roundWind: TileType;
  readonly scores: readonly number[];
}

// buildOrderedWall（144 张含花，RH-T1）已下沉 families/mahjong/flowers.ts（TASK-064 §1.0），函数体逐字

/** 配置的定义域：番数须落在换算表内（RH-S1；超出时 macauPoints 会在结算时才抛，这里提前拒绝） */
function assertConfig(config: MacauRuleConfig): void {
  const maxHan = MACAU_POINTS_BY_HAN.length - 1;
  if (!Number.isInteger(config.hanCap) || config.hanCap < 0 || config.hanCap > maxHan) throw new Error(`macau: hanCap ${config.hanCap} 超出换算表 0–${maxHan}`);
  if (!Number.isInteger(config.minHan) || config.minHan < 0) throw new Error(`macau: minHan ${config.minHan} 非法`);
}

/** [RH-T4] 按 seed 洗牌后发牌；此后不再产生随机数（INV-B1） */
export function init(setup: MacauRoundSetup, config: MacauRuleConfig): MacauState {
  const tiles = buildOrderedWall();
  shuffleWall(tiles, setup.seed);
  return initFromWall(setup, config, tiles);
}

/**
 * 按给定牌序发牌（init 的确定性后半段；测试用它构造真实局面）。座位 s 拿 tiles[s × 13 …]，庄家另拿 tiles[dealtCount]，
 * 活牌为 [dealtCount + 1, total − 1]。局面从 Phase.Deal 开始（配牌补花）。
 */
export function initFromWall(setup: MacauRoundSetup, config: MacauRuleConfig, tiles: readonly TileId[]): MacauState {
  assertConfig(config);
  const layout = MACAU_WALL_LAYOUT;
  if (tiles.length !== layout.total) throw new Error(`macau: wall has ${tiles.length} tiles, layout expects ${layout.total}`);
  const seatCount = setup.scores.length;
  const handSize = layout.dealtCount / seatCount;
  const hands = setup.scores.map((_, seat) => tiles.slice(seat * handSize, (seat + 1) * handSize));
  hands[setup.dealer].push(tiles[layout.dealtCount]);
  const wall: WallState = { layout, tiles: [...tiles], drawHead: layout.dealtCount + 1, liveEnd: layout.total - 1, kanCount: 0, doraRevealed: 0 };
  const perSeat = <T>(f: () => T): T[] => setup.scores.map(f);
  return {
    wall,
    hands,
    melds: perSeat(() => []),
    discards: perSeat(() => []),
    phase: { t: 'Deal' },
    roundWind: setup.roundWind,
    dealer: setup.dealer,
    honba: 0,
    riichiSticks: 0,
    scores: [...setup.scores],
    riichi: perSeat((): RiichiState => ({ declared: false, isDouble: false, turnDeclared: -1, ippatsuAlive: false })),
    furiten: perSeat((): FuritenState => ({ bySelfDiscard: false, sameGoAround: false, permanent: false })),
    finished: perSeat(() => false),
    flowers: perSeat((): TileType[] => []),
    seed: setup.seed,
    turn: 0,
    config,
    ext: {
      passedRonTypes: perSeat((): TileType[] => []),
      pendingFlowerWin: null,
      flowerWinPassed: perSeat(() => false),
      dealFlowers: { seat: setup.dealer, owed: null },
      kanChain: null,
    },
  };
}
