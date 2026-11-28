// src/ruleset/riichi/placement.ts —— 顺位折算得分（RS-F4 的消费方，TASK-048 §1.5）
//
// 得分 ＝ (终局点数 − 返点) / 1000 ＋ 马点[名次] ＋ 返点差（一位独得，DEC-160 ②）。
// 以 0.1 为单位的整数返回（点数恒为 100 的倍数 ⇒ 整除，避免浮点）：
//   base ＝ (score − returnPoints) / 100；uma ＝ uma[rank − 1] × 10；oka ＝ rank 1 ? (returnPoints − startPoints) × 人数 / 100 : 0。
// Σ score ＝ startPoints × 人数（无残留供托）时四家之和恒为 0；有残留供托时和为 −残留 / 100（与 INV-B12 同口径，不另行分配）。
// ranks 取 finalRanking（同点按起家顺，无并列）。

import type { RuleConfig } from '../../families/mahjong/types.js';

/** 点数 → 0.1 得分单位（1 得分 ＝ 1000 点） */
const POINTS_PER_TENTH = 100;
/** 马点（RuleConfig.uma，得分单位）→ 0.1 得分单位 */
const TENTHS_PER_UMA = 10;

export function placementPoints(finalScores: readonly number[], ranks: readonly number[], config: Pick<RuleConfig, 'startPoints' | 'returnPoints' | 'uma'>): number[] {
  const n = finalScores.length;
  if (ranks.length !== n || config.uma.length !== n) throw new Error(`placementPoints: ${n} scores, ${ranks.length} ranks, ${config.uma.length} uma`);
  const oka = ((config.returnPoints - config.startPoints) * n) / POINTS_PER_TENTH;
  return finalScores.map((score, seat) => {
    const rank = ranks[seat];
    const uma = config.uma[rank - 1];
    if (uma === undefined || score % POINTS_PER_TENTH !== 0) throw new Error(`placementPoints: seat ${seat} rank ${rank} score ${score}`);
    return (score - config.returnPoints) / POINTS_PER_TENTH + uma * TENTHS_PER_UMA + (rank === 1 ? oka : 0);
  });
}
