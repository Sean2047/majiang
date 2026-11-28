// src/families/mahjong/shuffle.ts —— 牌墙洗牌（TASK-057 §1.1/§1.5，DEC-209 ▢-7）
//
// 原在 src/ruleset/riichi/init.ts（TASK-006）；港式"与立直同一派生公式"（TASK-057 §1.1），按"只下沉逐行相同的辅助"移到本层，
// mulberry32 / shuffle 函数体逐字搬运。[INV-B6]"专用实例、不与其他用途共用"的结构性保证不变：PRNG 构造函数
// 仍不导出，只导出"按 seed 就地洗一副牌"这一个用途——每次调用新建一个实例，用完即弃，模块外取不到。
// [TASK-064 §1.1，DEC-238 ③] 第二个用途：台式骰定开门（rollDice）。另起一个专用实例（种子 ＝ round seed 加固定盐），不与洗牌共用序列。

import { TileId } from './types.js';

/**
 * [INV-B6] 牌墙专用 PRNG（mulberry32：单 32 位状态、乘法混合，无第三方依赖）。
 * 不导出——"专用实例、不与其他用途共用"在本模块内靠"这个构造函数在模块外不可达"做结构性保证
 * （M2 自检，非运行时脚本；第二个真实消费者——港式——出现后按 M1 下沉到本层，TASK-057）。
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** [RS-T4] Fisher-Yates，就地打乱——均匀随机置换，是 DM-3.6 等价性论证的前提 */
function shuffle<T>(arr: T[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

/** [RS-T4][RH-T4][INV-B6] 按 round seed 就地洗牌：专用 PRNG 实例（不导出）+ Fisher-Yates；init 之后不再产生随机数（INV-B1） */
export function shuffleWall(tiles: TileId[], seed: number): void {
  shuffle(tiles, mulberry32(seed));
}

/** [RT-T3/T4][DEC-238 ③] 骰子的盐：与洗牌同一 round seed，加盐后另起序列（结果不与洗牌的随机数相关） */
const DICE_SALT = 0x9e3779b9;
/** 骰子面数 */
const DIE_FACES = 6;

/** [RT-T3][RT-T4][INV-B6] 按 round seed 掷 count 颗骰子（各 1–DIE_FACES）：专用 PRNG 实例，用完即弃；init 之后不再产生随机数（INV-B1） */
export function rollDice(seed: number, count: number): number[] {
  const rng = mulberry32(seed + DICE_SALT);
  return Array.from({ length: count }, () => 1 + Math.floor(rng() * DIE_FACES));
}
