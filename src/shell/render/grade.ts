// shell/render/grade.ts —— 基本点 → 点数档位名（纯查表，TASK-022 §1.2，DEC-082）
//
// RULESET RS-S1 的显示用副本（同 yakuNames.ts 的先例）：渲染器只按 HandWinner.points（基本点，冻结契约）查名字，
// 不含任何符/番公式，也不碰 RuleConfig（INV-A7）。切上满贯、数え役满等配置只决定"哪些手到达这个基本点"，不影响名字。
// "han === 0 即真役满、han > 0 即数え役满"是引擎的实现事实（score.ts totalHanFor 役满分支 han: 0），由 mappings.test.ts 钉住。

// TASK-093：档位名在文案表 text().grade（键 ＝ 基本点）。
import { text } from '../text/index.js';

const YAKUMAN_BASE = 8000;

/** 役满倍数的叫法：1 → 役满，2 → 二倍役满，≥7 退回数字 */
export function yakumanLabel(multiple: number): string {
  const t = text().grade;
  if (multiple <= 1) return t.yakuman;
  return t.multiple(t.multiples[multiple] ?? String(multiple));
}

/**
 * 档位名；普通和牌（基本点 < 2000）与不认识的基本点（2500、5000 …）返回 null，由界面退回显示基本点数。
 * han：HandWinner.han——0 表示真役满，> 0 且基本点为 8000 表示累计役满（数え）。
 */
export function gradeOf(basePoints: number, han: number): string | null {
  const tiers: Readonly<Record<string, string>> = text().grade.tiers;
  const key = String(basePoints);
  if (Object.hasOwn(tiers, key)) return tiers[key]!;
  if (basePoints >= YAKUMAN_BASE && basePoints % YAKUMAN_BASE === 0) {
    return han === 0 ? yakumanLabel(basePoints / YAKUMAN_BASE) : text().grade.counted;
  }
  return null;
}
