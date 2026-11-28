// src/ruleset/taiwan/round.ts —— 台式单步推进 stepRound 与决策座位（TASK-064 §2 #3）
//
// 与立直 / 港式 round.ts 同一等待协议：决策座位没有 Selector → 返回 awaiting，不产生任何状态变化；判断依据是"有没有 Selector"（INV-A5）。
// 机械步：Phase.Deal 推进配牌补花（RT-B1），Phase.Draw 摸牌含局中补花链（RT-B2）。

import type { Seat } from '../../platform/seat.js';
import { Action } from '../../families/mahjong/actions.js';
import { MahjongPlayerView } from '../../families/mahjong/view.js';
import type { RuleStepResult, Selector } from '../../families/mahjong/ruleModule.js';
import { advanceDeal, drawFromHead, legalActions, project, transition } from './mappings.js';
import type { TaiwanExt, TaiwanRuleConfig, TaiwanState, TaiwanViewExt } from './types.js';

export type TaiwanStepResult = RuleStepResult<TaiwanRuleConfig, TaiwanExt>;

/**
 * [INV-B5] 非强制的选择机会必须含放弃选项（Respond / Chankan 窗口，ADR-014）；轮到出牌时打牌集合必须非空（RT-A3，RT-M3 边界由候选侧保证）。
 * 在返回 awaiting 之前也执行——缺 Pass / 无牌可打是引擎缺陷，与由谁来决策无关。
 */
function assertChoices(actions: readonly Action[], where: Exclude<TaiwanState['phase']['t'], 'Deal' | 'Draw' | 'Collect' | 'Ended'>): void {
  if (where === 'Act') {
    if (!actions.some((a) => a.t === 'Discard')) throw new Error('INV-B5: Act offered no Discard');
  } else if (!actions.some((a) => a.t === 'Pass')) throw new Error(`INV-B5: ${where} window did not offer Pass`);
}

/** 当前需要决策的座位：Act → seat；Respond / Chankan → pending[0]；Deal / Draw 是机械步，Collect 台式不可达，返回 null */
export function decisionSeat(state: TaiwanState): Seat | null {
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
export function stepRound(state: TaiwanState, agents: readonly (Selector<MahjongPlayerView<TaiwanViewExt>, Action> | undefined)[]): TaiwanStepResult {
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
      assertChoices(actions, phase.t);
      const agent = agents[seat];
      if (agent === undefined) return { t: 'awaiting', seat };
      const action = agent(project(state, seat), actions);
      return { t: 'advanced', ...transition(state, { seat, action }) };
    }
    case 'Collect':
      throw new Error('unreachable: Phase.Collect not used by taiwan ruleset');
    case 'Ended':
      throw new Error(`stepRound: unexpected phase ${phase.t}`);
  }
}
