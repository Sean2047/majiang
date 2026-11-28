// src/families/mahjong/hand.ts
// TASK-002 CREATES #3 — B1-B4：和了 / 听牌 / 进张
//
// [ADR-027 D1] 「向听数 / 待ち / ukeire 全部是这个集合上的导出量」——
// B1/B2 直接复用 decompose() 的完整分解结果；B3 的一般形分支需要一个更一般的
// 「部分分解」搜索（完整分解只覆盖恰好和牌的 14 张，未和牌的 13 张需要向听），
// 故 B3 另建 enumerateBlocks()，但其面子/顺子候选判定与 decompose.ts 同源同判据。

import {
  TileType,
  TileCounts,
  TILE_KIND_COUNT,
  STANDARD_SET_COUNT,
  Meld,
  cloneCounts,
  totalCount,
  isHonor,
  rankOf,
} from './types.js';
import { decompose, assertNoFlowerCounts, YAOCHUU_TYPES, handSizeOf, setCountOf } from './decompose.js';
import type { DecomposeOptions, SevenPairsRule } from './decompose.js';

// ───────────────────────────────────────────────────────────────────────
// B1　和了判定
// [RULESET RS-W1] canWin 的第一个合取项：和牌形。
// 【固定】B1 只回答「形」是否成立，不判「有役」「振听」——那是 RS-W1 的另外两项，
// 归 legalActions（规则-环境层），不归本文件（ADR-014，TASK-002 明确排除）。
// ───────────────────────────────────────────────────────────────────────

/** [RS-W1 和牌形][B1] decompose(手牌+和牌) ≠ ∅；opts 为规则集的七对口径（TASK-057b，缺省立直不变），B2/B3/B4 同 */
export function isWinningHand(counts14: TileCounts, melds: Meld[], winTile: TileType, opts?: DecomposeOptions): boolean {
  assertNoFlowerCounts(counts14); // INV-D11（decompose 内另有一次；入口各自负责，不依赖下游）
  return decompose(counts14, melds, winTile, opts).length > 0;
}

// ───────────────────────────────────────────────────────────────────────
// B2　待ち集合
// [TASK-002 B2] { t ∈ 34 | B1(手牌 + t) }，逐一试 34 种
// ───────────────────────────────────────────────────────────────────────

/**
 * @param counts13 暗手牌计数（**不含**和牌张），totalCount(counts13) + 3*melds.length === handSizeOf(opts)（缺省 13）
 */
export function waitingTiles(counts13: TileCounts, melds: Meld[], opts?: DecomposeOptions): TileType[] {
  assertNoFlowerCounts(counts13); // INV-D11
  const out: TileType[] = [];
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (counts13[t] >= 4) continue; // 物理上不可能再摸到第 5 张
    const trial = cloneCounts(counts13);
    trial[t] += 1;
    if (isWinningHand(trial, melds, t, opts)) out.push(t);
  }
  return out;
}

// ───────────────────────────────────────────────────────────────────────
// B3　向听数 —— 分解集合上的导出最小值
// [ADR-027 D1] 「不存在近似」——一般形分支用穷举「面子/対子/搭子/浮张」块搜索，
// 取可达组合中代价最小者；七対子/国士各自的向听公式见下，均可从 RULESET 反推。
// ───────────────────────────────────────────────────────────────────────

interface BlockCombo {
  mentsu: number; // 完整面子（顺子/刻子）
  nonPairTaatsu: number; // 非対子型搭子（两面/边张/嵌张前身）
  pairBlocks: number; // 対子型搭子（可作雀头，亦可作刻子前身）
}

function comboKey(counts: TileCounts): string {
  let s = '';
  for (let i = 0; i < TILE_KIND_COUNT; i++) s += counts[i];
  return s;
}

/** 把 (mentsu, nonPairTaatsu, pairBlocks) 的增量叠加到每个组合上（不去重，留给调用方最后统一去重） */
function applyDelta(combos: readonly BlockCombo[], d: Partial<BlockCombo>): BlockCombo[] {
  return combos.map((r) => ({
    mentsu: r.mentsu + (d.mentsu ?? 0),
    nonPairTaatsu: r.nonPairTaatsu + (d.nonPairTaatsu ?? 0),
    pairBlocks: r.pairBlocks + (d.pairBlocks ?? 0),
  }));
}

/** 按 (mentsu, nonPairTaatsu, pairBlocks) 三元组去重，保留首次出现的顺序 */
function dedupeCombos(combos: readonly BlockCombo[]): BlockCombo[] {
  const seen = new Set<string>();
  const out: BlockCombo[] = [];
  for (const c of combos) {
    const k = `${c.mentsu},${c.nonPairTaatsu},${c.pairBlocks}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

/** 数牌专属的块候选：顺子 / 両面辺張前身（相邻两张）/ 嵌張前身（间隔一张）——字牌无顺子概念，不适用 */
function numberSuitBlockOptions(counts: TileCounts, i: number, memo: Map<string, BlockCombo[]>): BlockCombo[] {
  const r = rankOf(i);
  const out: BlockCombo[] = [];
  // 顺子 [RS-T1]
  if (r <= 7 && counts[i + 1] >= 1 && counts[i + 2] >= 1) {
    const next = cloneCounts(counts);
    next[i] -= 1;
    next[i + 1] -= 1;
    next[i + 2] -= 1;
    out.push(...applyDelta(enumerateBlocks(next, memo), { mentsu: 1 }));
  }
  // 両面/辺張前身（相邻两张）
  if (r <= 8 && counts[i + 1] >= 1) {
    const next = cloneCounts(counts);
    next[i] -= 1;
    next[i + 1] -= 1;
    out.push(...applyDelta(enumerateBlocks(next, memo), { nonPairTaatsu: 1 }));
  }
  // 嵌張前身（间隔一张）
  if (r <= 7 && counts[i + 2] >= 1) {
    const next = cloneCounts(counts);
    next[i] -= 1;
    next[i + 2] -= 1;
    out.push(...applyDelta(enumerateBlocks(next, memo), { nonPairTaatsu: 1 }));
  }
  return out;
}

/** 在首个非零位 i 上，穷举全部可能的块归属（刻子/対子/数牌专属三种/浮张），逐一递归剩余计数后合并去重。
 *  首非零位必属某个块——与 decompose.ts 的 enumerateSetGroupings 同一枚举原理，区别是这里额外允许
 *  「不足一个面子的搭子」与「浮张（不构成任何块）」两类分支，因为向听数的定义域是**未和牌**的手牌。 */
function collectBlockOptions(counts: TileCounts, i: number, memo: Map<string, BlockCombo[]>): BlockCombo[] {
  const branches: BlockCombo[] = [];

  // 刻子 [RS-T1]
  if (counts[i] >= 3) {
    const next = cloneCounts(counts);
    next[i] -= 3;
    branches.push(...applyDelta(enumerateBlocks(next, memo), { mentsu: 1 }));
  }
  // 対子块（既可能是雀头候补，也可能是刻子前身——两种角色的取舍留到 B3 的代价公式里做）
  if (counts[i] >= 2) {
    const next = cloneCounts(counts);
    next[i] -= 2;
    branches.push(...applyDelta(enumerateBlocks(next, memo), { pairBlocks: 1 }));
  }
  if (!isHonor(i)) branches.push(...numberSuitBlockOptions(counts, i, memo));
  // 浮张：丢弃这一张，不构成任何块（穷举完备性所需——否则会漏掉「宁可不用」的分支）
  {
    const next = cloneCounts(counts);
    next[i] -= 1;
    branches.push(...applyDelta(enumerateBlocks(next, memo), {}));
  }

  return dedupeCombos(branches);
}

/**
 * 穷举「首个非零位」的全部用法，递归收集全部可达的 (mentsu, nonPairTaatsu, pairBlocks) 组合（带 memo）。
 * 实际枚举逻辑在 `collectBlockOptions`；本函数只负责 memo 查缓存 / 终止条件 / 写缓存。
 */
function enumerateBlocks(counts: TileCounts, memo: Map<string, BlockCombo[]>): BlockCombo[] {
  const key = comboKey(counts);
  const cached = memo.get(key);
  if (cached) return cached;

  let i = 0;
  while (i < TILE_KIND_COUNT && counts[i] === 0) i++;
  if (i === TILE_KIND_COUNT) {
    const base: BlockCombo[] = [{ mentsu: 0, nonPairTaatsu: 0, pairBlocks: 0 }];
    memo.set(key, base);
    return base;
  }

  const results = collectBlockOptions(counts, i, memo);
  memo.set(key, results);
  return results;
}

/**
 * [B3] 一般形向听数。needed = setCount − melds.length（仍需从暗手牌中凑出的面子数；setCount 缺省 4，台式 5，TASK-062）。
 * 代价公式（每个缺口面子槽 2、每个搭子填的槽 1、雀头槽 0/1）：
 *   m = min(mentsu, needed)
 *   若存在対子块 → 留 1 个対子块专作雀头（jantouCost=0），其余対子块并入搭子计数；
 *     否则 jantouCost=1（浮张随时可摸配成对，代价恒为 1，不会更差）
 *   t = min(nonPairTaatsu + 剩余対子块, needed − m)
 *   shanten = 2*(needed − m) − t + jantouCost − 1
 * 【固定】取全部可达组合中的最小值（穷举，非启发式，ADR-027 §0 第 2 条）。
 */
function standardShanten(counts: TileCounts, meldCount: number, setCount: number = STANDARD_SET_COUNT): number {
  const needed = setCount - meldCount;
  const memo = new Map<string, BlockCombo[]>();
  const combos = enumerateBlocks(counts, memo);

  let best = Infinity;
  for (const { mentsu, nonPairTaatsu, pairBlocks } of combos) {
    const m = Math.min(mentsu, needed);
    const remaining = needed - m;
    const jantouCost = pairBlocks >= 1 ? 0 : 1;
    const spareTaatsu = nonPairTaatsu + Math.max(0, pairBlocks - (pairBlocks >= 1 ? 1 : 0));
    const t = Math.min(spareTaatsu, remaining);
    const shanten = 2 * remaining - t + jantouCost - 1;
    if (shanten < best) best = shanten;
  }
  return best;
}

/** 七対子的对子数 */
const CHIITOITSU_PAIRS = 7;

/**
 * [RULESET RS-Y chiitoitsu.notes][TASK-002 A2 备注] shanten = 6 − 対数 + max(0, 7 − 种类数) − 1 的等价整理。
 * [TASK-057b ▢-4][RH-W1，DEC-185 ③] 'allowQuad'：同种 4 张当两对 ⇒ 対数 ＝ Σ⌊c/2⌋（上限 7），种类数不再约束
 * （任一单张——含刻子余下的第 3 张——摸到同种即成对），shanten ＝ 6 − 対数。
 */
function chiitoitsuShanten(counts: TileCounts, meldCount: number, sevenPairs: SevenPairsRule = 'distinct'): number {
  if (meldCount > 0) return Infinity; // [RS-Y hanOpen=null] 门清限定
  if (sevenPairs === 'allowQuad') {
    let pairUnits = 0;
    for (let t = 0; t < TILE_KIND_COUNT; t++) pairUnits += Math.floor(counts[t] / 2);
    return 6 - Math.min(pairUnits, CHIITOITSU_PAIRS);
  }
  let kinds = 0;
  let pairs = 0;
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (counts[t] === 0) continue;
    kinds++;
    if (counts[t] >= 2) pairs++; // 同种 4 枚仍只记 1 対（RULESET「同一牌 4 枚不可」两対计）
  }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

/** [RULESET RS-Y kokushi.notes] shanten = 13 − 种类数 − (是否已有対子) */
function kokushiShanten(counts: TileCounts, meldCount: number): number {
  if (meldCount > 0) return Infinity; // 门清限定
  let kinds = 0;
  let hasPair = false;
  for (const t of YAOCHUU_TYPES) {
    if (counts[t] > 0) kinds++;
    if (counts[t] >= 2) hasPair = true;
  }
  return 13 - kinds - (hasPair ? 1 : 0);
}

/**
 * [TASK-002 B3] 向听数 = 三种和了形各自向听数的最小值（TASK-062：opts 关掉的七对 / 国士分支不参与取 min——
 * 两者的向听公式不看总张数，16 张门清也会给出 0 / −1，F2）。
 * -1 = 已和牌（decompose 非空）；0 = 听牌；正数 = 向听数。
 *
 * [TD-A23 修复] 三个结构公式（standard/chiitoitsu/kokushi）只计数块的形状，不检查某个
 * 块的完成是否需要一张自己已持有全部 4 张的牌——那张牌物理上不可能再摸到第 5 张
 * （空听/カラテンパイ）。`waitingTiles()` 已经用 `counts[t] >= 4` 排除了这类候选（穷举，
 * `ADR-027` 权威），但公式本身不知道这条排除，导致边界处矛盾：公式说 0-听牌，穷举说
 * 无一张能和。此处用穷举结果二次确认 0 这一个边界；-1（已和牌）与正数分支不受影响，
 * 不引入新的近似——是用已有的权威穷举结果覆盖公式的已知盲点，不是新增一条判据。
 *
 * ★ 二次确认仅在 `counts` 确实是「真实 13 张等价暗手牌」（`totalCount(counts) + 3*melds.length
 * === handSizeOf(opts)`（缺省 13，台式 16，TASK-062 F3），即 `waitingTiles()` 自身文档要求的前置条件）时才做——`evaluateDiscards()` 内部会
 * 用 14 张的 trial 计数当"再摸一张"的相对比较手段（本就不满足这个前置条件，`waitingTiles`
 * 对 14 张输入会因 `decompose` 找不到合法 15 张分解而恒返回空集，误伤这条比较），那条路径
 * 维持公式原值，不做二次确认，避免把一次越界调用误判为"空听"。
 */
export function shanten(counts: TileCounts, melds: Meld[], opts?: DecomposeOptions): number {
  assertNoFlowerCounts(counts); // INV-D11
  const sevenPairs = opts?.sevenPairs ?? 'distinct';
  const structural = Math.min(
    standardShanten(counts, melds.length, setCountOf(opts)),
    sevenPairs === 'none' ? Infinity : chiitoitsuShanten(counts, melds.length, sevenPairs),
    opts?.thirteenOrphans === false ? Infinity : kokushiShanten(counts, melds.length)
  );
  const isRealThirteen = totalCount(counts) + 3 * melds.length === handSizeOf(opts);
  if (structural === 0 && isRealThirteen && waitingTiles(counts, melds, opts).length === 0) return 1;
  return structural;
}

// 三条分支各自的向听数单独导出——[TASK-002 DoD #3] 供 A2 修正项的隔离验证使用
// （shanten() 是三者的 min，DoD #3 要单独核对七対子分支，不能只看合成后的最小值）。
export { standardShanten, chiitoitsuShanten, kokushiShanten };

/** [TASK-002 DoD #6] 听牌判定：shanten(counts13, melds) === 0，走 standardShanten 的穷举路径，基线 0.40ms 量级；opts 同 shanten（TASK-062 F4） */
export function isTenpai(counts13: TileCounts, melds: Meld[], opts?: DecomposeOptions): boolean {
  return shanten(counts13, melds, opts) === 0;
}

// ───────────────────────────────────────────────────────────────────────
// B4　ukeire
// [TASK-002 B4] 对每个弃牌候选重算 B3。
// 【已知开放项 #1 — 已裁决】开发者 2026-09-20 裁决：**残り枚数为 0 的牌种不计入 acceptanceTypes**。
// 即某牌种在场上（自己手牌 + 他家副露 + 宝牌指示牌等一切可见位置）已达 4 枚全部可见时，
// 即使结构上摸到它能让向听数下降，也不计入本次弃牌方案的进张种类集合——因为物理上已不可能再摸到。
// 依据此裁决，B4 需要一个新输入：牌墙外「本手牌以外的可见枚数」（不含 counts14 自身）。
// 该输入只影响 evaluateDiscards 这一个导出量的口径，不改变 B1-B3（isWinningHand/waitingTiles/shanten）
// 的纯结构判定——B1-B3 回答的是「形」是否成立，与「牌墙里还有没有」无关，继续依 INV-D9 不接触可见性信息。
// visibleElsewhere 缺省为全 0（即退化为纯结构口径，等价于旧版行为），调用方（拿到 PlayerView 的上层）
// 应传入「除本手牌外，此刻能看到的每种牌的枚数」（他家副露 + 自己/他家的弃牌 + 宝牌指示牌等）。
// ───────────────────────────────────────────────────────────────────────

export interface DiscardOption {
  discard: TileType;
  shantenAfter: number;
  /** 仅当 shantenAfter === 0 时非空：打这张牌之后的听牌张集合（B2，纯结构，不受可见性过滤） */
  waitsAfter: TileType[];
  /**
   * 进张：能让 shantenAfter 进一步下降的牌种集合（不含 discard 自身）。
   * 【已裁决口径】已从物理上不可能再摸到的牌种（该牌种 4 枚已全部可见）中剔除——见上方开放项 #1 裁决记录。
   */
  acceptanceTypes: TileType[];
}

/**
 * @param counts14 摸牌后的暗手牌计数（totalCount + 3*melds.length === handSizeOf(opts) + 1，缺省 14）
 * @param visibleElsewhere [开放项 #1 裁决] 本手牌以外、此刻可见的每种牌枚数（34 维，默认全 0）。
 *   用于判定某牌种「残り枚数」= 4 − counts13[t] − visibleElsewhere[t]；为 0 时该牌种不计入 acceptanceTypes。
 */
export function evaluateDiscards(
  counts14: TileCounts,
  melds: Meld[],
  visibleElsewhere?: TileCounts,
  opts?: DecomposeOptions
): DiscardOption[] {
  const out: DiscardOption[] = [];
  for (let d = 0; d < TILE_KIND_COUNT; d++) {
    if (counts14[d] === 0) continue;
    const counts13 = cloneCounts(counts14);
    counts13[d] -= 1;
    const shantenAfter = shanten(counts13, melds, opts);
    const waitsAfter = shantenAfter === 0 ? waitingTiles(counts13, melds, opts) : [];

    const acceptanceTypes: TileType[] = [];
    for (let t = 0; t < TILE_KIND_COUNT; t++) {
      if (t === d) continue;
      if (counts13[t] >= 4) continue;
      // [开放项 #1 裁决] 残り枚数 = 4 − 自己手牌中的 t − 别处可见的 t；为 0 则物理上摸不到，不计入进张。
      const elsewhere = visibleElsewhere ? visibleElsewhere[t] : 0;
      const remaining = 4 - counts13[t] - elsewhere;
      if (remaining <= 0) continue;
      const trial = cloneCounts(counts13);
      trial[t] += 1;
      if (shanten(trial, melds, opts) < shantenAfter) acceptanceTypes.push(t);
    }

    out.push({ discard: d, shantenAfter, waitsAfter, acceptanceTypes });
  }
  return out;
}
