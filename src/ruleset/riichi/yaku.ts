// src/ruleset/riichi/yaku.ts
// TASK-002 CREATES #4 — D1-D3：45 役谓词 + 元数据常量
//
// 依据：RULESET_riichi_v0.1.md §8（RS-Y）· yaku_riichi_v0.1.json（权威番数/门清/排除表）
// [ADR-027 D2] 役的元数据以 TS 常量承载（YAKU_META，逐字段转写自 json）；
// 判定全部为谓词函数，输入 (Decomposition, WinContext)（DM-7.3 INV-D9）。

import {
  TileType,
  Decomposition,
  StandardDecomposition,
  DecomposedSet,
  RiichiYakuId,
  Suit,
  suitOf,
  rankOf,
  isHonor,
  isTerminal,
  isTerminalOrHonor,
  newCounts,
  TileCounts,
} from '../../families/mahjong/types.js';
import { WinContext, YakuResult } from './types.js';

// ───────────────────────────────────────────────────────────────────────
// 元数据 —— 逐字段转写自 yaku_riichi_v0.1.json（45 条）
// ───────────────────────────────────────────────────────────────────────

interface YakuMeta {
  hanClosed: number;
  hanOpen: number | null;
  excludes: RiichiYakuId[];
  /** 役満倍数（1=単倍役満，2=ダブル役満）；非役満条目不设此字段 */
  yakumanMultiplier?: 1 | 2;
}

const YAKU_META: Record<RiichiYakuId, YakuMeta> = {
  riichi: { hanClosed: 1, hanOpen: null, excludes: [] },
  ippatsu: { hanClosed: 1, hanOpen: null, excludes: [] },
  menzenTsumo: { hanClosed: 1, hanOpen: null, excludes: [] },
  pinfu: { hanClosed: 1, hanOpen: null, excludes: [] },
  tanyao: { hanClosed: 1, hanOpen: 1, excludes: [] },
  // [applyExcludes 方向性] 排除关系只应由「更高役」指向「被其包含的更低役」，
  // 若互相指向会导致两者在 applyExcludes 中被同时移除（含役満被拉低役连带清空）。
  // iipeiko 是 ryanpeikou 的子情形，故不在此处声明排除，由 ryanpeikou 单向排除 iipeiko。
  iipeiko: { hanClosed: 1, hanOpen: null, excludes: [] },
  yakuhaiHaku: { hanClosed: 1, hanOpen: 1, excludes: [] },
  yakuhaiHatsu: { hanClosed: 1, hanOpen: 1, excludes: [] },
  yakuhaiChun: { hanClosed: 1, hanOpen: 1, excludes: [] },
  yakuhaiSeatWind: { hanClosed: 1, hanOpen: 1, excludes: [] },
  yakuhaiRoundWind: { hanClosed: 1, hanOpen: 1, excludes: [] },
  rinshan: { hanClosed: 1, hanOpen: 1, excludes: [] },
  chankan: { hanClosed: 1, hanOpen: 1, excludes: [] },
  haitei: { hanClosed: 1, hanOpen: 1, excludes: [] },
  houtei: { hanClosed: 1, hanOpen: 1, excludes: [] },
  doubleRiichi: { hanClosed: 2, hanOpen: null, excludes: ['riichi'] },
  sanshokuDoujun: { hanClosed: 2, hanOpen: 1, excludes: [] },
  ittsu: { hanClosed: 2, hanOpen: 1, excludes: [] },
  // chanta 是 junchan 的子情形（junchan 恒满足 chanta 的谓词），排除关系单向由 junchan 声明。
  chanta: { hanClosed: 2, hanOpen: 1, excludes: [] },
  chiitoitsu: { hanClosed: 2, hanOpen: null, excludes: ['ryanpeikou'] },
  toitoi: { hanClosed: 2, hanOpen: 2, excludes: [] },
  // sanankou 是 suuankou 的子情形（4 暗刻恒满足 sanankou 的 >=3 判据），排除关系单向由 suuankou 声明。
  sanankou: { hanClosed: 2, hanOpen: 2, excludes: [] },
  sanshokuDoukou: { hanClosed: 2, hanOpen: 2, excludes: [] },
  sankantsu: { hanClosed: 2, hanOpen: 2, excludes: ['suukantsu'] },
  shousangen: { hanClosed: 2, hanOpen: 2, excludes: ['daisangen'] },
  // honroutou 是 chinroutou 的子情形（全幺九恒满足 honroutou 的谓词），排除关系单向由 chinroutou 声明；
  // 若此处也反向声明，会在 applyExcludes 中把 chinroutou 自己一并误删（连累役満消失）。
  honroutou: { hanClosed: 2, hanOpen: 2, excludes: [] },
  honitsu: { hanClosed: 3, hanOpen: 2, excludes: ['chinitsu'] },
  junchan: { hanClosed: 3, hanOpen: 2, excludes: ['chanta'] },
  ryanpeikou: { hanClosed: 3, hanOpen: null, excludes: ['iipeiko', 'chiitoitsu'] },
  chinitsu: { hanClosed: 6, hanOpen: 5, excludes: [] },
  kokushi: { hanClosed: 13, hanOpen: null, excludes: [], yakumanMultiplier: 1 },
  kokushi13: { hanClosed: 26, hanOpen: null, excludes: ['kokushi'], yakumanMultiplier: 2 },
  suuankou: { hanClosed: 13, hanOpen: null, excludes: ['sanankou', 'toitoi'], yakumanMultiplier: 1 },
  suuankouTanki: { hanClosed: 26, hanOpen: null, excludes: ['suuankou', 'sanankou', 'toitoi'], yakumanMultiplier: 2 },
  daisangen: {
    hanClosed: 13,
    hanOpen: 13,
    excludes: ['shousangen', 'yakuhaiHaku', 'yakuhaiHatsu', 'yakuhaiChun'],
    yakumanMultiplier: 1,
  },
  tsuuiisou: { hanClosed: 13, hanOpen: 13, excludes: ['honroutou', 'toitoi'], yakumanMultiplier: 1 },
  ryuuiisou: { hanClosed: 13, hanOpen: 13, excludes: [], yakumanMultiplier: 1 },
  chinroutou: { hanClosed: 13, hanOpen: 13, excludes: ['honroutou', 'toitoi', 'junchan'], yakumanMultiplier: 1 },
  shousuushii: { hanClosed: 13, hanOpen: 13, excludes: [], yakumanMultiplier: 1 },
  daisuushii: { hanClosed: 26, hanOpen: 26, excludes: ['shousuushii'], yakumanMultiplier: 2 },
  suukantsu: { hanClosed: 13, hanOpen: 13, excludes: ['sankantsu'], yakumanMultiplier: 1 },
  chuuren: { hanClosed: 13, hanOpen: null, excludes: ['chinitsu'], yakumanMultiplier: 1 },
  junseiChuuren: { hanClosed: 26, hanOpen: null, excludes: ['chuuren', 'chinitsu'], yakumanMultiplier: 2 },
  tenhou: { hanClosed: 13, hanOpen: null, excludes: [], yakumanMultiplier: 1 },
  chiihou: { hanClosed: 13, hanOpen: null, excludes: [], yakumanMultiplier: 1 },
};

// ───────────────────────────────────────────────────────────────────────
// 结构性辅助函数（均只读 Decomposition/WinContext，符合 INV-D9）
// ───────────────────────────────────────────────────────────────────────

const HAKU = 31,
  HATSU = 32,
  CHUN = 33;
const DRAGONS = [HAKU, HATSU, CHUN] as const;
const WINDS = [27, 28, 29, 30] as const;

function isStd(d: Decomposition): d is StandardDecomposition {
  return d.kind === 'standard';
}

/** 标准形：全部面子 tiles + 雀头，铺平为一个 TileType 列表；七対子：7 対；国士：n/a */
function collectAllTiles(d: Decomposition): TileType[] | null {
  if (d.kind === 'standard') return [...d.sets.flatMap((s) => s.tiles), d.pair];
  if (d.kind === 'chiitoitsu') return d.pairs.slice();
  return null;
}

/** [DM 手牌→(D)] 由分解结果还原 34 维计数——分解保牌守恒，不违反 INV-D9（仍只读 Decomposition） */
function reconstructCounts(d: StandardDecomposition): TileCounts {
  const c = newCounts();
  for (const s of d.sets) for (const t of s.tiles) c[t]++;
  c[d.pair] += 2;
  return c;
}

function hasKoutsuOrKantsuOf(sets: DecomposedSet[], type: TileType): boolean {
  return sets.some((s) => (s.kind === 'koutsu' || s.kind === 'kantsu') && s.tiles[0] === type);
}

/** [RS-U3 备注][sanankou.contextDeps] 荣和完成的刻子按明刻计——供 sanankou/suuankou 复用 */
function countConcealedTriplets(d: StandardDecomposition, ctx: WinContext): number {
  let n = 0;
  d.sets.forEach((s, idx) => {
    if (s.kind !== 'koutsu' && s.kind !== 'kantsu') return;
    const demoted =
      ctx.ron && !d.winTileRole.asPair && d.winTileRole.setIndex === idx && s.kind === 'koutsu';
    if (s.concealed && !demoted) n++;
  });
  return n;
}

/** [RS-Y pinfu.contextDeps] 结构性平和形：全顺子、雀头非役牌、両面待ち（与门清无关，供喰い平和形符计算复用） */
export function isPinfuShape(d: Decomposition, ctx: WinContext): boolean {
  if (!isStd(d)) return false;
  if (d.sets.some((s) => s.kind !== 'shuntsu')) return false;
  if (isYakuhaiTile(d.pair, ctx)) return false;
  return d.waitShape === 'ryanmen';
}

function isYakuhaiTile(t: TileType, ctx: WinContext): boolean {
  if (t === HAKU || t === HATSU || t === CHUN) return true;
  if (t === ctx.roundWind || t === ctx.seatWind) return true;
  return false;
}

function countDuplicateShuntsuPairs(sets: DecomposedSet[]): number {
  const sig = new Map<string, number>();
  for (const s of sets) {
    if (s.kind !== 'shuntsu') continue;
    const k = s.tiles.join(',');
    sig.set(k, (sig.get(k) ?? 0) + 1);
  }
  let pairs = 0;
  for (const c of sig.values()) pairs += Math.floor(c / 2);
  return pairs;
}

function hasTerminalOrHonorInSet(s: DecomposedSet): boolean {
  if (s.kind === 'shuntsu') {
    const sorted = [...s.tiles].sort((a, b) => a - b);
    return isTerminal(sorted[0]) || isTerminal(sorted[2]);
  }
  return isTerminalOrHonor(s.tiles[0]);
}

// ───────────────────────────────────────────────────────────────────────
// D1　45 个役谓词（RULESET RS-Y §8.1-§8.4 逐条编号见注释）
// ───────────────────────────────────────────────────────────────────────

type Predicate = (d: Decomposition, ctx: WinContext) => boolean;

const PREDICATES: Record<RiichiYakuId, Predicate> = {
  // §8.1 一番役
  riichi: (_d, ctx) => ctx.riichiDeclared, // [RS-A2]
  ippatsu: (_d, ctx) => ctx.riichiDeclared && ctx.ippatsu, // [RS-Y ippatsu.contextDeps]
  menzenTsumo: (_d, ctx) => ctx.menzen && ctx.tsumo,
  pinfu: (d, ctx) => isStd(d) && isPinfuShape(d, ctx),
  tanyao: (d, ctx) => {
    if (!ctx.menzen && !ctx.config.kuitan) return false; // [RULESET §13 kuitan]
    const tiles = collectAllTiles(d);
    if (!tiles) return false; // 国士恒为幺九，不可能断幺九
    return tiles.every((t) => !isTerminalOrHonor(t));
  },
  iipeiko: (d) => isStd(d) && countDuplicateShuntsuPairs(d.sets) >= 1,
  yakuhaiHaku: (d) => isStd(d) && hasKoutsuOrKantsuOf(d.sets, HAKU),
  yakuhaiHatsu: (d) => isStd(d) && hasKoutsuOrKantsuOf(d.sets, HATSU),
  yakuhaiChun: (d) => isStd(d) && hasKoutsuOrKantsuOf(d.sets, CHUN),
  yakuhaiSeatWind: (d, ctx) => isStd(d) && hasKoutsuOrKantsuOf(d.sets, ctx.seatWind),
  yakuhaiRoundWind: (d, ctx) => isStd(d) && hasKoutsuOrKantsuOf(d.sets, ctx.roundWind),
  rinshan: (_d, ctx) => ctx.isRinshan && ctx.tsumo,
  chankan: (_d, ctx) => ctx.isChankan,
  haitei: (_d, ctx) => ctx.isHaitei && ctx.tsumo,
  houtei: (_d, ctx) => ctx.isHoutei && ctx.ron,

  // §8.2 二番役
  doubleRiichi: (_d, ctx) => ctx.riichiDeclared && ctx.doubleRiichi,
  sanshokuDoujun: (d) => {
    if (!isStd(d)) return false;
    const starts = new Map<number, Set<Suit>>();
    for (const s of d.sets) {
      if (s.kind !== 'shuntsu') continue;
      const sorted = [...s.tiles].sort((a, b) => a - b);
      const r = rankOf(sorted[0]);
      const su = suitOf(sorted[0]);
      if (!starts.has(r)) starts.set(r, new Set());
      starts.get(r)!.add(su);
    }
    for (const suits of starts.values()) {
      if (suits.has(Suit.Man) && suits.has(Suit.Pin) && suits.has(Suit.Sou)) return true;
    }
    return false;
  },
  ittsu: (d) => {
    if (!isStd(d)) return false;
    for (const suit of [Suit.Man, Suit.Pin, Suit.Sou]) {
      const starts = new Set<number>();
      for (const s of d.sets) {
        if (s.kind !== 'shuntsu') continue;
        const sorted = [...s.tiles].sort((a, b) => a - b);
        if (suitOf(sorted[0]) === suit) starts.add(rankOf(sorted[0]));
      }
      if (starts.has(1) && starts.has(4) && starts.has(7)) return true;
    }
    return false;
  },
  // [J1，DEC-048] 要求分解含至少一个顺子；对七对子不成立——主流（EMA2016）口径，
  // 原 v0.1a 允许全刻子手与七对子形均成立，无 RULESET/役表依据（见 REVIEW-DISPOSITION #7/#8）。
  chanta: (d) => {
    if (!isStd(d)) return false;
    return d.sets.some((s) => s.kind === 'shuntsu') && d.sets.every(hasTerminalOrHonorInSet) && isTerminalOrHonor(d.pair);
  },
  chiitoitsu: (d) => d.kind === 'chiitoitsu',
  toitoi: (d) => isStd(d) && d.sets.every((s) => s.kind !== 'shuntsu'),
  sanankou: (d, ctx) => isStd(d) && countConcealedTriplets(d, ctx) >= 3,
  sanshokuDoukou: (d) => {
    if (!isStd(d)) return false;
    const ranks = new Map<number, Set<Suit>>();
    for (const s of d.sets) {
      if (s.kind !== 'koutsu' && s.kind !== 'kantsu') continue;
      const t = s.tiles[0];
      if (isHonor(t)) continue;
      const r = rankOf(t);
      if (!ranks.has(r)) ranks.set(r, new Set());
      ranks.get(r)!.add(suitOf(t));
    }
    for (const suits of ranks.values()) {
      if (suits.has(Suit.Man) && suits.has(Suit.Pin) && suits.has(Suit.Sou)) return true;
    }
    return false;
  },
  sankantsu: (d) => isStd(d) && d.sets.filter((s) => s.kind === 'kantsu').length === 3,
  shousangen: (d) => {
    if (!isStd(d)) return false;
    const triplet = DRAGONS.filter((t) => hasKoutsuOrKantsuOf(d.sets, t));
    return triplet.length === 2 && (DRAGONS as readonly number[]).includes(d.pair) && !triplet.includes(d.pair as any);
  },
  honroutou: (d) => {
    if (d.kind === 'chiitoitsu') return d.pairs.every((t) => isTerminalOrHonor(t));
    if (!isStd(d)) return false;
    return d.sets.every((s) => s.tiles.every((t) => isTerminalOrHonor(t))) && isTerminalOrHonor(d.pair);
  },

  // §8.3 三番及以上
  honitsu: (d) => {
    const tiles = collectAllTiles(d);
    if (!tiles) return false;
    const suits = new Set(tiles.filter((t) => !isHonor(t)).map(suitOf));
    return suits.size === 1 && tiles.some(isHonor);
  },
  // [J1，DEC-048] 同 chanta：要求至少一个顺子，对七对子不成立。
  junchan: (d) => {
    if (!isStd(d)) return false;
    const noHonor = d.sets.every((s) => s.tiles.every((t) => !isHonor(t))) && !isHonor(d.pair);
    return noHonor && d.sets.some((s) => s.kind === 'shuntsu') && d.sets.every(hasTerminalOrHonorInSet) && isTerminalOrHonor(d.pair);
  },
  ryanpeikou: (d) => isStd(d) && countDuplicateShuntsuPairs(d.sets) >= 2,
  chinitsu: (d) => {
    const tiles = collectAllTiles(d);
    if (!tiles) return false;
    const suits = new Set(tiles.filter((t) => !isHonor(t)).map(suitOf));
    return suits.size === 1 && !tiles.some(isHonor);
  },

  // §8.4 役満
  kokushi: (d) => d.kind === 'kokushi',
  kokushi13: (d) => d.kind === 'kokushi' && d.waitForm === 'thirteenWait',
  suuankou: (d, ctx) => isStd(d) && countConcealedTriplets(d, ctx) === 4,
  suuankouTanki: (d, ctx) => isStd(d) && d.winTileRole.asPair === true && countConcealedTriplets(d, ctx) === 4,
  daisangen: (d) => isStd(d) && DRAGONS.every((t) => hasKoutsuOrKantsuOf(d.sets, t)),
  tsuuiisou: (d) => {
    const tiles = collectAllTiles(d);
    if (!tiles) return false;
    return tiles.every(isHonor);
  },
  ryuuiisou: (d) => {
    const allowed = new Set([19, 20, 21, 23, 25, HATSU]); // s2,s3,s4,s6,s8,発
    const tiles = collectAllTiles(d);
    if (!tiles) return false;
    return tiles.every((t) => allowed.has(t));
  },
  chinroutou: (d) => {
    const tiles = collectAllTiles(d);
    if (!tiles) return false;
    return tiles.every(isTerminal);
  },
  shousuushii: (d) => {
    if (!isStd(d)) return false;
    const triplet = WINDS.filter((t) => hasKoutsuOrKantsuOf(d.sets, t));
    return triplet.length === 3 && (WINDS as readonly number[]).includes(d.pair) && !triplet.includes(d.pair as any);
  },
  daisuushii: (d) => isStd(d) && WINDS.every((t) => hasKoutsuOrKantsuOf(d.sets, t)),
  suukantsu: (d) => isStd(d) && d.sets.filter((s) => s.kind === 'kantsu').length === 4,
  chuuren: (d) => isChuurenPattern(d) !== null,
  junseiChuuren: (d) => isChuurenPattern(d) === 'pure',
  tenhou: (_d, ctx) => ctx.isDealer && ctx.isFirstGoAround && ctx.noCallsYet && ctx.tsumo,
  chiihou: (_d, ctx) => !ctx.isDealer && ctx.isFirstGoAround && ctx.noCallsYet && ctx.tsumo,
};

/**
 * [RS-Y chuuren.notes] 九蓮宝燈：门清单一花色，13 张为 1112345678999 的超集（14 张，多 1 张在 1-9 任意位）。
 * 纯正九蓮宝燈：和牌前恰为标准 1112345678999（去掉和牌张后精确匹配该形）。
 * 返回 'pure' | 'impure' | null（不成立）。
 */
function isChuurenPattern(d: Decomposition): 'pure' | 'impure' | null {
  if (!isStd(d)) return null;
  if (d.sets.some((s) => s.fromMeld)) return null; // [RS-Y hanOpen=null] 门清限定
  const counts = reconstructCounts(d);
  for (let base = 0; base <= 18; base += 9) {
    const otherSuitUsed = [0, 9, 18]
      .filter((b) => b !== base)
      .some((b) => Array.from({ length: 9 }, (_, i) => counts[b + i]).some((c) => c > 0));
    const honorUsed = Array.from({ length: 7 }, (_, i) => counts[27 + i]).some((c) => c > 0);
    if (otherSuitUsed || honorUsed) continue;
    const slice = Array.from({ length: 9 }, (_, i) => counts[base + i]);
    if (slice[0] < 3 || slice[8] < 3) continue;
    if (![1, 2, 3, 4, 5, 6, 7].every((i) => slice[i] >= 1)) continue;
    if (slice.reduce((a, b) => a + b, 0) !== 14) continue;
    // 纯正判定：去掉和牌张后，剩余 13 张精确为 [3,1,1,1,1,1,1,1,3]
    const pre = slice.slice();
    const wtRank = rankOf(d.winTile);
    const wtInThisSuit = suitOf(d.winTile) === base / 9 && !isHonor(d.winTile);
    if (wtInThisSuit) pre[wtRank - 1] -= 1;
    const isPure = wtInThisSuit && pre[0] === 3 && pre[8] === 3 && [1, 2, 3, 4, 5, 6, 7].every((i) => pre[i] === 1);
    return isPure ? 'pure' : 'impure';
  }
  return null;
}

// ───────────────────────────────────────────────────────────────────────
// D2/D3　组装：喰い下がり（hanOpen）· 排除关系 · 役満复合与优先
// ───────────────────────────────────────────────────────────────────────

function applyExcludes(results: YakuResult[]): YakuResult[] {
  const present = new Set(results.map((r) => r.id));
  const removed = new Set<RiichiYakuId>();
  for (const r of results) {
    for (const ex of YAKU_META[r.id].excludes) {
      if (present.has(ex)) removed.add(ex);
    }
  }
  return results.filter((r) => !removed.has(r.id));
}

const ALL_YAKU_IDS = Object.keys(YAKU_META) as RiichiYakuId[];

/**
 * [D1-D3] 对一个分解求值出全部成立的役。
 * [RS-Y8.4]「役満成立时，全部普通役被无效化，不与番数相加。复数役满可叠加」——
 * 若结果中含役満，过滤掉全部非役満条目，只保留役満（可多条叠加）。
 */
export function evaluateYaku(d: Decomposition, ctx: WinContext): YakuResult[] {
  let raw: YakuResult[] = [];
  for (const id of ALL_YAKU_IDS) {
    if (!PREDICATES[id](d, ctx)) continue;
    const meta = YAKU_META[id];
    if (meta.yakumanMultiplier) {
      // [RULESET §13 doubleYakuman] 默认 false 时 2 倍役満降为 1 倍
      const mult = meta.yakumanMultiplier === 2 && !ctx.config.doubleYakuman ? 1 : meta.yakumanMultiplier;
      raw.push({ id, han: mult, isYakuman: true });
    } else {
      const han = ctx.menzen ? meta.hanClosed : meta.hanOpen;
      if (han === null || han === undefined) continue; // [RS-Y hanOpen=null] 副露时该役不成立
      raw.push({ id, han, isYakuman: false });
    }
  }
  raw = applyExcludes(raw);
  if (raw.some((r) => r.isYakuman)) raw = raw.filter((r) => r.isYakuman); // [RS-Y8.4]
  return raw;
}

export { YAKU_META, ALL_YAKU_IDS };
