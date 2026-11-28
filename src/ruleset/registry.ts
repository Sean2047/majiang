// src/ruleset/registry.ts —— 规则集注册（TASK-055 §1.2，DEC-199 ▢-5）
//
// 放在规则集目录的父级：不属于任何一套规则，可以 import 全部规则集（depcruise ruleset-siblings-isolated 只禁兄弟目录互引）。
// app、shell 与 Worker 宿主都经这里按 ruleId 取模块（shell / app 的导出面规则放行本文件与各 ruleset/<id>/index）。
// 静态 import，不做 ENVIRONMENT EV-2.3 的动态 import()：Worker 与主线程都要用；PWA 安装时全量预缓存（ADR-026），
// 按需加载省不下下载（DEC-199 ▢-5 记偏差）。
// 未实现的规则集显式抛错，不回退立直（TASK-055 DoD 4）。港式 057b 起注册、台式 065 起注册（会话 068 接入）、川式 072 起注册（会话 075 接入）。
// TASK-075：四套都已接入会话。TASK-083：血流 'xueliu' 注册（headless 可跑）；TASK-085：血流接入会话（SESSION_RULE_IDS 加 'xueliu'）。
//
// TASK-057b：注册与"对局会话能否装配"分开——ruleModule 取全部已注册的模块（headless 整场自对局用港式）；
// shell 会话与 app 只经 sessionRuleModule 取，它的返回类型只含会话代码已接入的规则集（TASK-059 起立直 + 港式，TASK-068 起加台式），
// 其余已注册的规则集在会话构造时抛错（文本同"尚未实现"）。产品层的"可玩"门另在 app（主场 available，TASK-057b §1.6）。
import { riichiModule } from './riichi/index.js';
import type { RiichiRuleModule } from './riichi/index.js';
import { macauModule } from './macau/index.js';
import type { MacauRuleModule } from './macau/index.js';
import { taiwanModule } from './taiwan/index.js';
import type { TaiwanRuleModule } from './taiwan/index.js';
import { sichuanModule } from './sichuan/index.js';
import type { SichuanRuleModule } from './sichuan/index.js';
import { xueliuModule } from './sichuan/index.js';

/** 规则集 id（EV-2.2；自 app/venues.ts 迁来，TASK-055 §1.2） */
export type RuleId = 'riichi' | 'macau' | 'taiwan' | 'sichuan' | 'xueliu';

/** 全部规则集 id（牌谱 / 存档校验用），顺序无含义 */
export const RULE_IDS: readonly RuleId[] = ['riichi', 'macau', 'taiwan', 'sichuan', 'xueliu'];

/** 每个 id 取到的模块类型（TASK-072 起四套都已注册；未实现的规则集曾为 never，调用即抛错） */
interface RegisteredModules {
  readonly riichi: RiichiRuleModule;
  readonly macau: MacauRuleModule;
  readonly taiwan: TaiwanRuleModule;
  readonly sichuan: SichuanRuleModule;
  /** 血流成河（TASK-083）：与川式血战共用 ruleset/sichuan 的引擎，模块类型相同 */
  readonly xueliu: SichuanRuleModule;
}

/** shell 会话与 app 已接入的规则集（TASK-059 §1.2：港式接入；TASK-068 §1.2：台式接入；TASK-075 §1.2：川式接入）。
 *  类型与守卫由同一个数组派生（REVIEW-TASK-068 I3：删一项 ⇒ 类型与 isSessionRuleId 同时变） */
export const SESSION_RULE_IDS = ['riichi', 'macau', 'taiwan', 'sichuan', 'xueliu'] as const;
export type SessionRuleId = (typeof SESSION_RULE_IDS)[number];

/** shell 会话与 app 装配的规则模块（类型只含已接入会话代码的规则集） */
export type RegisteredRuleModule = RegisteredModules[SessionRuleId];

export const isRuleId = (v: unknown): v is RuleId => typeof v === 'string' && (RULE_IDS as readonly string[]).includes(v);

/** 会话已接入的规则集（类型守卫；未注册 / 未接入会话的为 false） */
export const isSessionRuleId = (v: unknown): v is SessionRuleId => typeof v === 'string' && (SESSION_RULE_IDS as readonly string[]).includes(v);

/** 按 id 取规则模块；已知但未实现的 id 与未知 id 都抛错（错误文本含 id），不回退立直 */
export function ruleModule<K extends RuleId>(id: K): RegisteredModules[K] {
  if (id === 'riichi') return riichiModule as RegisteredModules[K];
  if (id === 'macau') return macauModule as RegisteredModules[K];
  if (id === 'taiwan') return taiwanModule as RegisteredModules[K];
  if (id === 'sichuan') return sichuanModule as RegisteredModules[K];
  if (id === 'xueliu') return xueliuModule as RegisteredModules[K];
  if (isRuleId(id)) throw new Error(`规则集 ${id} 尚未实现`);
  throw new Error(`未知规则集 ${String(id)}`);
}

/** 会话（shell 人机 / 观战会话、app）取规则模块：已注册但会话尚未接入的规则集抛错（文本含"尚未实现"与 id），其余同 ruleModule */
export function sessionRuleModule<K extends RuleId>(id: K): K extends SessionRuleId ? RegisteredModules[K] : never {
  type R = K extends SessionRuleId ? RegisteredModules[K] : never;
  if (id === 'riichi') return riichiModule as R;
  if (id === 'macau') return macauModule as R;
  if (id === 'taiwan') return taiwanModule as R;
  if (id === 'sichuan') return sichuanModule as R;
  if (id === 'xueliu') return xueliuModule as R;
  ruleModule(id); // 未实现 / 未知 ⇒ 按 ruleModule 原文抛错
  throw new Error(`规则集 ${id} 尚未实现对局会话`);
}
