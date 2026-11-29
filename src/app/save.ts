// app/save.ts —— 存档层 SaveData v2（TASK-042 §1.2/§1.4 → TASK-043 §1.5：settings 增 pacing；ENVIRONMENT EV-7.1–7.3）
//
// 后端以注入的最小异步 KV 传入：生产＝IndexedDB 薄封装（idbStore.ts），测试＝内存实现（memoryKv）。依赖注入，不是多态基类（M1）。
// 存储失败不得阻塞游戏（EV-7.3【固定】）：每个 KV 操作都包 try/catch——读失败按"无存档"运行、设置回落 localStorage 旧键；
// 写/删失败返回 false、不抛。未知版本或解析失败的存档不覆盖（loadSave 给出 writable=false），只有显式导入可替换它。
// localStorage 两个旧键（settings.ts / prep.ts）：首次"无存档"时迁入 settings；旧键不删、此后设置双写（DEC-145 ▢-4；DEC-147 ▢-7 维持）。
// pacing 不进旧键：IndexedDB 不可用时节奏取缺省（不扩展回退路径的范围）。
// 值全部是纯数据（结构化克隆安全，INV-D10）；导出文本按键名排序，对同一存档逐字节稳定。
// TASK-047：trail 条目可带第三项 'ai'（托管）；进行中牌谱的头部（seatCount / viewer / rule / 作用域）须为本程序所写（REVIEW-TASK-045 I1）。
// TASK-055 §1.4：SaveData v3——MatchSummary 增 ruleId（v1/v2 迁移补 'riichi'）；新写的进行中牌谱随牌谱 v7（rule ＝ RuleId），
//   旧版进行中牌谱原样保留（rule 'default'，读时 ruleOf）。
// TASK-059 §1.8：进行中牌谱的规则集只须可玩（isPlayableRule，港式开放后可存可继续）；进度摘要的局名按桌面样式（港式不带"本场"）。
// TASK-087 §1.4：SaveData v4——settings 增 voice（语音播报开关，缺省开）；v1/v2/v3 迁移补缺省值（同 v1 补 pacing 的做法）。不进 localStorage 旧键。
// TASK-098 §1.1：SaveData v6——顶层增 people（人物文字修改表，people.ts）；v1–v5 迁移补 {}；v6 的 people 须过 isPeopleEdits（与编辑表单同一校验函数），否则按形状不对处理。
// TASK-099 §1.1（DEC-330 ☑-1）：SaveData v7——不加字段（准备屏的本家角色只对本场有效、不进存档）；只放宽两处校验：v7 存档里历史记录摘要与
//   进行中牌谱的 viewer 位可为本家角色（AiId，非空项两两不同）；v6 及以前的摘要 / 进行中牌谱仍须 null。v1–v6 迁移无新字段。
// TASK-100 §1.2（DEC-332 ☑-1 / ☑-2）：SaveData v8——形状不变（current 里不放图）；换上的头像 / 立绘在同一 KV 的键 portraits（portraitStore.ts）。
//   导出文件 ＝ SaveData ＋ portraits（base64，键总在）；导入 v8 时 portraits 须整份合格，导入 v1–v7 视同 portraits {}（本机换过的图清空，整套替换）；
//   写入顺序 current → portraits（第二步失败报 writeFailed，此时 current 已是新档、图仍是旧的——不另做回滚）。删除存档两个键都删。
//   迁移只保留已知的五个顶层键（F6：v7 原样收下多余顶层键 ⇒ 带图的文件若标 v7 会把图收进 current）。
// TASK-094 §1.3：SaveData v5——settings 增 locale（界面语言，缺省简体，DEC-298 ④）；v1–v4 迁移补 'zh-Hans'；v5 的 locale 须为 LOCALES 之一，否则按形状不对处理。不进 localStorage 旧键。
import { DEFAULT_TABLE_STYLE, layoutTable } from '../shell/render/index.js';
import type { AssistToggles, TableStyle } from '../shell/render/index.js';
import type { TableView } from '../shell/model/index.js';
import { identitiesOf, parseRecord, ruleOf, sampleScopeOf, serializeRecord, sessionRuleOf } from './matchRecord.js';
import type { MatchRecord } from './matchRecord.js';
import type { MatchViewState, TrailEntry } from './matchFlow.js';
import { loadToggles, VOLUME_MAX, VOLUME_STEP } from './settings.js';
import type { AssistStore } from './settings.js';
import { loadLevel } from './prep.js';
import type { DifficultyLevel, PrepStore } from './prep.js';
import { isPlayableRule, SEAT_COUNT, VIEWER } from './session.js';
import { tableStyleOf } from './tableStyle.js';
import { isIdentities } from './identities.js';
import type { Identities } from './identities.js';
import { canonicalJson } from './canonical.js';
import { DEFAULT_PACING, isPacingSpeed } from './pacing.js';
import type { PacingPolicy } from './pacing.js';
import { isRuleId } from '../ruleset/registry.js';
import { isPeopleEdits } from './people.js';
import type { PeopleEdits } from './people.js';
import { isLocale, text } from '../shell/text/index.js';
import type { Locale } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';
import type { RuleId } from '../ruleset/registry.js';
import { isEmptySet, isPortraitSet, loadPortraits, parsePortraitsJson, PORTRAIT_KEY, portraitsJson } from './portraitStore.js';
import type { PortraitSet } from './portraitStore.js';

/** 存档格式版本（命名以免裸字面量）；v1 → v2 由 migrate 补缺省 pacing（TASK-043）；v1/v2 → v3 补摘要 ruleId（TASK-055）；
 *  v1/v2/v3 → v4 补 settings.voice（TASK-087）；v1–v4 → v5 补 settings.locale（TASK-094）；v1–v5 → v6 补 people {}（TASK-098）；
 *  v1–v6 → v7 无新字段（摘要 / 进行中牌谱的 viewer 位可为本家角色，TASK-099）；v1–v7 → v8 无新字段（图片另存键 portraits、导出另带，TASK-100）；
 *  v1–v8 → v9 补 settings.volume（TASK-102） */
export const SAVE_VERSION = 9;
const SAVE_VERSION_V1 = 1;
const SAVE_VERSION_V2 = 2;
const SAVE_VERSION_V3 = 3;
const SAVE_VERSION_V4 = 4;
const SAVE_VERSION_V5 = 5;
const SAVE_VERSION_V6 = 6;
const SAVE_VERSION_V7 = 7;
const SAVE_VERSION_V8 = 8;
/** 语音播报缺省开（TASK-087 ▢-2） */
export const DEFAULT_VOICE = true;
/** 界面语言缺省简体（首次启动与旧档迁移，DEC-298 ④） */
export const DEFAULT_LOCALE: Locale = 'zh-Hans';
/** 音量缺省 100 %（TASK-102；旧档迁移同） */
export const DEFAULT_VOLUME = 100;
/** 语音是否出声：开关开且音量 > 0（音量 0 等同关闭——不播、不等，DEC-340 ☑-3）；播放器每步读 */
export const voiceOn = (s: Pick<SaveSettings, 'voice' | 'volume'>): boolean => s.voice && s.volume > 0;
/** 0–100 的 5 的倍数整数（v9 起校验，DEC-340 ☑-4） */
export const isVolume = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= VOLUME_MAX && v % VOLUME_STEP === 0;
/** recentMatches 上限（EV-7.1），新的在前 */
export const RECENT_LIMIT = 20;
/** KV 里存档的键（同一仓库另有 portraits，TASK-100） */
export const SAVE_KEY = 'current';

export interface SaveSettings {
  readonly difficulty: DifficultyLevel;
  /** EV-7.1 的 assistLevel 勘误为三开关（DEC-120） */
  readonly assist: AssistToggles;
  /** 演出速度与结算自动前进（TASK-043，v2 起） */
  readonly pacing: PacingPolicy;
  /** 语音播报开关（TASK-087，v4 起） */
  readonly voice: boolean;
  /** 界面语言（TASK-094，v5 起；未接入的语言读到时界面按简体显示） */
  readonly locale: Locale;
  /** 音量 0–100（%，5 的倍数；TASK-102，v9 起）；0 等同关闭语音（DEC-340 ☑-3） */
  readonly volume: number;
}

export interface MatchSummary {
  /** 规则集（TASK-055，v3 起；v1/v2 迁移补 'riichi'） */
  readonly ruleId: RuleId;
  readonly matchSeed: number;
  /** 结束时刻（ms since epoch，app 顶层给出） */
  readonly finishedAt: number;
  readonly finalScores: readonly number[];
  /** viewer 的名次（1 起） */
  readonly placement: number;
  readonly aiVersion: string;
  readonly difficulty: number;
  /** 本场的 AI 身份（TASK-045，可选：旧摘要没有；SAVE_VERSION 不升）；反重复取最近 3 场中有它的（ADR-025 C2）；
   *  v7 起 viewer 位可为本家角色（TASK-099），反重复只比对手座位 */
  readonly identities?: Identities;
}

/** 反重复的比较窗口（ADR-025 C2：最近 3 场） */
export const RECENT_IDENTITY_WINDOW = 3;

/** 最近 RECENT_IDENTITY_WINDOW 场中带身份的那几场 */
export const recentIdentities = (s: SaveData): readonly Identities[] =>
  s.recentMatches.slice(0, RECENT_IDENTITY_WINDOW).flatMap((m) => (m.identities === undefined ? [] : [m.identities]));

/** 主界面"继续对局"卡片的显示数据；恢复时不读 */
export interface ProgressSummary {
  readonly roundLabel: string;
  readonly score: number;
  readonly place: number;
}

export interface InProgressMatch {
  /** v4 牌谱：人类座位的动作（与结束后 downloadRecord 同一格式） */
  readonly record: MatchRecord;
  /** 全部座位按发生顺序的提交，恢复用（TASK-042 §1.3） */
  readonly trail: readonly TrailEntry[];
  readonly summary: ProgressSummary;
}

export interface SaveData {
  readonly version: typeof SAVE_VERSION;
  readonly settings: SaveSettings;
  readonly recentMatches: readonly MatchSummary[];
  readonly inProgress: InProgressMatch | null;
  /** 人物文字修改表（TASK-098，v6 起；删除存档即回原文）；v7 无新字段（TASK-099） */
  readonly people: PeopleEdits;
}

/** batch 的一步（TASK-106 §1.1） */
export type KvOp = { readonly t: 'put'; readonly key: string; readonly value: unknown } | { readonly t: 'delete'; readonly key: string };

/** 最小异步 KV（生产 IndexedDB，测试内存）；任何方法都可能拒绝或同步抛错。
 *  batch：全部操作在一个事务里，全成或全不生效（TASK-106，外部评审 5 #1：存档导入 / 删除的两个键） */
export interface KvStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  batch(ops: readonly KvOp[]): Promise<void>;
}

/** 测试用内存 KV：put/get 都做结构化克隆（与 IndexedDB 同语义：存进去的是拷贝）；batch 先在副本上应用全部操作，全部成功才替换 */
export function memoryKv(): KvStore & { readonly data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (k) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
    put: async (k, v) => void data.set(k, structuredClone(v)),
    delete: async (k) => void data.delete(k),
    batch: async (ops) => {
      const next = new Map(data);
      for (const op of ops) {
        if (op.t === 'put') next.set(op.key, structuredClone(op.value));
        else next.delete(op.key);
      }
      data.clear();
      for (const [k, v] of next) data.set(k, v);
    },
  };
}

export type LegacyStore = AssistStore & PrepStore;

/** 两个 localStorage 旧键 → settings（读失败各自回落默认值，settings.ts / prep.ts 原样） */
export function settingsFromLegacy(store: () => LegacyStore): SaveSettings {
  return { difficulty: loadLevel(store), assist: loadToggles(store), pacing: DEFAULT_PACING, voice: DEFAULT_VOICE, locale: DEFAULT_LOCALE, volume: DEFAULT_VOLUME };
}

export function emptySave(settings: SaveSettings): SaveData {
  return { version: SAVE_VERSION, settings, recentMatches: [], inProgress: null, people: {} };
}

export const withSettings = (s: SaveData, settings: SaveSettings): SaveData => ({ ...s, settings });
export const withInProgress = (s: SaveData, m: InProgressMatch | null): SaveData => ({ ...s, inProgress: m });
/** 整场结束：清 inProgress，summary 插到 recentMatches 头部，超出 RECENT_LIMIT 截断 */
export const withPeople = (s: SaveData, people: PeopleEdits): SaveData => ({ ...s, people });
export const withFinished = (s: SaveData, m: MatchSummary): SaveData => ({ ...s, inProgress: null, recentMatches: [m, ...s.recentMatches].slice(0, RECENT_LIMIT) });

// ── 校验与迁移 ──

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const LEVELS: readonly string[] = ['easy', 'normal', 'hard'];

/** v1 的 settings（无 pacing / voice / locale）；v2 起另须 validPacing，v4 起另须 voice 为布尔，v5 起另须 locale 为 LOCALES 之一 */
function validSettingsV1(v: unknown): v is Omit<SaveSettings, 'pacing' | 'voice' | 'locale'> {
  if (!isObj(v) || !LEVELS.includes(v.difficulty as string) || !isObj(v.assist)) return false;
  const a = v.assist;
  return typeof a.shanten === 'boolean' && typeof a.waits === 'boolean' && typeof a.remaining === 'boolean';
}

const validPacing = (v: unknown): v is PacingPolicy => isObj(v) && isPacingSpeed(v.speed) && typeof v.autoAdvance === 'boolean';

/** viewer 位可为本家角色的存档版本（v7 起，TASK-099） */
const ownAllowedIn = (version: unknown): boolean => version === SAVE_VERSION || version === SAVE_VERSION_V8 || version === SAVE_VERSION_V7;

/** v1/v2 的摘要（无 ruleId）；v3 另须 isRuleId(ruleId)；identities 的 viewer 位 v7 起可为本家角色 */
function validSummaryV2(v: unknown, version: unknown): v is Omit<MatchSummary, 'ruleId'> {
  if (!isObj(v) || !isInt(v.matchSeed) || typeof v.finishedAt !== 'number' || !isInt(v.placement)) return false;
  if (!Array.isArray(v.finalScores) || !v.finalScores.every((x) => typeof x === 'number') || typeof v.aiVersion !== 'string' || typeof v.difficulty !== 'number') return false;
  return v.identities === undefined || isIdentities(v.identities, v.finalScores.length, VIEWER, ownAllowedIn(version));
}

/** [座位, 动作] 或 [座位, 动作, 'ai']（TASK-047 F4：第三项 ＝ "自动"托管时宿主替 viewer 做的决策） */
export const validTrailEntry = (e: unknown): boolean =>
  Array.isArray(e) && (e.length === 2 || (e.length === 3 && e[2] === 'ai')) && isInt(e[0]) && isObj(e[1]) && typeof e[1].t === 'string';

/** 本程序只会写出的牌谱头部（REVIEW-TASK-045 I1：继续对局沿用存档牌谱的头部，改过头部的存档按读不懂处理）；
 *  规则集：可玩的规则集（TASK-059 §1.8，原写死立直；parseRecord 对 v7 已查可玩门，此处对 v2–v6 补 'riichi' 的结果同样成立） */
const validHeader = (r: MatchRecord): boolean => r.seatCount === SEAT_COUNT && r.viewer === VIEWER && isPlayableRule(ruleOf(r)) && sampleScopeOf(r) === 'ai';

/** record 走牌谱解析（格式/版本/对手）+ 头部校验；trail 只查形状——动作是否合法由恢复驱动逐步判定；
 *  v6 及以前的存档：牌谱 viewer 位须为 null（旧程序不会写出本家角色，TASK-099） */
function validInProgress(v: unknown, version: unknown): v is InProgressMatch {
  if (!isObj(v) || !Array.isArray(v.trail) || !v.trail.every(validTrailEntry) || !isObj(v.summary)) return false;
  const s = v.summary;
  if (typeof s.roundLabel !== 'string' || typeof s.score !== 'number' || !isInt(s.place)) return false;
  try {
    const r = parseRecord(serializeRecord(v.record as MatchRecord));
    return validHeader(r) && (ownAllowedIn(version) || (identitiesOf(r)?.[VIEWER] ?? null) === null);
  } catch {
    return false;
  }
}

export const isKnownSaveVersion = (v: unknown): boolean => v === SAVE_VERSION || v === SAVE_VERSION_V8 || v === SAVE_VERSION_V7 || v === SAVE_VERSION_V6 || v === SAVE_VERSION_V5 || v === SAVE_VERSION_V4 || v === SAVE_VERSION_V3 || v === SAVE_VERSION_V2 || v === SAVE_VERSION_V1;

/** 摘要带 ruleId 的版本（v3 起） */
const hasSummaryRule = (version: unknown): boolean => version === SAVE_VERSION || version === SAVE_VERSION_V8 || version === SAVE_VERSION_V7 || version === SAVE_VERSION_V6 || version === SAVE_VERSION_V5 || version === SAVE_VERSION_V4 || version === SAVE_VERSION_V3;

const validSummary = (v: unknown, version: unknown): boolean => validSummaryV2(v, version) && (!hasSummaryRule(version) || isRuleId((v as Record<string, unknown>).ruleId));

/** v1/v2 摘要补 ruleId 'riichi'（补值在后：v2 摘要里被塞进的 ruleId 不覆盖，REVIEW-TASK-055 I4）；v3 起原样 */
const migratedSummaries = (raw: Record<string, unknown>): readonly MatchSummary[] =>
  hasSummaryRule(raw.version) ? (raw.recentMatches as MatchSummary[]) : (raw.recentMatches as Omit<MatchSummary, 'ruleId'>[]).map((m): MatchSummary => ({ ...m, ruleId: 'riichi' }));

/** v1 补缺省 pacing；v1/v2/v3 补缺省 voice；v1–v4 补缺省 locale；v1–v8 补缺省 volume（补值在后，同上）；v9 原样 */
function migratedSettings(raw: Record<string, unknown>): SaveSettings {
  const s = raw.settings as Record<string, unknown>;
  const withPacing = raw.version === SAVE_VERSION_V1 ? { ...s, pacing: DEFAULT_PACING } : s;
  const withVoice = hasLocale(raw.version) || raw.version === SAVE_VERSION_V4 ? withPacing : { ...withPacing, voice: DEFAULT_VOICE };
  const withLocale = hasLocale(raw.version) ? withVoice : { ...withVoice, locale: DEFAULT_LOCALE };
  return (raw.version === SAVE_VERSION ? withLocale : { ...withLocale, volume: DEFAULT_VOLUME }) as unknown as SaveSettings;
}

/** settings 带 locale 的版本（v5 起） */
const hasLocale = (version: unknown): boolean => version === SAVE_VERSION || version === SAVE_VERSION_V8 || version === SAVE_VERSION_V7 || version === SAVE_VERSION_V6 || version === SAVE_VERSION_V5;

/** 版本迁移钩子：只保留已知的五个顶层键（TASK-100 F6）；v8 补 settings.volume 100；v7 / v6 另无新字段；v5 补 people {}；v4 另补 locale；v3 另补 voice；v2 另补摘要 ruleId 'riichi'；v1 另补缺省 pacing；未知版本、字段缺失或形状不对 ⇒ null */
export function migrate(raw: unknown): SaveData | null {
  if (!isObj(raw) || !isKnownSaveVersion(raw.version) || !validSettingsV1(raw.settings)) return null;
  const settings = raw.settings as Record<string, unknown>;
  if (raw.version !== SAVE_VERSION_V1 && !validPacing(settings.pacing)) return null;
  if ((hasLocale(raw.version) || raw.version === SAVE_VERSION_V4) && typeof settings.voice !== 'boolean') return null;
  if (hasLocale(raw.version) && !isLocale(settings.locale)) return null;
  if (raw.version === SAVE_VERSION && !isVolume(settings.volume)) return null;
  const hasPeople = raw.version === SAVE_VERSION || raw.version === SAVE_VERSION_V8 || raw.version === SAVE_VERSION_V7 || raw.version === SAVE_VERSION_V6;
  if (hasPeople && !isPeopleEdits(raw.people)) return null;
  if (!Array.isArray(raw.recentMatches) || !raw.recentMatches.every((m) => validSummary(m, raw.version))) return null;
  if (raw.inProgress !== null && !validInProgress(raw.inProgress, raw.version)) return null;
  const inProgress = raw.inProgress as InProgressMatch | null;
  return { version: SAVE_VERSION, settings: migratedSettings(raw), recentMatches: migratedSummaries(raw), inProgress, people: hasPeople ? (raw.people as PeopleEdits) : {} };
}

// ── 读写 ──

export interface Loaded {
  readonly save: SaveData;
  /** 换上的头像 / 立绘（TASK-100；读失败或不合格的条目已丢弃） */
  readonly portraits: PortraitSet;
  /** false ＝ 原存档读不懂（未知版本 / 损坏）：本次不写，免得覆盖 */
  readonly writable: boolean;
  /** 主界面提示一次 */
  readonly notice: string | null;
  /** kv ＝ 读到 v1–v9（v1–v8 已迁移为 v9，下次写入时落盘）· migrated ＝ 无存档、已从 localStorage 迁入 · fallback ＝ 存储不可用或读不懂，按无存档运行 */
  readonly source: 'kv' | 'migrated' | 'fallback';
}

/** 测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const UNREADABLE_NOTICE = zhHans.save.unreadable;

/** 读 current（及迁移）后再读 portraits（不影响 current 能否写入，TASK-100 §1.2） */
export async function loadSave(kv: KvStore, legacy: () => LegacyStore): Promise<Loaded> {
  const l = await loadCurrent(kv, legacy);
  return { ...l, portraits: await loadPortraits(kv) };
}

async function loadCurrent(kv: KvStore, legacy: () => LegacyStore): Promise<Omit<Loaded, 'portraits'>> {
  let raw: unknown;
  try {
    raw = await kv.get(SAVE_KEY);
  } catch {
    return { save: emptySave(settingsFromLegacy(legacy)), writable: true, notice: null, source: 'fallback' };
  }
  if (raw === undefined) {
    const save = emptySave(settingsFromLegacy(legacy));
    await writeSave(kv, save);
    return { save, writable: true, notice: null, source: 'migrated' };
  }
  const save = migrate(raw);
  if (save === null) return { save: emptySave(settingsFromLegacy(legacy)), writable: false, notice: text().save.unreadable, source: 'fallback' };
  return { save, writable: true, notice: null, source: 'kv' };
}

/** 写入；失败返回 false，从不拒绝 */
export async function writeSave(kv: KvStore, s: SaveData): Promise<boolean> {
  try {
    await kv.put(SAVE_KEY, s);
    return true;
  } catch {
    return false;
  }
}

async function batchOk(kv: KvStore, ops: readonly KvOp[]): Promise<boolean> {
  try {
    await kv.batch(ops);
    return true;
  } catch {
    return false;
  }
}

/** 删除存档：current 与 portraits 两个键在一个事务里删（TASK-100 G6；TASK-106 ☑-2）；失败返回 false、两键都不动 */
export async function clearSave(kv: KvStore): Promise<boolean> {
  return batchOk(kv, [{ t: 'delete', key: SAVE_KEY }, { t: 'delete', key: PORTRAIT_KEY }]);
}

/** 导出文本按键名排序，对同一存档逐字节稳定（canonical.ts，与继续对局的重建校验同一口径）；v8 起另带 portraits（base64，键总在，TASK-100） */
export function exportSave(s: SaveData, portraits: PortraitSet = {}): string {
  return canonicalJson({ ...s, portraits: portraitsJson(portraits) }, 2);
}

export type ImportResult = { readonly ok: true; readonly save: SaveData; readonly portraits: PortraitSet } | { readonly ok: false; readonly reason: string };

/** 导入文件里的图：v8 起须整份合格（缺键视同 {}；v9 同 v8，TASK-102）；v1–v7 视同 {}（整套替换，☑-2 ②）；不合格 ⇒ null */
function importedPortraits(raw: Record<string, unknown>): PortraitSet | null {
  const hasPortraits = raw.version === SAVE_VERSION || raw.version === SAVE_VERSION_V8;
  if (!hasPortraits || raw.portraits === undefined) return {};
  return parsePortraitsJson(raw.portraits);
}

/** 文本 → 校验 → 迁移 → current 与 portraits 一个事务写入（空图表 ⇒ 删 portraits 键）；校验或写入失败时 KV 两个键都不动（TASK-106） */
export async function importSave(kv: KvStore, body: string): Promise<ImportResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return { ok: false, reason: text().save.notJson };
  }
  if (isObj(raw) && !isKnownSaveVersion(raw.version)) return { ok: false, reason: text().save.badVersion(String(raw.version)) };
  const save = migrate(raw);
  const portraits = save === null ? null : importedPortraits(raw as Record<string, unknown>);
  if (save === null || portraits === null) return { ok: false, reason: text().save.badFields };
  const portraitOp: KvOp = isEmptySet(portraits) ? { t: 'delete', key: PORTRAIT_KEY } : { t: 'put', key: PORTRAIT_KEY, value: portraits };
  if (!isPortraitSet(portraits) || !(await batchOk(kv, [{ t: 'put', key: SAVE_KEY, value: save }, portraitOp]))) return { ok: false, reason: text().save.writeFailed };
  return { ok: true, save, portraits };
}

// ── 对局 → 存档条目 ──

/** viewer 的名次：分数更高者、或同分而座位更靠前者在前（1 起） */
export function placeOf(scores: readonly number[], seat: number): number {
  return 1 + scores.filter((x, s) => x > scores[seat] || (x === scores[seat] && s < seat)).length;
}

/** 进度摘要；局名后缀按桌面样式：honbaInLabel ⇒ "N 本场"（立直，缺省）；streakInLabel 且 n > 0 ⇒ "连庄 n"（台式，TASK-068 §1.8） */
export function progressSummary(table: TableView, style: Pick<TableStyle, 'honbaInLabel' | 'streakInLabel' | 'roundName'> = DEFAULT_TABLE_STYLE): ProgressSummary {
  const c = layoutTable(table, null, null, undefined, { ...DEFAULT_TABLE_STYLE, roundName: style.roundName }).center; // 局名写法按样式（川式"第 k 盘"，TASK-075）
  const scores = table.view.scores;
  const suffix = style.honbaInLabel ? text().save.honbaSuffix(c.honba) : style.streakInLabel && c.honba > 0 ? text().save.streakSuffix(c.honba) : '';
  return { roundLabel: `${c.roundLabel}${suffix}`, score: scores[VIEWER], place: placeOf(scores, VIEWER) };
}

/** 进行中对局的存档条目：trail 拷贝一份（matchFlow 的 trail 追加写）；局名写法按牌谱的规则集 */
export function inProgressOf(s: MatchViewState): InProgressMatch {
  return { record: s.record, trail: [...s.trail], summary: progressSummary(s.out.table, tableStyleOf(sessionRuleOf(s.record))) };
}

/** 整场结束的摘要（finishedAt 由调用方给出：Date.now() 是顶层的事） */
export function finishedSummary(s: MatchViewState, finishedAt: number): MatchSummary {
  const { scores, finalRanking } = s.out.table.match;
  const o = s.record.opponents;
  const identities = identitiesOf(s.record);
  return {
    ruleId: ruleOf(s.record),
    matchSeed: s.record.matchSeed,
    finishedAt,
    finalScores: [...scores],
    placement: finalRanking?.[VIEWER] ?? placeOf(scores, VIEWER),
    aiVersion: o.kind === 'ai' ? o.aiVersion : 'random',
    difficulty: o.kind === 'ai' ? o.difficulty : 0,
    ...(identities === null ? {} : { identities }),
  };
}
