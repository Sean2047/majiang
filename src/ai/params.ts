// src/ai/params.ts —— 决策参数（TASK-025 §1.2）
//
// 只含已被消费的字段（M1）：ε/其余阈值/偏好/抖动随各自 Task 加入（TASK-028 增 commitThreshold；TASK-028b 增 foldThreshold/callThreshold）（TASK-029 的 ResolvedParams 是本类型的超集，只增不改）。
// 全部结构化克隆安全（INV-D10）。
// TASK-029：增 epsilon? / preference?（缺省 ＝ 现行行为逐位不变）；抽样/抖动后的参数由 resolve.ts 产出。
// TASK-037：增 discardModel?（缺省 'linear' ＝ 现行行为逐位不变）。
// TASK-038：增 tableSet?（缺省 'default' ＝ 现行表，逐位不变）。TASK-039：增 'b3r'（b3 + rd1 格 T2，ev 按 readDepth 选格）。
// TASK-058：增 rule?（缺省 ＝ 立直；'macau' ⇒ decide 取港式规则工具包，ruleKit.ts）与 hanGate?（港式门槛修正开关，只供 headless 生效扫描）；立直参数对象不写这两个字段。
// TASK-066：rule? 增 'taiwan'（台式规则工具包 ai/taiwan/kit.ts）；AI_BEHAVIORS 追加 'tw-066-1'，AI_VERSION_BY_RULE 增 taiwan。
// TASK-073：rule? 增 'sichuan'（川式规则工具包 ai/sichuan/kit.ts）；AI_BEHAVIORS 追加 'sc-073-1'，AI_VERSION_BY_RULE 增 sichuan。
// TASK-084：rule? 增 'xueliu'（血流规则工具包 ai/xueliu/kit.ts）；AI_BEHAVIORS 追加 'xl-084-1'，AI_VERSION_BY_RULE 增 xueliu。

/** 牌型偏好 8 种（AI_DESIGN AI-5.4；TASK-029）——放在本文件以免 params ⇄ preference 成环，preference.ts 再导出 */
export const HAND_PREFERENCES = ['neutral', 'flush', 'speed', 'riichi', 'sanshoku', 'toitoi', 'chiitoi', 'chanta'] as const;
export type HandPreference = (typeof HAND_PREFERENCES)[number];

export interface AxisWeights {
  readonly progress: number;
  readonly value: number;
  readonly exposure: number;
  readonly urgency: number;
}

export interface ResolvedParams {
  readonly readDepth: 0 | 1 | 2 | 3;
  readonly w: AxisWeights;
  /** 立直决策阈值（AI_DESIGN AI-3.2）：0 ＝ 现行硬规则（有立直变体即立直）；> 0 且 readDepth ≥ 1 时按 value 增益判定，ADR-029 区间 [0.25, 0.75] */
  readonly commitThreshold: number;
  /** D 层弃攻阈值（AI_DESIGN AI-2.4）：缺省/null ＝ 不弃攻（现行行为）；数值 ADR-029 区间 [0.20, 0.80]，越大越容易弃攻（TASK-028b ▢-2） */
  readonly foldThreshold?: number | null;
  /** D 层威胁门控（TASK-028d §1.6，仅供 28d-c 的 B 臂）：缺省 'threat' ＝ 有立直∨副露≥2 才介入；'always' ＝ 始终放行 */
  readonly foldGate?: 'threat' | 'always';
  /** C 层危险度表（TASK-028e §3）：缺省/0 ＝ T2 v0；1 ＝ T2 v1（Riichi 行反事实标签重拟合 + 字牌可见张数维）。仅 readDepth ≥ 1 起作用；结构化克隆安全（数字） */
  readonly dangerModel?: 0 | 1;
  /** 鸣牌阈值（AI_DESIGN AI-4.3）：缺省/null ＝ 不鸣（现行行为）；数值区间 [0.20, 0.80]，越大越不鸣 */
  readonly callThreshold?: number | null;
  /**
   * 决策噪声 ε（TASK-029 §1.4，AI_DESIGN AI-4.2）：缺省/0 ＝ 不启用（现行行为逐位不变，不消耗随机数）。
   * > 0 且 readDepth ≥ 1 时每次 decide 恒消耗 1 个随机数；仅当本次弃牌由 argmax 决定（rule 'discard'）且该数 < ε 时改打 score 第二名的非立直弃牌（不同牌种）
   */
  readonly epsilon?: number;
  /** 牌型偏好（TASK-029 §1.5，AI_DESIGN AI-5.4）：缺省/neutral/riichi/strength 0 ＝ 弃牌排序不变；只在 shantenAfter 相同的候选间重排（INV-B8） */
  readonly preference?: { readonly kind: HandPreference; readonly strength: number };
  /**
   * 弃牌决策模型（TASK-037，DEC-128 ①/DEC-131）：缺省/'linear' ＝ 现行线性得分（逐位不变）；'ev' ＝ 三轴换点数口径（ev.ts），
   * 振听候选按自摸口径计打点。与 foldThreshold 互斥（同时启用 decide 抛错）。结构化克隆安全（字符串）
   */
  readonly discardModel?: 'linear' | 'ev';
  /**
   * ev 读的表组（TASK-038 §1.4）：缺省/'default' ＝ 现行 T1 v1 E2 + dangerModel 选的 T2 + 手工 L、无振听因子；'b{k}' ＝ 第 k 轮自举的 {T1, T2, L, f}。
   * 只供 discardModel 'ev'（与 linear 同给抛错）；非 default 时与显式 dangerModel 同给抛错。鸣牌仍读默认 T1。结构化克隆安全（字符串）
   */
  readonly tableSet?: 'default' | 'b1' | 'b2' | 'b3' | 'b3r';
  /** 规则集（TASK-058 §1.1，DEC-215 ▢-2）：缺省 ＝ 立直；'macau' ＝ 港式、'taiwan' ＝ 台式规则工具包（与 discardModel 'ev' 同给抛错，▢-3；TASK-066 §1.1）。结构化克隆安全（字符串） */
  readonly rule?: 'macau' | 'taiwan' | 'sichuan' | 'xueliu';
  /** 港式门槛修正（TASK-058 §1.4）：缺省 ＝ 开；false ＝ 关（只供 headless 生效扫描的对照臂；浏览器对手恒开）。立直工具包忽略 */
  readonly hanGate?: false;
  /** 血流锁牌对手按立直档（TASK-084 §1.4）：缺省 ＝ 开；false ＝ 关（只供 headless 生效扫描的对照臂，§1.7；浏览器对手恒开）。其余规则集工具包无 oppState，忽略 */
  readonly lockedAsRiichi?: false;
}

/** 可空阈值的启用判据（TASK-028 评审 W4 的教训）：只有非负有限数启用；undefined/null/NaN/负数/非数一律视为未启用 */
export function isEnabled(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x) && x >= 0;
}

/** AI_DESIGN AI-9.3：readDepth 0、纯牌效、零防守——所有跑分的相对基准 */
export const BASELINE_PARAMS: ResolvedParams = {
  readDepth: 0,
  w: { progress: 1, value: 0, exposure: 0, urgency: 0 },
  commitThreshold: 0,
};

/** TASK-027 门控配置（★门控 PASS，DEC-096）：readDepth 1、progress/exposure 各半；TASK-029 阶段 0 起作浏览器对手（DEC-109 ⑥） */
export const GATE_PARAMS: ResolvedParams = {
  readDepth: 1,
  w: { progress: 0.5, value: 0, exposure: 0.5, urgency: 0 },
  commitThreshold: 0,
};

/**
 * 浏览器对手的 AI 行为版本（牌谱 v3 重放校验，TASK-029 §1.2）：AI 代码变化后同一 matchSeed + 人类动作序列
 * 不再保证走出同一场（INV-B1 的边界）。每次改变浏览器对手行为的 Task 手动递增。
 */
export const AI_VERSION = 's7-041-1'; // TASK-041：弃牌 ev + 默认表（VT-006 PASS）（'s6b-039-1'：ev + b3r；'s5-029-1'：按场抽样参数 + AR(1) 抖动；'s5-029-0'：GATE_PARAMS）

/** 浏览器对手随行为版本变化的部分（TASK-039 §1.6，DEC-136 ▢-6/▢-8：弃牌模型与表组；TASK-058 §1.1：规则集，缺省 ＝ 立直） */
export interface AiBehavior {
  readonly discardModel: 'linear' | 'ev';
  readonly tableSet: 'default' | 'b3r';
  readonly rule?: 'macau' | 'taiwan' | 'sichuan' | 'xueliu';
}

/**
 * 行为按版本解析（TASK-039 §1.6）：浏览器开局用 AI_VERSION，牌谱重放用记录里的 aiVersion——旧牌谱继续可重放。
 * 不在表内的版本（含 's5-029-0'）重放抛错。新增版本只追加，不改旧行。
 */
export const AI_BEHAVIORS: Readonly<Record<string, AiBehavior>> = {
  's5-029-1': { discardModel: 'linear', tableSet: 'default' },
  's6b-039-1': { discardModel: 'ev', tableSet: 'b3r' },
  's7-041-1': { discardModel: 'ev', tableSet: 'default' }, // TASK-041 §1.4
  'hk-058-1': { discardModel: 'linear', tableSet: 'default', rule: 'macau' }, // TASK-058 §1.1：港式 AI v0
  'tw-066-1': { discardModel: 'linear', tableSet: 'default', rule: 'taiwan' }, // TASK-066 §1.1：台式 AI v0
  'sc-073-1': { discardModel: 'linear', tableSet: 'default', rule: 'sichuan' }, // TASK-073 §1.1：川式 AI v0
  'xl-084-1': { discardModel: 'linear', tableSet: 'default', rule: 'xueliu' }, // TASK-084 §1.1：血流 AI v0
};

/** 各规则集的当前行为版本（TASK-058 §1.1，DEC-215 ▢-10；台式 TASK-066 ▢-9）；app 侧按规则集取版本的接线随 059（台式随 068） */
export const AI_VERSION_BY_RULE = { riichi: AI_VERSION, macau: 'hk-058-1', taiwan: 'tw-066-1', sichuan: 'sc-073-1', xueliu: 'xl-084-1' } as const;

export function isKnownAiVersion(v: string): boolean {
  return Object.hasOwn(AI_BEHAVIORS, v);
}

/** 未知版本抛错（宿主、重放、headless 臂都经这里） */
export function aiBehaviorOf(aiVersion: string): AiBehavior {
  if (!isKnownAiVersion(aiVersion)) throw new Error(`aiVersion ${JSON.stringify(aiVersion)} 不在 AI_BEHAVIORS 内（已知：${Object.keys(AI_BEHAVIORS).join('/')}）`);
  return AI_BEHAVIORS[aiVersion];
}

/** 行为写进 ResolvedParams 的字段：linear + default ＝ 不写（与 's5-029-1' 时的输出逐位相同）；rule 只在给出时写（立直行输出不变，TASK-058） */
export function behaviorFields(b: AiBehavior): Pick<ResolvedParams, 'discardModel' | 'tableSet' | 'rule'> {
  const model = b.discardModel === 'linear' && b.tableSet === 'default' ? {} : { discardModel: b.discardModel, tableSet: b.tableSet };
  return b.rule === undefined ? model : { ...model, rule: b.rule };
}
