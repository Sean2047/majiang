// app/matchFlow.ts —— 一场对局之内的流程（TASK-042 §1.6：自 flow.ts 拆出，REVIEW-TASK-035 W2）：会话推进、牌谱、全动作 trail、继续对局
//
// 牌谱（record）只记人类座位的提交（v4 格式不变，导出与重放用）；trail 记全部座位按发生顺序的提交（人类 + AI，TASK-042 §1.3）。
// 继续对局：用 trail 驱动新会话到中断点——人类座位 submit、AI 座位 resume、局末暂停点 continueRound，不向宿主要决策；
// 宿主由调用方按 trail 计出的各座位已决策次数快进 ε 流（resumeDecisionsOf）。驱动中任一步不合法、或重建出的 trail/record
// 与存档不符 ⇒ 抛错（恢复失败，由 flow.ts 处理）。
// 暂停点为 aiDecision 时：skip 档（缺省）连续推进到下一个非 aiDecision 暂停点才 onChange（中间不逐步重绘）；
// fast / normal 档（TASK-043 §1.2）在宿主应答到达后等 delayOf(…) 再 resume，且 AI 的每一步重绘一次。
// 结算自动前进：roundResult（非末局）到达后 AUTO_ADVANCE_MS 内无点击即 next；任一点击 / choose / dispose 取消。
// 节奏只决定"何时"调用推进原语，不决定"推进什么"：动作恒为宿主应答或玩家点击（INV-B11，比对测试 pacing.heavy.test.ts）。
// TASK-048：每局结束记 viewer 座位的 tallyRound（node7 四项统计，与跑分器同一组函数）；leave()＝对局中「退出」（当场存档 + dispose）。
// TASK-047（C9，DEC-162 ④）："自动"托管——开着时 viewer 的 humanDecision 暂停点交宿主（autoPlay.ts，与 AI 座位同一条路径、同一个节奏器），
//   提交照常写牌谱，trail 条目带第三项 'ai'（resumeDecisionsOf 计入，继续对局时宿主把 viewer 的 ε 流快进到原位）。
//   整场有效直到收回；不进存档（继续后为关）。收回时已发出的请求返回后照常提交（宿主 ε 流已消耗）；在途期间手牌不可点。
// TASK-059 §1.1/§1.3：新开局的规则集由调用方给出（MatchAssembly.ruleId ＝ 所选主场的规则集，缺省 ＝ 缺省主场）；继续对局取存档牌谱的 rule。
//   对手版本按规则集（browserOpponents(difficulty, ruleId)）。
// TASK-087 §1.3 ④：语音播报只在真实推进的一步发出（开场、人类提交、宿主决策、进下一局各调一次 asm.voice），不挂在 enter 上——
//   enter 与继续对局的驱动共用（F4），按 trail 快进期间不出声。
// TASK-090 §1.3（AUDIO_DESIGN §3.4"推进后按段决定呈现等待"）：AI 步（含托管）到 delayOf 时照旧推进会话，然后由 asm.voice 算本步的段与等待：
//   wait ＝ 0 ⇒ 当场依次 播报 → arrive（与 087 同一调用次序，不多一次 schedule）；wait > 0 ⇒ 把"呈现"（播报、arrive 里的重绘与取下一个决策）
//   经 schedule 推后 wait。挂起期间（presenting）会话已前进一步、画面未变：点击 / submit / choose 被忽略、setAuto 不生效，dispose 同时取消挂起的呈现。
//   人类步、round / next 步从不等（人类步有段即打断正在播的段）。等待只推后呈现，不改动作与推进次序（INV-B11）。
import type { MatchSession } from '../shell/bridge/index.js';
import type { Action, GameEvent, StepOutput } from '../shell/model/index.js';
import { applyClick, lastDiscardOf, INITIAL_SELECTION } from '../shell/render/index.js';
import type { Click, DiscardRef, ResultButtonId, Selection } from '../shell/render/index.js';
import { settle } from './autoSubmit.js';
import { pumpAi, requestDecision, viewerRequest } from './autoPlay.js';
import { browserOpponents, newRecord, sessionRuleOf, withAction } from './matchRecord.js';
import type { MatchRecord, Opponents } from './matchRecord.js';
import { drawIdentities } from './identities.js';
import type { Identities } from './identities.js';
import { DEFAULT_RULE_ID, newSession, SEAT_COUNT, VIEWER } from './session.js';
import type { AiClient, AiHooks, AiTransport, HostInit } from './aiClient.js';
import { canonicalJson } from './canonical.js';
import { tableStyleOf } from './tableStyle.js';
import { AUTO_ADVANCE_MS, delayOf, NO_PACING, timerSchedule } from './pacing.js';
import { sessionRuleModule } from '../ruleset/registry.js';
import type { RegisteredRuleModule, SessionRuleId } from '../ruleset/registry.js';
import { tallyOf } from './matchSummary.js';
import type { AnyRoundTally } from './matchSummary.js';
import type { PacingPolicy, Schedule } from './pacing.js';
import { newVoiceMapState, noteRoundEvents } from './voice.js';
import type { VoiceStepKind } from './voice.js';
import type { VoiceSink } from './voiceTiming.js';

/** 一次提交：[座位, 动作]，托管时 viewer 座位的条目为 [座位, 动作, 'ai']（宿主替 viewer 做的决策，TASK-047 F4）；结构化克隆安全（INV-D10） */
export type TrailEntry = readonly [seat: number, action: Action] | readonly [seat: number, action: Action, by: 'ai'];

/** 一场对局的视图状态（会话 + 整局事件 + 选择态 + 牌谱 + trail）；只读视图，由 MatchFlow 内部更新 */
export interface MatchViewState {
  readonly out: StepOutput;
  /** 本局累积事件：局末明细要用整局事件（立直借方、RoundEnded），不只是最近一次 */
  readonly roundEvents: readonly GameEvent[];
  /** 最近打牌位置：两次 submit 之间保留（纯展示状态） */
  readonly lastDiscard: DiscardRef | null;
  readonly selection: Selection;
  /** 局末：node6 浮层是否打开（false＝亮牌 + 选项条） */
  readonly resultOpen: boolean;
  readonly record: MatchRecord;
  /** 全部座位的提交（追加写；存档时由调用方拷贝） */
  readonly trail: readonly TrailEntry[];
  /** 已结束各局的 viewer 座位计数（TASK-048 §1.6：每到一次 roundResult 追加 tallyRound(整局事件, VIEWER)；不进存档，继续对局时随 trail 重建） */
  readonly tallies: readonly AnyRoundTally[];
  /** "自动"托管开着（TASK-047；不进存档） */
  readonly auto: boolean;
  /** 已向宿主请求 viewer 的决策、尚未提交（在途期间手牌不可点，收回后也照常提交） */
  readonly autoPending: boolean;
}
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
/** presenting：已推进、等语音的呈现尚未执行（TASK-090 §1.3；不进视图与存档） */
type State = Omit<Mutable<MatchViewState>, 'trail' | 'tallies'> & { trail: TrailEntry[]; tallies: AnyRoundTally[]; presenting: boolean };

export interface MatchFlow {
  readonly seed: number;
  /** 本场的全桌 difficulty（宿主 init 与牌谱 opponents 共用这一个值） */
  readonly difficulty: number;
  readonly state: MatchViewState;
  /** 本场规则集的模块（TASK-055：开局时经注册取一次） */
  readonly rules: RegisteredRuleModule;
  /** 本场规则集（TASK-059：桌面样式、帮助、终局统计、辅助显示按它取） */
  readonly ruleId: SessionRuleId;
  /** 本场由存档继续而来（TASK-042；冒烟据此置 data-resumed） */
  readonly resumed: boolean;
  click(c: Click): void;
  /** 提交人类座位的一个动作（记入牌谱）；click 的提交路径同此。托管开着或宿主请求在途时无效 */
  submit(a: Action): void;
  /** "自动"托管开关（TASK-047 §1.2）：开 ⇒ 之后（含当前）每个 viewer 决策点交宿主；关 ⇒ 之后由你决定。整场结束或已 dispose 后无效 */
  setAuto(on: boolean): void;
  /** 局末选项条 / node6 浮层按钮：result 打开浮层，back 关闭浮层，next 进入下一局（末局则进入 matchEnded） */
  choose(id: ResultButtonId): void;
  /** 释放 AI 通道；之后迟到的响应一律丢弃（代际保护，TASK-024 §1.3-5） */
  dispose(): void;
  /**
   * 对局中「退出」（TASK-048 §1.2，DEC-148）：当场写一次存档点（当前 record + trail，不等下一次人类提交）、dispose，返回可继续的 ResumeFrom。
   * 整场已结束或已 dispose ⇒ null（什么都不做）。AI 已应答但还在节奏延迟中的那一步不入 trail：继续时宿主快进到已入 trail 的次数后重新决策，结果相同（INV-B1）。
   */
  leave(): ResumeFrom | null;
}

/** 继续对局的输入（存档的 inProgress）：record 与 trail 须出自同一场 */
export interface ResumeFrom {
  readonly record: MatchRecord;
  readonly trail: readonly TrailEntry[];
}

/** 一场对局的装配（测试注入用；缺省全部走固定装配） */
export interface MatchAssembly {
  /** 注入会话（全同步，或配 ai 的异步座位）；缺省＝固定装配（经 Worker 的 AI 座位） */
  readonly session?: MatchSession;
  readonly ai?: AiClient;
  readonly hooks?: AiHooks;
  /** 新开局的规则集（TASK-059：所选主场的 ruleId）；缺省 ＝ 缺省主场。继续对局时不用（取存档牌谱的 rule） */
  readonly ruleId?: SessionRuleId;
  /** 注入会话装配的对手（记入牌谱）；缺省＝browserOpponents(difficulty, 本场规则集)；继续对局时由调用方传 record.opponents */
  readonly opponents?: Opponents;
  /** 本场的 AI 身份（TASK-045，记入牌谱 v5；只是皮肤，不进宿主、不影响人格）；缺省＝drawIdentities(seed) 不带反重复。继续对局时不用（取存档牌谱的） */
  readonly identities?: Identities;
  /** 固定装配下替换 Worker 传输（测试截获 init）；注入 session 时不用 */
  readonly transport?: AiTransport;
  /** 存档点（TASK-042 §1.3）：开局一次、每个人类提交之后一次、整场结束一次；回调抛错被吞掉，不影响对局（EV-7.3） */
  readonly onSave?: (s: MatchViewState) => void;
  /** 继续对局：按 trail 驱动到中断点；固定装配下宿主 init 带 record 的 aiVersion 与 resumeDecisionsOf(trail) */
  readonly resume?: ResumeFrom;
  /** 演出速度与结算自动前进（TASK-043）；缺省 NO_PACING（＝ 本任务之前的行为） */
  readonly pacing?: PacingPolicy;
  /** 计时器（缺省 setTimeout；测试注入假时钟） */
  readonly schedule?: Schedule;
  /** 语音播报出口（TASK-087；TASK-090 起带时序：段 · 等待 · 播放）：真实推进的每一步调用一次；缺省不播、不等 */
  readonly voice?: VoiceSink;
}

/** 按座位计 trail 里宿主做过的决策次数：AI 座位的全部条目 + viewer 座位带 'ai' 的条目（托管，TASK-047 F4） */
export function resumeDecisionsOf(trail: readonly TrailEntry[], seatCount: number, viewer: number = VIEWER): number[] {
  const n = Array.from({ length: seatCount }, () => 0);
  for (const e of trail) if (e[0] !== viewer || e[2] === 'ai') n[e[0]]++;
  return n;
}

/** 由你决定的暂停点：humanDecision、托管关着、无在途请求、无挂起的呈现（TASK-090） */
const yours = (s: State): boolean => s.out.table.pause.t === 'humanDecision' && !s.auto && !s.autoPending && !s.presenting;

/** 点击 → 选择态变化或提交（意图解析在 render/intent，这里只转发）；redFives 同 game.ts 传给 controlsOf 的那个（TASK-081） */
function clickIn(s: State, c: Click, redFives: boolean, submit: (a: Action) => void, onChange: () => void): void {
  const p = s.out.table.pause;
  if (p.t !== 'humanDecision' || !yours(s)) return;
  const r = applyClick(p.legalActions, s.selection, c, redFives, s.out.table.view.ownHand); // 本家手牌：局前换三张选牌要用（TASK-075）
  if (r.t === 'submit') {
    submit(r.action);
  } else {
    s.selection = r.selection;
    onChange();
  }
}

/** 局末选项条 / node6 浮层按钮：result 打开浮层，back 关闭浮层，next 进入下一局 */
function chooseIn(s: State, id: ResultButtonId, nextRound: () => void, onChange: () => void): void {
  if (s.out.table.pause.t !== 'roundResult' || s.presenting) return;
  if (id === 'next') return nextRound();
  if (id === 'result') s.resultOpen = true;
  else if (id === 'back') s.resultOpen = false;
  onChange();
}


/** 节奏调度（TASK-043 §1.2）：只决定何时调用推进回调，不选动作。到期回调在本场过期（dispose）后丢弃 */
interface Pacer {
  /** AI 的每一步是否重绘（skip 档否：连续推进到下一个非 AI 暂停点） */
  readonly visible: boolean;
  /** 宿主应答已到达：skip 立即 apply，否则等 delayOf(…) 后 apply */
  afterDecision(apply: () => void): void;
  /** 推后 ms 执行（语音等待后的呈现，TASK-090）；dispose 一并取消 */
  later(fn: () => void, ms: number): void;
  /** 到达非 AI 暂停点（已重绘）：局末、非末局且开了自动前进 ⇒ AUTO_ADVANCE_MS 后 next */
  arm(next: () => void): void;
  /** 玩家点击 / 选择：取消待发的自动前进（不影响 AI 的延迟） */
  cancelAuto(): void;
  dispose(): void;
}

function pacerOf(seed: number, s: State, pacing: PacingPolicy, schedule: Schedule, live: () => boolean, hooks: AiHooks): Pacer {
  let auto: (() => void) | null = null;
  const pendingAi = new Set<() => void>();
  /** 计时器回调里抛错走与宿主应答同一个错误出口（否则成为未处理异常、对局卡死） */
  const guarded = (fn: () => void) => (): void => {
    if (!live()) return;
    try {
      fn();
    } catch (e) {
      hooks.onError?.(e instanceof Error ? e : new Error(String(e)));
    }
  };
  const cancelAuto = (): void => {
    auto?.();
    auto = null;
  };
  return {
    visible: pacing.speed !== 'skip',
    afterDecision(apply) {
      const ms = delayOf(pacing.speed, seed, s.trail.length);
      if (ms === 0) return apply();
      const cancel = schedule(guarded(() => (pendingAi.delete(cancel), apply())), ms);
      pendingAi.add(cancel);
    },
    later(fn, ms) {
      const cancel = schedule(guarded(() => (pendingAi.delete(cancel), fn())), ms);
      pendingAi.add(cancel);
    },
    arm(next) {
      cancelAuto();
      const p = s.out.table.pause;
      if (!pacing.autoAdvance || p.t !== 'roundResult' || p.endsMatch) return;
      auto = schedule(guarded(() => ((auto = null), s.out.table.pause.t === 'roundResult' ? next() : undefined)), AUTO_ADVANCE_MS);
    },
    cancelAuto,
    dispose() {
      cancelAuto();
      pendingAi.forEach((c) => c());
      pendingAi.clear();
    },
  };
}

/** 会话推进的四个原语（不重绘、不存档）：live 路径与继续对局的驱动共用，二者因此逐步同构 */
interface Steps {
  enter(next: StepOutput): void;
  /** viewer 座位的提交；by ＝ 'ai' 为托管时宿主的决策（trail 第三项） */
  human(a: Action, by?: 'ai'): void;
  ai(seat: number, a: Action): void;
  nextRound(): void;
}

function stepsOf(sess: MatchSession, s: State, tallyRound: (events: readonly GameEvent[], seat: number) => AnyRoundTally): Steps {
  const log = (a: Action, by?: 'ai'): void => {
    s.record = withAction(s.record, a);
    s.trail.push(by === undefined ? [VIEWER, structuredClone(a)] : [VIEWER, structuredClone(a), by]);
  };
  /** 进入一个新暂停点：无真实选择的暂停点自动提交（TASK-019 §7.1），累积整局事件（与 settle 对称：每次 resume 的事件都并入），选择态重置；
   *  到达局末（每局恰一次：roundResult 只由 enter 进入，浮层开关不经此处）即记本局计数 */
  const enter = (next: StepOutput): void => {
    s.out = settle(sess, next, log);
    s.roundEvents = [...s.roundEvents, ...s.out.events];
    if (s.out.table.pause.t === 'roundResult') s.tallies.push(tallyRound(s.roundEvents, VIEWER));
    s.lastDiscard = lastDiscardOf(s.out.events, s.lastDiscard);
    s.selection = INITIAL_SELECTION;
  };
  return {
    enter,
    human: (a, by) => (log(a, by), enter(sess.submit(a))),
    ai: (seat, a) => (s.trail.push([seat, structuredClone(a)]), enter(sess.resume(seat, a))),
    nextRound: () => {
      s.roundEvents = [];
      s.lastDiscard = null; // 新局：旧牌河位置不再有意义
      s.resultOpen = false;
      enter(sess.continueRound());
    },
  };
}

/** 按存档的 trail 驱动到中断点（不向宿主要决策）；trail 用尽即停在当时的暂停点。重建结果与存档不符即抛错 */
function replayTrail(steps: Steps, s: State, from: ResumeFrom): void {
  const saved = from.trail;
  while (s.trail.length < saved.length) {
    const [seat, a, by] = saved[s.trail.length];
    const p = s.out.table.pause;
    if (p.t === 'roundResult') steps.nextRound();
    else if (p.t === 'humanDecision' && seat === VIEWER) steps.human(a, by);
    else if (p.t === 'aiDecision') steps.ai(seat, a); // 座位不符由 resume 抛错
    else throw new Error(`继续对局：第 ${s.trail.length} 步与暂停点不符（${p.t}，座位 ${seat}）`);
  }
  // 键序无关的比较（REVIEW-TASK-042 W1）：导出再导入的存档键序已按名排序，与当场重建的对象键序不同
  if (canonicalJson(s.trail) !== canonicalJson(saved)) throw new Error('继续对局：重建的动作序列与存档不符');
  if (canonicalJson(s.record) !== canonicalJson(from.record)) throw new Error('继续对局：重建的牌谱与存档不符');
}

/** 宿主 init 的版本与快进次数：新开局缺省（当前 AI_VERSION、不快进）；继续对局取记录的版本与 resumeDecisionsOf(trail) */
export function hostInitOf(opponents: Opponents | undefined, resume: ResumeFrom | undefined): HostInit {
  if (resume === undefined || opponents?.kind !== 'ai') return {};
  return { aiVersion: opponents.aiVersion, resumeDecisions: resumeDecisionsOf(resume.trail, SEAT_COUNT) };
}

/** 会话与 AI 客户端：注入优先；固定装配下继续对局时宿主 init 带记录的版本与快进次数 */
function assemble(seed: number, difficulty: number, asm: MatchAssembly, opponents: Opponents, ruleId: SessionRuleId): { session: MatchSession; ai: AiClient | undefined } {
  if (asm.session !== undefined) return { session: asm.session, ai: asm.ai };
  return newSession(seed, difficulty, asm.hooks, asm.transport, hostInitOf(opponents, asm.resume), ruleId);
}

/** 本场的规则集（TASK-055 §1.2）：继续对局取存档牌谱的 rule（旧版 'default' ＝ 立直）；新开局取调用方给出的（所选主场，TASK-059），缺省 ＝ 缺省主场 */
const ruleIdOf = (asm: MatchAssembly): SessionRuleId => (asm.resume !== undefined ? sessionRuleOf(asm.resume.record) : (asm.ruleId ?? DEFAULT_RULE_ID));

/** 本场牌谱的初值：继续对局沿用存档牌谱的头部（版本、对手、身份——v4 存档继续后仍是 v4、无身份），动作由 trail 重建；新局写 v6（作用域 ai） */
function initialRecord(seed: number, opponents: Opponents, asm: MatchAssembly, ruleId: SessionRuleId): MatchRecord {
  if (asm.resume !== undefined) return { ...asm.resume.record, actions: [] };
  return newRecord(seed, opponents, asm.identities ?? drawIdentities(seed, SEAT_COUNT, VIEWER, []), 'ai', ruleId);
}

/** 当前的可继续点（与存档的 inProgress 同内容：record + trail 拷贝） */
const snapshotOf = (s: State): ResumeFrom => ({ record: s.record, trail: [...s.trail] });

/** 存档点：回调抛错被吞掉（存档失败不阻塞游戏，EV-7.3【固定】） */
function saveQuietly(onSave: ((s: MatchViewState) => void) | undefined, s: MatchViewState): void {
  try {
    onSave?.(s);
  } catch {
    // 吞掉
  }
}

/** 推进回路的装配件（createMatchFlow 拆出，函数长度上限 50 行） */
interface Wiring {
  readonly sess: MatchSession;
  readonly client: AiClient | undefined;
  readonly hooks: AiHooks;
  readonly s: State;
  readonly steps: Steps;
  readonly pacer: Pacer;
  readonly live: () => boolean;
  readonly save: () => void;
  readonly onChange: () => void;
  /** 这一步（s.out.events）的语音播报（人类步 / round / next：不等） */
  readonly say: (kind: VoiceStepKind) => void;
  /** 宿主决策的一步已推进：按本步的段决定当场呈现还是推后（TASK-090 §1.3），呈现 ＝ 播报 ＋ then */
  readonly present: (then: () => void) => void;
}

/** 推进回路：AI 座位与托管中的 viewer 座位都经宿主 + 同一节奏器；人类提交、托管开关、进下一局 */
interface Driver {
  pump(): void;
  submit(a: Action): void;
  setAuto(on: boolean): void;
  nextRound(): void;
}

function driverOf(w: Wiring): Driver {
  const { sess, client, hooks, s, steps, pacer, live, save, onChange, say, present } = w;
  const pump = (): void => pumpAi(sess, client, hooks, live, (seat, a) => pacer.afterDecision(() => (steps.ai(seat, a), present(arrive))));
  /** 托管：viewer 的决策交宿主；在途期间不重复请求 */
  const pumpViewer = (): void => {
    const req = s.autoPending ? null : viewerRequest(s.out.table, sess.roundOrdinal);
    if (req === null) return;
    s.autoPending = true;
    requestDecision(req, client, hooks, live, (_seat, a) => pacer.afterDecision(() => ((s.autoPending = false), steps.human(a, 'ai'), present(() => (save(), arrive())))));
  };
  /** 到达暂停点：仍是 aiDecision（或托管中的 viewer 决策）则继续取决策（非 skip 档先重绘这一步），否则重绘一次并按需武装自动前进 */
  const arrive = (): void => {
    const t = s.out.table.pause.t;
    if (t === 'aiDecision') return (pacer.visible ? onChange() : undefined, pump());
    if (t === 'humanDecision' && s.auto) return (pacer.visible ? onChange() : undefined, pumpViewer());
    onChange();
    pacer.arm(nextRound);
  };
  const nextRound = (): void => (steps.nextRound(), s.out.table.pause.t === 'matchEnded' ? (say('next'), save()) : say('round'), arrive());
  return {
    pump,
    nextRound,
    submit: (a) => (yours(s) ? (steps.human(a), say('human'), save(), arrive()) : undefined),
    setAuto(on): void {
      if (!live() || s.auto === on || s.presenting || s.out.table.pause.t === 'matchEnded') return;
      s.auto = on;
      s.selection = INITIAL_SELECTION;
      onChange();
      if (on) pumpViewer();
    },
  };
}

/** 本场的播报：映射状态每场一份（抢杠判定、本盘已有人和，跨步）；本家 ＝ VIEWER。无出口 ⇒ 不播、不等（present 当场呈现）。
 *  resumed：继续对局快进之后以本盘已有事件补记映射状态（快进不经映射，TASK-101 F5） */
function voiceOf(voice: VoiceSink | undefined, s: State, ruleId: SessionRuleId, pacing: PacingPolicy, pacer: Pacer): Pick<Wiring, 'say' | 'present'> & { resumed: () => void } {
  const mapState = newVoiceMapState();
  const segsOf = (kind: VoiceStepKind) => voice?.segments({ events: s.out.events, ruleId, kind, speed: pacing.speed, mapState, viewer: VIEWER }) ?? [];
  return {
    say: (kind) => voice?.play(segsOf(kind)),
    resumed: () => noteRoundEvents(mapState, s.roundEvents),
    present(then): void {
      const segs = segsOf('ai');
      const wait = voice?.waitFor(segs, 'ai', pacing.speed) ?? 0;
      if (wait === 0) return (voice?.play(segs), then());
      s.presenting = true;
      pacer.later(() => ((s.presenting = false), voice?.play(segs), then()), wait);
    },
  };
}

/**
 * difficulty 是单一来源（TASK-035 §1.2）：固定装配下同时交给宿主 init（newSession）与牌谱 opponents（newRecord）。
 * 继续对局（asm.resume）时 seed/difficulty/opponents 须取自存档的 record（flow.ts 负责）；驱动失败即抛错、AI 通道已释放。
 */
export function createMatchFlow(seed: number, difficulty: number, onChange: () => void, asm: MatchAssembly = {}): MatchFlow {
  const hooks = asm.hooks ?? {};
  const ruleId = ruleIdOf(asm);
  const opponents = asm.opponents ?? browserOpponents(difficulty, ruleId);
  const rules = sessionRuleModule(ruleId); // 每场一次（开局），局内不再取
  const { redFives } = tableStyleOf(ruleId);
  const { session: sess, ai: client } = assemble(seed, difficulty, asm, opponents, ruleId);
  const s: State = { out: sess.advance(), roundEvents: [], lastDiscard: null, selection: INITIAL_SELECTION, resultOpen: false, record: initialRecord(seed, opponents, asm, ruleId), trail: [], tallies: [], auto: false, autoPending: false, presenting: false };
  const steps = stepsOf(sess, s, tallyOf(ruleId)); // 血流另记本盘和牌次数（TASK-085 §1.7）；其余 ＝ rules.tallyRound
  let disposed = false;
  const live = (): boolean => !disposed;
  const save = (): void => saveQuietly(asm.onSave, s);
  const pacing = asm.pacing ?? NO_PACING;
  const pacer = pacerOf(seed, s, pacing, asm.schedule ?? timerSchedule, live, hooks);
  const v = voiceOf(asm.voice, s, ruleId, pacing, pacer);
  const d = driverOf({ sess, client, hooks, s, steps, pacer, live, save, onChange, ...v });
  const dispose = (): void => {
    disposed = true;
    pacer.dispose();
    client?.dispose();
  };
  steps.enter(s.out);
  if (asm.resume !== undefined) {
    try {
      replayTrail(steps, s, asm.resume);
      v.resumed();
    } catch (e) {
      client?.dispose();
      throw e;
    }
  } else (save(), v.say('round')); // 继续对局：快进到中断点期间与到达时都不播（F4）
  // 开局（或继续点）即轮到 AI 座位则取决策；停在局末（继续点）则武装自动前进（首次 onChange 由调用方负责）
  if (s.out.table.pause.t === 'aiDecision') d.pump();
  else pacer.arm(d.nextRound);
  return {
    seed,
    difficulty,
    state: s,
    rules,
    ruleId,
    resumed: asm.resume !== undefined,
    submit: d.submit,
    setAuto: d.setAuto,
    click: (c) => (pacer.cancelAuto(), clickIn(s, c, redFives, d.submit, onChange)),
    choose: (id) => (pacer.cancelAuto(), chooseIn(s, id, d.nextRound, onChange)),
    dispose,
    leave: () => (disposed || s.out.table.pause.t === 'matchEnded' ? null : (save(), dispose(), snapshotOf(s))),
  };
}
