// src/ruleset/macau/round.ts —— 港式单步推进 stepRound 与决策座位（TASK-057 §2 #2）
//
// 与立直 round.ts 同一等待协议：决策座位没有 Selector → 返回 awaiting，不产生任何状态变化；判断依据是"有没有 Selector"（INV-A5）。
// 差异只在机械步：Phase.Deal 推进配牌补花（RH-B1），Phase.Draw 摸牌含局中补花链（RH-B2）。

import type { Seat } from '../../platform/seat.js';
import { Action } from '../../families/mahjong/actions.js';
import { MahjongPlayerView } from '../../families/mahjong/view.js';
import type { RuleStepResult, Selector } from '../../families/mahjong/ruleModule.js';
import { advanceDeal, drawFromHead, legalActions, project, transition } from './mappings.js';
import type { MacauExt, MacauRuleConfig, MacauState, MacauViewExt } from './types.js';

export type MacauStepResult = RuleStepResult<MacauRuleConfig, MacauExt>;

/**
 * [INV-B5] 非强制的选择机会必须含放弃选项：Respond / Chankan 窗口与花糊机会（RH-B4，ADR-014）。
 * 在返回 awaiting 之前也执行——缺 Pass 是引擎缺陷，与由谁来决策无关。
 */
function assertPassOffered(actions: readonly Action[], where: string): void {
  if (!actions.some((a) => a.t === 'Pass')) throw new Error(`INV-B5: ${where} did not offer Pass`);
}

/** 当前需要决策的座位：Act → seat；Respond / Chankan → pending[0]；Deal / Draw 是机械步，Collect 港式不可达，返回 null */
export function decisionSeat(state: MacauState): Seat | null {
  const phase = state.phase;
  switch (phase.t) {
    case 'Act':
      return phase.seat;
    case 'Respond':
    case 'Chankan':
      return phase.pending[0];
    case 'Deal':
    case 'Draw':
    case 'Collect':
    case 'Ended':
      return null;
  }
}

/** 单步推进：Deal / Draw 走机械步；Act / Respond / Chankan 走 legalActions → agent → transition */
export function stepRound(state: MacauState, agents: readonly (Selector<MahjongPlayerView<MacauViewExt>, Action> | undefined)[]): MacauStepResult {
  const phase = state.phase;
  switch (phase.t) {
    case 'Deal':
      return { t: 'advanced', ...advanceDeal(state) };
    case 'Draw':
      return { t: 'advanced', ...drawFromHead(state, phase.seat) };
    case 'Act':
    case 'Respond':
    case 'Chankan': {
      const seat = decisionSeat(state)!;
      const actions = legalActions(state, seat);
      if (phase.t !== 'Act') assertPassOffered(actions, `${phase.t} window`);
      else if (state.ext.pendingFlowerWin !== null) assertPassOffered(actions, 'flower-win chance');
      const agent = agents[seat];
      if (agent === undefined) return { t: 'awaiting', seat };
      const action = agent(project(state, seat), actions);
      return { t: 'advanced', ...transition(state, { seat, action }) };
    }
    case 'Collect':
      throw new Error('unreachable: Phase.Collect not used by macau ruleset');
    case 'Ended':
      throw new Error(`stepRound: unexpected phase ${phase.t}`);
  }
}
