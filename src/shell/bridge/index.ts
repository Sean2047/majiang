// shell/bridge —— 驱动对局的一侧，可持有引擎状态（INV-A7）
//
// 会话对象由 app 持有并驱动；渲染器只会拿到 model/ 里的 TableView / StepOutput。
// 翻译产物不得含状态形字段（不出现 MahjongState/MatchState，也不用 unknown/any 夹带）——评审项 + stateLeak.test.ts。
export { createMatchSession } from './matchSession.js';
export type { MatchSession, MatchSessionOptions, DecisionRequest, SessionSelector } from './matchSession.js';
