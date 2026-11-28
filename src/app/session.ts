// app/session.ts —— 对局会话的固定装配：viewer 座位由人类驱动，其余座位经 Worker 决策宿主（S5 TASK-024，DEC-068 M2）
// TASK-047 §1.1（F3）：宿主服务全部座位（"自动"托管时替 viewer 决策），人格抽样作用域仍是非 viewer 座位——三家 AI 的人格与此前逐位相同。
// TASK-055 §1.2：规则模块经 ruleset/registry 按 ruleId 取（新开局 ＝ 缺省主场的 ruleId；继续对局 ＝ 存档牌谱的 rule）。
// TASK-059 §1.1/§1.3：新开局的规则集由调用方按所选主场给出；规则集标签（主场名 · 局制）与"关于"两行按规则集；analyzeOf 按本场规则集取辅助显示。
// TASK-068 §1.2：台式接入；ruleLabel 的局制与 analyzeOf 改按 SessionRuleId 穷举（F1）。
// TASK-075 §1.2：川式接入（局制"8 盘"、analyze 还原川式视图类型、"关于"两行加川式）。
// TASK-085 §1.2：血流接入——主场可有多种玩法（Venue.variants），可玩门 / 主场名改为"主场的缺省规则集或其玩法之一"；局制"血流 · 8 盘"。
import { createMatchSession } from '../shell/bridge/index.js';
import type { MatchSession } from '../shell/bridge/index.js';
import { SUPPORTED_SEAT_COUNT } from '../shell/render/index.js';
import { isSessionRuleId, sessionRuleModule } from '../ruleset/registry.js';
import type { RuleId, SessionRuleId } from '../ruleset/registry.js';
import type { MacauViewExt } from '../ruleset/macau/index.js';
import type { TaiwanViewExt } from '../ruleset/taiwan/index.js';
import type { SichuanViewExt } from '../ruleset/sichuan/index.js';
import type { MahjongHandAnalysis, MahjongPlayerView } from '../shell/model/index.js';
import { AI_VERSION_BY_RULE } from '../ai/index.js';
import { macauLengthLabel, sichuanLengthLabel, taiwanLengthLabel, venueText } from './rules.js';
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';
import { createAiClient } from './aiClient.js';
import type { AiClient, AiHooks, AiTransport, HostInit } from './aiClient.js';
import { workerTransport } from './workerTransport.js';
import { DEFAULT_VENUE_ID, VENUES } from './venues.js';
import type { RuleId as VenueRuleId, Venue } from './venues.js';

/** 观察者座位；其余座位由决策宿主驱动 */
export const VIEWER = 0;
export const SEAT_COUNT = SUPPORTED_SEAT_COUNT;
/** 全部座位（观战与托管时宿主服务的座位）与人机对局的 AI 座位（人格抽样作用域） */
export const ALL_SEATS: readonly number[] = Array.from({ length: SEAT_COUNT }, (_, s) => s);
export const AI_SEATS: readonly number[] = ALL_SEATS.filter((s) => s !== VIEWER);

type SameType<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AssertTrue<T extends true> = T;
/** 编译期断言（无运行期产物）：venues.ts 复写的 RuleId 与 ruleset/registry 的权威定义逐字相同（venues 不得 import 引擎，INV-A6）；不同 ⇒ TS2344 */
export type VenueRuleIdMatchesRegistry = AssertTrue<SameType<VenueRuleId, RuleId>>;

/** 主场能开的规则集：缺省规则集与其玩法（TASK-085 §1.2；无玩法 ＝ 只有缺省一种） */
export const venueRuleIds = (v: Venue): readonly RuleId[] => [v.ruleId, ...(v.variants ?? []).map((x) => x.ruleId)];

/** [TASK-057b §1.6] 可玩规则集 ＝ 有可进入主场（available）的缺省规则集或其玩法之一（TASK-085）。牌谱导入、继续对局、观战 / 牌谱查看的规则集校验都读它：
 *  港式 057b 起已注册（headless 可跑），但 059 开放 mo-club 之前照旧被拒。 */
export const isPlayableRule = (id: RuleId): boolean => VENUES.some((v) => v.available && venueRuleIds(v).includes(id));

/** 会话已接入的规则集（牌谱 / 存档已过可玩门的 rule 经此收窄）；未接入 ⇒ 抛错，文本同注册表的"尚未实现" */
export function asSessionRule(id: RuleId): SessionRuleId {
  if (!isSessionRuleId(id)) throw new Error(`规则集 ${id} 尚未实现对局会话`);
  return id;
}

/** 缺省主场的规则集（主场的 ruleId，TASK-055 §1.2）：?start=1、缺省参数用它 */
export const DEFAULT_RULE_ID: SessionRuleId = asSessionRule((VENUES.find((v) => v.id === DEFAULT_VENUE_ID) ?? VENUES[0]!).ruleId);

export interface Assembly {
  readonly session: MatchSession;
  readonly ai: AiClient;
}

/** 全部座位未配 Selector：viewer 走 humanDecision，其余座位走 aiDecision（经 Worker）。
 *  createRandomAgent 仍保留给 headless / 牌谱重放 / 测试的同步路径。
 *  difficulty：全桌标量，随 init 交给宿主；须与牌谱 opponents.difficulty 出自同一参数（TASK-035：由 createMatchFlow 同时交给两处）。
 *  transport 缺省为浏览器 Worker；测试注入假 transport 截获 init。
 *  init：宿主的 aiVersion / resumeDecisions（TASK-042；缺省＝当前 AI_VERSION 的新对局） */
export function newSession(seed: number, difficulty: number, hooks?: AiHooks, transport?: AiTransport, init?: HostInit, ruleId: SessionRuleId = DEFAULT_RULE_ID): Assembly {
  const agents = Array.from({ length: SEAT_COUNT }, () => undefined);
  const config = sessionRuleModule(ruleId).defaultConfig;
  const session = createMatchSession({ ruleId, matchSeed: seed, config, seatCount: SEAT_COUNT, agents, viewer: VIEWER });
  return { session, ai: createAiClient(transport ?? workerTransport(), seed, SEAT_COUNT, ALL_SEATS, difficulty, hooks, { ...init, sampleScope: AI_SEATS, ruleId }) };
}

/** 设置屏"关于 · 规则集"：各规则集的标识与规范版本（RULESET_v0.1.md；港式 RULESET_hk_v0.1.md v0.1f；台式 RULESET_tw_v0.1.md v0.1f；川式 RULESET_sc_v0.1.md v0.1e）——可玩的都列（TASK-059 ▢-7、TASK-068 §1.2、TASK-075 §1.2） */
export const RULESET_SPECS = { riichi: 'v0.1', macau: 'RULESET_hk v0.1f', taiwan: 'RULESET_tw v0.1f', sichuan: 'RULESET_sc v0.1e', xueliu: 'RULESET_sc v0.2b §15' } as const;
/** TASK-096（DEC-待编号（096-1））：括号随界面语言（简 / 繁 / 日全角、英文半角），文字取自 text().settings.rulesets；原为常量（全角括号写在代码里，英文界面显示全角） */
export const rulesetLabel = (): string => text().settings.rulesets(RULESET_SPECS);
/** 测试用别名（恒取简体表）；界面经 rulesetLabel() 取。简体取值与原常量逐字相同 */
export const RULESET_LABEL = zhHans.settings.rulesets(RULESET_SPECS);
/** 设置屏"关于 · AI 版本"：各规则集的当前行为版本（TASK-059 ▢-7、TASK-068 §1.2、TASK-075 §1.2）；文字取自 text().settings.aiVersions */
export const aiVersionLabel = (): string => text().settings.aiVersions(AI_VERSION_BY_RULE);
/** 测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 aiVersionLabel() 取 */
export const AI_VERSION_LABEL = zhHans.settings.aiVersions(AI_VERSION_BY_RULE);

/** 规则集的主场名（牌谱 / 存档不记主场，M1：一个规则集一个主场，取缺省规则集或玩法含它的主场；TASK-085：xueliu ⇒ 四川茶馆）；名字是文案键，经 venueText 解析 */
export const venueNameOf = (ruleId: RuleId): string => {
  const v = VENUES.find((x) => venueRuleIds(x).includes(ruleId));
  return v === undefined ? ruleId : venueText(v.display.name);
};

/** 规则行"<主场> · <局制>"：由 app 从规则配置格式化，渲染器不碰配置（TASK-020 §1.2）。
 *  TASK-048 §1.7：前缀为主场名；TASK-059 §1.6：按本场规则集（缺省 ＝ 缺省主场，立直逐字不变） */
export function ruleLabel(ruleId: RuleId = DEFAULT_RULE_ID): string {
  return isSessionRuleId(ruleId) ? `${venueNameOf(ruleId)} · ${LENGTH_LABELS[ruleId]()}` : venueNameOf(ruleId);
}

/** 各会话规则集的局制短名（穷举，TASK-068 F1） */
const LENGTH_LABELS: Readonly<Record<SessionRuleId, () => string>> = {
  riichi: () => (sessionRuleModule('riichi').defaultConfig.gameLength === 'tonpuusen' ? text().rules.riichi.gameLength.tonpuusen : text().rules.riichi.gameLength.hanchan),
  macau: () => macauLengthLabel(sessionRuleModule('macau').defaultConfig),
  taiwan: () => taiwanLengthLabel(sessionRuleModule('taiwan').defaultConfig),
  sichuan: () => sichuanLengthLabel(sessionRuleModule('sichuan').defaultConfig),
  xueliu: () => text().rules.xueliu.lengthLabel(sichuanLengthLabel(sessionRuleModule('xueliu').defaultConfig)), // TASK-085 ▢-3："四川茶馆 · 血流 · 8 盘"
};

type Analyze = (v: MahjongPlayerView) => MahjongHandAnalysis | null;

/** 各会话规则集的 analyze（穷举，TASK-068 F1）。渲染侧视图（TableView.view）的 ext 在类型上记为 undefined——渲染器类型不带规则集私有类型
 *  （INV-A7）；运行期它就是本规则集 π 的产物，故港式 / 台式在此还原视图类型（唯一一处） */
const ANALYZERS: Readonly<Record<SessionRuleId, () => Analyze>> = {
  riichi: () => sessionRuleModule('riichi').analyze,
  macau: () => {
    const analyze = sessionRuleModule('macau').analyze;
    return (v) => analyze(v as unknown as MahjongPlayerView<MacauViewExt>);
  },
  taiwan: () => {
    const analyze = sessionRuleModule('taiwan').analyze;
    return (v) => analyze(v as unknown as MahjongPlayerView<TaiwanViewExt>);
  },
  sichuan: () => {
    const analyze = sessionRuleModule('sichuan').analyze;
    return (v) => analyze(v as unknown as MahjongPlayerView<SichuanViewExt>);
  },
  xueliu: () => {
    const analyze = sessionRuleModule('xueliu').analyze;
    return (v) => analyze(v as unknown as MahjongPlayerView<SichuanViewExt>);
  },
};

/** 本场规则集的 analyze（辅助显示 / 观战向听） */
export const analyzeOf = (ruleId: SessionRuleId): Analyze => ANALYZERS[ruleId]();
