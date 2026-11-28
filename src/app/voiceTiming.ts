// app/voiceTiming.ts —— 播报时序（纯函数；TASK-090 §1.3，AUDIO_DESIGN_v0.1.md §3 时序模型"A 节奏让位 ＋ B 内容裁剪"）
//
// 逐条照参照实现 scripts/audio/timing-model.mjs 的 schedule / MODEL_PARAMS 移植（voiceTiming.test.ts 以它为参照做手算例与随机差分）：
//   规则 1（内容）：trimForSpeed——normal 全播；fast 整档静音（任何步种类，DEC-306 ①）；skip 档 AI 步只播 end（087-2）；人类步与 round / next 步不裁。
//   规则 2（到达）：waitFor——只有 AI 步、且本步有段要播时才等；wait ＝ min(语音预计结束 − now, WAIT_CAP[speed][此刻未播完段的最高上限类])；
//     本步无段 / 人类步 / round / next ⇒ 0。上限类由映射给出（round 步与局前步的段为 end，voice.ts）。
//   规则 3（播放）：commit——本步有段 ⇒ 在 at 停掉未播完的段、清空，按次序排上本步的段，每段占 durationMs ＋ VOICE_TAIL_MS；无段 ⇒ 不打断。
//   "语音预计结束"只由段长表算，不依赖音频 ended 事件（确定性）；时钟 now 由调用方注入（生产 performance.now()，测试假时钟）。
// 本文件不 import 会话、引擎或 AI；pacing.ts 不变（depcruise pacing-is-schedule-only，INV-B11）——等待只推后"呈现"，不改动作与推进次序。
// 出口 VoiceSink（createVoiceSink）：matchFlow / 观战每步先 segments 取段、waitFor 算等待，到呈现时刻 play。
//   语音开关关、语音包未就绪（段长表为空）、fast 档 ⇒ segments 为空 ⇒ 等待恒 0 ⇒ 到达时刻与 TASK-087 逐位相同（S12 判据 ③）。
import type { GameEvent } from '../shell/model/index.js';
import type { SessionRuleId } from '../ruleset/registry.js';
import type { PacingSpeed } from './pacing.js';
import { stepVoiceSegments } from './voice.js';
import type { VoiceKey, VoiceMapState, VoicePriority, VoiceSegment, VoiceStepKind } from './voice.js';

/** 播放器每段多放的尾（编码器延迟余量；voicePlayer.ts 用同一常数） */
export const VOICE_TAIL_MS = 100;

/** 单步等待上限 ms（AUDIO_DESIGN §3.3，DEC-306 ②）：按"尚未播完的段里最高的上限类"取 */
export const WAIT_CAP: Readonly<Record<PacingSpeed, Readonly<Record<VoicePriority, number>>>> = {
  normal: { end: 3000, action: 600, tile: 600 },
  fast: { end: 0, action: 0, tile: 0 },
  skip: { end: 0, action: 0, tile: 0 },
};

/** 各档 AI 步播哪些优先级；fast 整档静音（含人类步与 round / next 步） */
const KEEP: Readonly<Record<PacingSpeed, readonly VoicePriority[]>> = { normal: ['end', 'action', 'tile'], fast: [], skip: ['end'] };
const RANK: readonly VoicePriority[] = ['end', 'action', 'tile'];

/** 已排定的一段 */
interface Slot {
  readonly start: number;
  readonly slot: number;
  readonly capClass: VoicePriority;
}

/** 播放器时间线：本步（最近一个有段的步）已排定的段 ＋ 最后一段的结束时刻 */
export interface VoiceTimeline {
  queue: Slot[];
  voiceEnd: number;
}
export const newVoiceTimeline = (): VoiceTimeline => ({ queue: [], voiceEnd: 0 });

/** 规则 1：按速度档裁剪本步的段 */
export function trimForSpeed(segs: readonly VoiceSegment[], kind: VoiceStepKind, speed: PacingSpeed): readonly VoiceSegment[] {
  if (speed === 'fast') return [];
  const keep = kind === 'ai' ? KEEP[speed] : RANK;
  return segs.filter((s) => keep.includes(s.priority));
}

/** 时刻 now 尚未播完的段里最高上限类的等待上限；没有未播完的段 ⇒ 0 */
function capAt(tl: VoiceTimeline, now: number, speed: PacingSpeed): number {
  const open = tl.queue.filter((s) => s.start + s.slot > now);
  const top = RANK.find((r) => open.some((s) => s.capClass === r));
  return top === undefined ? 0 : WAIT_CAP[speed][top];
}

/** 规则 2：本步（已裁剪的段 segs）在 now 到期时还要等多久 */
export function waitFor(tl: VoiceTimeline, now: number, segs: readonly VoiceSegment[], kind: VoiceStepKind, speed: PacingSpeed): number {
  if (kind !== 'ai' || segs.length === 0) return 0;
  return Math.min(Math.max(0, tl.voiceEnd - now), capAt(tl, now, speed));
}

/** 规则 3：在 at 呈现本步——有段 ⇒ 停掉未播完的、排上本步的段；无段 ⇒ 不打断。段长表里没有的段不排（播放器也跳过） */
export function commit(tl: VoiceTimeline, at: number, segs: readonly VoiceSegment[], durations: ReadonlyMap<string, number>): void {
  const known = segs.filter((s) => durations.has(s.key));
  if (known.length === 0) return;
  tl.queue = [];
  let t = at;
  for (const s of known) {
    const slot = durations.get(s.key)! + VOICE_TAIL_MS;
    tl.queue.push({ start: t, slot, capClass: s.capClass });
    t += slot;
  }
  tl.voiceEnd = t;
}

/** 播放器的最小接口（voicePlayer.ts 的 VoicePlayer 满足；测试注入假实现） */
export interface VoiceOutput {
  /** 设置"语音播报"开关 */
  enabled(): boolean;
  /** 段长表（key → durationMs，取自语音包 voice-clips.json）；未就绪 ⇒ null */
  durations(): ReadonlyMap<string, number> | null;
  play(keys: readonly VoiceKey[]): void;
  /** 停掉正在播的段并清空队列 */
  stop(): void;
}

/** 本步的一次映射输入 */
export interface VoiceStep {
  readonly events: readonly GameEvent[];
  readonly ruleId: SessionRuleId;
  readonly kind: VoiceStepKind;
  readonly speed: PacingSpeed;
  readonly mapState: VoiceMapState;
  readonly viewer: number;
}

/** 播报出口（app 顶层注入；matchFlow / 观战在真实推进的每一步调用） */
export interface VoiceSink {
  /** 本步要播的段（已裁剪）：语音开关关、语音包未就绪或 fast 档 ⇒ 空。映射状态照常推进（语音关时也调用） */
  segments(step: VoiceStep): readonly VoiceSegment[];
  /** 本步（AI 步）呈现前要等多久：段为空 ⇒ 0 */
  waitFor(segs: readonly VoiceSegment[], kind: VoiceStepKind, speed: PacingSpeed): number;
  /** 在此刻呈现本步：排上时间线并交播放器（空 ⇒ 不打断；语音开关已关 ⇒ 停掉正在播的，同 087） */
  play(segs: readonly VoiceSegment[]): void;
  /** 离开对局 / 观战：停掉正在播的段（REVIEW-TASK-087 I4） */
  stop(): void;
}

export function createVoiceSink(out: VoiceOutput, now: () => number): VoiceSink {
  const tl = newVoiceTimeline();
  return {
    segments(st) {
      const all = stepVoiceSegments(st.events, st.ruleId, st.kind, st.mapState, st.viewer);
      const d = out.durations();
      if (!out.enabled() || d === null) return [];
      return trimForSpeed(all, st.kind, st.speed).filter((s) => d.has(s.key));
    },
    waitFor: (segs, kind, speed) => waitFor(tl, now(), segs, kind, speed),
    play(segs) {
      if (segs.length === 0) return out.enabled() ? undefined : out.stop();
      commit(tl, now(), segs, out.durations() ?? new Map());
      out.play(segs.map((s) => s.key));
    },
    stop(): void {
      ((tl.queue = []), (tl.voiceEnd = Math.min(tl.voiceEnd, now())));
      out.stop();
    },
  };
}
