// src/ruleset/riichi/kan.ts
// TASK-003 CREATES #3 — E4-E6：三类杠、连锁后果、立直后暗杠、抢杠
//
// 依据：RULESET_riichi_v0.1.md §7(RS-K)

import { TileId, TileType, typeOf } from '../../families/mahjong/types.js';
import { waitingTiles } from '../../families/mahjong/hand.js';
import { Meld as StateMeld, WallState, kanStart } from '../../families/mahjong/state.js';
import { handCounts, toTypeMelds } from './winLegality.js';
import { buildAnkanMeld } from '../../families/mahjong/calls.js';

// 三类杠的合法性（canAnkan / findPonForKakan）与副露构造（build*Meld / upgradeToKakan / downgradeKakan）、
// 抢杠窗口的座位集合已下沉 families/mahjong/calls.ts（TASK-057 §1.5，DEC-209 ▢-7：与港式逐行相同），此处同名再导出，调用点不改。
// 岭上补牌、杠宝牌与立直后暗杠是立直专属，留在本文件。
export {
  canAnkan,
  findPonForKakan,
  buildAnkanMeld,
  buildDaiminkanMeld,
  upgradeToKakan,
  downgradeKakan,
  pendingSeatsExcluding as chankanPendingSeats,
} from '../../families/mahjong/calls.js';

// ─────────────────────────────────────────────────────────────────────────
// E4　杠的连锁后果（RS-K2）—— 岭上摸牌 / 可摸张数−1 / 新槓宝牌指示牌 / 抢杠窗口 / 听牌与振听重算
// ─────────────────────────────────────────────────────────────────────────

/** [RS-K2 #1/#2] 从岭上补一张，王牌由活牌末尾补充 → 可摸张数−1（liveEnd 退一位） */
export function drawReplacement(wall: WallState): { wall: WallState; tile: TileId } {
  const slotIndex = kanStart(wall.layout) + wall.kanCount;
  const tile = wall.tiles[slotIndex];
  const nextWall: WallState = {
    ...wall,
    kanCount: wall.kanCount + 1,
    liveEnd: wall.liveEnd - 1,
  };
  return { wall: nextWall, tile };
}

/**
 * [RS-K2 #3][RS-K5][TASK-007：`kanDoraTiming` 现已纳入 `RuleConfig`（`TD-A12` 已关闭），
 * 唯一已实现取值 `'afterDiscard'`——本函数与 `revealOneKanDora` 结构性地编码该取值的行为，
 * 非默认值 `'immediate'` 在 `init()` 内显式抛错，不静默回退] 是否还有杠宝牌指示牌
 * 尚未翻开——doraRevealed 初始为 1（开局指示牌），每次杠最终都应让它追平 kanCount+1；
 * 暗杠立即追平（RS-K5），大明杠/加杠延后到"打出一张牌后"才追平，中间这段窗口本函数返回 true。
 */
export function hasPendingKanDoraReveal(wall: WallState): boolean {
  return wall.doraRevealed < wall.kanCount + 1;
}

/** 翻开一张新槓宝牌指示牌（doraRevealed +1）——暗杠时立即调用；大明杠/加杠时在其后的打牌处理中调用 */
export function revealOneKanDora(wall: WallState): WallState {
  return { ...wall, doraRevealed: wall.doraRevealed + 1 };
}

// ─────────────────────────────────────────────────────────────────────────
// E5　立直后暗杠的合法性（RS-K3）—— 三条件缺一不可，全项目最易写错
// ─────────────────────────────────────────────────────────────────────────

function sameWaitSet(a: readonly TileType[], b: readonly TileType[]): boolean {
  if (a.length !== b.length) return false;
  const sa = new Set(a);
  for (const t of b) if (!sa.has(t)) return false;
  return true;
}

/**
 * [RS-K3] 立直后暗杠合法当且仅当三条件全部成立：
 * 1. 杠的是刚摸到的那张牌
 * 2. 杠后待ち形不变
 * 3. 该牌在立直时已作为暗刻存在于手牌中
 *
 * ★ 条件 3 不需要历史快照：立直后 `legalActions` 只允许摸切或本条件下的暗杠（RS-A2「手牌固定」），
 * 因此若当前手牌（14 张，含刚摸到的）里某类型恰好凑满 4 张，那 3 张既有的必然从立直宣言时就已
 * 存在——手牌构成在此之外没有任何途径可以变化。本函数据此只需验证"当前恰有 4 张"，
 * 该验证已经蕴含条件 3，不必额外传入历史状态。
 *
 * @param hand14 当前 14 张暗手牌（13 张固定 + 刚摸到的那张）
 */
export function canAnkanAfterRiichi(
  hand14: readonly TileId[],
  melds: readonly StateMeld[],
  type: TileType,
  drawnTile: TileId
): boolean {
  if (typeOf(drawnTile) !== type) return false; // 条件 1
  const ofType = hand14.filter((id) => typeOf(id) === type);
  if (ofType.length !== 4) return false; // 条件 3（见上方论证，蕴含于"恰好 4 张"）

  const before13 = hand14.filter((id) => id !== drawnTile);
  const waitsBefore = waitingTiles(handCounts(before13), toTypeMelds(melds));

  const handAfterKan = hand14.filter((id) => typeOf(id) !== type);
  const meldsAfter = [...melds, buildAnkanMeld(type, ofType)];
  const waitsAfter = waitingTiles(handCounts(handAfterKan), toTypeMelds(meldsAfter));

  return sameWaitSet(waitsBefore, waitsAfter); // 条件 2
}

// ─────────────────────────────────────────────────────────────────────────
// E6　抢杠（RS-K2 #4、RS-K4）—— 加杠可被抢；暗杠不可被抢（国士例外，MVP 默认关闭）
// ─────────────────────────────────────────────────────────────────────────

// 加杠触发的 Chankan 响应窗口座位（chankanPendingSeats）：同 Respond 窗口的固定集合填法（DEC-031），已下沉，见文件头再导出。

// [RS-K4][TASK-007] 国士无双是否可抢暗杠——MVP 默认 true（`DEC-048`；EMA2016 §3.3.7
// "A concealed kong cannot be robbed, except to win on Thirteen Orphans"）现由
// `RuleConfig.kokushiChankanOnAnkan` 承载（`DEFAULT_RULE_CONFIG`，`TD-A12` 已关闭），
// 本文件不再单独导出占位常量。暗杠本身仍不开 Chankan 窗口——该例外分支的窗口开启逻辑
// 是独立于本次字段补全的新增分支，继续留待独立立项（避免"看起来支持但从不生效"的死代码）。
