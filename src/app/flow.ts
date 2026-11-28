// app/flow.ts —— 整场闭环的状态机（TASK-020 §1.3）：DOM 之外的部分，node 可测
//
// 三个屏、三条边，无规则判断：
//   home ──开始对局──▶ match ──整场结束──▶ matchResult ──再来一局──▶ match（新种子）
//     ▲                                        │
//     └─────────────返回主界面─────────────────┘
// TASK-032：home ⇄ settings（只在无对局时可进入；不改上面三条边）。
// TASK-035：home ──开始对局──▶ prep ──开始对局──▶ match；prep ──返回──▶ home（只在无对局时可进入）。
//   「再来一局」沿用上一场的难度、不经过 prep；?start=1 直接 start()（跳过 prep，用已存难度）（DEC-125 ▢-1）。
// 整场是否结束只看 pause.t === 'matchEnded'（MatchSession 给出）；是否最后一局只读 roundResult.endsMatch（桥接层预演 advanceMatch，DEC-080）。
// TASK-042：一场之内的流程拆到 matchFlow.ts（REVIEW-TASK-035 W2），本文件只留屏幕状态机；
//   home ──继续──▶ match（存档的 inProgress，按 trail 驱动到中断点）；失败则留在 home、存档不动、给出提示与「放弃这局」。
// TASK-046（DEC-155 ⑧）：home ──开始新对局──▶ venue ──进入（仅可用主场）──▶ prep；prep ──返回──▶ venue ──返回──▶ home
//   （只在无对局时可进入）。「再来一局」与 ?start=1 不变；对局结束「返回主界面」回 home。
// TASK-045（DEC-157 ①②）：准备态＝种子 + 身份。进入准备屏时取种子（?seed= 首场覆盖优先）并由它派生默认三人（ADR-025 C3）；
//   「重新随机」换种子重算；「更换」只改身份；「返回」清准备态；「开始对局」用准备态开局后清掉。再来一局 / ?start=1 当场取种子并派生。
//   身份只在准备态里可变：对局中、继续对局、再来一局都没有改身份的入口（ADR-025 C3「必须由 UI 强制」）。
// TASK-048（DEC-148）：match ──退出──▶ home（对局中任何暂停点；当场存档，pending ＝ 退出点，主界面出现继续卡片；不确认，DEC-160 ⑤）。
// TASK-043：每场开局时读一次节奏（设置屏只在无对局时可进，对局中不变）；设置屏导入 / 删除存档后以 adopt 替换可继续的对局与档位。
// TASK-047（DEC-162 ⑥⑦）：home ──观战──▶ venue ──进入──▶ prep（"你的座位"预选"交给 AI"）；准备屏可在"由你操作 / 交给 AI"间切换——
//   交给 AI 时编成为四人（drawIdentities(seed, 4, null, [])，同一 seed 只由 seed 决定），「开始对局」开观战（不经开新局确认）。
//   prep ──开始（交给 AI）──▶ spectate ──退出观战 / 终局返回主界面──▶ home；终局「再来一局」＝ 新种子再观战一场。
//   观战不写存档、不动可继续的对局（pending 原样）。观战本身由 app 顶层注入的 spectateFor 创建（本文件不引用 spectate.ts，INV-A11）。
// TASK-050 §1.2：home ──牌谱──▶ records ──返回──▶ home；records ──导入成功──▶ replay ──退出牌谱 / 终局返回牌谱──▶ records；
//   records ──按 seed 观战──▶ spectate（难度取当前档位，编成 drawIdentities(seed, 4, null, [])）──退出观战 / 终局返回──▶ home（同现有观战）。
//   牌谱查看同观战：不写存档、不动可继续的对局；由 app 顶层注入的 replayFor 创建（本文件不引用 replay.ts，INV-A11）。
// TASK-059 §1.1：规则集从主场来——准备屏开局 / 交给 AI 观战取所选主场的 ruleId；再来一局 ＝ 上一场的规则集（观战同）；
//   ?start=1 ＝ 缺省主场；按 seed 观战按牌谱屏所选（缺省立直）；继续对局取存档牌谱的 rule（matchFlow）。
// TASK-099（DEC-330 ☑-1）：准备态另有本家角色 own（只对本场有效，不进存档）：进准备屏为 null；「重新随机」与切换"由你操作 / 交给 AI"保留；
//   「返回」、开局（含观战）清掉（准备态整个清掉）；再来一局 / ?start=1 不经准备屏 ⇒ null。由你操作的编成带 own（池去掉它、viewer 位放它，ADR-034）；
//   交给 AI 照旧四人、不看它。setOwn 只改 viewer 位（不换种子、不重抽；正坐在对手座位的人 ⇒ 该座位换人，withOwnIdentity）。继续对局照存档牌谱。
import type { MatchSession } from '../shell/bridge/index.js';
import { createMatchFlow, hostInitOf } from './matchFlow.js';
import type { MatchAssembly, MatchFlow, MatchViewState, ResumeFrom } from './matchFlow.js';
import type { MatchRecord, Opponents } from './matchRecord.js';
import type { AiClient, AiHooks, AiTransport, HostInit } from './aiClient.js';
import { DEFAULT_LEVEL, levelValue } from './prep.js';
import type { DifficultyLevel } from './prep.js';
import type { PacingPolicy, Schedule } from './pacing.js';
import type { VoiceSink } from './voiceTiming.js';
import { DEFAULT_VENUE_ID, VENUES } from './venues.js';
import type { VenueId } from './venues.js';
import { drawIdentities, swapIdentity, withOwnIdentity } from './identities.js';
import type { Identities } from './identities.js';
import type { AiId } from './roster.js';
import { asSessionRule, DEFAULT_RULE_ID, SEAT_COUNT, VIEWER } from './session.js';
import { isSessionRuleId } from '../ruleset/registry.js';
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';
import type { RuleId, SessionRuleId } from '../ruleset/registry.js';

export { createMatchFlow } from './matchFlow.js';
export type { MatchAssembly, MatchFlow, MatchViewState, ResumeFrom, TrailEntry } from './matchFlow.js';

export type Screen = 'home' | 'settings' | 'venue' | 'prep' | 'match' | 'matchResult' | 'spectate' | 'records' | 'replay';

/** 准备屏"你的座位"：由你操作 / 交给 AI（四 AI 观战） */
export type SeatMode = 'human' | 'ai';

/** 一场观战（app 顶层的 spectateFor 创建；本文件只持有并释放它） */
export interface Spectating {
  dispose(): void;
}

/** 一场牌谱查看（app 顶层的 replayFor 创建；本文件只持有并释放它） */
export type Replaying = Spectating;

/** 继续对局失败的提示（TASK-042 §1.3）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const RESUME_FAILED_NOTICE = zhHans.home.resumeFailed;

/** `?seed=` 解析：合法整数 → 种子；缺省 → 无覆盖；其余 → 无覆盖 + invalid 提示（不再静默，TASK-020 N3） */
export function parseSeedParam(param: string | null): { readonly seed: number | null; readonly invalid: boolean } {
  if (param === null) return { seed: null, invalid: false };
  const n = Number(param);
  return Number.isInteger(n) ? { seed: n >>> 0, invalid: false } : { seed: null, invalid: true };
}

export interface Flow {
  readonly screen: Screen;
  readonly match: MatchFlow | null;
  /** home 上显示的提示（?seed= 无效） */
  readonly notice: string | null;
  /** 准备屏上的当前档位（开局时取它的数值） */
  readonly level: DifficultyLevel;
  /** 存档里有可继续的对局（主界面据此画"继续对局"卡片，TASK-042） */
  readonly resumable: boolean;
  /** 上一次「继续」失败的提示（存档未删；「放弃这局」或开新局后清除） */
  readonly resumeError: string | null;
  /** 准备屏所在的主场（TASK-046；只可能是 available 的主场） */
  readonly venue: VenueId;
  /** 所选主场当前的玩法（规则集）：主场有玩法时为准备屏所选（本次打开 app 内记住上次所选，不写存档），否则 ＝ 主场缺省规则集（TASK-085 §1.2） */
  readonly variant: SessionRuleId;
  /** 准备屏上的对手编成（按座位，viewer 位 ＝ 本家角色或 null；交给 AI 时四项非空）；不在准备屏为 null（TASK-045） */
  readonly lineup: Identities | null;
  /** 准备屏上所选的本家角色（TASK-099；只对本场有效）；未选或不在准备屏为 null */
  readonly own: AiId | null;
  /** 准备屏"你的座位"（TASK-047） */
  readonly seatMode: SeatMode;
  /** 进行中的观战；无则 null */
  readonly spectating: Spectating | null;
  /** 进行中的牌谱查看；无则 null（TASK-050） */
  readonly replaying: Replaying | null;
  /** 主界面「牌谱」→ 牌谱屏 */
  openRecords(): void;
  /** 牌谱屏「返回」→ 主界面 */
  closeRecords(): void;
  /** 牌谱屏导入成功 → 牌谱查看（只在牌谱屏上有效；未注入 replayFor 无效） */
  openReplay(record: MatchRecord): void;
  /** 退出牌谱 / 终局「返回牌谱」→ 牌谱屏 */
  leaveReplay(): void;
  /** 牌谱屏「按 seed 观战」：给定种子、当前档位、四人编成（同一 seed 只由 seed 决定）、所选规则集（缺省 ＝ 缺省主场，TASK-059 ▢-6）；只在牌谱屏上有效 */
  spectateSeed(seed: number, ruleId?: SessionRuleId): void;
  /** 准备屏切换"你的座位"：编成随之重算（同一种子；交给 AI 时四人、不带反重复） */
  setSeatMode(m: SeatMode): void;
  /** 主界面「观战」→ 主场选择屏（之后的准备屏预选"交给 AI"） */
  openSpectate(): void;
  /** 退出观战 / 终局「返回主界面」→ 主界面（无确认、不写存档） */
  leaveSpectate(): void;
  /** 观战终局「再来一局」：新种子、新编成（四人）、同一难度 */
  spectateAgain(): void;
  /** 准备屏「重新随机」：换种子并重算三人（丢弃逐个更换的结果） */
  reroll(): void;
  /** 准备屏「更换」：seat 换成 id；id 已坐在其他座位 / viewer 位 / 不在准备屏 ⇒ 无效 */
  swap(seat: number, id: AiId): void;
  /** 准备屏"你的角色"（TASK-099）：选 id / null（不使用角色）；只在准备屏且由你操作时有效 */
  setOwn(id: AiId | null): void;
  /** 主界面「开始新对局」→ 主场选择屏（TASK-046）；对局中无效 */
  openVenue(): void;
  /** 主场选择屏 → 主界面 */
  closeVenue(): void;
  /** 主场选择屏「进入」→ 对局准备屏；只接受 available 的主场，其余无效 */
  enterVenue(id: VenueId): void;
  /** 对局准备屏「返回」→ 主场选择屏 */
  closePrep(): void;
  /** 选档（只在准备屏上生效） */
  setLevel(l: DifficultyLevel): void;
  /** 准备屏"玩法"卡（TASK-085）：只在准备屏、且 id 是所在主场的玩法之一时生效 */
  setVariant(id: RuleId): void;
  /** 以当前档位开局：准备屏的"开始对局"；主界面上直接调用＝?start=1 路径（跳过准备屏）；设置屏上无效 */
  start(): void;
  /** 再来一局：沿用上一场的 difficulty，不经过准备屏 */
  again(): void;
  toHome(): void;
  /** 对局中「退出」（TASK-048 §1.2）：当场存档、回主界面、可继续；无对局或整场已结束 ⇒ 无效（结束后用 toHome） */
  leave(): void;
  /** 主界面 → 设置屏（TASK-032）；对局中无效 */
  openSettings(): void;
  /** 设置屏 → 主界面 */
  closeSettings(): void;
  /** 主界面「继续」：按存档继续对局（TASK-042）；失败留在主界面并置 resumeError */
  continueMatch(): void;
  /** 主界面「放弃这局」：丢弃可继续的对局（不弹确认框，DEC-145 ▢-7） */
  abandon(): void;
  /** 设置屏导入 / 删除存档后（TASK-043）：替换可继续的对局与准备屏档位，清继续失败提示；对局中无效 */
  adopt(inProgress: ResumeFrom | null, level: DifficultyLevel): void;
}

export interface FlowOptions {
  /** ?seed= 给出的种子：只覆盖首次开局 */
  readonly firstSeed: number | null;
  readonly invalidSeed: boolean;
  /** 取新种子（app 顶层传入 Date.now()，INV-B1：种子是 init 后唯一变量） */
  readonly newSeed: () => number;
  readonly onChange: () => void;
  /** 测试注入：用自定义会话工厂（探针等）；缺省用固定装配（经 Worker） */
  readonly sessionFor?: (seed: number) => MatchSession;
  /** 测试注入：与 sessionFor 配套的 AI 客户端（异步座位用）；init＝宿主的 aiVersion / 快进次数（继续对局时非空） */
  readonly aiFor?: (seed: number, init: HostInit) => AiClient | undefined;
  /** AI 通道握手完成 / 出错（app 顶层据此置 data-ai-ready、显示错误） */
  readonly aiHooks?: AiHooks;
  /** 测试注入：sessionFor 装配的对手（记入牌谱）；缺省＝browserOpponents(本场 difficulty) */
  readonly opponents?: Opponents;
  /** 测试注入：固定装配下替换 Worker 传输（截获 init）；与 sessionFor 互斥 */
  readonly transportFor?: (seed: number) => AiTransport;
  /** 初始档位（app 顶层从存档 / localStorage 读出）；缺省中级 */
  readonly level?: DifficultyLevel;
  /** 存档里的进行中对局（TASK-042）；缺省无 */
  readonly inProgress?: ResumeFrom | null;
  /** 每场的存档点（matchFlow 的 onSave）：app 据此写 inProgress / recentMatches */
  readonly onSave?: (s: MatchViewState, m: { readonly difficulty: number }) => void;
  /** 「放弃这局」：app 据此清存档的 inProgress */
  readonly onAbandon?: () => void;
  /** 本场的节奏（TASK-043；开局时读一次）；缺省 NO_PACING */
  readonly pacing?: () => PacingPolicy;
  /** 测试注入：节奏计时器（缺省 setTimeout） */
  readonly schedule?: Schedule;
  /** 语音播报出口（TASK-087；app 顶层注入播放器；TASK-090 起带时序）：每场交给 matchFlow；离开对局 / 观战、对局结束回主界面时停播（REVIEW-TASK-087 I4）；缺省不播 */
  readonly voice?: VoiceSink;
  /** 最近几场的身份（反重复，ADR-025 C2）：app 从存档 recentMatches 取最近 3 场中有身份的；缺省无 */
  readonly recent?: () => readonly Identities[];
  /** 开一场观战（TASK-047；app 顶层注入 spectate.ts 的装配；ruleId ＝ 本场规则集，TASK-059）；缺省 ⇒ "交给 AI"开局无效 */
  readonly spectateFor?: (seed: number, difficulty: number, identities: Identities, ruleId: SessionRuleId) => Spectating;
  /** 开一场牌谱查看（TASK-050；app 顶层注入 replay.ts 的装配）；缺省 ⇒ 导入无效 */
  readonly replayFor?: (record: MatchRecord) => Replaying;
}

/** 无对局时停在哪个屏（主界面 / 设置屏 / 主场选择屏 / 对局准备屏 / 牌谱屏） */
type Idle = 'home' | 'settings' | 'venue' | 'prep' | 'records';

function screenOf(match: MatchFlow | null, spectating: Spectating | null, replaying: Replaying | null, idle: Idle): Screen {
  if (spectating !== null) return 'spectate';
  if (replaying !== null) return 'replay';
  if (match === null) return idle;
  return match.state.out.table.pause.t === 'matchEnded' ? 'matchResult' : 'match';
}

function assemblyOf(o: FlowOptions, seed: number, difficulty: number, resume?: ResumeFrom, identities?: Identities, ruleId?: SessionRuleId): MatchAssembly {
  const opponents = resume?.record.opponents ?? o.opponents;
  return {
    ruleId,
    session: o.sessionFor?.(seed),
    ai: o.aiFor?.(seed, hostInitOf(opponents, resume)),
    hooks: o.aiHooks,
    opponents,
    identities,
    transport: o.transportFor?.(seed),
    onSave: o.onSave === undefined ? undefined : (s) => o.onSave?.(s, { difficulty }),
    resume,
    pacing: o.pacing?.(),
    schedule: o.schedule,
    voice: o.voice,
  };
}

/** 存档 record 的全桌 difficulty（random 对手的 v2 记录没有，按中级） */
const difficultyOf = (r: ResumeFrom): number => (r.record.opponents.kind === 'ai' ? r.record.opponents.difficulty : levelValue(DEFAULT_LEVEL));

/** createFlow 的可变状态（拆出各屏动作用，函数长度上限 50 行） */
interface FlowState {
  match: MatchFlow | null;
  firstSeed: number | null;
  idle: Idle; // 仅 match === null 时有意义
  level: DifficultyLevel;
  venue: VenueId;
  /** 各主场上次所选的玩法（TASK-085 ▢-3：本次打开 app 内记住，不写存档） */
  variants: Partial<Record<VenueId, SessionRuleId>>;
  started: number; // 已开始的对局数：?seed= 无效提示只在第一场（及其之前的主界面）显示
  pending: ResumeFrom | null;
  /** 「继续」失败；提示在读取时按当前语言取字（REVIEW-TASK-094 I2） */
  resumeFailed: boolean;
  /** 准备态（TASK-045）：仅 idle === 'prep' 时非 null */
  prep: Lineup | null;
  /** 准备屏"你的座位"（主界面「开始新对局」置 human、「观战」置 ai） */
  seatMode: SeatMode;
  spectating: Spectating | null;
  replaying: Replaying | null;
  /** 当前观战的难度与规则集（再来一局沿用） */
  spectateDifficulty: number;
  spectateRule: SessionRuleId;
}

/** 一场的种子与身份：身份由种子派生，之后可逐个更换；own ＝ 本家角色（TASK-099，交给 AI 时保留但不用） */
interface Lineup {
  readonly seed: number;
  readonly identities: Identities;
  readonly own: AiId | null;
}

/** 由种子派生默认编成：由你操作 ⇒ 三人（带 own：池去掉它、viewer 位放它）、反重复对照最近几场的对手座位；交给 AI ⇒ 四人、不带反重复、不看 own（REVIEW-TASK-045 I3） */
const lineupOf = (o: FlowOptions, seed: number, mode: SeatMode = 'human', own: AiId | null = null): Lineup => ({
  seed,
  identities: mode === 'ai' ? drawIdentities(seed, SEAT_COUNT, null, []) : drawIdentities(seed, SEAT_COUNT, VIEWER, o.recent?.() ?? [], own),
  own,
});

/** 无对局、无观战、无牌谱查看 */
const idleIn = (st: FlowState): boolean => st.match === null && st.spectating === null && st.replaying === null;

/** 开一场（新局或继续）：创建失败（继续对局校验不过）抛错，状态不变 */
function openMatch(o: FlowOptions, st: FlowState, seed: number, difficulty: number, resume?: ResumeFrom, identities?: Identities, ruleId?: SessionRuleId): void {
  const m = createMatchFlow(seed, difficulty, o.onChange, assemblyOf(o, seed, difficulty, resume, identities, ruleId));
  st.match?.dispose();
  st.match = m;
  st.started++;
  st.idle = 'home'; // 对局结束「返回主界面」回到 home
  st.pending = null; // 新开的一局会覆盖存档里的进行中对局（单槽）
  st.resumeFailed = false;
  st.prep = null;
  o.onChange();
}

/** 所选主场的规则集（只可能是 available 的主场：enterVenue 只接受它们）：有所选玩法取它，否则主场缺省（TASK-085） */
const venueRule = (st: FlowState): SessionRuleId => st.variants[st.venue] ?? asSessionRule((VENUES.find((v) => v.id === st.venue) ?? VENUES[0]!).ruleId);

/** 准备屏"玩法"卡：id 须是所在主场的玩法之一（且会话已接入） */
function setVariantIn(o: FlowOptions, st: FlowState, id: RuleId): void {
  const v = VENUES.find((x) => x.id === st.venue);
  if (!inPrep(st) || v === undefined || !(v.variants ?? []).some((x) => x.ruleId === id) || !isSessionRuleId(id) || venueRule(st) === id) return;
  st.variants = { ...st.variants, [st.venue]: id };
  o.onChange();
}

/** 新局：准备屏上用准备态与所选主场的规则集；?start=1 / 再来一局当场取种子（?seed= 只覆盖首次）并派生，规则集由调用方给出 */
function beginIn(o: FlowOptions, st: FlowState, difficulty: number, ruleId: SessionRuleId): void {
  const l = st.prep ?? lineupOf(o, st.firstSeed ?? o.newSeed());
  st.firstSeed = null; // ?seed= 只覆盖首次开局
  if (st.prep !== null && st.seatMode === 'ai') return spectateIn(o, st, difficulty, l, ruleId);
  openMatch(o, st, l.seed, difficulty, undefined, l.identities, ruleId);
}

/** 开观战：不动可继续的对局（pending）与存档；未注入 spectateFor ⇒ 无效 */
function spectateIn(o: FlowOptions, st: FlowState, difficulty: number, l: Lineup, ruleId: SessionRuleId): void {
  if (o.spectateFor === undefined) return;
  const sp = o.spectateFor(l.seed, difficulty, l.identities, ruleId);
  st.spectating?.dispose();
  Object.assign(st, { spectating: sp, spectateDifficulty: difficulty, spectateRule: ruleId, idle: 'home', prep: null });
  o.onChange();
}

/** 观战的退出与再来一局 */
function spectateActions(o: FlowOptions, st: FlowState): Pick<Flow, 'openSpectate' | 'leaveSpectate' | 'spectateAgain' | 'setSeatMode'> {
  return {
    openSpectate: () => (idleIn(st) && st.idle === 'home' ? ((st.seatMode = 'ai'), moveIn(o, st, 'home', 'venue')) : undefined),
    leaveSpectate(): void {
      if (st.spectating === null) return;
      st.spectating = (st.spectating.dispose(), null);
      o.voice?.stop();
      o.onChange();
    },
    spectateAgain: () => (st.spectating !== null ? spectateIn(o, st, st.spectateDifficulty, lineupOf(o, o.newSeed(), 'ai'), st.spectateRule) : undefined),
    setSeatMode(m): void {
      if (!inPrep(st) || st.prep === null || st.seatMode === m) return;
      st.seatMode = m;
      st.prep = lineupOf(o, st.prep.seed, m, st.prep.own);
      o.onChange();
    },
  };
}

const atHome = (st: FlowState): boolean => idleIn(st) && st.idle === 'home';

/** 牌谱屏的动作（TASK-050 §1.2）：导入成功 ⇒ 牌谱查看；按 seed ⇒ 观战（同现有观战，退出回主界面） */
function recordsActions(o: FlowOptions, st: FlowState): Pick<Flow, 'openRecords' | 'closeRecords' | 'openReplay' | 'leaveReplay' | 'spectateSeed'> {
  const onRecords = (): boolean => idleIn(st) && st.idle === 'records';
  return {
    openRecords: () => moveIn(o, st, 'home', 'records'),
    closeRecords: () => moveIn(o, st, 'records', 'home'),
    openReplay(record): void {
      if (!onRecords() || o.replayFor === undefined) return;
      st.replaying = o.replayFor(record);
      o.onChange();
    },
    leaveReplay(): void {
      if (st.replaying === null) return;
      st.replaying = (st.replaying.dispose(), null); // idle 仍是 records
      o.onChange();
    },
    spectateSeed: (seed, ruleId = DEFAULT_RULE_ID) => (onRecords() ? spectateIn(o, st, levelValue(st.level), lineupOf(o, seed, 'ai'), ruleId) : undefined),
  };
}

function continueIn(o: FlowOptions, st: FlowState): void {
  const r = st.pending;
  if (!atHome(st) || r === null) return;
  try {
    openMatch(o, st, r.record.matchSeed, difficultyOf(r), r);
  } catch {
    st.resumeFailed = true; // 存档不删（TASK-042 §1.3 校验）；pending 保留，「放弃这局」可用
    o.onChange();
  }
}

/** 对局中退出：matchFlow 当场写存档点并释放；退出点成为可继续的对局（与启动时读到的 inProgress 同一条继续路径） */
function leaveIn(o: FlowOptions, st: FlowState): void {
  const r = st.match?.leave() ?? null;
  if (r === null) return;
  Object.assign(st, { match: null, idle: 'home', pending: r, resumeFailed: false });
  o.voice?.stop();
  o.onChange();
}

function abandonIn(o: FlowOptions, st: FlowState): void {
  if (!atHome(st) || st.pending === null) return;
  st.pending = null;
  st.resumeFailed = false;
  o.onAbandon?.();
  o.onChange();
}

/** 无对局、无观战时在 from 屏才切到 to 屏 */
function moveIn(o: FlowOptions, st: FlowState, from: Idle, to: Idle): void {
  if (idleIn(st) && st.idle === from) ((st.idle = to), o.onChange());
}

/** 主场选择屏「进入」：只接受 available 的主场；进入即取种子（?seed= 首场覆盖优先，开局前不消耗）并派生默认编成 */
function enterIn(o: FlowOptions, st: FlowState, id: VenueId): void {
  if (!VENUES.some((v) => v.id === id && v.available) || !idleIn(st) || st.idle !== 'venue') return;
  st.venue = id;
  st.prep = lineupOf(o, st.firstSeed ?? o.newSeed(), st.seatMode);
  moveIn(o, st, 'venue', 'prep');
}

const inPrep = (st: FlowState): boolean => idleIn(st) && st.idle === 'prep';

/** 准备屏的编成动作（TASK-045）：重新随机 ＝ 换种子（ADR-025 C3，本家角色保留）；更换只改身份、不改种子；返回清准备态（含本家角色）；
 *  本家角色（TASK-099）只在由你操作时可改，只改 viewer 位 */
function lineupActions(o: FlowOptions, st: FlowState): Pick<Flow, 'reroll' | 'swap' | 'closePrep' | 'setOwn'> {
  return {
    reroll: () => (inPrep(st) && st.prep !== null ? ((st.prep = lineupOf(o, o.newSeed(), st.seatMode, st.prep.own)), o.onChange()) : undefined),
    setOwn(id): void {
      const p = inPrep(st) && st.seatMode === 'human' ? st.prep : null;
      if (p === null || p.own === id) return;
      st.prep = { ...p, own: id, identities: withOwnIdentity(p.identities, VIEWER, id) };
      o.onChange();
    },
    swap(seat, id): void {
      const p = inPrep(st) ? st.prep : null;
      const next = p === null ? null : swapIdentity(p.identities, seat, id, st.seatMode === 'ai' ? null : VIEWER);
      if (p === null || next === null) return;
      st.prep = { ...p, identities: next };
      o.onChange();
    },
    closePrep: () => (inPrep(st) ? ((st.prep = null), moveIn(o, st, 'prep', 'venue')) : undefined),
  };
}

/** 无对局时的屏间移动（设置 / 主场选择 / 准备屏）与选档 */
function navActions(o: FlowOptions, st: FlowState): Pick<Flow, 'openSettings' | 'closeSettings' | 'openVenue' | 'closeVenue' | 'enterVenue' | 'setLevel' | 'setVariant'> {
  const move = (from: Idle, to: Idle): void => moveIn(o, st, from, to);
  return {
    openSettings: () => move('home', 'settings'),
    closeSettings: () => move('settings', 'home'),
    openVenue: () => (idleIn(st) && st.idle === 'home' ? ((st.seatMode = 'human'), move('home', 'venue')) : undefined),
    closeVenue: () => move('venue', 'home'),
    enterVenue: (id) => enterIn(o, st, id),
    setLevel: (l) => (inPrep(st) ? ((st.level = l), o.onChange()) : undefined),
    setVariant: (id) => setVariantIn(o, st, id),
  };
}

/** 开局 / 再来一局 / 回主界面 / 继续 / 放弃 / 导入后替换 */
function matchActions(o: FlowOptions, st: FlowState): Pick<Flow, 'start' | 'again' | 'toHome' | 'leave' | 'continueMatch' | 'abandon' | 'adopt'> {
  const ended = (): boolean => st.match?.state.out.table.pause.t === 'matchEnded';
  return {
    start: () => (idleIn(st) && st.idle !== 'settings' ? beginIn(o, st, levelValue(st.level), inPrep(st) ? venueRule(st) : DEFAULT_RULE_ID) : undefined),
    again: () => (st.match !== null && ended() ? beginIn(o, st, st.match.difficulty, st.match.ruleId) : undefined),
    toHome(): void {
      if (st.match === null || !ended()) return;
      st.match = (st.match.dispose(), null);
      o.voice?.stop();
      o.onChange();
    },
    leave: () => leaveIn(o, st),
    continueMatch: () => continueIn(o, st),
    abandon: () => abandonIn(o, st),
    adopt(inProgress, level): void {
      if (!idleIn(st)) return;
      Object.assign(st, { pending: inProgress, level, resumeFailed: false });
      o.onChange();
    },
  };
}

export function createFlow(o: FlowOptions): Flow {
  const st: FlowState = { match: null, firstSeed: o.firstSeed, idle: 'home', level: o.level ?? DEFAULT_LEVEL, venue: DEFAULT_VENUE_ID, variants: {}, started: 0, pending: o.inProgress ?? null, resumeFailed: false, prep: null, seatMode: 'human', spectating: null, replaying: null, spectateDifficulty: 0, spectateRule: DEFAULT_RULE_ID };
  const view = {
    get screen(): Screen {
      return screenOf(st.match, st.spectating, st.replaying, st.idle);
    },
    get seatMode() {
      return st.seatMode;
    },
    get spectating() {
      return st.spectating;
    },
    get replaying() {
      return st.replaying;
    },
    get match() {
      return st.match;
    },
    get notice() {
      return o.invalidSeed && (st.match === null ? st.started === 0 : st.started === 1) ? text().home.seedInvalid : null;
    },
    get level() {
      return st.level;
    },
    get venue() {
      return st.venue;
    },
    get variant() {
      return venueRule(st);
    },
    get resumable() {
      return st.pending !== null;
    },
    get resumeError() {
      return st.resumeFailed ? text().home.resumeFailed : null;
    },
    get lineup() {
      return inPrep(st) ? (st.prep?.identities ?? null) : null;
    },
    get own() {
      return inPrep(st) ? (st.prep?.own ?? null) : null;
    },
  };
  // 读取器留在 view 上（Object.assign 只往 view 上添方法，不触发取值）
  return Object.assign(view, navActions(o, st), lineupActions(o, st), matchActions(o, st), spectateActions(o, st), recordsActions(o, st));
}
