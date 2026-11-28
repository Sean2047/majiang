// src/families/mahjong/decompose.ts
// TASK-002 CREATES #2 — 分解器 A1-A3
//
// [ADR-027 D1] decompose(counts, melds) → Decomposition[]
// 返回全部合法分解的集合，不是最优的那一个，不是一个向听数。
//
// 约定：`counts` 是**已含和牌张**的暗手牌计数（不含 melds 的物理牌）。
// 即 totalCount(counts) + 3*melds.length === 3 × 面子数 + 2（缺省 14：RS-W1 4 面子+1 雀头；台式 5 面子 17 张，TASK-062；
// 杠虽物理 4 张，但仍只占 1 个面子槽位——第 4 张来自岭上，不计入本函数输入域）。
// 依据：DM-4.2「hands 与 melds 必须分开」、DM-4.3「手牌 →(D)→ 分解集合」。

import {
  TileType,
  TileCounts,
  TILE_KIND_COUNT,
  TILE_COUNTS_LENGTH,
  TILES_PER_KIND,
  STANDARD_SET_COUNT,
  Meld,
  Decomposition,
  StandardDecomposition,
  ChiitoitsuDecomposition,
  KokushiDecomposition,
  DecomposedSet,
  WaitShape,
  cloneCounts,
  totalCount,
  isHonor,
  rankOf,
} from './types.js';

// ───────────────────────────────────────────────────────────────────────
// A1　一般形枚举：N 面子 + 雀头（N ＝ setCountOf(opts)，缺省 4），副露占位计入面子数
// [RULESET RS-W1][ADR-027 D1] 枚举全部，非取 min
// ───────────────────────────────────────────────────────────────────────

/**
 * 从 counts 中枚举「恰好 setsNeeded 个面子（顺子/刻子），耗尽全部计数」的全部方式。
 * [RULESET RS-T1] 顺子仅限数牌（m/p/s），字牌只能组刻子。
 *
 * 算法：每次只在“当前剩余计数中索引最小的非零牌”上分支（刻子 / 顺子），
 * 因为该牌必属于某个面子，且面子内其余牌索引只会 ≥ 它——枚举完备且无重复。
 * 本函数**只产出 shuntsu / koutsu**；kantsu 只来自输入的 melds（RS-K1：暗杠也是
 * 预先声明的 Meld，不由静态计数猜测）。
 */
function enumerateSetGroupings(counts: TileCounts, setsNeeded: number): DecomposedSet[][] {
  if (setsNeeded === 0) {
    return totalCount(counts) === 0 ? [[]] : [];
  }
  let i = 0;
  while (i < TILE_KIND_COUNT && counts[i] === 0) i++;
  if (i === TILE_KIND_COUNT) return []; // 用完了但 setsNeeded>0，此路不通

  const results: DecomposedSet[][] = [];

  // 刻子 [RS-T1 任意花色/字牌均可组刻子]
  if (counts[i] >= 3) {
    const next = cloneCounts(counts);
    next[i] -= 3;
    for (const rest of enumerateSetGroupings(next, setsNeeded - 1)) {
      results.push([{ kind: 'koutsu', tiles: [i, i, i], concealed: true, fromMeld: false }, ...rest]);
    }
  }

  // 顺子 [RS-T1 仅数牌 1-9 可连续；字牌 rankOf=-1 恒不满足 r<=7]
  if (!isHonor(i)) {
    const r = rankOf(i);
    if (r <= 7 && counts[i + 1] >= 1 && counts[i + 2] >= 1) {
      const next = cloneCounts(counts);
      next[i] -= 1;
      next[i + 1] -= 1;
      next[i + 2] -= 1;
      for (const rest of enumerateSetGroupings(next, setsNeeded - 1)) {
        results.push([{ kind: 'shuntsu', tiles: [i, i + 1, i + 2], concealed: true, fromMeld: false }, ...rest]);
      }
    }
  }

  return results;
}

interface StandardGrouping {
  pair: TileType;
  concealedSets: DecomposedSet[];
}

/** 雀头 × 面子枚举的笛卡尔积（各自独立触发的所有合法组合） */
function enumerateStandardGroupings(counts: TileCounts, setsNeeded: number): StandardGrouping[] {
  const out: StandardGrouping[] = [];
  for (let p = 0; p < TILE_KIND_COUNT; p++) {
    if (counts[p] >= 2) {
      const next = cloneCounts(counts);
      next[p] -= 2;
      for (const concealedSets of enumerateSetGroupings(next, setsNeeded)) {
        out.push({ pair: p, concealedSets });
      }
    }
  }
  return out;
}

function meldToSet(m: Meld): DecomposedSet {
  const kind = m.kind === 'chi' ? 'shuntsu' : m.kind === 'pon' ? 'koutsu' : 'kantsu';
  return { kind, tiles: m.tiles.slice(), concealed: m.concealed, fromMeld: true };
}

/**
 * [RS-U5][DM-7.1] 顺子内和牌张位置 → 待ち形。
 * index 0/2 且落在 1-2-3 或 7-8-9 端点 → penchan（边张）；否则 ryanmen（两面）。
 * index 1（顺子中间）→ kanchan（嵌张）。
 */
function waitShapeInShuntsu(sortedTiles: [TileType, TileType, TileType], winTile: TileType): WaitShape {
  const idx = sortedTiles.indexOf(winTile);
  if (idx === 1) return 'kanchan';
  const lowRank = rankOf(sortedTiles[0]);
  if (idx === 0) {
    // 缺 a（低端），原持有 a+1,a+2；若 a+3 不存在（即 a+2 的 rank=9，顺子为 7-8-9）→ 边张
    return lowRank === 7 ? 'penchan' : 'ryanmen';
  }
  // idx === 2，缺 a+2（高端），原持有 a,a+1；若 a-1 不存在（即 a 的 rank=1，顺子为 1-2-3）→ 边张
  return lowRank === 1 ? 'penchan' : 'ryanmen';
}

/**
 * 在一个已完成的标准分解（雀头+4 面子）中，找出和牌张可能占据的全部「角色」。
 * [RS-W2] 一手牌可能有多种合法分解，全部求值；同一 grouping 内和牌张类型
 * 若同时出现在雀头与某暗面子中（或多个暗面子中），两种解读都是合法待ち，都要产出。
 * 【固定】搜索范围仅限暗侧（雀头 + fromMeld=false 的面子）——已鸣副露在和牌前已固定，
 * 和牌张不可能补全一个已经完整的副露面子（DM-4.2/DM-4.4 的物理事实）。
 */
function* enumerateWinRoles(
  pair: TileType,
  concealedSets: DecomposedSet[],
  winTile: TileType
): Generator<{ setIndex: number; asPair: boolean; waitShape: WaitShape }> {
  if (pair === winTile) {
    yield { setIndex: -1, asPair: true, waitShape: 'tanki' };
  }
  for (let si = 0; si < concealedSets.length; si++) {
    const s = concealedSets[si];
    if (!s.tiles.includes(winTile)) continue;
    if (s.kind === 'koutsu') {
      yield { setIndex: si, asPair: false, waitShape: 'shanpon' };
    } else if (s.kind === 'shuntsu') {
      const sorted = [...s.tiles].sort((a, b) => a - b) as [TileType, TileType, TileType];
      yield { setIndex: si, asPair: false, waitShape: waitShapeInShuntsu(sorted, winTile) };
    }
    // kantsu 不会作为暗侧枚举结果出现（本函数只在 concealedSets 上搜索，见上）
  }
}

/** [RS-W1 和牌形之一][ADR-027 D1] A1：一般形（setCount 面子 + 1 雀头）全部分解 */
function decomposeStandard(counts: TileCounts, melds: Meld[], winTile: TileType, setCount: number): StandardDecomposition[] {
  const setsNeeded = setCount - melds.length;
  const meldSets = melds.map(meldToSet);
  const out: StandardDecomposition[] = [];

  for (const { pair, concealedSets } of enumerateStandardGroupings(counts, setsNeeded)) {
    const allSets = [...concealedSets, ...meldSets];
    for (const role of enumerateWinRoles(pair, concealedSets, winTile)) {
      out.push({
        kind: 'standard',
        sets: allSets,
        pair,
        winTile,
        winTileRole: { setIndex: role.setIndex, asPair: role.asPair },
        waitShape: role.waitShape,
      });
    }
  }
  return out;
}

/**
 * [TASK-056 §1.5，DEC-204 ▢-2] 七对的规则集口径：
 * 'distinct'（缺省，立直 RS-Y）＝ 7 个相异对子；'allowQuad'（港式 RH-W1，DEC-185 ③）＝ 同种 4 张计为两对
 * （`pairs` 中该种出现两次）。
 */
export type SevenPairsRule = 'distinct' | 'allowQuad' | 'none'; // 'none'：不设七对（台式 RT-W1，TASK-062）

export interface DecomposeOptions {
  readonly sevenPairs?: SevenPairsRule; // 缺省 'distinct'（立直）；港式 'allowQuad'
  readonly thirteenOrphans?: boolean; // 缺省 true；false ＝ 不设国士（台式，TASK-062）
  readonly setCount?: number; // 缺省 STANDARD_SET_COUNT；台式 5（TASK-062）
}

/** [TASK-062 §1.1] 一般形面子数（缺省 STANDARD_SET_COUNT） */
export function setCountOf(opts?: DecomposeOptions): number {
  return opts?.setCount ?? STANDARD_SET_COUNT;
}

/** [TASK-062 §1.1] "13 张等价"张数 ＝ 3 × 面子数 + 1（缺省等于 HAND_SIZE） */
export function handSizeOf(opts?: DecomposeOptions): number {
  return 3 * setCountOf(opts) + 1;
}

// ───────────────────────────────────────────────────────────────────────
// A2　七対子：7 个相异対子（港式 opts.sevenPairs='allowQuad' 时同种 4 张可当两对）
// [RULESET RS-Y chiitoitsu.notes]「25 符固定。同一牌 4 枚不可」
// [TASK-002 A2 备注] +max(0,7−种类数) 修正项属 B3 向听数导出量，不在本函数（decompose
// 只回答“这手牌是不是一个合法七对子和牌”，不回答“离七对子还差多远”）。
// ───────────────────────────────────────────────────────────────────────

function decomposeChiitoitsu(
  counts: TileCounts,
  melds: Meld[],
  winTile: TileType,
  sevenPairs: SevenPairsRule
): ChiitoitsuDecomposition[] {
  // [RS-Y chiitoitsu.hanOpen=null] 门清限定 → 有副露则不可能是七対子
  if (melds.length > 0) return [];
  if (totalCount(counts) !== 14) return [];

  const pairs: TileType[] = [];
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    const c = counts[t];
    if (c === 0) continue;
    if (c === 2) {
      pairs.push(t);
    } else if (c === TILES_PER_KIND && sevenPairs === 'allowQuad') {
      // [RULESET_hk RH-W1，DEC-185 ③] 港式：同种 4 张可当两对
      pairs.push(t, t);
    } else {
      // 【固定】立直口径（缺省 'distinct'）：同一牌 4 枚（两对同种）不构成七対子；1/3 枚也不是七対子（不是偶数对）
      return [];
    }
  }
  if (pairs.length !== 7) return [];

  return [{ kind: 'chiitoitsu', pairs, winTile }];
}

// ───────────────────────────────────────────────────────────────────────
// A3　国士無双：13 种幺九 + 1 张重复
// [RULESET RS-Y kokushi.hanClosed=13][kokushi13.contextDeps=wait13]
// 「13 面待ち需与単骑区分」——役満判定依赖此区分（A3 备注）
// ───────────────────────────────────────────────────────────────────────

/** [RULESET RS-T1] 13 种幺九牌类型：m1,m9,p1,p9,s1,s9,z1-z7 */
const YAOCHUU_TYPES: readonly TileType[] = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

function decomposeKokushi(counts: TileCounts, melds: Meld[], winTile: TileType): KokushiDecomposition[] {
  // [RS-Y kokushi.hanOpen=null] 门清限定
  if (melds.length > 0) return [];
  if (totalCount(counts) !== 14) return [];

  // 非幺九位必须全为 0
  for (let t = 0; t < TILE_KIND_COUNT; t++) {
    if (YAOCHUU_TYPES.includes(t)) continue;
    if (counts[t] !== 0) return [];
  }

  let pairedType: TileType | null = null;
  for (const t of YAOCHUU_TYPES) {
    const c = counts[t];
    if (c === 0) return []; // 13 种必须齐全
    if (c === 2) {
      if (pairedType !== null) return []; // 只能有一种持有 2 张
      pairedType = t;
    } else if (c !== 1) {
      return []; // 3 张或 4 张不构成国士（国士不可能有刻子）
    }
  }
  if (pairedType === null) return []; // 13 种各 1 张、总数 13 ≠ 14，理论上不会到这里（totalCount 已挡）

  // [A3 备注] 13 面待ち（thirteenWait）：和牌张 === 持有 2 张的那一种
  //   —— 意味着和牌前 13 种各一张，任何一种都能和。
  // 単騎（tanki）：和牌张是恰好持有 1 张的那一种
  //   —— 和牌前 12 种（含 1 对）齐全，独钓缺的那一种。
  const waitForm: 'thirteenWait' | 'tanki' = winTile === pairedType ? 'thirteenWait' : 'tanki';

  return [
    {
      kind: 'kokushi',
      tiles: YAOCHUU_TYPES.slice(),
      pairedType,
      winTile,
      waitForm,
    },
  ];
}

// ───────────────────────────────────────────────────────────────────────
// decompose() — 三分支的并集
// ───────────────────────────────────────────────────────────────────────

/**
 * [INV-D11][ADR-024 G2] 和牌形判定入口断言（TASK-051 §1.3，3 级）：花牌槽（TILE_KIND_COUNT 起）必须全 0。
 * 分解 / 向听循环以 TILE_KIND_COUNT 为上界，花牌槽非零时会被**静默忽略**——此处改为显式报错。
 * 用真值判断而非 `!== 0`：只有前 TILE_KIND_COUNT 项的短数组（越界读得 undefined）视为无花牌。
 * 由 decompose / isWinningHand / waitingTiles / shanten 四个入口调用；不经引擎导出面（index.ts）暴露。
 */
export function assertNoFlowerCounts(counts: TileCounts): void {
  for (let i = TILE_KIND_COUNT; i < TILE_COUNTS_LENGTH; i++) {
    if (counts[i]) throw new Error(`INV-D11: 花牌不得进入和牌形判定（counts[${i}] = ${counts[i]}；花牌须先补花，ADR-024 G2）`);
  }
}

/**
 * [ADR-027 D1] 核心原语：枚举一手牌（含和牌张）的全部合法分解。
 * @param counts 暗手牌计数（**含**和牌张），totalCount(counts) + 3*melds.length === handSizeOf(opts) + 1（缺省 14）
 * @param melds  已鸣副露（吃/碰/杠），暗杠也在其中（concealed=true）
 * @param winTile 和牌张的种类
 * @param opts    规则集口径（TASK-056 §1.5，DEC-204 ▢-2；TASK-062 增面子数与国士开关）；缺省＝立直口径，立直调用点不传。
 *   sevenPairs 'none' / thirteenOrphans false 时对应分支不调用——不依赖其内部 14 张门槛关掉特殊形（TASK-062 F2）
 */
export function decompose(counts: TileCounts, melds: Meld[], winTile: TileType, opts?: DecomposeOptions): Decomposition[] {
  assertNoFlowerCounts(counts);
  const sevenPairs = opts?.sevenPairs ?? 'distinct';
  return [
    ...decomposeStandard(counts, melds, winTile, setCountOf(opts)),
    ...(sevenPairs === 'none' ? [] : decomposeChiitoitsu(counts, melds, winTile, sevenPairs)),
    ...(opts?.thirteenOrphans === false ? [] : decomposeKokushi(counts, melds, winTile)),
  ];
}

export { enumerateSetGroupings, enumerateStandardGroupings, YAOCHUU_TYPES };
