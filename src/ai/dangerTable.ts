// src/ai/dangerTable.ts —— T2 v0：静态危险度表（TASK-027 §1.3；AI_DESIGN AI-8.2/8.3）
//
// ★ 未经自举（DEC-089 ⑦）：因子取"文献常识量级"手工初值，出处未核对；只保证方向正确与单调，
//   量级由 S6 自举修正（TD 见 ProjectStatus）。保留整张 Float32Array 形态，使自举可逐项替换而不改调用方。
// 展开方式：entry = BASE[tileClass] × SUJI[sujiState] × OPP[oppState] × TURN[turnBucket]，模块加载时一次性算出。

/** 牌类（下标即 TileClass）：字牌客风 · 字牌役牌 · 1·9 · 2·8 · 3·7 · 4·6 · 5 */
export const enum TileClass {
  HonorPlain = 0,
  HonorYaku = 1,
  Rank19 = 2,
  Rank28 = 3,
  Rank37 = 4,
  Rank46 = 5,
  Rank5 = 6,
}

/** 筋状态：readDepth 1 只用 Genbutsu / NoSuji；Suji / Kabe 供 TASK-028（readDepth 2） */
export const enum SujiState {
  Genbutsu = 0,
  Suji = 1,
  NoSuji = 2,
  Kabe = 3,
}

/** 对手状态：立直 · 副露≥2 · 副露1 · 门清无动作 */
export const enum OppState {
  Riichi = 0,
  Melds2 = 1,
  Melds1 = 2,
  Closed = 3,
}

/** 巡目桶：1–6 / 7–11 / 12–15 / 16+ 巡 */
export const enum TurnBucket {
  Early = 0,
  Mid = 1,
  Late = 2,
  Final = 3,
}

const BASE: readonly number[] = [0.015, 0.025, 0.03, 0.04, 0.05, 0.055, 0.06];
const SUJI: readonly number[] = [0.0, 0.45, 1.0, 0.6];
const OPP: readonly number[] = [1.0, 0.35, 0.15, 0.04];
const TURN: readonly number[] = [0.6, 1.0, 1.25, 1.4];

export const TILE_CLASS_COUNT = BASE.length;
export const SUJI_STATE_COUNT = SUJI.length;
export const OPP_STATE_COUNT = OPP.length;
export const TURN_BUCKET_COUNT = TURN.length;

export const DANGER_TABLE_LENGTH = TILE_CLASS_COUNT * SUJI_STATE_COUNT * OPP_STATE_COUNT * TURN_BUCKET_COUNT;

export function dangerIndex(tileClass: TileClass, suji: SujiState, opp: OppState, turn: TurnBucket): number {
  return ((tileClass * SUJI_STATE_COUNT + suji) * OPP_STATE_COUNT + opp) * TURN_BUCKET_COUNT + turn;
}

function buildTable(): Float32Array {
  const table = new Float32Array(DANGER_TABLE_LENGTH);
  for (let c = 0; c < TILE_CLASS_COUNT; c++)
    for (let s = 0; s < SUJI_STATE_COUNT; s++)
      for (let o = 0; o < OPP_STATE_COUNT; o++)
        for (let t = 0; t < TURN_BUCKET_COUNT; t++) table[dangerIndex(c, s, o, t)] = BASE[c] * SUJI[s] * OPP[o] * TURN[t];
  return table;
}

export const DANGER_TABLE_V0: Float32Array = buildTable();

/** 表内最大单家危险度（供 exposure 归一化；由表推出而非手填） */
export const MAX_SINGLE_DANGER: number = DANGER_TABLE_V0.reduce((m, x) => (x > m ? x : m), 0);
