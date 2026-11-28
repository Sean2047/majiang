// app/matchRecord.ts —— 整场牌谱（TASK-020 §1.4）：INV-B1/B6 的用户出口
//
// 整场由 matchSeed + 人类座位的动作序列 + 对手（opponents）完全决定（对手的随机性派生自 matchSeed，INV-B7）。
// 记录含自动提交的动作，否则重放缺步。重放能力由 matchRecord.test.ts 证明（终态指纹逐位相同 + 缺步反例）。
// v3（TASK-029 §1.2）：对手由 RandomAgent 换为 AI 后，记录须写明对手；ai 对手的重放只在 aiVersion 与当前代码相同时成立
// （AI 代码变化后同一输入不再保证走出同一场——INV-B1 的边界），不符即拒绝重放。
// TASK-039 §1.6：改为"aiVersion 须在 AI_BEHAVIORS 内"，行为按记录的版本解析（旧版本牌谱继续重放）。
// v4（TASK-034 §1.3，DEC-117 ⑥）：ai 对手增 difficulty（全桌标量）；v3 解析时补 difficulty＝DIFFICULTY_DEFAULT（0.5 逐位恒等，v3 照常重放）。
// v5（TASK-045 §1.4）：增 identities（按座位的 AI 身份，只是皮肤）；重放不读它（人格只看种子）。v2–v4 解析时补 identities＝null（名字处退回方位词）。
// v6（TASK-047 §1.5，F5）：增 sampleScope——'ai'（人机对局，含"自动"托管：人格抽样作用域＝非 viewer 座位）/ 'all'（四 AI 观战：全部座位）。
//   作用域不同，readDepth 约束可能修复在不同座位，重放须按记录的作用域装配对手；v2–v5 解析时补 'ai'。观战牌谱 identities 四项非空。
// v7（TASK-055 §1.4）：rule 由占位 'default' 改为规则集 id（RuleId，ruleset/registry）；v2–v6 解析时补 'riichi'（旧代码只写过 'default'）。
//   规则集未注册（未实现或未知）⇒ 拒绝，错误文本含规则集名。重放按 rule 经注册取模块（会话 options.ruleId）。
//   TASK-057b §1.6：港式已注册，校验改读可玩门（session.isPlayableRule，主场 available）；TASK-059 开放 mo-club 后港式牌谱可导入。
// TASK-059 §1.3：浏览器对手的 aiVersion 按规则集取（AI_VERSION_BY_RULE）；assertReplayable 另查版本的规则集与牌谱 rule 一致。
// v8（TASK-099 §1.1）：人机对局（'ai'）identities[viewer] 可为本家角色 id（未选为 null）；v5–v7 仍须 null；观战牌谱不变。其余字段同 v7。
import type { MatchSession } from '../shell/bridge/index.js';
import type { Action, StepOutput } from '../shell/model/index.js';
import type { MahjongPlayerView, Selector } from '../families/mahjong/index.js';
import { isRuleId, isSessionRuleId } from '../ruleset/registry.js';
import type { RuleId, SessionRuleId } from '../ruleset/registry.js';
import { AI_BEHAVIORS, AI_VERSION_BY_RULE, createOpponentSelector, createRandomAgent, DIFFICULTY_DEFAULT, isKnownAiVersion } from '../ai/index.js';
import { asSessionRule, isPlayableRule, SEAT_COUNT, VIEWER } from './session.js';
import { isIdentities } from './identities.js';
import { text } from '../shell/text/index.js';
import type { Identities } from './identities.js';

/** 非 viewer 座位的对手：v2 记录恒为 random（S4 的 RandomAgent）；ai 的 difficulty 须与宿主 init 的相同（v4） */
export type Opponents = { readonly kind: 'random' } | { readonly kind: 'ai'; readonly aiVersion: string; readonly difficulty: number };

/** 人格抽样作用域（v6）：'ai' ＝ 非 viewer 座位（人机对局），'all' ＝ 全部座位（观战） */
export type SampleScope = 'ai' | 'all';

/** 浏览器固定装配的对手（经 Worker 的 decisionHost）；difficulty 与宿主 init 的出自同一参数（TASK-035，createMatchFlow）；
 *  aiVersion ＝ 本场规则集的当前版本（TASK-059 §1.3，缺省立直 ＝ AI_VERSION） */
export const browserOpponents = (difficulty: number, ruleId: SessionRuleId = 'riichi'): Opponents => ({ kind: 'ai', aiVersion: AI_VERSION_BY_RULE[ruleId], difficulty });

export interface MatchRecord {
  readonly format: 'majiang-match-record';
  /** v2：roundSeed 改用本场已完成局数（TASK-021），v1 牌谱无法重放出原局；v3：增 opponents（TASK-029）。v2 解析时补 opponents＝random；
   *  v4：ai 对手增 difficulty（TASK-034）。v3 解析时补 difficulty＝0.5；v5：增 identities（TASK-045）；v6：增 sampleScope（TASK-047）；
   *  v7：rule 改为规则集 id（TASK-055）；v8：人机对局 identities 的 viewer 位可为本家角色（TASK-099） */
  readonly version: 2 | 3 | 4 | 5 | 6 | 7 | 8;
  readonly opponents: Opponents;
  /** 按座位的 AI 身份（人机对局 viewer 位 null，v8 起可为本家角色；观战四项非空）；v5 起新写恒非 null，v2–v4 解析时为 null。★ 存档里的旧版进行中牌谱未经 parseRecord，读时用 identitiesOf */
  readonly identities: Identities | null;
  /** 人格抽样作用域（v6 新写恒有；parseRecord 对 v2–v5 补 'ai'）。★ 存档里的 v5 进行中牌谱无此字段，读时用 sampleScopeOf */
  readonly sampleScope?: SampleScope;
  readonly matchSeed: number;
  readonly seatCount: number;
  readonly viewer: number;
  /** 规则集（v7 起为 RuleId；parseRecord 对 v2–v6 补 'riichi'）。v2–v6 写的是占位 'default'（＝立直）：
   *  ★ 存档里的旧版进行中牌谱未经 parseRecord，可能仍是 'default'，读时用 ruleOf */
  readonly rule: RuleId | 'default';
  readonly actions: readonly Action[];
}

/** 新写牌谱的格式版本（v8，TASK-099 起；原 v7，TASK-055；命名以免与 seatCount 同行出现裸字面量，INV-D1 扫描，TASK-037） */
const RECORD_VERSION = 8;
/** 起 rule 为规则集 id 的版本（v7，TASK-055） */
const RULE_ID_SINCE = 7;
/** 起有 identities 字段的版本（v5，TASK-045） */
const IDENTITIES_SINCE = 5;
/** 起有 sampleScope 字段的版本（v6，TASK-047） */
const SAMPLE_SCOPE_SINCE = 6;
const KNOWN_VERSIONS: readonly unknown[] = [2, 3, 4, IDENTITIES_SINCE, SAMPLE_SCOPE_SINCE, RULE_ID_SINCE, RECORD_VERSION];

export function newRecord(matchSeed: number, opponents: Opponents, identities: Identities, sampleScope: SampleScope = 'ai', rule: RuleId = 'riichi'): MatchRecord {
  return { format: 'majiang-match-record', version: RECORD_VERSION, opponents, identities, sampleScope, matchSeed, seatCount: SEAT_COUNT, viewer: VIEWER, rule, actions: [] };
}

/** 牌谱的规则集；v2–v6 的占位 'default'（含存档里未经 parseRecord 的进行中牌谱）＝ 'riichi' */
export const ruleOf = (r: MatchRecord): RuleId => (r.rule === 'default' ? 'riichi' : r.rule);

/** 牌谱的规则集收窄为会话已接入的规则集（parseRecord / 存档校验已过可玩门；未接入 ⇒ 抛错） */
export const sessionRuleOf = (r: MatchRecord): SessionRuleId => asSessionRule(ruleOf(r));

/** 牌谱的身份；旧版（含存档里未经 parseRecord 的 v4 进行中牌谱，字段缺失）为 null */
export const identitiesOf = (r: MatchRecord): Identities | null => r.identities ?? null;

/** 牌谱的抽样作用域；v2–v5（含存档里未经 parseRecord 的进行中牌谱，字段缺失）为 'ai' */
export const sampleScopeOf = (r: MatchRecord): SampleScope => r.sampleScope ?? 'ai';

/** 追加一个人类座位的提交（深拷贝，调用方事后改动不影响记录） */
export function withAction(r: MatchRecord, a: Action): MatchRecord {
  return { ...r, actions: [...r.actions, structuredClone(a)] };
}

export function serializeRecord(r: MatchRecord): string {
  return JSON.stringify(r, null, 2);
}

export function parseRecord(body: string): MatchRecord {
  const v: unknown = JSON.parse(body);
  const r = v as Partial<MatchRecord> | null;
  if (r === null || typeof r !== 'object' || r.format !== 'majiang-match-record') throw new Error('parseRecord: not a majiang-match-record');
  if ((r.version as number) === 1) throw new Error(text().records.errors.v1);
  if (!KNOWN_VERSIONS.includes(r.version)) throw new Error('parseRecord: unsupported majiang-match-record version');
  if (!Number.isInteger(r.matchSeed) || !Array.isArray(r.actions)) throw new Error('parseRecord: missing matchSeed / actions');
  const sampleScope = scopeIn(r);
  const identities = identitiesIn(r, sampleScope);
  const o = r.version === 2 ? { kind: 'random' } : r.version === 3 ? withV3Difficulty(r.opponents) : r.opponents;
  if (!isOpponents(o)) throw new Error(`parseRecord: v${r.version} record missing / malformed opponents`);
  return { ...(r as MatchRecord), opponents: o, identities, sampleScope, rule: ruleIn(r) }; // rule 最后校验（原有各项的报错顺序不变）
}

/** v7 / v8 的 rule 必须是可玩的规则集（session.isPlayableRule；不可玩 / 未知 ⇒ 抛错，文本含规则集名）；v2–v6 补 'riichi'——旧代码只写过占位 'default'
 *  （本程序重新序列化解析结果时为 'riichi'），其余值 ⇒ 抛错（被改过的头部，REVIEW-TASK-045 I1） */
function ruleIn(r: Partial<MatchRecord>): RuleId {
  const rule: unknown = r.rule;
  if (r.version !== RULE_ID_SINCE && r.version !== RECORD_VERSION) {
    if (rule !== 'default' && rule !== 'riichi') throw new Error(`parseRecord: v${r.version} record has unknown rule ${JSON.stringify(rule)}`);
    return 'riichi';
  }
  if (!isRuleId(rule)) throw new Error(`parseRecord: v${r.version} record has unknown rule ${JSON.stringify(rule)}`);
  if (!isPlayableRule(rule)) throw new Error(text().records.errors.unplayable(rule)); // TASK-057b §1.6：读可玩门，不再读注册（港式已注册）
  return rule;
}

/** v6 起 sampleScope 必须是 'ai' / 'all'；v2–v5 补 'ai' */
function scopeIn(r: Partial<MatchRecord>): SampleScope {
  if (r.version !== SAMPLE_SCOPE_SINCE && r.version !== RULE_ID_SINCE && r.version !== RECORD_VERSION) return 'ai';
  if (r.sampleScope !== 'ai' && r.sampleScope !== 'all') throw new Error(`parseRecord: v${r.version} record missing / malformed sampleScope`);
  return r.sampleScope;
}

/** v5 起 identities 必须存在且合法（新写恒非 null）；长度 / viewer 位按记录自身的 seatCount / viewer，观战（'all'）四项非空；
 *  v8 起人机对局的 viewer 位可为本家角色（TASK-099），v5–v7 仍须 null */
function identitiesIn(r: Partial<MatchRecord>, scope: SampleScope): Identities | null {
  if (r.version !== IDENTITIES_SINCE && r.version !== SAMPLE_SCOPE_SINCE && r.version !== RULE_ID_SINCE && r.version !== RECORD_VERSION) return null;
  const viewer = scope === 'all' ? null : (r.viewer ?? VIEWER);
  if (!isIdentities(r.identities, r.seatCount ?? SEAT_COUNT, viewer, r.version === RECORD_VERSION)) throw new Error(`parseRecord: v${r.version} record missing / malformed identities`);
  return r.identities;
}

/** v3 的 ai 对手没有 difficulty 字段：补 DIFFICULTY_DEFAULT（v3 生成时宿主即恒等，DEC-117 ⑥） */
function withV3Difficulty(o: unknown): unknown {
  const v = o as { kind?: unknown } | null;
  return v !== null && typeof v === 'object' && v.kind === 'ai' ? { ...v, difficulty: DIFFICULTY_DEFAULT } : o;
}

function isOpponents(o: unknown): o is Opponents {
  const v = o as Partial<{ kind: string; aiVersion: unknown; difficulty: unknown }> | null;
  if (v === null || typeof v !== 'object') return false;
  return v.kind === 'random' || (v.kind === 'ai' && typeof v.aiVersion === 'string' && typeof v.difficulty === 'number');
}

/** ai 对手的 aiVersion 必须在 AI_BEHAVIORS 内（TASK-039 §1.6：行为按版本解析，旧版本牌谱照常重放），
 *  且版本所属规则集与牌谱 rule 一致（TASK-059 §1.3：不一致 ⇒ 在此可读报错，不留到宿主 / 同步对手才失败） */
export function assertReplayable(record: MatchRecord): void {
  const o = record.opponents;
  if (o.kind !== 'ai') return;
  const rule = ruleOf(record);
  if (!isKnownAiVersion(o.aiVersion)) {
    const t = text().records.errors;
    throw new Error(t.unknownAi(o.aiVersion, isSessionRuleId(rule) ? AI_VERSION_BY_RULE[rule] : t.none));
  }
  const versionRule = AI_BEHAVIORS[o.aiVersion]!.rule ?? 'riichi';
  if (versionRule !== rule) throw new Error(text().records.errors.aiRuleMismatch(rule, o.aiVersion, versionRule));
}

/** 非 viewer 座位的同步对手（viewer 座位为 undefined）；ai 对手按局读 roundOrdinal()（＝会话的 MatchSession.roundOrdinal）。
 *  scope（v6）：人格抽样作用域——'ai' ＝ 非 viewer 座位，'all' ＝ 全部座位（观战牌谱；viewer 座位仍由记录驱动） */
export function opponentAgents(
  opponents: Opponents,
  matchSeed: number,
  seatCount: number,
  viewer: number,
  roundOrdinal: () => number,
  scope: SampleScope = 'ai',
): (Selector<MahjongPlayerView, Action> | undefined)[] {
  const aiSeats = Array.from({ length: seatCount }, (_, s) => s).filter((s) => scope === 'all' || s !== viewer);
  return Array.from({ length: seatCount }, (_, s) => {
    if (s === viewer) return undefined;
    return opponents.kind === 'ai'
      ? createOpponentSelector(matchSeed, s, { seatCount, aiSeats, roundOrdinal, difficulty: opponents.difficulty, aiVersion: opponents.aiVersion })
      : createRandomAgent(matchSeed, s);
  });
}

/**
 * 重放用的非 viewer 座位 Selector（viewer 座位为 undefined，由记录驱动）。
 * ai 对手的 aiVersion 不在 AI_BEHAVIORS 内 ⇒ 抛错：当前 AI 走不出记录里那一场，静默重放只会得到另一场；在表内 ⇒ 按记录的版本解析行为（TASK-039 §1.6）。
 */
export function replayAgents(record: MatchRecord, roundOrdinal: () => number): (Selector<MahjongPlayerView, Action> | undefined)[] {
  assertReplayable(record);
  return opponentAgents(record.opponents, record.matchSeed, record.seatCount, record.viewer, roundOrdinal, sampleScopeOf(record));
}

/**
 * 用记录驱动一个"人类座位无 Selector"的新会话走完整场，返回终态输出；会话的对手须按 replayAgents(record) 装配。
 * 动作用尽却仍停在决策点、或整场结束后还有剩余动作，都抛错（记录与会话不同步）。
 */
export function replayRecord(session: MatchSession, record: MatchRecord): StepOutput {
  assertReplayable(record);
  let out = session.advance();
  let next = 0;
  for (;;) {
    const p = out.table.pause;
    if (p.t === 'matchEnded') break;
    if (p.t === 'roundResult') {
      out = session.continueRound();
    } else {
      if (next >= record.actions.length) throw new Error(`replayRecord: actions exhausted at step ${next} before match end`);
      out = session.submit(record.actions[next++]);
    }
  }
  if (next !== record.actions.length) throw new Error(`replayRecord: ${record.actions.length - next} unused actions after match end`);
  return out;
}

/** 下载为 JSON 文件：Blob + <a download>，不是网络 API（INV-A9 扫描关心 fetch/XHR/WebSocket/sendBeacon）；存档导出共用（TASK-043） */
export function downloadJson(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadRecord(r: MatchRecord): void {
  downloadJson(`majiang-match-${r.matchSeed}.json`, serializeRecord(r));
}
