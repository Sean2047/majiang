// src/families/mahjong/matchKit.ts —— 整场层与规则无关的三件（TASK-057b F4，DEC-181 ⑥）
//
// 自 src/ruleset/riichi/match.ts 逐行迁来（立直 match.ts 再导出，INV-B10 公式不变）：round seed 派生、同场种子互异自校验、
// 终局顺位（同分按起家顺——立直 RS-F4 与港式 RH-P1 相同）。各规则集的 MatchState / advanceMatch 仍各写各的（M1：不抽整场层基类）。

import { Seat } from '../../platform/seat.js';

/**
 * [EV-1.4][INV-B10] `roundSeed = hash(matchSeed, roundOrdinal)`。比照 `init.ts` `mulberry32`
 * 的自包含整数哈希风格（`>>>`/`Math.imul`，与 `INV-D6` 的 `TileMask` 34 位掩码算术禁令无关——
 * 那条禁令的对象是牌型掩码，通用整数哈希不在其列，`init.ts` 现状已是先例）。不要求密码学强度，
 * 只要求"同输入同输出 + 不同第二参数大概率不同输出"（DoD #12：抽样反证，非形式化证明）。
 *
 * ★ 第二参数 `roundOrdinal` ＝ 本场已完成的局数（`match.history.length`，0 起，**含连庄局**），
 *   **不是** `MatchState.roundIndex`——后者只在轮庄时递增，连庄局沿用上一局的值，拿它派生会让
 *   连庄局复用上一局的牌墙（TASK-021 / TD-A43）。`randomAgent`/`selfPlay` 把本函数当通用
 *   "父 seed + 索引 → 子 seed" 哈希复用，传入各自的索引，不受此语义约束。
 */
export function deriveRoundSeed(matchSeed: number, roundOrdinal: number): number {
  let h = (Math.imul(matchSeed >>> 0, 0x9e3779b1) ^ (roundOrdinal >>> 0)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * [INV-B10 第二面，3 级运行时自校验][TASK-021 §1.2] 同一场内逐局 `roundSeed` 必须互不相同——
 * 相同种子 ⇒ 逐张相同的牌墙。由每个开局点（`runMatch`、`MatchSession`）各持一个 `Set`，
 * 每次 `initialRoundSetup()` 之后、`init()` 之前调用；重复即抛错，并把种子登记进集合。
 * 不预设错误路径：无论重复是因为派生公式错、还是调用方复用了旧 `MatchState`，都会被抓到。
 * 局序号取 `seen.size`（登记前即"本场已开了几局"）。
 */
export function assertRoundSeedFresh(seen: Set<number>, matchSeed: number, seed: number): void {
  if (seen.has(seed)) {
    throw new Error(
      `INV-B10: roundSeed 重复 —— matchSeed=${matchSeed}，局序号=${seen.size}，重复种子=${seed}（该局牌墙将与本场先前某局逐张相同）`
    );
  }
  seen.add(seed);
}

/**
 * [RS-F4][RH-P1] 同点时顺位按起家顺（东>南>西>北）。依据 ES2019+ `Array.prototype.sort` 的稳定性
 * 保证：`seatOrder` 已按"起家 → 起家+1 → …"排好，同分两座位稳定排序后保留该相对顺序。
 */
export function computeRanks(scores: readonly number[], startingDealer: Seat): number[] {
  const seatCount = scores.length;
  const seatOrder = Array.from({ length: seatCount }, (_, i) => (startingDealer + i) % seatCount);
  const ranked = [...seatOrder].sort((a, b) => scores[b] - scores[a]);
  const ranks = new Array<number>(seatCount);
  ranked.forEach((seat, i) => {
    ranks[seat] = i + 1;
  });
  return ranks;
}
