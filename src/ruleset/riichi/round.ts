// src/ruleset/riichi/round.ts
// TASK-014 CREATES #1 — 单步推进 stepRound（自 src/headless/driver.ts 下移，DEC-068 M1）+ 等待协议。
//
// 为什么在 ruleset 层：shell 与 headless 是互不依赖的两个组合根（DEC-040/DEC-050），
// 只有 ruleset 是两者共同可依赖的层。stepRound 只依赖 mappings.ts 的既有导出，下移无新依赖。
//
// ★ 等待协议：决策座位没有 Selector → 返回 awaiting，不产生任何状态变化。判断依据是
//   "有没有 Selector"，不是"是不是人"（INV-A5：driver 无是否人类玩家分支）。

import { MahjongState } from '../../families/mahjong/state.js';
import { Action, GameEvent } from '../../families/mahjong/actions.js';
import { MahjongPlayerView } from '../../families/mahjong/view.js';
import { Seat } from '../../platform/seat.js';
import { Selector, legalActions, transition, project, drawOrExhaust } from './mappings.js';

export type StepResult =
  | { readonly t: 'advanced'; readonly state: MahjongState; readonly events: GameEvent[] }
  | { readonly t: 'awaiting'; readonly seat: Seat };

/**
 * [INV-B5] Respond/Chankan 响应窗口必须含放弃选项——本断言是防未来改动误删该行为的回归哨兵
 * （M2 三级价值：不需要预知具体哪条路径会漏）。在返回 awaiting 之前也执行：窗口没有放弃选项
 * 是引擎缺陷，与由谁来决策无关。只在本文件内消费，不导出。
 */
function assertPassOffered(actions: readonly Action[]): void {
  if (!actions.some((a) => a.t === 'Pass')) {
    throw new Error('INV-B5: Respond/Chankan window did not offer Pass');
  }
}

/**
 * 当前需要玩家决策的座位：Act → seat；Respond/Chankan → pending[0]；其余相位无决策点，返回 null。
 * Collect 是立直规则集不可达的并集预留分支（ADR-023），此处同样返回 null。
 */
export function decisionSeat(state: MahjongState): Seat | null {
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

/**
 * 单步推进：Phase.t 本身已编码"要不要玩家决策"。Draw 走机械摸牌/荒牌判定；Act/Respond/Chankan
 * 统一走 legalActions → agent → transition；决策座位的 agents[seat] 为 undefined（含越界）
 * → awaiting，调用方自行取得决策后用 transition(state, { seat, action }) 提交。
 * Collect 是并集预留分支（ADR-023，state.ts 注释要求穷尽匹配），必须显式处理。
 */
export function stepRound(
  state: MahjongState,
  agents: readonly (Selector<MahjongPlayerView, Action> | undefined)[]
): StepResult {
  const phase = state.phase;
  switch (phase.t) {
    case 'Draw':
      return { t: 'advanced', ...drawOrExhaust(state, phase.seat) };

    case 'Act':
    case 'Respond':
    case 'Chankan': {
      const seat = decisionSeat(state)!;
      const actions = legalActions(state, seat);
      if (phase.t !== 'Act') assertPassOffered(actions);
      const agent = agents[seat];
      if (agent === undefined) return { t: 'awaiting', seat };
      const action = agent(project(state, seat), actions);
      return { t: 'advanced', ...transition(state, { seat, action }) };
    }

    case 'Collect':
      // [ADR-023 并集预留] 立直规则集不可达；穷尽匹配按 state.ts 注释要求显式处理
      throw new Error('unreachable: Phase.Collect not used by riichi ruleset');

    case 'Deal':
    case 'Ended':
      throw new Error(`stepRound: unexpected phase ${phase.t}`);
  }
}
