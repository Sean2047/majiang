// app/autoSubmit.ts —— 唯一合法动作自动提交（TASK-019 §7.1，DEC-076）
//
// 响应窗口里引擎对每个座位都放一个 Pass（DEC-031），没有机会时也是；立直后自己回合只剩摸切一张。
// 这类暂停点没有真实选择，自动提交。判断只看 legalActions 是否唯一（render/intent.soleAction），
// 不含规则判断；会话（bridge）不改，故黄金指纹与外部路径等价性不受影响。
import type { MatchSession } from '../shell/bridge/index.js';
import type { Action, StepOutput } from '../shell/model/index.js';
import { soleAction } from '../shell/render/index.js';

/** 连续自动提交上限（同 MAX_ROUND_STEPS 口径）：防死循环，不是业务限制 */
export const MAX_AUTO_STEPS = 5000;

/** 推进到下一个存在真实选择（或局末/场末）的暂停点；返回合并后的事件序列（按产生顺序）与最终桌面 */
/** onSubmit：每次自动提交的动作回调（牌谱记录要含自动提交的动作，否则重放缺步，TASK-020 §1.4） */
export function settle(session: MatchSession, first: StepOutput, onSubmit?: (a: Action) => void): StepOutput {
  let out = first;
  const events = [...first.events];
  for (let steps = 0; ; steps++) {
    const p = out.table.pause;
    const sole = p.t === 'humanDecision' ? soleAction(p.legalActions) : null;
    if (sole === null) return { events, table: out.table };
    if (steps >= MAX_AUTO_STEPS) throw new Error(`settle: exceeded ${MAX_AUTO_STEPS} auto-submits — likely a session bug`);
    onSubmit?.(sole);
    out = session.submit(sole);
    events.push(...out.events);
  }
}
