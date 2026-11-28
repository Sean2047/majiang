// app/voicePlayer.ts —— 语音播放器（TASK-087 §1.3）：AudioContext + 整包一次 decodeAudioData，按段表子区间播放
//
// ①同一时刻只有一路：一步（play 一次）的段按次序排队；新一步到来即停掉正在播的段、清空队列，再播新一步（F5）。空步忽略、不打断。
// ②解锁（EV-6.6）：app 在用户第一次点击时调 unlock()——建 AudioContext、resume()、开始载入语音包（只载一次）。
//   未解锁 / 未载完 / 载入或解码失败 / 无资产（INV-A8）/ 环境无 AudioContext ⇒ 静默：不抛、不阻塞对局，play 只是丢弃。
// ③语音包的取法（DEC-待编号（087-1））：INV-A9 禁 fetch / XHR，读不到资源 URL 的字节——语音包经 Vite `?inline` 打进按需加载的
//   JS 分块（voiceData.ts），base64 解成字节后交 decodeAudioData。本文件不读局面、不碰节奏：只吃段 key（INV-B11 / INV-A7 同精神）。
// ④段尾多放 VOICE_TAIL_MS：MP3 编码器延迟（≈ 46 ms）是否被解码器裁掉因浏览器而异；段间静音 200 ms 大于二者之和，不会串到下一段。
// ⑤TASK-090：段长表（durations）给时序（voiceTiming.ts）算"语音预计结束"；VOICE_TAIL_MS 与时序共用一个常数。
// ⑥TASK-102：音量——上下文建成时建一个 GainNode（复用，M5），各段 source → gain → destination；增益 ＝ gainOf(音量 %)＝ (v/100)²
//   （DEC-340 ☑-1 平方曲线）；setVolume 即时改增益（正在播的段跟着变）。环境无 createGain ⇒ 段直连输出（INV-A8，照常出声、不调音量）。
import type { VoiceKey } from './voice.js';
import { VOICE_TAIL_MS } from './voiceTiming.js';

/** 段表一项（src/assets/voice/voice-clips.json） */
export interface VoiceClip {
  readonly key: string;
  readonly offsetMs: number;
  readonly durationMs: number;
}

export interface VoicePack {
  readonly bytes: ArrayBuffer;
  readonly clips: readonly VoiceClip[];
}

export { VOICE_TAIL_MS };

/** 用到的 AudioContext 子集（测试注入假实现） */
export interface AudioSourceLike {
  buffer: unknown;
  onended: (() => void) | null;
  connect(dest: unknown): unknown;
  start(when: number, offset: number, duration: number): void;
  stop(): void;
}
export interface GainLike {
  readonly gain: { value: number };
  connect(dest: unknown): unknown;
}
export interface AudioContextLike {
  readonly state: string;
  readonly destination: unknown;
  resume(): Promise<void>;
  decodeAudioData(bytes: ArrayBuffer): Promise<unknown>;
  createBufferSource(): AudioSourceLike;
  /** 可缺（旧环境 / 测试假实现）：缺 ⇒ 段直连 destination */
  createGain?(): GainLike;
}

/** 音量 %（0–100）→ 增益：平方曲线（DEC-340 ☑-1）；越界钳到 [0, 1] */
export function gainOf(volume: number): number {
  const v = Math.min(Math.max(volume, 0), 100);
  return (v * v) / 10000; // 先乘后除：整数 % 得到最接近的双精度（35 ⇒ 0.1225，不是 (0.35)² 的 0.12249999…）
}

export interface VoicePlayerDeps {
  /** 建 AudioContext（环境没有 ⇒ 返回 null 或抛错，均按静默处理） */
  readonly createContext: () => AudioContextLike | null;
  /** 取语音包（只调一次；拒绝 ⇒ 静默） */
  readonly load: () => Promise<VoicePack>;
  /** 设置"语音播报"开关（每次 play 读一次；app 传"开关开且音量 > 0"，DEC-340 ☑-3） */
  readonly enabled: () => boolean;
  /** 初始音量 %（建上下文时读一次、此前未 setVolume 才读；缺省 100）；之后由 setVolume 改 */
  readonly volume?: () => number;
  /** 解码完成（冒烟标记用；参数为解码出的缓冲） */
  readonly onReady?: (buffer: unknown) => void;
  /** 每开始播一段（冒烟标记用） */
  readonly onStart?: () => void;
}

export interface VoicePlayer {
  /** 用户点击时调用：首次建上下文并开始载入；之后若被挂起则再 resume */
  unlock(): void;
  /** 播一步的段：空 ⇒ 忽略；开关关 ⇒ 停掉正在播的、不播；未就绪 ⇒ 丢弃 */
  play(keys: readonly VoiceKey[]): void;
  /** 停掉正在播的段并清空队列 */
  stop(): void;
  /** 已解码、可以播 */
  readonly ready: boolean;
  /** 设置"语音播报"开关（deps.enabled） */
  enabled(): boolean;
  /** 段长表 key → durationMs（语音包 voice-clips.json）；未就绪 ⇒ null */
  durations(): ReadonlyMap<string, number> | null;
  /** 音量 %（0–100）：即时改增益，正在播的段跟着变（TASK-102） */
  setVolume(volume: number): void;
}

interface Decoded {
  readonly buffer: unknown;
  readonly clips: ReadonlyMap<string, VoiceClip>;
  readonly durations: ReadonlyMap<string, number>;
}

const quietly = (f: () => void): void => {
  try {
    f();
  } catch {
    // 静默（INV-A8：声音出错不影响对局）
  }
};

/** 播放器的可变状态（拆成小函数用；无 class） */
interface P {
  readonly deps: VoicePlayerDeps;
  ctx: AudioContextLike | null;
  started: boolean;
  pack: Decoded | null;
  current: AudioSourceLike | null;
  queue: VoiceKey[];
  /** 增益节点（上下文建成时建一个、复用；环境无 createGain ⇒ null） */
  gain: GainLike | null;
  /** setVolume 设过的音量；null ⇒ 建上下文时读 deps.volume */
  volume: number | null;
}

function stopAll(p: P): void {
  p.queue = [];
  const c = p.current;
  p.current = null;
  if (c !== null) quietly(() => c.stop());
}

/** 播队列里的下一段（段表外的 key 跳过）；出错即清空、静默 */
function playNext(p: P): void {
  const { ctx: a, pack } = p;
  const key = p.queue.shift();
  if (a === null || pack === null || key === undefined) return;
  const clip = pack.clips.get(key);
  if (clip === undefined) return playNext(p);
  try {
    const src = a.createBufferSource();
    src.buffer = pack.buffer;
    src.connect(p.gain ?? a.destination);
    src.onended = () => (p.current === src ? ((p.current = null), playNext(p)) : undefined); // 被 stop 的旧段迟到的 ended 不推进新队列
    p.current = src;
    src.start(0, clip.offsetMs / 1000, (clip.durationMs + VOICE_TAIL_MS) / 1000);
    p.deps.onStart?.();
  } catch {
    p.current = null;
    p.queue = [];
  }
}

/** 载入并解码语音包（只一次）；失败静默 */
function begin(p: P, a: AudioContextLike): void {
  p.started = true;
  p.deps
    .load()
    .then(async (v) => {
      const buffer = await a.decodeAudioData(v.bytes);
      p.pack = { buffer, clips: new Map(v.clips.map((c) => [c.key, c])), durations: new Map(v.clips.map((c) => [c.key, c.durationMs])) };
      p.deps.onReady?.(buffer);
    })
    .catch(() => undefined);
}

/** 建增益节点并接到输出；环境没有或出错 ⇒ null（段直连输出） */
function gainNode(a: AudioContextLike, volume: number): GainLike | null {
  try {
    const g = a.createGain?.() ?? null;
    if (g === null) return null;
    g.gain.value = gainOf(volume);
    g.connect(a.destination);
    return g;
  } catch {
    return null;
  }
}

function unlock(p: P): void {
  quietly(() => {
    if (p.ctx === null) {
      p.ctx = p.deps.createContext();
      if (p.ctx !== null) p.gain = gainNode(p.ctx, p.volume ?? p.deps.volume?.() ?? 100);
    }
    const a = p.ctx;
    if (a === null) return;
    if (a.state === 'suspended') void a.resume().catch(() => undefined);
    if (!p.started) begin(p, a);
  });
}

export function createVoicePlayer(deps: VoicePlayerDeps): VoicePlayer {
  const p: P = { deps, ctx: null, started: false, pack: null, current: null, queue: [], gain: null, volume: null };
  return {
    unlock: () => unlock(p),
    play(keys): void {
      if (keys.length === 0) return;
      if (!deps.enabled()) return stopAll(p);
      if (p.pack === null) return;
      stopAll(p);
      p.queue = [...keys];
      playNext(p);
    },
    stop: () => stopAll(p),
    get ready() {
      return p.pack !== null;
    },
    enabled: () => deps.enabled(),
    durations: () => p.pack?.durations ?? null,
    setVolume(v): void {
      p.volume = v;
      const g = p.gain;
      if (g !== null) quietly(() => void (g.gain.value = gainOf(v)));
    },
  };
}

/** base64（data URL 的正文）→ 字节 */
export function bytesOfDataUrl(dataUrl: string): ArrayBuffer {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
