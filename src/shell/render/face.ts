// shell/render/face.ts —— 牌面文字（占位资产，INV-A8；系统字体，零外部资源，INV-A9）
//
// 纯函数，无 DOM。牌 → { 主字, 花色字, 是否赤五 }，例："5" + "万"、"东" + ""。
// TASK-081：是否画赤五由调用方按桌面样式传入（TableStyle.redFives；港式 / 台式不画）；缺省画，与本任务之前逐字相同。
import { typeOf, isRedTileId, isFlower, rankOf } from '../model/index.js';
import type { TileId, TileType } from '../model/index.js';
import { text } from '../text/index.js';

/** 每个花色的点数张数——RS-T1 编码 0–8 万 / 9–17 筒 / 18–26 索（types.ts suitOf 同口径） */
const RANKS_PER_SUIT = 9;
/** 数牌花色数（万 / 筒 / 条）。花色字、字牌字、花字与赤五前缀在文案表 text().tiles（TASK-093）：
 *  花色字是牌面、事件文字与定缺门名（"缺万 / 缺筒 / 缺条"）共用——TASK-092 T5；字牌 RS-T1 27–30 ＝ 东南西北、31–33 ＝ 白发中（TASK-092 T4） */
const SUIT_COUNT = 3;
const HONOR_BASE = RANKS_PER_SUIT * SUIT_COUNT;
/** 字牌种数（东南西北白发中） */
const HONOR_COUNT = 7;
const suitChar = (t: TileType): string => text().tiles.suits[Math.floor(t / RANKS_PER_SUIT)]!;
const honorChar = (t: TileType): string => text().tiles.honors[t - HONOR_BASE]!;
/** 白板（字牌第 5 张）：纯白牌，渲染时加细边框防与桌面混淆 */
const WHITE_DRAGON = HONOR_BASE + 4;

export interface TileFace {
  readonly id: TileId;
  /** 牌种（精灵图格子与白板边框的依据） */
  readonly type: TileType;
  /** 点数（'1'–'9'）或字牌字 */
  readonly main: string;
  /** 花色字（万/筒/条）；字牌与花牌为空串 */
  readonly suit: string;
  readonly red: boolean;
  /** 白板 */
  readonly white: boolean;
}

/** @param redFives 是否画赤五（TableStyle.redFives）；缺省画 */
export function faceOf(id: TileId, redFives = true): TileFace {
  const t: TileType = typeOf(id);
  const base = { id, type: t, red: redFives && isRedTileId(id), white: t === WHITE_DRAGON };
  if (isFlower(t)) return { ...base, main: text().tiles.flower, suit: '', red: false };
  if (t >= HONOR_BASE) return { ...base, main: honorChar(t), suit: '' };
  return { ...base, main: String(rankOf(t)), suit: suitChar(t) };
}

/** 纯文字形式（事件行、候选按钮）：赤五加"赤"前缀；redFives 同 faceOf */
export function faceText(id: TileId, redFives = true): string {
  const f = faceOf(id, redFives);
  return `${f.red ? text().tiles.red : ''}${f.main}${f.suit}`;
}

/** 牌种（无具体实例）的文字：杠候选标签用（Kan.tile 是 TileType） */
export function typeText(t: TileType): string {
  if (isFlower(t)) return text().tiles.flower;
  if (t >= HONOR_BASE) return honorChar(t);
  return `${rankOf(t)}${suitChar(t)}`;
}

/** 数牌的门名（"缺万 / 缺筒 / 缺条"用，TASK-075）；字牌 / 花牌为空串 */
export function suitWord(t: TileType): string {
  return t < HONOR_BASE ? suitChar(t) : '';
}

/** 风牌类型 → 单字（自风 / 场风标注用） */
export function windText(t: TileType): string {
  return t >= HONOR_BASE && t - HONOR_BASE < HONOR_COUNT ? honorChar(t) : '?';
}

// ── 精灵图格子映射（TASK-019 §7.5，DEC-077）────────────────────────────────────────────
// 素材 mahjong-tiles-source.webp（本项目自有，TASK-086）：9 列 × 5 行。图中行序 ≠ 引擎 TileType 序，故必须有映射。
// 与引擎对账：花牌 34–41 → 春夏秋冬梅兰菊竹（TASK-055 §1.6，DEC-199 ▢-9；原按 DM-2.1 注释写作"梅兰竹菊"，后两格对调）；
// 图中第 5 行同为 春夏秋冬梅兰菊竹，现逐格对应。

export const SPRITE_COLS = 9;
export const SPRITE_ROWS = 5;
export interface SpriteCell {
  readonly row: number;
  readonly col: number;
}
/** 牌背：图中黄色空白牌（第 4 行第 8 格；开发者裁定，DEC-077） */
export const BACK_CELL: SpriteCell = { row: 3, col: 7 };

/** 图中行：筒 / 索 / 萬 / 字牌 / 花牌 */
const ROW_PIN = 0;
const ROW_SOU = 1;
const ROW_MAN = 2;
const ROW_HONOR = 3;
const ROW_FLOWER = 4;
/** 花牌 34–41 在第 5 行的列：春夏秋冬梅蘭菊竹，与图中顺序相同（TASK-055 §1.6） */
const FLOWER_COLS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const FLOWER_BASE = HONOR_BASE + HONOR_COUNT;

export function cellOf(t: TileType): SpriteCell {
  if (isFlower(t)) return { row: ROW_FLOWER, col: FLOWER_COLS[t - FLOWER_BASE] };
  if (t >= HONOR_BASE) return { row: ROW_HONOR, col: t - HONOR_BASE };
  const suit = Math.floor(t / RANKS_PER_SUIT);
  const row = suit === 0 ? ROW_MAN : suit === 1 ? ROW_PIN : ROW_SOU;
  return { row, col: t % RANKS_PER_SUIT };
}
