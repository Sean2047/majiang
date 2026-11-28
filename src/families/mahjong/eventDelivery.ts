// src/families/mahjong/eventDelivery.ts
// TASK-014 CREATES #3 — CallPassed 延迟投递纯函数（ENGINE_ALGORITHM §9 已知边界，TASK-012 §6.4）。
// TASK-057b §1.3：自 src/ruleset/riichi/eventDelivery.ts 逐行迁来——只读 Phase、与规则无关，立直与港式共用（港式暗杠也开抢杠窗口）；立直原文件再导出。
//
// 问题：CallPassed 在某座位决策当下产生；响应窗口内其余待决座位若此刻就收到，会在自己决策前
// 得知"前一位放弃了"。规则：同一窗口内产生的 CallPassed 先扣留，窗口关闭那一步再补发。
// 其余事件（MeldCalled/HandWon 只在窗口清空时产生；FuritenSet 已被 projectEvent 按座位屏蔽）不延迟。
//
// 消费方是 S4 桥接层；runRound 无观察者，不接入（TASK-014 §1.4）。

import { Phase } from './state.js';
import { GameEvent } from './actions.js';
import type { HeldEvents } from './ruleModule.js';

export type DeliveryState = HeldEvents;

export const EMPTY_DELIVERY: DeliveryState = { held: [] };

/** 窗口标识：TileId 全局唯一，同一张牌至多开一个窗口；非窗口相位为 null */
function windowKey(phase: Phase): string | null {
  return phase.t === 'Respond' || phase.t === 'Chankan' ? `${phase.t}:${phase.tile}` : null;
}

/**
 * 处理一次 transition 产生的事件。before/after 为该步前后的相位。
 * after 与 before 是同一窗口 → 本步 CallPassed 入 held，其余照常投递；
 * 否则窗口已关闭（或根本不在窗口内）→ 先补发 held（保持原始产生顺序），再投递本步全部事件。
 */
export function deliverStep(
  state: DeliveryState,
  before: Phase,
  after: Phase,
  events: readonly GameEvent[]
): { delivered: GameEvent[]; held: DeliveryState } {
  const key = windowKey(after);
  if (key !== null && key === windowKey(before)) {
    return {
      delivered: events.filter((e) => e.t !== 'CallPassed'),
      held: { held: [...state.held, ...events.filter((e) => e.t === 'CallPassed')] },
    };
  }
  return { delivered: [...state.held, ...events], held: EMPTY_DELIVERY };
}
