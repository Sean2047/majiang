// src/ruleset/sichuan/round.ts —— 川式单步推进 stepRound 与决策座位（TASK-071 §2 #3）
//
// 与立直 / 港 / 台 round.ts 同一等待协议：决策座位没有 Selector → 返回 awaiting，不产生任何状态变化；判断依据是"有没有 Selector"（INV-A5）。
// 川式没有机械步：局前两步（Collect）逐家询问（pending[0]，F3），摸牌在 δ 内完成（同台式）。

import type { Seat } from '../../platform/seat.js';
import { Action } from '../../families/mahjong/actions.js';
import { MahjongPlayerView } from '../../families/mahjong/view.js';
import type { RuleStepResult, Selector } from '../../families/mahjong/ruleModule.js';
import { legalActions, project, transition } from './mappings.js';
import type { SichuanExt, SichuanRuleConfig, SichuanState, SichuanViewExt } from './types.js';

export type SichuanStepResult = RuleStepResult<SichuanRuleConfig, SichuanExt>;
export type SichuanAgent = Selector<MahjongPlayerView<SichuanViewExt>, Action>;

/**
 * [INV-B5][DEC-198] 非强制的选择机会必须含放弃选项（Respond / Chankan）；轮到出牌时打牌集合必须非空；
 * 局前两步是强制提交：L 非空且不含 Pass（M4）。在返回 awaiting 之前也执行——这些都是引擎缺陷，与由谁来决策无关。
 */
export function assertChoices(actions: readonly Action[], where: 'Collect' | 'Act' | 'Respond' | 'Chankan'): void {
  if (where === 'Collect') {
    if (actions.length === 0 || actions.some((a) => a.t === 'Pass')) throw new Error('INV-B5: Collect must offer a non-empty forced choice without Pass');
  } else if (where === 'Act') {
    if (!actions.some((a) => a.t === 'Discard')) throw new Error('INV-B5: Act offered no Discard');
  } else if (!actions.some((a) => a.t === 'Pass')) throw new Error(`INV-B5: ${where} window did not offer Pass`);
}

/** 当前需要决策的座位：Act → seat；Collect / Respond / Chankan → pending[0]；Deal / Draw 川式不用、Ended 无决策，返回 null */
export function decisionSeat(state: SichuanState): Seat | null {
  const phase = state.phase;
  switch (phase.t) {
    case 'Act':
      return phase.seat;
    case 'Collect':
    case 'Respond':
    case 'Chankan':
      return phase.pending[0];
    case 'Deal':
    case 'Draw':
    case 'Ended':
      return null;
  }
}

/** 单步推进：Collect / Act / Respond / Chankan 走 legalActions → agent → transition */
export function stepRound(state: SichuanState, agents: readonly (SichuanAgent | undefined)[]): SichuanStepResult {
  const phase = state.phase;
  switch (phase.t) {
    case 'Collect':
    case 'Act':
    case 'Respond':
    case 'Chankan': {
      const seat = decisionSeat(state)!;
      const actions = legalActions(state, seat);
      assertChoices(actions, phase.t);
      const agent = agents[seat];
      if (agent === undefined) return { t: 'awaiting', seat };
      const action = agent(project(state, seat), actions);
      return { t: 'advanced', ...transition(state, { seat, action }) };
    }
    case 'Deal':
    case 'Draw':
      throw new Error(`unreachable: Phase.${phase.t} not used by sichuan ruleset`);
    case 'Ended':
      throw new Error(`stepRound: unexpected phase ${phase.t}`);
  }
}
