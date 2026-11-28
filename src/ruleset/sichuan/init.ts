// src/ruleset/sichuan/init.ts —— 川式一局的初始化（TASK-071 §1.1）
//
// 牌集 108（万筒条 27 种 × 4，RC-T1）按 round seed 洗牌（families/mahjong/shuffle.ts，同三套；INV-B6/B10），
// 配牌 13 × 4、庄家另拿第 14 张（RC-T2，局前阶段之前发），其余 55 张为可摸牌；正常摸牌与杠后补牌同取首部（liveHead，SC-15 ①）。
// 换牌方向（RC-C1，DEC-257 ▢-3）：复用族层 rollDice(seed, 1)——1–2 交下家、3–4 交上家、5–6 交对家；方向在 init 内定，此后不再产生随机数（INV-B1）。
// 局面从 Phase.Collect{SwapThree} 开始（RC-F2）；布局数值一律来自 SICHUAN_WALL_LAYOUT（INV-D12），座位数取自 setup.scores.length（INV-D1）。

import type { Seat } from '../../platform/seat.js';
import { TileId, TileType, TILES_PER_KIND } from '../../families/mahjong/types.js';
import { SICHUAN_WALL_LAYOUT, WallState, RiichiState, FuritenState } from '../../families/mahjong/state.js';
import { rollDice, shuffleWall } from '../../families/mahjong/shuffle.js';
import type { SichuanRuleConfig, SichuanState, SwapDirection } from './types.js';

/** 川式一局的起始参数（Match 级状态在本局的快照，由环境层传入） */
export interface SichuanRoundSetup {
  /** 派生自 matchSeed（EV-1.4），本函数只消费 */
  readonly seed: number;
  readonly dealer: Seat;
  readonly scores: readonly number[];
}

/** 东风的 TileType（族层编码 27–30 ＝ 东南西北，编码事实）：川式不计圈风，roundWind 恒取东 */
const EAST: TileType = 27;

/** [RC-C1][DEC-257 ▢-3] 骰点 → 换牌方向：1–2 交下家、3–4 交上家、5–6 交对家（三向各 1/3） */
export function swapDirectionFromDie(die: number): SwapDirection {
  if (die <= 2) return 'toNext';
  return die <= 4 ? 'toPrev' : 'toOpposite';
}

/** [RC-C1] 座位 from 交出的三张到哪个座位 */
export function swapTarget(from: Seat, direction: SwapDirection, seatCount: number): Seat {
  const offset = direction === 'toNext' ? 1 : direction === 'toPrev' ? seatCount - 1 : seatCount / 2;
  return (from + offset) % seatCount;
}

/**
 * [RC-T1] 108 张有序牌墙：牌种 0 … total / TILES_PER_KIND − 1（万 0–8、筒 9–17、条 18–26）各 TILES_PER_KIND 张，按 id 升序。
 * typeOf(id) ＝ id ÷ TILES_PER_KIND 取整（编码事实），故 id 0 … total − 1 恰为这 27 种各 4 张。
 */
export function buildSichuanWall(): TileId[] {
  return Array.from({ length: (SICHUAN_WALL_LAYOUT.total / TILES_PER_KIND) * TILES_PER_KIND }, (_, id) => id);
}

/** 配置的定义域：底分为正整数，封顶为 null 或正整数（RC-S1） */
function assertConfig(config: SichuanRuleConfig): void {
  if (!Number.isInteger(config.base) || config.base <= 0) throw new Error(`sichuan: base ${config.base} 非法`);
  if (config.hanCap !== null && (!Number.isInteger(config.hanCap) || config.hanCap < 1)) throw new Error(`sichuan: hanCap ${config.hanCap} 非法`);
}

/** [RC-T3] 按 seed 洗牌、掷骰定换牌方向后发牌；此后不再产生随机数（INV-B1） */
export function init(setup: SichuanRoundSetup, config: SichuanRuleConfig): SichuanState {
  const tiles = buildSichuanWall();
  shuffleWall(tiles, setup.seed);
  return initFromWall(setup, config, tiles, swapDirectionFromDie(rollDice(setup.seed, 1)[0]));
}

/**
 * 按给定牌序与换牌方向发牌（init 的确定性后半段；测试用它构造真实局面）。座位 s 拿 tiles[s × 13 …]，庄家另拿 tiles[dealtCount]；
 * drawHead ＝ dealtCount + 1、liveEnd ＝ total − 1（初始可摸 55）。局面从 Collect{SwapThree} 开始，pending ＝ 从庄家起按轮序的四家。
 */
export function initFromWall(setup: SichuanRoundSetup, config: SichuanRuleConfig, tiles: readonly TileId[], swapDirection: SwapDirection): SichuanState {
  assertConfig(config);
  const layout = SICHUAN_WALL_LAYOUT;
  if (tiles.length !== layout.total) throw new Error(`sichuan: wall has ${tiles.length} tiles, layout expects ${layout.total}`);
  if (tiles.some((id) => !Number.isInteger(id) || id < 0 || id >= layout.total)) throw new Error('sichuan: wall contains tiles outside the 108 suit tiles');
  const seatCount = setup.scores.length;
  const handSize = layout.dealtCount / seatCount;
  const hands = setup.scores.map((_, seat) => tiles.slice(seat * handSize, (seat + 1) * handSize));
  hands[setup.dealer].push(tiles[layout.dealtCount]);
  const wall: WallState = { layout, tiles: [...tiles], drawHead: layout.dealtCount + 1, liveEnd: layout.total - 1, kanCount: 0, doraRevealed: 0 };
  const perSeat = <T>(f: () => T): T[] => setup.scores.map(f);
  const order = setup.scores.map((_, k) => (setup.dealer + k) % seatCount);
  return {
    wall,
    hands,
    melds: perSeat(() => []),
    discards: perSeat(() => []),
    phase: { t: 'Collect', kind: 'SwapThree', pending: order, declared: [] },
    roundWind: EAST,
    dealer: setup.dealer,
    honba: 0,
    riichiSticks: 0,
    scores: [...setup.scores],
    riichi: perSeat((): RiichiState => ({ declared: false, isDouble: false, turnDeclared: -1, ippatsuAlive: false })),
    furiten: perSeat((): FuritenState => ({ bySelfDiscard: false, sameGoAround: false, permanent: false })),
    finished: perSeat(() => false),
    voidSuit: perSeat((): TileType | null => null),
    seed: setup.seed,
    turn: 0,
    config,
    ext: { swapDirection, swaps: null, settlementLog: [], finishOrder: [], firstWin: null, chain: null },
  };
}
