// src/ruleset/taiwan/init.ts —— 台式一局的初始化（TASK-064 §1.1）
//
// 牌集 144（34 种 × 4 + 8 种花 × 1，RT-T1）按 round seed 洗牌（families/mahjong/shuffle.ts，同立直 / 港式；INV-B6/B10），
// 配牌 16 × 4、庄家开门再摸第 65 张（RT-T2），其余为活牌：正常摸牌取头部、补牌取尾部（liveTail），留牌 16 永不摸到。
// 骰定开门（RT-T3 / RT-T4，TW-04）：掷骰另用专用 PRNG 实例（rollDice，DEC-238 ③），开门在 init 内决定，此后不再产生随机数（INV-B1）。
// init 只发牌，不补花：配牌补花（RT-B1）由 Phase.Deal 的机械步推进（flowers.ts advanceDeal）。
// 布局数值一律来自 TAIWAN_WALL_LAYOUT（INV-D12）；座位数取自 setup.scores.length（INV-D1）。

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType } from '../../families/mahjong/types.js';
import { TAIWAN_WALL_LAYOUT, WallState, RiichiState, FuritenState } from '../../families/mahjong/state.js';
import { rollDice, shuffleWall } from '../../families/mahjong/shuffle.js';
import { buildOrderedWall } from '../../families/mahjong/flowers.js';
import { taiwanDealerHan } from './settle.js';
import type { TaiwanRuleConfig, TaiwanState } from './types.js';

/** 台式一局的起始参数（Match 级状态在本局的快照，由环境层传入；honba 存连庄次数 n，RT-F3 / §0.5.1） */
export interface TaiwanRoundSetup {
  /** 派生自 matchSeed（EV-1.4），本函数只消费 */
  readonly seed: number;
  readonly dealer: Seat;
  readonly roundWind: TileType;
  readonly scores: readonly number[];
  /** 连庄次数 n（0 … TAIWAN_LIANZHUANG_CAP） */
  readonly honba: number;
}

/** [RT-T3] 掷骰颗数（DEC-238 ③） */
export const TAIWAN_DICE_COUNT = 3;

/** [RT-T3][TW-04] 开门座位：从庄家数起、庄家为 1，数到骰点和（【自定】，DEC-238 ③） */
export function eastSeatFromDice(dealer: Seat, diceSum: number, seatCount: number): Seat {
  return (dealer + diceSum - 1) % seatCount;
}

/** 配置的定义域：底与每台为非负整数（RT-S2） */
function assertSetup(setup: TaiwanRoundSetup, config: TaiwanRuleConfig): void {
  if (!Number.isInteger(config.base) || config.base < 0) throw new Error(`taiwan: base ${config.base} 非法`);
  if (!Number.isInteger(config.perHan) || config.perHan < 0) throw new Error(`taiwan: perHan ${config.perHan} 非法`);
  taiwanDealerHan(setup.honba); // n 超出 0–10 即抛（TW-03）
}

/** [RT-T4] 按 seed 洗牌、掷骰定开门后发牌；此后不再产生随机数（INV-B1） */
export function init(setup: TaiwanRoundSetup, config: TaiwanRuleConfig): TaiwanState {
  const tiles = buildOrderedWall();
  shuffleWall(tiles, setup.seed);
  const diceSum = rollDice(setup.seed, TAIWAN_DICE_COUNT).reduce((a, b) => a + b, 0);
  return initFromWall(setup, config, tiles, eastSeatFromDice(setup.dealer, diceSum, setup.scores.length));
}

/**
 * 按给定牌序与开门座位发牌（init 的确定性后半段；测试用它构造真实局面）。座位 s 拿 tiles[s × 16 …]，庄家另拿 tiles[dealtCount]，
 * 活牌为 [dealtCount + 1, total − 1]，可摸 ＝ 活牌 − 留牌。局面从 Phase.Deal 开始（配牌补花）。
 */
export function initFromWall(setup: TaiwanRoundSetup, config: TaiwanRuleConfig, tiles: readonly TileId[], eastSeat: Seat): TaiwanState {
  assertSetup(setup, config);
  const layout = TAIWAN_WALL_LAYOUT;
  if (tiles.length !== layout.total) throw new Error(`taiwan: wall has ${tiles.length} tiles, layout expects ${layout.total}`);
  const seatCount = setup.scores.length;
  if (!Number.isInteger(eastSeat) || eastSeat < 0 || eastSeat >= seatCount) throw new Error(`taiwan: eastSeat ${eastSeat} 非法`);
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
    honba: setup.honba,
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
      eastSeat,
      passWater: perSeat(() => null),
      lastDiscardType: perSeat(() => null),
      passedPonTypes: perSeat((): TileType[] => []),
      chain: null,
      dealFlowers: { seat: setup.dealer, owed: null },
    },
  };
}
