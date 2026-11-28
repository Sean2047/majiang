// src/ai/decision.ts —— 决策结果的纯数据类型（TASK-024 §1.1-2）
//
// 全部字段结构化克隆安全（INV-D10）：只有标量与普通对象，无 class / 函数 / Map。

import type { Action } from '../families/mahjong/actions.js';

/** 四轴取值，各 ∈ [0,1]；exposure 自 TASK-027 起在 readDepth ≥ 1 时非 0（惩罚项），value 自 TASK-028 起在 B 层启用时非 0，urgency 未实现恒 0 */
export interface Axes {
  readonly progress: number;
  readonly value: number;
  readonly exposure: number;
  readonly urgency: number;
}

/** score = w.progress·progress + w.value·value − w.exposure·exposure + w.urgency·urgency */
export interface Candidate {
  readonly action: Action;
  readonly axes: Axes;
  readonly score: number;
}

/** 哪条规则决定了本次动作（可解释性，TASK-025 §1.4） */
/** 'epsilon'（TASK-029）：argmax 弃牌被 ε 噪声换成 score 第二名 */
/** 'collect' / 'kan'（TASK-073）：川式局前两步（换三张 / 定缺）、最小开杠（暗杠 / 直杠） */
export type DecisionRule = 'win' | 'riichi' | 'dama' | 'discard' | 'fold' | 'call' | 'pass' | 'fallback' | 'epsilon' | 'collect' | 'kan';

/** 判别联合：'random' 是 TASK-024 的探针；'ai' 是 TASK-025 起的真决策核心（候选全集 + 选中下标） */
export type DecisionTrace =
  | { readonly kind: 'random'; readonly candidateCount: number }
  | {
      readonly kind: 'ai';
      readonly readDepth: 0 | 1 | 2 | 3;
      readonly rule: DecisionRule;
      readonly candidates: readonly Candidate[];
      readonly chosen: number;
    };

export interface Decision {
  readonly action: Action;
  readonly trace: DecisionTrace;
  /** 下一次决策用的 PRNG 状态；归决策宿主持有，不出现在边界协议里（S5-INTERFACE-DESIGN §1.1） */
  readonly rngState: number;
}
