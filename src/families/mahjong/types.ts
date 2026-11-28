// src/families/mahjong/types.ts
// TASK-002 CREATES #1 — Decomposition / Meld / Wait / WinContext / YakuId
//
// 依据：RULESET_riichi_v0.1.md（下称 RS）· DATA_MODEL_v0.3.md DM-7（下称 DM）· ADR-027 D1/D2
//
// [RULESET RS-T1] 34 种牌的编码：0-8=m1-9, 9-17=p1-9, 18-26=s1-9, 27-30=z1-4(东南西北), 31-33=z5-7(白发中)
// [DATA_MODEL DM-2.1/DM-2.3][ADR-024 G2] TileType 是种类（0-41，34-41 为花牌，本规则集不使用）；
// TileCounts 长度固定 42（DM-2.3【固定】）——前 34 项（0-4）是 RS-T1 的 34 种牌，
// 后 8 项（0-1）是花牌，为四套规则并集预留（M3：现在加字段，恒为默认值，后续会话不得以死代码为由删除）。
// 【固定】分解器 / 向听 / 役判定只读前 TILE_KIND_COUNT 项（INV-D11）：花牌不参与和牌形判定，
// 长度从 34 改为 42 对这三层无感——本文件之外的任何新代码都不得把 TILE_KIND_COUNT 当作数组长度使用。
//
// [ADR-027 D2] 本文件不含任何运行期查表；YakuId 为字面量联合类型（M2 强度 1：类型签名即约束）。

/** [DM-2.1] 牌的种类，0-41（34-41 为花牌，见 ADR-024 G2） */
export type TileType = number;

/** [DM-2.3][ADR-024 G2] 计数向量，长度固定 42：前 34 项每项 0-4，后 8 项（花牌）每项 0-1。
 *  分解器 / 向听 / 役判定的输入一律是 TileCounts，但只读前 TILE_KIND_COUNT 项（INV-D11）。 */
export type TileCounts = Int8Array;

/** [RULESET RS-T1] 参与和牌形判定的牌种数——分解器/向听/役表的循环上界，不得改为 42（INV-D11） */
export const TILE_KIND_COUNT = 34;

/** [DM-2.3][ADR-024 G2] 花牌种数：34–37 春夏秋冬、38–41 梅兰菊竹（TASK-055 §1.6），各仅 1 张，不参与和牌形判定 */
export const FLOWER_KIND_COUNT = 8;

/** 每组花牌的张数（春夏秋冬 / 梅兰菊竹 各一组，TASK-055 §1.6） */
export const FLOWERS_PER_SET = FLOWER_KIND_COUNT / 2;

/**
 * [DM-2.1]【固定】非花牌每种恰好 4 张——「关系不可配置。它使『某种牌恰好 4 张』成为编码自带
 * 的性质，而非需维护的约束」。命名此常量是为了不在 remainingCounts() 等消费方重新写出字面量
 * `4`（INV-D1 明文禁止的三个字面量之一）。花牌不适用此常量，见 FLOWER_KIND_COUNT 附近注释
 * （每种花牌只有 1 张，`copyOf===0` 的槽）。
 */
export const TILES_PER_KIND = 4;

/**
 * [RS-W1] 一般形的面子数（4 面子 + 1 雀头，副露占位计入面子数）——命名以免在向听/分解里重写字面量 `4`（INV-D1，TASK-037）
 */
export const STANDARD_SET_COUNT = 4;

/** 门前手牌的"13 张等价"张数（不含摸到的第 14 张）：每个面子槽 3 张 + 雀头待成的 1 张（INV-D1，TASK-037） */
export const HAND_SIZE = 3 * STANDARD_SET_COUNT + 1;

/** [DM-2.3] TileCounts 的实际分配长度——`newCounts()` 必须用它，不得用 TILE_KIND_COUNT */
export const TILE_COUNTS_LENGTH = TILE_KIND_COUNT + FLOWER_KIND_COUNT;

/** [RS-T1] 34 种牌类别边界，供 D1 谓词与 A1-A3 判定幺九/字牌/花色使用 */
export const enum Suit {
  Man = 0,
  Pin = 1,
  Sou = 2,
  Wind = 3,
  Dragon = 4,
}

export function suitOf(t: TileType): Suit {
  if (t < 9) return Suit.Man;
  if (t < 18) return Suit.Pin;
  if (t < 27) return Suit.Sou;
  if (t < 31) return Suit.Wind;
  return Suit.Dragon;
}

/** 数牌在花色内的点数 1-9；字牌返回 -1（无点数概念） */
export function rankOf(t: TileType): number {
  const s = suitOf(t);
  if (s === Suit.Man) return t - 0 + 1;
  if (s === Suit.Pin) return t - 9 + 1;
  if (s === Suit.Sou) return t - 18 + 1;
  return -1;
}

/** [RS-Y §8.1 tanyao 定义域] 幺九牌 = 1/9 数牌 或 任意字牌 */
export function isTerminalOrHonor(t: TileType): boolean {
  const s = suitOf(t);
  if (s === Suit.Wind || s === Suit.Dragon) return true;
  const r = rankOf(t);
  return r === 1 || r === 9;
}

export function isHonor(t: TileType): boolean {
  const s = suitOf(t);
  return s === Suit.Wind || s === Suit.Dragon;
}

export function isTerminal(t: TileType): boolean {
  return !isHonor(t) && (rankOf(t) === 1 || rankOf(t) === 9);
}

/** [DM-2.3] 分配整条 42 长计数向量（含花牌槽），不得用 TILE_KIND_COUNT 分配 */
export function newCounts(): TileCounts {
  return new Int8Array(TILE_COUNTS_LENGTH);
}

export function cloneCounts(c: TileCounts): TileCounts {
  return c.slice() as TileCounts;
}

/** 全长比较（含花牌槽）——不是「和牌形是否相同」，是「两条计数向量是否逐位相等」（INV-D5 用途） */
export function countsEqual(a: TileCounts, b: TileCounts): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** [INV-D11] 只统计前 TILE_KIND_COUNT 项——花牌不计入手牌张数，这是刻意的范围限制，不是遗漏 */
export function totalCount(c: TileCounts): number {
  let n = 0;
  for (let i = 0; i < TILE_KIND_COUNT; i++) n += c[i];
  return n;
}

// ─────────────────────────────────────────────────────────────────────────
// Meld — 已鸣副露（输入给 decompose 的固定面子，不参与枚举）
// [RS-M1][RS-K1] 吃/碰/杠三类；[DM-4.4] concealed 区分暗杠 vs 其余
// ─────────────────────────────────────────────────────────────────────────

export type MeldKind = 'chi' | 'pon' | 'kan';

export interface Meld {
  kind: MeldKind;
  /** [RS-K1] 暗杠 concealed=true；大明杠/加杠/吃/碰 concealed=false。决定门清是否破坏、符计算明杠暗杠口径。 */
  concealed: boolean;
  /** 构成该副露的牌种类；chi=3 个相邻数牌类型，pon=3 个同类型，kan=4 个同类型 */
  tiles: TileType[];
}

// ─────────────────────────────────────────────────────────────────────────
// Decomposition — decompose() 的返回元素
// [ADR-027 D1] 核心原语返回全部合法分解的集合，非最优的一个
// [DM-7.1] waitShape 属于分解结果，不属于上下文
// ─────────────────────────────────────────────────────────────────────────

export type SetKind = 'shuntsu' | 'koutsu' | 'kantsu';

export interface DecomposedSet {
  kind: SetKind;
  /** shuntsu: 3 个相邻类型；koutsu: 3 个同类型；kantsu: 4 个同类型 */
  tiles: TileType[];
  /**
   * [RS-U3 备注][yaku_riichi_v0.1.json sanankou.contextDeps]
   * 「荣和完成的刻子按明刻计」——三暗刻判定与符计算同口径。
   * 暗杠固定为 concealed=true（RS-K1，不受荣和影响：杠不因荣和降级）。
   */
  concealed: boolean;
  /** 是否来自输入的 Meld（副露），而非本手牌内分解出的暗侧面子 */
  fromMeld: boolean;
}

export type WaitShape = 'ryanmen' | 'kanchan' | 'penchan' | 'shanpon' | 'tanki';

export interface StandardDecomposition {
  kind: 'standard';
  /** [RS-W1] 4 面子 + 1 雀头，副露占位计入面子数（ADR-027 表格 A1） */
  sets: DecomposedSet[]; // 恰好 4
  pair: TileType;
  winTile: TileType;
  /** 和牌张在分解中的角色：落在第几个面子里，还是充当雀头 */
  winTileRole: { setIndex: number; asPair: boolean };
  /** [RS-Y pinfu.contextDeps] 平和要求 waitShape === 'ryanmen'；[RS-U5] 符计算的直接输入 */
  waitShape: WaitShape;
}

export interface ChiitoitsuDecomposition {
  kind: 'chiitoitsu';
  /** [RS-Y chiitoitsu.notes][A2] 7 个相异对子；同一牌 4 枚不可组成两对。
   *  例外：decompose 传 sevenPairs: 'allowQuad'（港式 RH-W1，TASK-056）时同种 4 张计为两对，该种在此出现两次 */
  pairs: TileType[]; // 恰好 7，按种类升序；缺省口径下两两相异
  winTile: TileType;
}

export interface KokushiDecomposition {
  kind: 'kokushi';
  /** 持有的 13 种幺九牌（去重），恰好覆盖 13 种幺九 */
  tiles: TileType[]; // 恰好 13 个相异类型
  /** 13 种中持有 2 张的那一种（雀头角色） */
  pairedType: TileType;
  winTile: TileType;
  /**
   * [RULESET RS-Y §8.4 kokushi13.contextDeps=wait13][A3]
   * 「13 面待ち需与单骑区分」：役满判定依赖此区分。
   * 'thirteenWait'：和牌前已集齐 13 种各一张，单钓其中任一张（含重复那张）均成和 → 十三面。
   * 'tanki'：和牌前已有其中 12 种齐 + 1 对，单钓缺的那 1 种 → 非十三面。
   */
  waitForm: 'thirteenWait' | 'tanki';
}

/** [ADR-027 D1] decompose() 的返回元素类型；decompose() 返回 Decomposition[] */
export type Decomposition = StandardDecomposition | ChiitoitsuDecomposition | KokushiDecomposition;

// ─────────────────────────────────────────────────────────────────────────
// RuleConfig —— [TASK-001a / DEC-039，TASK-007 / DEC-053 补全] DATA_MODEL §10 把它归
// src/ruleset/riichi/，但本层的 MahjongState.config（state.ts）引用它，迁走会产生
// families→ruleset 反向依赖（违反 ADR-003），故物理位置永久留本层——`TD-A14` 已于
// `DEC-053` 正式关闭（现状拆分：接口形状留 families，`DEFAULT_RULE_CONFIG` 具体值已在
// src/ruleset/riichi/types.ts，不做代码搬迁）。WinContext / DEFAULT_RULE_CONFIG / YakuResult
// 已迁至 src/ruleset/riichi/types.ts；Seat 已迁至 src/platform/seat.ts。
// ─────────────────────────────────────────────────────────────────────────

/** [RULESET §13] 14 项配置项全集（`TD-A12` 已于 `TASK-007`/`DEC-053` 补全其余 9 行） */
export interface RuleConfig {
  /** [RS-Y kuitan][RULESET §13] 副露断幺九是否成立；MVP 默认 true */
  kuitan: boolean;
  /** [RS-Y8.4] ダブル役満是否生效；MVP 默认 false */
  doubleYakuman: boolean;
  /** [RS-S3] 切り上げ満貫；MVP 默认 false（本任务 DoD 要求 disabled，见 score_table 注记） */
  roundUpMangan: boolean;
  /** [RS-S4] 13 番以上按役满计；MVP 默认 true */
  kazoeYakuman: boolean;
  /** [RS-U4] 连风牌雀头符；MVP 默认 2 */
  doubleWindPairFu: 2 | 4;

  /** [RS-T3][TASK-007] 赤宝牌按花色启用；MVP 默认全开 `{1,1,1}`（`REVIEW-DISPOSITION.md` #17 已采纳"三枚全开"，`RULESET §13` 该行同步勘误，原 v0.1d 默认 `0,0,0` 已改判） */
  akaDora: { m5: 0 | 1; p5: 0 | 1; s5: 0 | 1 };
  /** [RS-F1][TASK-007] 局制；MVP 默认 `'tonpuusen'`（东风战）。**Round 引擎层无消费点**——终局判定归环境层 `advanceMatch`（尚未实现），本字段按 M3 并集预留模式加入 */
  gameLength: 'tonpuusen' | 'hanchan';
  /** [RS-F3][TASK-007] 和了止め/听牌止め；MVP 默认 `true`。**Round 引擎层无消费点**，理由同 `gameLength` */
  agariYame: boolean;
  /** [RS-F3][TASK-007] 飞（击飞）；MVP 默认 `true`。有 Round 层消费点：`settlement.ts` `determineContinuation` */
  tobi: boolean;
  /** [RS-F4][TASK-007] 起始点；MVP 默认 25000。**Round 引擎层无消费点**（Match 级初值，由环境层 `RoundSetup.scores` 传入），字段按 M3 并集预留 */
  startPoints: number;
  /** [RS-F4][TASK-007] 返点（精算基准）；MVP 默认 30000。同上，无 Round 层消费点 */
  returnPoints: number;
  /** [RS-F4][TASK-007] 马点（ウマ），按名次索引（1 位…N 位）；MVP 默认 `[20, 10, -10, -20]`（RULESET 原文数字，单位换算留给结算/环境层，本字段不实现换算）。同上，无 Round 层消费点 */
  uma: readonly number[];
  /** [RS-M4][TASK-007] 多家荣和裁决；MVP 默认 `'headBump'`（头跳）。**唯一已实现的取值**——其余值在 `init()` 内显式抛错，不静默回退（呼应 `ADR-024` G1 A3 先例） */
  multiRon: 'headBump' | 'double' | 'triple';
  /** [RS-K4][TASK-007] 国士无双是否可抢暗杠；MVP 默认 `true`（`DEC-048`，EMA2016 §3.3.7）。抢暗杠窗口本身未实现，本字段目前不改变任何可观察行为，实现随独立立项（原 `kan.ts` 导出常量 `KOKUSHI_CHANKAN_ON_ANKAN_DEFAULT` 已迁入本字段） */
  kokushiChankanOnAnkan: boolean;
  /** [RS-K5][TASK-007] 大明杠/加杠的杠宝牌翻开时机（暗杠恒立即翻开，不受本配置管辖）；MVP 默认 `'afterDiscard'`。**唯一已实现的取值**——`'immediate'` 在 `init()` 内显式抛错 */
  kanDoraTiming: 'immediate' | 'afterDiscard';
  /** [RS-D2][TASK-007] 启用哪些途中流局判定；MVP 默认 `['kyuushuKyuuhai', 'sanchahou']`（RULESET §13 唯二两个已实现的分支，未列入 TD-R2 范围的其余变体） */
  abortiveDraws: readonly string[];
}

// ─────────────────────────────────────────────────────────────────────────
// YakuId — [ADR-027 D2] 役 / 番种 id 的字面量联合类型（M2 强度 1）
// [TASK-001a / DEC-039] 同 RuleConfig：冻结契约 actions.ts 的 GameEvent 引用它，暂留本层（TD-A14）
// [TASK-057，DEC-209 ▢-2] 族级 YakuId ＝ 各规则集 id 联合之并：立直 RiichiYakuId（45）| 港式 MacauYakuId（35）| 台式 TaiwanYakuId（31，TASK-064）| 川式 SichuanYakuId（19，TASK-071）；
// 两份联合都放本层（families 不得依赖 ruleset，ADR-003），台 / 川实现时各加一份。各规则集内部的穷尽表
// （立直 YAKU_META / 港式 MACAU_YAKU_META）按本规则集的联合定义，不随并集变宽。
// ─────────────────────────────────────────────────────────────────────────

/** [ADR-027 D2] 立直 45 条役，与 yaku_riichi_v0.1.json 的 45 条 id 一一对应 */
export type RiichiYakuId =
  // 8.1 一番役
  | 'riichi'
  | 'ippatsu'
  | 'menzenTsumo'
  | 'pinfu'
  | 'tanyao'
  | 'iipeiko'
  | 'yakuhaiHaku'
  | 'yakuhaiHatsu'
  | 'yakuhaiChun'
  | 'yakuhaiSeatWind'
  | 'yakuhaiRoundWind'
  | 'rinshan'
  | 'chankan'
  | 'haitei'
  | 'houtei'
  // 8.2 二番役
  | 'doubleRiichi'
  | 'sanshokuDoujun'
  | 'ittsu'
  | 'chanta'
  | 'chiitoitsu'
  | 'toitoi'
  | 'sanankou'
  | 'sanshokuDoukou'
  | 'sankantsu'
  | 'shousangen'
  | 'honroutou'
  // 8.3 三番及以上
  | 'honitsu'
  | 'junchan'
  | 'ryanpeikou'
  | 'chinitsu'
  // 8.4 役满
  | 'kokushi'
  | 'kokushi13'
  | 'suuankou'
  | 'suuankouTanki'
  | 'daisangen'
  | 'tsuuiisou'
  | 'ryuuiisou'
  | 'chinroutou'
  | 'shousuushii'
  | 'daisuushii'
  | 'suukantsu'
  | 'chuuren'
  | 'junseiChuuren'
  | 'tenhou'
  | 'chiihou';

/** [TASK-056 §1.2，TASK-057 迁入本层] 港式 35 个番种，与 yaku_macau_v0.1.json 的 35 条 id 一一对应（次序同 JSON；ruleset/macau/yaku.ts 再导出） */
export type MacauYakuId =
  | 'allSequences'
  | 'allTriplets'
  | 'halfFlush'
  | 'fullFlush'
  | 'mixedTerminals'
  | 'smallDragons'
  | 'bigDragons'
  | 'smallWinds'
  | 'sevenPairs'
  | 'dragonTripletHaku'
  | 'dragonTripletHatsu'
  | 'dragonTripletChun'
  | 'seatWindTriplet'
  | 'roundWindTriplet'
  | 'noFlowers'
  | 'seatFlower'
  | 'flowerSet'
  | 'flowerHand'
  | 'bigFlowerHand'
  | 'selfDraw'
  | 'concealedHand'
  | 'robbingKan'
  | 'winAfterKan'
  | 'doubleKanWin'
  | 'lastTileDraw'
  | 'allHonors'
  | 'pureTerminals'
  | 'nineGates'
  | 'thirteenOrphans'
  | 'bigWinds'
  | 'fourKans'
  | 'concealedTriplets'
  | 'heavenlyHand'
  | 'renHand'
  | 'earthlyHand';

/**
 * [TASK-064 F8，DEC-238] 台式 31 个台种 id（次序同 yaku_taiwan_v0.1.json；原在 ruleset/taiwan/yaku.ts，TASK-063），
 * 20 个与港式同名（TASK-063 F4）；含庄家台 'dealer'（HandWinner 庄家项，DEC-199 ④）。穷尽表 TAIWAN_YAKU_META 照旧按本联合定义。
 */
export type TaiwanYakuId =
  | 'dealer'
  | 'lianzhuang'
  | 'concealedHand'
  | 'selfDraw'
  | 'concealedSelfDraw'
  | 'singleWait'
  | 'roundWindTriplet'
  | 'seatWindTriplet'
  | 'dragonTriplet'
  | 'seatFlower'
  | 'flowerSet'
  | 'eightFlowers'
  | 'lastTileDraw'
  | 'lastDiscard'
  | 'winAfterKan'
  | 'robbingKan'
  | 'allSequences'
  | 'allMelded'
  | 'threeConcealed'
  | 'fourConcealed'
  | 'fiveConcealed'
  | 'allTriplets'
  | 'halfFlush'
  | 'fullFlush'
  | 'allHonors'
  | 'smallDragons'
  | 'bigDragons'
  | 'smallWinds'
  | 'bigWinds'
  | 'heavenlyHand'
  | 'earthlyHand';

/**
 * [TASK-071 §1.0，DEC-255 ▢-5] 川式 19 个番种 id（次序同 yaku_sichuan_v0.1.json）：自 ruleset/sichuan/yaku.ts 迁来并入族级 YakuId，
 * 原处改为类型再导出；SICHUAN_YAKU_META 仍按本联合穷尽。
 */
export type SichuanYakuId =
  | 'plainHand'
  | 'allTriplets'
  | 'fullFlush'
  | 'outsideHand'
  | 'sevenPairs'
  | 'fullFlushTriplets'
  | 'allTripletsTwoFiveEight'
  | 'fullFlushSevenPairs'
  | 'fullFlushOutside'
  | 'eighteenArhats'
  | 'dragonSevenPairs'
  | 'heavenlyHand'
  | 'earthlyHand'
  | 'fullFlushDragonSevenPairs'
  | 'winAfterKan'
  | 'discardAfterKan'
  | 'goldenHook'
  | 'selfDraw'
  | 'root';

/** HandWinner.yaku[].id 的类型（冻结契约 actions.ts）：各规则集 id 之并 */
export type YakuId = RiichiYakuId | MacauYakuId | TaiwanYakuId | SichuanYakuId;

// ─────────────────────────────────────────────────────────────────────────
// TileId — 牌的具体实例（[TASK-001b MODIFIES] 追加于 TASK-002 交付之后，不改动以上任何既有定义）
// 依据：DATA_MODEL_v0.4.md DM-2.1/2.2 · ADR-024 G2
//
// ★ 与本文件已有的 Meld（decompose 输入投影：TileType 计数、无来源信息）不是同一个类型。
// DATA_MODEL DM-4.4 定义的「状态模型 Meld」（TileId 实例 + fromSeat/calledTile/addedTile）
// 在 src/core/state.ts 中另外声明，两者同名不同形——是分层的刻意结果（DM-4.3「手牌的四种
// 形态」表：暗手牌/计数向量/分解结果/手牌+副露 各有不同的类型），不是命名冲突。消费两者的
// 代码必须在 import 处显式区分（例如 `import { Meld as StateMeld } from './state.js'`），
// 不得把二者混用或互相转型。
// ─────────────────────────────────────────────────────────────────────────

/** [DM-2.1] 牌的具体实例，0-167 */
export type TileId = number;

/**
 * [DM-2.1]【固定】typeOf = id >> 2 是编码自带的性质，不是需要维护的约束。
 * ★ 不是 INV-D6 的适用对象：INV-D6 只管 34 位 TileMask 的位运算（会被 32 位截断），
 * TileId 定义域 0-167，`>> 2` 运算不触及 32 位边界，这里的位移是安全的。
 */
export function typeOf(id: TileId): TileType {
  return id >> 2;
}

/** [DM-2.1] 同种牌的第几个实例，0-3 */
export function copyOf(id: TileId): number {
  return id & 3;
}

/** [DM-2.1][ADR-024 G2] 花牌：TileType 34-41，立直不使用（RS-T1「无花牌」，此处只提供判定不代表启用） */
export function isFlower(t: TileType): boolean {
  return t >= TILE_KIND_COUNT;
}

/**
 * [TASK-055 §1.6，RULESET_hk RH-T3 注记、RULESET_tw TW-17] 花牌所属的组：0 ＝ 春夏秋冬（34–37），1 ＝ 梅兰菊竹（38–41）。
 * 非花牌抛错（花牌序号只对花牌有意义；立直不调用）。
 */
export function flowerSet(t: TileType): 0 | 1 {
  assertFlower(t);
  return t - TILE_KIND_COUNT < FLOWERS_PER_SET ? 0 : 1;
}

/**
 * [TASK-055 §1.6] 花牌在组内的序号 1–4，对应东南西北（正花）：春 1 夏 2 秋 3 冬 4、梅 1 兰 2 菊 3 竹 4（传统序号）。
 * 非花牌抛错。
 */
export function flowerOrdinal(t: TileType): number {
  assertFlower(t);
  return ((t - TILE_KIND_COUNT) % FLOWERS_PER_SET) + 1;
}

function assertFlower(t: TileType): void {
  if (!Number.isInteger(t) || !isFlower(t) || t >= TILE_COUNTS_LENGTH) throw new Error(`not a flower tile type: ${t}`);
}

/** [ADR-024 G2 方案 A] 花牌仅占 copyOf===0 的那个 id 槽，其余 3 个槽永不使用（零运行时成本） */
export function flowerIdOf(t: TileType): TileId {
  return t << 2;
}

/** [DM-2.2] 赤五的三个具体 id：m5(type=4)*4, p5(type=13)*4, s5(type=22)*4 */
export const RED_IDS: readonly TileId[] = [16, 52, 88];

/**
 * [DM-2.2] 该 id 是否为赤五这个编码事实本身——不接 RuleConfig 的启用开关。
 * ✅【已裁决，`DEC-031`，2026-09-23，`OPEN_DECISIONS` E2】`RuleConfig.akaDora` 的权威形状
 * 定为 `RULESET §13` RS-T3 的按花色三个独立开关 `{ m5: 0|1, p5: 0|1, s5: 0|1 }`——
 * `DATA_MODEL` DM-2.2 原示例代码的 `cfg.akaDora.enabled`（单一布尔）已判定为过时简化写法
 * 并勘误（该字段本就由 RULESET §13 拥有，DATA_MODEL 的示例只是借用字段名演示"编码而非
 * if 分支"这个模式）。本函数继续刻意不接 `RuleConfig` 参数——它只给"是不是赤五"这个编码
 * 事实，真正读取 `akaDora` 三个开关的判定留给未来扩展 `RuleConfig` 字段面（该字段仍不在
 * TASK-002 已交付的 D1-D6 范围内）、真正需要计算赤宝牌番数的任务。
 */
export function isRedTileId(id: TileId): boolean {
  return RED_IDS.includes(id);
}

/**
 * [DM-2.4]【固定】34 位掩码，禁用 JS `<<`/`|`/`&` 操作——JS 位运算符先把操作数转为 32 位
 * 有符号整数，位 32/33（z6/z7，发与中）会被静默截断（INV-D6）。一律用下面三个算术版本读写。
 */
export type TileMask = number;

export function maskBit(t: TileType): number {
  return 2 ** t;
}

export function maskHas(m: TileMask, t: TileType): boolean {
  return Math.floor(m / maskBit(t)) % 2 === 1;
}

export function maskSet(m: TileMask, t: TileType): TileMask {
  return maskHas(m, t) ? m : m + maskBit(t);
}
