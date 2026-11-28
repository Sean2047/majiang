// app/spectate.ts —— 观战（四 AI 自动对局，mockup node5b；TASK-047 §1.4）：装配与控制
//
// 观战 ＝ viewer 座位永远托管 ＋ 全亮视图（F1/F2）：会话是 bridge/spectator.ts 的观战会话（每个暂停点都亮出四家手牌），
// 四个座位的决策都交宿主（AI 座位经 pendingRequest、viewer 座位经 viewerRequest，autoPlay.ts）；宿主服务全部座位、抽样作用域也是全部座位。
// INV-A11：本模块与 app/replay.ts 是 bridge/spectator.ts 仅有的生产引用方；人机对局路径（matchFlow / session / flow）不得引用二者（depcruise）。
// 控制（只作用于推进的时机与显示指针，不作用于 δ，INV-B11）：
//   暂停 / 继续：停 / 启调度（已在途的宿主应答到达后留着，不提交）；下一步：仅暂停时，恰推进一个决策（或在局结果处进下一局）；
//   上一步（C10）：仅暂停时，显示指针退回本局上一个暂停点的帧，不触发决策；之后"下一步"先沿缓存前进，走到头才真正推进；换局清缓存（DEC-162 ⑧）。
//   速度三键只改本场（初值取设置档位）；局结果在 AUTO_ADVANCE_MS 后自动前进（不看设置开关，暂停时不前进，DEC-162 ⑨）。
//   跳过演出档同 matchFlow 的 skip：中间各步不重绘（onChange 只在局末 / 场末与暂停中的单步），帧照常缓存。
// 四家向听（§1.7 M5）：每帧存四家 PlayerView，向听格在显示时才算（shantenCells，按帧记忆）——实测每暂停点 4 次 analyze 中位 6.6 ms（< 16 ms，§7）。
// 观战不写存档（DEC-162 ⑦）；牌谱 v6 sampleScope 'all'（actions ＝ viewer 座位的全部提交，含无选择的自动提交）。
// TASK-050 §1.4（F3）：推进机器（createViewer）与"谁来决策"分开——DecisionSource 是参数：观战 ＝ 宿主（hostSource，行为逐位不变）；
//   牌谱查看 ＝ 记录 + 本地同步对手（replay.ts）。牌谱查看另开两件事（replay: true）：初始暂停；走过的各局帧都留着（past），
//   "上一局 / 下一局"在走过的局之间直接取缓存，"下一局"在当前局则沿当前推进快进（target：跳过演出、不重绘）到下一局开局即暂停——
//   每个决策只算一次（2026-10-17 开发者裁决：整场重算中位 8.9 s > 3 s，§1.8 停下报告后改为缓存走过的局，代替 §1.5 的从头重算）。
//   推进出错（牌谱与当前版本不一致，F6）：停在出错前一帧并暂停，fault 记出错位置。
// TASK-059 §1.1/§1.8：观战的规则集由调用方给出（准备屏所选主场 / 按 seed 观战所选；缺省 ＝ 缺省主场），对手版本按规则集。
// TASK-087 §1.3 ④：观战的每一步真实推进（开场、宿主决策、进下一局）发一次语音播报（ViewerOptions.voice）；牌谱查看不传 voice（不播），
//   "上一步 / 下一步"沿缓存走不经 enter、不播；快进（target）中不播。
import { createSpectatorSession } from '../shell/bridge/spectator.js';
import type { SpectatorSession } from '../shell/bridge/spectator.js';
import type { DecisionRequest } from '../shell/bridge/index.js';
import type { Action, GameEvent, MahjongHandAnalysis, MahjongPlayerView, StepOutput } from '../shell/model/index.js';
import { assistCells, lastDiscardOf } from '../shell/render/index.js';
import type { AssistCell, DiscardRef } from '../shell/render/index.js';
import { sessionRuleModule } from '../ruleset/registry.js';
import { settle } from './autoSubmit.js';
import { requestDecision, viewerRequest } from './autoPlay.js';
import { createAiClient } from './aiClient.js';
import type { AiClient, AiHooks, AiTransport } from './aiClient.js';
import { workerTransport } from './workerTransport.js';
import { browserOpponents, newRecord, sessionRuleOf, withAction } from './matchRecord.js';
import type { MatchRecord } from './matchRecord.js';
import type { Identities } from './identities.js';
import { ALL_SEATS, analyzeOf, DEFAULT_RULE_ID, SEAT_COUNT, VIEWER } from './session.js';
import type { SessionRuleId } from '../ruleset/registry.js';
import { AUTO_ADVANCE_MS, delayOf, timerSchedule } from './pacing.js';
import type { PacingSpeed, Schedule } from './pacing.js';
import { newVoiceMapState } from './voice.js';
import type { VoiceMapState, VoiceSegment, VoiceStepKind } from './voice.js';
import type { VoiceSink } from './voiceTiming.js';

/** 一帧＝一个暂停点的显示数据（"上一步"缓存的单位） */
export interface SpectateFrame {
  readonly out: StepOutput;
  /** 本局到此为止的事件（局末明细用） */
  readonly roundEvents: readonly GameEvent[];
  readonly lastDiscard: DiscardRef | null;
  /** 四家各自的 PlayerView（按座位，拷贝）：只供四家向听显示（shantenCells），不交宿主 */
  readonly views: readonly MahjongPlayerView[];
}

/** 推进出错（牌谱与当前版本不一致，TASK-050 F6）：出错时所在的局（1 起）与本局第几步（＝本局已有帧数） */
export interface Fault {
  readonly message: string;
  readonly round: number;
  readonly step: number;
}

export interface SpectateState {
  /** 当前显示的帧（暂停后可退回本局较早的帧） */
  readonly frame: SpectateFrame;
  /** 显示的是最新的帧（未退回） */
  readonly atHead: boolean;
  readonly paused: boolean;
  readonly speed: PacingSpeed;
  readonly canBack: boolean;
  readonly canStep: boolean;
  /** 局结果浮层开着（到达局末即开；"返回牌桌"关） */
  readonly resultOpen: boolean;
  /** 到目前为止的牌谱（v6，sampleScope 'all'） */
  readonly record: MatchRecord;
  /** 已发出的决策请求数（四座位合计；观战即宿主请求数，测试 / 冒烟据此确认暂停后不再增长） */
  readonly requests: number;
  /** 已结束的局数（含连庄局；终局屏"全 N 局"） */
  readonly rounds: number;
  /** 显示指针与本局缓存帧数（"上一步"位置；冒烟据此核对） */
  readonly cursor: number;
  readonly frameCount: number;
  /** 显示的是第几局（1 起，含连庄局；TASK-050）与已开始的局数 */
  readonly round: number;
  readonly liveRound: number;
  /** 整场局数：走到终局之前为 null */
  readonly total: number | null;
  /** 牌谱查看"下一局"快进中（按钮不可点、不重绘） */
  readonly loading: boolean;
  /** 推进出错的位置；无则 null */
  readonly fault: Fault | null;
  readonly canPrevRound: boolean;
  readonly canNextRound: boolean;
  /** 本场规则集的 analyze（TASK-055：按牌谱的 rule 经注册取，每个观战 / 牌谱查看取一次）；四家向听用 */
  readonly analyze: Analyze;
}

type Analyze = (v: MahjongPlayerView) => MahjongHandAnalysis | null;

export interface Spectate {
  readonly seed: number;
  readonly difficulty: number;
  readonly identities: Identities;
  readonly state: SpectateState;
  togglePause(): void;
  step(): void;
  back(): void;
  setSpeed(s: PacingSpeed): void;
  /** 局结果浮层按钮：next 进下一局（末局进终局），back 关浮层 */
  choose(id: 'next' | 'back'): void;
  dispose(): void;
}

/** 测试注入：宿主传输 / 客户端、钩子、计时器；缺省走浏览器 Worker 与 setTimeout */
export interface SpectateAssembly {
  readonly transport?: AiTransport;
  readonly ai?: AiClient;
  readonly hooks?: AiHooks;
  readonly schedule?: Schedule;
  /** 本场初始速度（缺省取设置档位由调用方传入；缺省 skip） */
  readonly speed?: PacingSpeed;
  /** 本场规则集（TASK-059）；缺省 ＝ 缺省主场 */
  readonly ruleId?: SessionRuleId;
  /** 语音播报出口（TASK-087；TASK-090 起带时序）；缺省不播、不等 */
  readonly voice?: VoiceSink;
}

const SHANTEN_ONLY = { shanten: true, waits: false, remaining: false } as const;
const cellsMemo = new WeakMap<SpectateFrame, readonly AssistCell[]>();

/** 一帧的四家向听格（按座位）：assistCells(analyze(该座位的 PlayerView)) 的向听格——与辅助显示同一组函数（node5b"必须同源"）；按帧记忆。
 *  analyzeFn ＝ SpectateState.analyze（本场规则集的 analyze，TASK-055） */
export function shantenCells(f: SpectateFrame, analyzeFn: Analyze): readonly AssistCell[] {
  let cells = cellsMemo.get(f);
  if (cells === undefined) ((cells = f.views.map((v) => assistCells(analyzeFn(v), SHANTEN_ONLY)[0]!)), cellsMemo.set(f, cells));
  return cells;
}

/**
 * 决策来源（TASK-050 F3）：观战 ＝ 宿主（hostSource）；牌谱查看 ＝ 记录 + 本地同步对手（replay.ts）。
 * request 的应答须异步（经 onDecided）；live() 为 false 即丢弃；出错交 fail。submitted ＝ 到此为止 viewer 座位已提交的动作数。
 */
export interface DecisionSource {
  request(req: DecisionRequest, submitted: number, live: () => boolean, onDecided: (seat: number, a: Action) => void, fail: (e: unknown) => void): void;
  /** 无选择的 viewer 暂停点自动提交之前（index ＝ 它在 viewer 动作序列里的位置）：牌谱查看据此核对记录，不符抛错 */
  readonly checkAuto?: (a: Action, index: number) => void;
}

/** 推进机器的装配（观战与牌谱查看共用） */
export interface ViewerOptions {
  readonly sess: SpectatorSession;
  readonly source: DecisionSource;
  /** 起始牌谱（actions 为空）：viewer 座位的提交逐条追加 */
  readonly record: MatchRecord;
  readonly seed: number;
  readonly hooks: AiHooks;
  readonly schedule: Schedule;
  readonly speed: PacingSpeed;
  /** 牌谱查看（TASK-050 §1.4–1.5）：初始暂停；保留走过的各局帧（"上一局 / 下一局"） */
  readonly replay?: boolean;
  readonly onDispose?: () => void;
  /** 语音播报出口（TASK-087：观战传、牌谱查看不传） */
  readonly voice?: VoiceSink;
}

/** 推进机器：观战（Spectate）与牌谱查看（replay.ts）各自包一层 */
export interface Viewer {
  readonly state: SpectateState;
  togglePause(): void;
  step(): void;
  back(): void;
  setSpeed(s: PacingSpeed): void;
  choose(id: 'next' | 'back'): void;
  /** 牌谱查看：上一局的开局（缓存帧）；观战无效 */
  prevRound(): void;
  /** 牌谱查看：下一局的开局——走过的局取缓存帧，否则沿当前推进快进到下一局开局（跳过演出、不重绘）后暂停；观战无效 */
  nextRound(): void;
  dispose(): void;
}

/** 控制器的可变状态（拆成小函数用；无 class） */
interface C {
  readonly sess: SpectatorSession;
  readonly source: DecisionSource;
  readonly hooks: AiHooks;
  readonly schedule: Schedule;
  readonly seed: number;
  readonly onChange: () => void;
  /** 保留走过的各局（牌谱查看） */
  readonly keep: boolean;
  /** 当前局（推进中的一局）的帧 */
  frames: SpectateFrame[];
  /** 走过的各局的帧（仅 keep） */
  readonly past: SpectateFrame[][];
  /** 显示的局在 past 里的下标；＝ past.length 即当前局 */
  view: number;
  cursor: number;
  record: MatchRecord;
  readonly analyze: Analyze;
  readonly ruleId: SessionRuleId;
  readonly voice: VoiceSink | undefined;
  /** 播报映射状态（抢杠判定跨步；每场一份，TASK-090） */
  readonly mapState: VoiceMapState;
  /** 已推进、等语音的呈现（TASK-090 §1.3）：run ＝ 立即呈现（暂停 / 控件操作时先冲掉），cancel ＝ 取消计时器 */
  pending: { readonly run: () => void; readonly cancel: () => void } | null;
  paused: boolean;
  speed: PacingSpeed;
  resultOpen: boolean;
  /** 已发出、尚未应答的请求 */
  inFlight: boolean;
  /** 已应答、尚未提交的一步（暂停时留在这里） */
  held: (() => void) | null;
  /** 暂停中点了"下一步"、应答尚未到达：到达即提交 */
  stepWanted: boolean;
  /** 待发的节奏延迟或局结果自动前进 */
  timer: (() => void) | null;
  decisions: number;
  requests: number;
  rounds: number;
  /** 已开始的局数（含连庄局；终局不算一局） */
  started: number;
  /** 整场局数（走到终局后） */
  total: number | null;
  /** 快进目标：推进到第 target 局开局即暂停（牌谱查看"下一局"）；null ＝ 不在快进 */
  target: number | null;
  failed: Fault | null;
  disposed: boolean;
}

const head = (c: C): SpectateFrame => c.frames[c.frames.length - 1]!;
const pauseOf = (c: C) => head(c).out.table.pause;
const following = (c: C): boolean => c.view === c.past.length;
const shown = (c: C): readonly SpectateFrame[] => (following(c) ? c.frames : c.past[c.view]!);

function cancelTimer(c: C): void {
  c.timer?.();
  c.timer = null;
}

/** 新一局：走过的一局存进 past（仅 keep；显示跟着当前局时仍跟着） */
function newRoundFrames(c: C): void {
  if (c.keep && c.frames.length > 0) {
    const f = following(c);
    c.past.push(c.frames);
    if (f) c.view = c.past.length;
  }
  c.frames = [];
}

/** 快进到达目标局的开局（或终局）即暂停 */
function arrive(c: C, newRound: boolean, t: string): void {
  if (c.target === null || (t !== 'matchEnded' && !(newRound && c.started >= c.target))) return;
  c.target = null;
  c.paused = true;
  c.stepWanted = false;
  cancelTimer(c);
}

/** 进入新暂停点：无选择的 viewer 暂停点自动提交（记入牌谱），记一帧；换局清缓存（牌谱查看则存进 past） */
function enter(c: C, next: StepOutput, newRound: boolean): void {
  const out = settle(c.sess, next, (a) => (c.source.checkAuto?.(a, c.record.actions.length), (c.record = withAction(c.record, a))));
  const prev = newRound || c.frames.length === 0 ? null : head(c);
  const frame: SpectateFrame = {
    out,
    roundEvents: prev === null ? out.events : [...prev.roundEvents, ...out.events],
    lastDiscard: lastDiscardOf(out.events, prev?.lastDiscard ?? null),
    views: c.sess.seatViews(),
  };
  if (prev === null) newRoundFrames(c);
  c.frames.push(frame);
  if (following(c)) c.cursor = c.frames.length - 1;
  const t = out.table.pause.t;
  if (t === 'roundResult') ((c.resultOpen = true), c.rounds++);
  if (prev === null && t !== 'matchEnded') c.started++;
  if (t === 'matchEnded') c.total = c.rounds;
  arrive(c, prev === null, t);
}

/** 计时器回调：本场已 dispose 则丢弃；抛错走钩子（同 matchFlow 的节奏器） */
function guarded(c: C, fn: () => void): () => void {
  return () => {
    if (c.disposed) return;
    try {
      fn();
    } catch (e) {
      c.hooks.onError?.(e instanceof Error ? e : new Error(String(e)));
    }
  };
}

/** 推进出错：停在出错前一帧、暂停、丢弃在途应答；交钩子（观战整页报错；牌谱查看重绘出错位置） */
function fault(c: C, e: unknown): void {
  const err = e instanceof Error ? e : new Error(String(e));
  c.failed = { message: err.message, round: Math.max(c.started, 1), step: c.frames.length };
  Object.assign(c, { paused: true, target: null, stepWanted: false, held: null, inFlight: false });
  cancelTimer(c);
  c.hooks.onError?.(err);
}

function attempt(c: C, fn: () => void): boolean {
  try {
    fn();
    return true;
  } catch (e) {
    fault(c, e);
    return false;
  }
}

/** 提交一个已应答的决策（viewer 座位 submit 并记牌谱，其余 resume） */
function commit(c: C, seat: number, a: Action): void {
  c.decisions++;
  if (pauseOf(c).t === 'humanDecision') {
    c.record = withAction(c.record, a);
    enter(c, c.sess.submit(a), false);
  } else enter(c, c.sess.resume(seat, a), false);
}

/** 最新一步（head 帧）的播报段；快进中不播（0 段）。观战"只报本家"的本家 ＝ 座位 VIEWER（0，☑-2 DEC-321） */
const segsOf = (c: C, kind: VoiceStepKind): readonly VoiceSegment[] =>
  c.voice === undefined || c.target !== null ? [] : c.voice.segments({ events: head(c).out.events, ruleId: c.ruleId, kind, speed: c.speed, mapState: c.mapState, viewer: VIEWER });

const say = (c: C, kind: VoiceStepKind): void => c.voice?.play(segsOf(c, kind));

/** 挂起的呈现立即执行（暂停、单步、选局等控件操作之前：不让控件作用于未呈现的局面） */
function flush(c: C): void {
  const p = c.pending;
  if (p === null) return;
  c.pending = null;
  p.cancel();
  p.run();
}

/** 呈现已推进的一步：播报；快进中不重绘；未暂停则继续 */
function present(c: C, segs: readonly VoiceSegment[]): void {
  c.voice?.play(segs);
  const t = pauseOf(c).t;
  if (c.target === null && (c.paused || c.speed !== 'skip' || t === 'roundResult' || t === 'matchEnded')) c.onChange();
  if (!c.paused) pump(c);
}

/** 提交之后：按本步的段决定当场呈现还是推后（TASK-090 §1.3，同 matchFlow）；暂停中单步（用户操作）与快进不等 */
function apply(c: C, seat: number, a: Action): void {
  if (!attempt(c, () => commit(c, seat, a))) return;
  const segs = segsOf(c, 'ai');
  const wait = c.voice === undefined || c.paused ? 0 : c.voice.waitFor(segs, 'ai', c.speed);
  if (wait === 0) return present(c, segs);
  const run = (): void => present(c, segs);
  c.pending = { run, cancel: c.schedule(guarded(c, () => ((c.pending = null), run())), wait) };
}

/** 应答到达或恢复：暂停中只在点过"下一步"时立即提交；未暂停则按速度延迟后提交（快进中不延迟） */
function release(c: C): void {
  const run = c.held;
  if (run === null) return;
  const go = (): void => ((c.held = null), (c.timer = null), run());
  if (c.paused) return c.stepWanted ? ((c.stepWanted = false), go()) : undefined;
  const ms = c.target !== null ? 0 : delayOf(c.speed, c.seed, c.decisions);
  if (ms === 0) return go();
  c.timer = c.schedule(guarded(c, go), ms);
}

function nextRound(c: C): void {
  cancelTimer(c);
  c.resultOpen = false;
  if (!attempt(c, () => enter(c, c.sess.continueRound(), true))) return;
  say(c, pauseOf(c).t === 'matchEnded' ? 'next' : 'round');
  if (c.target === null) c.onChange();
  if (!c.paused) pump(c);
}

/** 取下一个决策（最新帧上）；局末未暂停则武装自动前进（快进中直接进下一局） */
function pump(c: C): void {
  const p = pauseOf(c);
  if (c.failed !== null) return;
  if (p.t === 'roundResult') {
    if (c.target !== null) return nextRound(c);
    if (!c.paused && c.timer === null) c.timer = c.schedule(guarded(c, () => ((c.timer = null), nextRound(c))), AUTO_ADVANCE_MS);
    return;
  }
  const req: DecisionRequest | null = p.t === 'aiDecision' ? c.sess.pendingRequest() : viewerRequest(head(c).out.table, c.sess.roundOrdinal);
  if (req === null || c.inFlight || c.held !== null) return;
  c.inFlight = true;
  c.requests++;
  const live = (): boolean => !c.disposed && c.failed === null;
  const onDecided = (seat: number, a: Action): void => {
    c.inFlight = false;
    c.held = () => apply(c, seat, a);
    release(c);
  };
  c.source.request(req, c.record.actions.length, live, onDecided, (e) => fault(c, e));
}

function togglePause(c: C): void {
  if (c.failed !== null || c.target !== null) return;
  flush(c);
  c.paused = !c.paused;
  c.stepWanted = false;
  if (c.paused) cancelTimer(c);
  else {
    c.view = c.past.length;
    c.cursor = c.frames.length - 1;
    if (c.held !== null) release(c);
    else pump(c);
  }
  c.onChange();
}

/** 显示另一局的开局（牌谱查看的缓存帧）；局末浮层到该局末尾时再开 */
function showRound(c: C, view: number): void {
  c.view = view;
  c.cursor = 0;
  c.resultOpen = true;
  c.onChange();
}

/** 仅暂停时：先沿缓存前进（走过的一局走到头 ⇒ 下一局开局）；到头则恰推进一步 */
function step(c: C): void {
  flush(c);
  if (!c.paused || c.failed !== null || c.target !== null) return;
  if (c.cursor < shown(c).length - 1) return (c.cursor++, c.onChange());
  if (!following(c)) return showRound(c, c.view + 1);
  const p = pauseOf(c);
  if (p.t === 'matchEnded') return;
  if (p.t === 'roundResult') return nextRound(c);
  c.stepWanted = true;
  if (c.held !== null) release(c);
  else pump(c);
}

/** 牌谱查看"上一局 / 下一局"之前：停住（已在途 / 已应答的一步留着，同暂停） */
function hold(c: C): void {
  flush(c);
  if (c.paused) return;
  c.paused = true;
  c.stepWanted = false;
  cancelTimer(c);
}

function prevRound(c: C): void {
  if (!c.keep || c.target !== null || c.view === 0) return;
  hold(c);
  showRound(c, c.view - 1);
}

/** 下一局：走过的局取缓存；在当前局则快进（target）到下一局开局，到达即暂停（arrive） */
function skipRound(c: C): void {
  if (!c.keep || c.target !== null || c.failed !== null) return;
  hold(c);
  if (!following(c)) return showRound(c, c.view + 1);
  const t = pauseOf(c).t;
  if (t === 'matchEnded') return;
  Object.assign(c, { target: c.started + 1, paused: false, stepWanted: false, cursor: c.frames.length - 1 });
  c.onChange(); // 显示"载入中"
  if (t === 'roundResult') nextRound(c);
  else if (c.held !== null) release(c);
  else pump(c);
}

function choose(c: C, id: 'next' | 'back'): void {
  flush(c);
  if (!stateOf(c).resultOpen) return;
  if (id === 'back') return ((c.resultOpen = false), c.onChange());
  if (!following(c)) return showRound(c, c.view + 1);
  nextRound(c);
}

function stateOf(c: C): SpectateState {
  const fr = shown(c);
  const atEnd = c.cursor === fr.length - 1;
  const atHead = following(c) && atEnd;
  const frame = fr[c.cursor]!;
  const idle = c.target === null;
  return {
    frame,
    atHead,
    paused: c.paused,
    speed: c.speed,
    canBack: c.paused && idle && c.cursor > 0,
    canStep: c.paused && idle && c.failed === null && (!atHead || pauseOf(c).t !== 'matchEnded'),
    resultOpen: c.resultOpen && atEnd && frame.out.table.pause.t === 'roundResult',
    record: c.record,
    requests: c.requests,
    rounds: c.rounds,
    cursor: c.cursor,
    frameCount: fr.length,
    round: c.keep ? Math.min(c.view + 1, c.total ?? Infinity) : c.started,
    liveRound: c.started,
    total: c.total,
    loading: !idle,
    fault: c.failed,
    canPrevRound: c.keep && idle && c.view > 0,
    canNextRound: c.keep && idle && c.failed === null && (!following(c) || pauseOf(c).t !== 'matchEnded'),
    analyze: c.analyze,
  };
}

/** 开局即出错（牌谱查看：第一处自动提交与记录不符）时的占位帧：会话当前桌面 */
const rawFrame = (sess: SpectatorSession): SpectateFrame => ({ out: { events: [], table: sess.table }, roundEvents: [], lastDiscard: null, views: sess.seatViews() });

/** 推进机器：首次 onChange 由调用方负责 */
export function createViewer(o: ViewerOptions, onChange: () => void): Viewer {
  const keep = o.replay === true;
  const c: C = { sess: o.sess, source: o.source, hooks: o.hooks, schedule: o.schedule, seed: o.seed, onChange, keep, frames: [], past: [], view: 0, cursor: 0, record: o.record, analyze: analyzeOf(sessionRuleOf(o.record)), ruleId: sessionRuleOf(o.record), voice: o.voice, mapState: newVoiceMapState(), pending: null, paused: keep, speed: o.speed, resultOpen: false, inFlight: false, held: null, stepWanted: false, timer: null, decisions: 0, requests: 0, rounds: 0, started: 0, total: null, target: null, failed: null, disposed: false };
  if (!attempt(c, () => enter(c, o.sess.advance(), true))) c.frames = [rawFrame(o.sess)];
  else say(c, 'round');
  if (!c.paused) pump(c);
  return {
    get state() {
      return stateOf(c);
    },
    togglePause: () => togglePause(c),
    step: () => step(c),
    back: () => (c.paused && c.target === null && c.cursor > 0 ? (c.cursor--, c.onChange()) : undefined),
    setSpeed: (s) => ((c.speed = s), c.onChange()),
    choose: (id) => choose(c, id),
    prevRound: () => prevRound(c),
    nextRound: () => skipRound(c),
    dispose(): void {
      c.disposed = true;
      cancelTimer(c);
      c.pending?.cancel();
      c.pending = null;
      o.onDispose?.();
    },
  };
}

/** 观战的决策来源：四个座位都交宿主（经 Worker） */
const hostSource = (ai: AiClient, hooks: AiHooks): DecisionSource => ({
  request: (req, _submitted, live, onDecided, fail) => requestDecision(req, ai, { ...hooks, onError: fail }, live, onDecided),
});

/** 观战一场：identities 四项非空（观战编成，recent ＝ []）；首次 onChange 由调用方负责 */
export function createSpectate(seed: number, difficulty: number, identities: Identities, onChange: () => void, asm: SpectateAssembly = {}): Spectate {
  const ruleId = asm.ruleId ?? DEFAULT_RULE_ID; // TASK-059：调用方给出（原写死缺省主场，TASK-055）
  const sess = createSpectatorSession({ ruleId, matchSeed: seed, config: sessionRuleModule(ruleId).defaultConfig, seatCount: SEAT_COUNT, agents: ALL_SEATS.map(() => undefined), viewer: VIEWER });
  const hooks = asm.hooks ?? {};
  const ai = asm.ai ?? createAiClient(asm.transport ?? workerTransport(), seed, SEAT_COUNT, ALL_SEATS, difficulty, hooks, { ruleId });
  const record = newRecord(seed, browserOpponents(difficulty, ruleId), identities, 'all', ruleId);
  const v = createViewer({ sess, source: hostSource(ai, hooks), record, seed, hooks, schedule: asm.schedule ?? timerSchedule, speed: asm.speed ?? 'skip', onDispose: () => ai.dispose(), voice: asm.voice }, onChange);
  return {
    seed,
    difficulty,
    identities,
    get state() {
      return v.state;
    },
    togglePause: v.togglePause,
    step: v.step,
    back: v.back,
    setSpeed: v.setSpeed,
    choose: v.choose,
    dispose: v.dispose,
  };
}
