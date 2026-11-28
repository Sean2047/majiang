// shell/render/assist.ts —— 辅助显示摘要（TASK-032 §1.3）：MahjongHandAnalysis → 显示格（纯函数，只吃数据）
//
// 数值只来自 analyze 的返回（INV-B3）；本文件不引引擎（shell-render-isolated），类型经 shell/model 取。
// 摸牌后（有 discardOptions）按"最优弃牌"出数字——向听最小、其中进张枚数最多（并列取 tile 最小）——
// 只给数字、不指出是哪张牌（产品非目标"推荐打牌教学模式"，ProductContract.md:25）。
import type { MahjongHandAnalysis } from '../model/index.js';
import { text } from '../text/index.js';

export interface AssistToggles {
  readonly shanten: boolean;
  readonly waits: boolean;
  readonly remaining: boolean;
}

export type AssistKey = keyof AssistToggles;

export interface AssistCell {
  readonly key: AssistKey;
  readonly label: string;
  readonly value: string;
  readonly unit: string;
  readonly sub: string | null;
}

const DASH = '—';

interface Numbers {
  readonly shanten: number;
  readonly kinds: number;
  readonly count: number;
}

type Option = MahjongHandAnalysis['discardOptions'][number];

/** 向听最小 → 进张枚数最多 → tile 最小 */
function better(a: Option, b: Option): boolean {
  if (a.shantenAfter !== b.shantenAfter) return a.shantenAfter < b.shantenAfter;
  if (a.acceptanceCount !== b.acceptanceCount) return a.acceptanceCount > b.acceptanceCount;
  return a.tile < b.tile;
}

/** 三个数；null＝显示"—"（无分析 / 和了形） */
function numbersOf(a: MahjongHandAnalysis): Numbers | null {
  if (a.discardOptions.length === 0) {
    return { shanten: a.shanten, kinds: a.waits.length, count: a.waits.reduce((s, t) => s + a.remaining[t], 0) };
  }
  if (a.shanten === -1) return null;
  const best = a.discardOptions.reduce((x, y) => (better(y, x) ? y : x));
  return { shanten: best.shantenAfter, kinds: best.acceptanceKinds, count: best.acceptanceCount };
}

function shantenCell(a: MahjongHandAnalysis | null, n: Numbers | null): AssistCell {
  const t = text().assist;
  const base = { key: 'shanten' as const, label: t.shanten, sub: null };
  if (a !== null && a.shanten === -1 && a.discardOptions.length > 0) return { ...base, value: t.complete, unit: '' };
  if (n === null) return { ...base, value: DASH, unit: '' };
  if (n.shanten === 0) return { ...base, value: t.tenpai, unit: '' };
  return { ...base, value: String(n.shanten), unit: t.shanten };
}

export function assistCells(a: MahjongHandAnalysis | null, toggles: AssistToggles): readonly AssistCell[] {
  const n = a === null ? null : numbersOf(a);
  const cells: AssistCell[] = [];
  if (toggles.shanten) cells.push(shantenCell(a, n));
  const t = text().assist;
  if (toggles.waits) cells.push({ key: 'waits', label: t.waits, value: n === null ? DASH : String(n.kinds), unit: n === null ? '' : t.kinds(n.kinds), sub: null });
  if (toggles.remaining) {
    cells.push({ key: 'remaining', label: t.remaining, value: n === null ? DASH : String(n.count), unit: n === null ? '' : t.tiles(n.count), sub: t.remainingSub });
  }
  return cells;
}
