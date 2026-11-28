// src/ruleset/riichi/init.ts
// TASK-006 CREATES #1 — M1：RoundSetup / init 的真实实现（此前为 mappings.ts 内的 throw stub）
//
// 依据：RULESET_riichi_v0.1.md RS-T1-T4（发牌步骤全部【固定】，无规则口径分支）·
//       RS-F2（庄家摸第 14 张是独立步骤，不在 init 内完成）·
//       DATA_MODEL_v0.4.md DM-3.0-3.7（RoundSetup 形状、洗牌方案论证、PRNG 分流）·
//       ENVIRONMENT_v0.3.md EV-1.3/1.4（RoundSetup 字段来源、seed 派生链）
//
// ★ RoundSetup 迁到本文件——init() 是它唯一的消费者。mappings.ts re-export 供 replay.ts 等既有
//   导入点不变；不建立 init.ts → mappings.ts 的反向导入，避免 dependency-cruiser no-circular 判环。

import { TileId, TileType, RuleConfig, TILE_KIND_COUNT, TILES_PER_KIND } from '../../families/mahjong/types.js';
import { MahjongState, WallState, Phase, RiichiState, FuritenState, RIICHI_WALL_LAYOUT } from '../../families/mahjong/state.js';
import { Seat } from '../../platform/seat.js';
import { shuffleWall } from '../../families/mahjong/shuffle.js';

/** [DM-3.0][EV-1.3] Round 级初始化输入——Match 级状态在本局的快照，由环境层传入，不由 Round 自行产生 */
export interface RoundSetup {
  /** 派生自 matchSeed：hash(matchSeed, roundIndex)（EV-1.4），本函数只消费，不派生 */
  seed: number;
  dealer: Seat;
  roundWind: TileType;
  honba: number;
  riichiSticks: number;
  scores: number[];
  finished: boolean[];
}

// [INV-B6] 牌墙专用 PRNG 与 Fisher-Yates 已下沉 families/mahjong/shuffle.ts（TASK-057，DEC-209 ▢-7：港式同一派生公式），
// 函数体逐字搬运；PRNG 构造函数在该模块内仍不导出（结构性保证不变）。

/** [RS-T1] 136 张 TileId，34 种 × 4 张，未洗牌（花牌槽 34-41 不参与，本规则集「无花牌」） */
function buildOrderedWall(): TileId[] {
  const tiles: TileId[] = [];
  for (let type = 0; type < TILE_KIND_COUNT; type++) {
    for (let copy = 0; copy < TILES_PER_KIND; copy++) {
      tiles.push(type * TILES_PER_KIND + copy); // = typeOf/copyOf 的逆运算（types.ts）
    }
  }
  return tiles;
}

/**
 * [RS-T4][ADR-018] 构造全部牌 → 按 seed 洗牌 → 切分王牌 → 按座次分发 → 翻开宝牌指示牌。
 * 此后不再产生任何随机数（INV-B1）；`RIICHI_WALL_LAYOUT` 的六个索引常量全部来自 `layout`，
 * 不在此重写字面量（INV-D12）。`seatCount` 取自 `setup.scores.length`，不写字面量 4（INV-D1）。
 */
/**
 * [TASK-007][RS-M4/RS-K5] 两项配置目前只有单一取值被实现——非默认值在此显式抛错，不静默
 * 回退（呼应 `ADR-024` G1 A3「`replacementSource='liveTail'` 未实现须显式抛错」先例）。
 * 校验放在 `init()` 而非每个消费分支，是因为 config 在一个 Round 内不变，一次性拒绝
 * 比在每个调用点重复检查更早失败、更不容易漏检。
 */
function assertImplementedConfig(config: RuleConfig): void {
  if (config.multiRon !== 'headBump') {
    throw new Error(`RuleConfig.multiRon='${config.multiRon}' not implemented (only 'headBump')`);
  }
  if (config.kanDoraTiming !== 'afterDiscard') {
    throw new Error(`RuleConfig.kanDoraTiming='${config.kanDoraTiming}' not implemented (only 'afterDiscard')`);
  }
}

export function init(setup: RoundSetup, config: RuleConfig): MahjongState {
  assertImplementedConfig(config);
  const layout = RIICHI_WALL_LAYOUT;
  const tiles = buildOrderedWall();
  shuffleWall(tiles, setup.seed);

  const seatCount = setup.scores.length;
  const handSize = layout.dealtCount / seatCount;

  const hands: TileId[][] = [];
  const melds: MahjongState['melds'] = [];
  const discards: MahjongState['discards'] = [];
  const riichi: RiichiState[] = [];
  const furiten: FuritenState[] = [];
  for (let seat = 0; seat < seatCount; seat++) {
    hands.push(tiles.slice(seat * handSize, (seat + 1) * handSize));
    melds.push([]);
    discards.push([]);
    riichi.push({ declared: false, isDouble: false, turnDeclared: -1, ippatsuAlive: false });
    furiten.push({ bySelfDiscard: false, sameGoAround: false, permanent: false });
  }

  // [DM-3.1] drawHead = dealtCount：庄家第 14 张留给首个 Draw 阶段（RS-F2「配牌→庄家摸第 14 张」是两个步骤）
  const wall: WallState = {
    layout,
    tiles,
    drawHead: layout.dealtCount,
    liveEnd: layout.total - layout.deadWallSize - 1,
    kanCount: 0,
    doraRevealed: 1, // [RS-T2] 开局翻开宝牌指示牌 1 张
  };

  const phase: Phase = { t: 'Draw', seat: setup.dealer };

  return {
    wall,
    hands,
    melds,
    discards,
    phase,
    // [DM-4.0] Match 级状态在本局的快照，原样搬自 setup，局内不得直接修改
    roundWind: setup.roundWind,
    dealer: setup.dealer,
    honba: setup.honba,
    riichiSticks: setup.riichiSticks,
    scores: setup.scores.slice(),
    riichi,
    furiten,
    finished: setup.finished.slice(), // [ADR-024 G5] 并集预留，立直恒为默认值；voidSuit/flowers 保持 undefined（本规则集不用）
    seed: setup.seed,
    turn: 0,
    config,
    ext: undefined, // [ADR-033，TASK-055] 立直无规则集私有状态
  };
}
