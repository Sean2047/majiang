// app/voice.ts —— 语音播报：事件 → 播报段（纯函数；TASK-090 §1.2：按台本 audio_script_v0.1.json v0.1c 映射，取代 TASK-087 的 67 段旧映射）
//
// 映射只此一处；段 key ＝ 台本 key（'v_m1' …，即 src/assets/audio-source/<key>.wav 的文件名），与 src/assets/voice/voice-clips.json 逐项同序
// （voice.test.ts 核对段表、台本与本文件的 SCRIPT 逐条一致）。
// stepVoiceSegments 逐条照参照实现 scripts/audio/timing-model.mjs 的 segmentsOfStep 移植（F3：dist/ 不含 app/，参照只能在脚本里），
//   voiceTiming.test.ts 对夹具对局逐步差分：
//   ①一炮多响合为一段（双响 / 三响；台本里没有的规则集逐家报）；②一步多张补花只报一次；③抢杠代替该和牌的"胡 / 荣和"（抢杠多响仍一段，▢-2.3）——
//     判定跨步：KanDeclared 之后、下一次摸牌（含补摸）或打牌之前的荣和、和牌张与所杠牌同种（映射状态 VoiceMapState，每场一份，由 matchFlow / 观战持有）；
//   ④定缺只报本家（viewer：人机对局为 VIEWER，观战为座位 0，☑-2 DEC-321）；⑤换三张按方向（transfers[0] 的 to − from）；
//   ⑥途中流局按原因（台本 v0.1c F06 / F07，▢-2.1 DEC-320 ②；台本里没有的原因不出声）；⑦round 步段首加"开局"（087-3：五个规则集都不发 RoundStarted）；
//   ⑧摸完按本盘是否已有人和（TASK-101 ☑-2 / ☑-3，台本 F02 / F03 的 handWon 条件）：血战已有人和 ⇒"本盘结束"、无人和 ⇒"荒牌流局"——
//     "本盘已有人和"记在映射状态（HandWon 即记、round 步清零）；继续对局按 trail 快进不经映射，由 matchFlow 以本盘已有事件补记（noteRoundEvents）。
// 段带优先级（end 局末 ＞ action 动作 / 流程 ＞ tile 牌名）与上限类 capClass（等待上限按它取，AUDIO_DESIGN §3.2 规则 2）：
//   round 步与局前步（换三张 / 定缺）的段一律按 end 类，其余 ＝ 优先级。速度档的裁剪不在这里（voiceTiming.ts trimForSpeed）。
import { typeOf } from '../shell/model/index.js';
import type { GameEvent } from '../shell/model/index.js';
import type { SessionRuleId } from '../ruleset/registry.js';

/** 台本的 59 个 key，次序 ＝ 台本次序 ＝ 段表次序 */
export const VOICE_KEYS = [
  'v_m1', 'v_m2', 'v_m3', 'v_m4', 'v_m5', 'v_m6', 'v_m7', 'v_m8', 'v_m9',
  'v_p1', 'v_p2', 'v_p3', 'v_p4', 'v_p5', 'v_p6', 'v_p7', 'v_p8', 'v_p9',
  'v_s1', 'v_s2', 'v_s3', 'v_s4', 'v_s5', 'v_s6', 'v_s7', 'v_s8', 'v_s9',
  'v_z1', 'v_z2', 'v_z3', 'v_z4', 'v_z5', 'v_z6', 'v_z7',
  'v_chi', 'v_pon', 'v_kan', 'v_riichi', 'v_flower', 'v_robkan',
  'v_hu', 'v_ron', 'v_tsumo', 'v_flowerwin', 'v_double', 'v_triple',
  'v_start', 'v_exhaust', 'v_handend', 'v_kyuushu', 'v_sanchahou', 'v_renchan', 'v_gameend',
  'v_swap_cw', 'v_swap_ccw', 'v_swap_opp', 'v_void_m', 'v_void_p', 'v_void_s',
] as const;

export type VoiceKey = (typeof VOICE_KEYS)[number];
export type VoicePriority = 'end' | 'action' | 'tile';

/** 一步里的一段：上限类 capClass 决定此段未播完时下一 AI 步最多等多久 */
export interface VoiceSegment {
  readonly key: VoiceKey;
  readonly priority: VoicePriority;
  readonly capClass: VoicePriority;
}

/** 一步由谁推进：human ＝ 人类提交；ai ＝ 宿主的决策（AI 座位与托管 / 观战）；round ＝ 开场与进入新的一局（段首加"开局"）；
 *  next ＝ 末局之后进终局（不开新局） */
export type VoiceStepKind = 'human' | 'ai' | 'round' | 'next';

type When = 'robbedKan' | 'ron' | 'tsumo' | 'flowerWin' | 'ronWinners2' | 'ronWinners3';
type Trigger =
  | { readonly event: 'TileDiscarded'; readonly tileType: number }
  | { readonly event: 'MeldCalled'; readonly kind: 'chi' | 'pon' }
  | { readonly event: 'KanDeclared' | 'RiichiDeclared' | 'FlowerRevealed' | 'GameEnded' }
  /** handWon：按规则集限定"本盘摸完前是否已有人和"（表中没有的规则集不限；TASK-101 F02 / F03） */
  | { readonly event: 'ExhaustiveDraw'; readonly handWon?: Readonly<Partial<Record<SessionRuleId, boolean>>> }
  | { readonly event: 'HandWon'; readonly when: When }
  | { readonly event: 'AbortiveDraw'; readonly reason: 'kyuushuKyuuhai' | 'sanchahou' }
  | { readonly event: 'RoundEnded'; readonly continuation: 'dealerRepeat' }
  | { readonly event: 'SwapThreeCompleted'; readonly direction: 'cw' | 'ccw' | 'opp' }
  | { readonly event: 'VoidSuitDeclared'; readonly suit: number }
  | { readonly step: 'round' };

/** 台本一条（只留映射要用的字段；voice.test.ts 核对与 audio_script_v0.1.json 逐条相同） */
export interface ScriptEntry {
  readonly key: VoiceKey;
  readonly priority: VoicePriority;
  readonly rules: readonly SessionRuleId[];
  readonly trigger: Trigger;
}

const ALL: readonly SessionRuleId[] = ['riichi', 'macau', 'taiwan', 'sichuan', 'xueliu'];
const RMT: readonly SessionRuleId[] = ['riichi', 'macau', 'taiwan'];
const SC: readonly SessionRuleId[] = ['sichuan', 'xueliu'];
/** 数牌 27 种（万 0–8 / 筒 9–17 / 条 18–26）用于全部规则集，字牌 7 种只用于立直 / 港 / 台 */
const SUITED_TILE_TYPES = 27;
const TILE_KEY_COUNT = 34;

const e = (key: VoiceKey, priority: VoicePriority, rules: readonly SessionRuleId[], trigger: Trigger): ScriptEntry => ({ key, priority, rules, trigger });

/** 台本 v0.1c 的 59 条，次序同台本（牌名 34 条由 VOICE_KEYS 的前 34 项按牌种生成） */
export const SCRIPT: readonly ScriptEntry[] = [
  ...VOICE_KEYS.slice(0, TILE_KEY_COUNT).map((key, tileType) => e(key, 'tile', tileType < SUITED_TILE_TYPES ? ALL : RMT, { event: 'TileDiscarded', tileType })),
  e('v_chi', 'action', RMT, { event: 'MeldCalled', kind: 'chi' }),
  e('v_pon', 'action', ALL, { event: 'MeldCalled', kind: 'pon' }),
  e('v_kan', 'action', ALL, { event: 'KanDeclared' }),
  e('v_riichi', 'action', ['riichi'], { event: 'RiichiDeclared' }),
  e('v_flower', 'action', ['macau', 'taiwan'], { event: 'FlowerRevealed' }),
  e('v_robkan', 'end', ALL, { event: 'HandWon', when: 'robbedKan' }),
  e('v_hu', 'end', ['macau', 'taiwan', 'sichuan', 'xueliu'], { event: 'HandWon', when: 'ron' }),
  e('v_ron', 'end', ['riichi'], { event: 'HandWon', when: 'ron' }),
  e('v_tsumo', 'end', ALL, { event: 'HandWon', when: 'tsumo' }),
  e('v_flowerwin', 'end', ['macau'], { event: 'HandWon', when: 'flowerWin' }),
  e('v_double', 'end', ['macau', ...SC], { event: 'HandWon', when: 'ronWinners2' }),
  e('v_triple', 'end', ['macau', ...SC], { event: 'HandWon', when: 'ronWinners3' }),
  e('v_start', 'action', ALL, { step: 'round' }),
  e('v_exhaust', 'end', ['riichi', 'macau', 'taiwan', 'sichuan'], { event: 'ExhaustiveDraw', handWon: { sichuan: false } }),
  e('v_handend', 'end', ['sichuan', 'xueliu'], { event: 'ExhaustiveDraw', handWon: { sichuan: true } }),
  e('v_kyuushu', 'end', ['riichi'], { event: 'AbortiveDraw', reason: 'kyuushuKyuuhai' }),
  e('v_sanchahou', 'end', ['riichi'], { event: 'AbortiveDraw', reason: 'sanchahou' }),
  e('v_renchan', 'action', RMT, { event: 'RoundEnded', continuation: 'dealerRepeat' }),
  e('v_gameend', 'end', ALL, { event: 'GameEnded' }),
  e('v_swap_cw', 'action', SC, { event: 'SwapThreeCompleted', direction: 'cw' }),
  e('v_swap_ccw', 'action', SC, { event: 'SwapThreeCompleted', direction: 'ccw' }),
  e('v_swap_opp', 'action', SC, { event: 'SwapThreeCompleted', direction: 'opp' }),
  e('v_void_m', 'action', SC, { event: 'VoidSuitDeclared', suit: 0 }),
  e('v_void_p', 'action', SC, { event: 'VoidSuitDeclared', suit: 1 }),
  e('v_void_s', 'action', SC, { event: 'VoidSuitDeclared', suit: 2 }),
];

/** 一场的映射状态（跨步）：lastKanType ＝ 最近一次杠宣言的牌种，摸牌 / 补摸 / 打牌即清空（抢杠判定）；
 *  handWon ＝ 本盘已有人和（HandWon 即记，round 步清零；摸完播报，TASK-101） */
export interface VoiceMapState {
  lastKanType: number | null;
  handWon: boolean;
}
export const newVoiceMapState = (): VoiceMapState => ({ lastKanType: null, handWon: false });

/** 继续对局：快进不经映射，以本盘已有事件补记"本盘已有人和"（TASK-101 F5）；跨步的抢杠状态不补（REVIEW-TASK-090 I1 边角行为，不改） */
export function noteRoundEvents(st: VoiceMapState, roundEvents: readonly GameEvent[]): void {
  st.handWon = roundEvents.some((ev) => ev.t === 'HandWon');
}

const FLOWER_TYPE_MIN = TILE_KEY_COUNT;
const SUIT_SIZE = 9;
const SEATS = 4;
const PRE_ROUND: ReadonlySet<string> = new Set(['SwapThreeCompleted', 'VoidSuitDeclared']);

interface Ctx {
  readonly entries: readonly ScriptEntry[];
  readonly st: VoiceMapState;
  readonly viewer: number;
  readonly ruleId: SessionRuleId;
}

const has = <K extends string>(t: Trigger, k: K): t is Extract<Trigger, Record<K, unknown>> => k in t;
const byEvent = (c: Ctx, ev: string, ok: (t: Trigger) => boolean = () => true): ScriptEntry[] => c.entries.filter((x) => has(x.trigger, 'event') && x.trigger.event === ev && ok(x.trigger));
const find = (c: Ctx, when: When): ScriptEntry | undefined => byEvent(c, 'HandWon', (t) => has(t, 'when') && t.when === when)[0];

function directionOf(ev: Extract<GameEvent, { t: 'SwapThreeCompleted' }>): 'cw' | 'ccw' | 'opp' {
  const t = ev.transfers[0];
  if (t === undefined) return 'opp';
  const d = (((t.to - t.from) % SEATS) + SEATS) % SEATS;
  return d === 1 ? 'cw' : d === SEATS - 1 ? 'ccw' : 'opp'; // RULESET_sc：顺时针 ＝ 交下家（seat + 1）
}

/** 一个 HandWon 的段：抢杠 / 一炮多响合为一段；其余逐家（荣和或胡 / 自摸 / 花糊） */
function winEntries(ev: Extract<GameEvent, { t: 'HandWon' }>, c: Ctx): ScriptEntry[] {
  const rons = ev.winners.filter((w) => w.from !== null);
  const out: (ScriptEntry | undefined)[] = [];
  const robbed = find(c, 'robbedKan');
  const multi = rons.length === 2 ? find(c, 'ronWinners2') : rons.length === 3 ? find(c, 'ronWinners3') : undefined; // 台本里没有的家数 ⇒ 逐家
  if (rons.length > 0 && c.st.lastKanType !== null && typeOf(rons[0]!.winningTile) === c.st.lastKanType && robbed !== undefined) out.push(robbed);
  else if (multi !== undefined) out.push(multi);
  else for (const _ of rons) out.push(find(c, 'ron'));
  for (const w of ev.winners.filter((x) => x.from === null)) out.push(find(c, typeOf(w.winningTile) >= FLOWER_TYPE_MIN ? 'flowerWin' : 'tsumo'));
  return out.filter((x): x is ScriptEntry => x !== undefined);
}

/** 一个事件的段（改映射状态：杠宣言记牌种，摸牌 / 补摸 / 打牌清空）；flowered ＝ 本步已报过补花 */
function eventEntries(ev: GameEvent, c: Ctx, flowered: boolean): ScriptEntry[] {
  switch (ev.t) {
    case 'TileDiscarded':
      c.st.lastKanType = null;
      return byEvent(c, ev.t, (t) => has(t, 'tileType') && t.tileType === typeOf(ev.tile));
    case 'TileDrawn':
    case 'ReplacementDrawn':
      c.st.lastKanType = null;
      return [];
    case 'MeldCalled':
      return byEvent(c, ev.t, (t) => has(t, 'kind') && t.kind === ev.kind);
    case 'KanDeclared':
      c.st.lastKanType = ev.tile;
      return byEvent(c, ev.t);
    case 'FlowerRevealed':
      return flowered ? [] : byEvent(c, ev.t); // 一步多张补花合并为一次（T-03）
    case 'HandWon':
      c.st.handWon = true;
      return winEntries(ev, c);
    case 'AbortiveDraw':
      return byEvent(c, ev.t, (t) => has(t, 'reason') && t.reason === ev.reason);
    case 'RoundEnded':
      return byEvent(c, ev.t, (t) => has(t, 'continuation') && t.continuation === ev.continuation);
    case 'SwapThreeCompleted':
      return byEvent(c, ev.t, (t) => has(t, 'direction') && t.direction === directionOf(ev));
    case 'VoidSuitDeclared':
      return ev.seat === c.viewer ? byEvent(c, ev.t, (t) => has(t, 'suit') && t.suit === Math.floor(ev.suit / SUIT_SIZE)) : [];
    case 'ExhaustiveDraw':
      return byEvent(c, ev.t, (t) => {
        const want = 'event' in t && t.event === 'ExhaustiveDraw' ? t.handWon?.[c.ruleId] : undefined;
        return want === undefined || want === c.st.handWon;
      });
    case 'RiichiDeclared':
    case 'GameEnded':
      return byEvent(c, ev.t);
    default:
      return [];
  }
}

/**
 * 一步的段（按事件次序；round 步段首加"开局"；未按速度档裁剪）。mapState 每场一份、按步次序调用（含语音关时——抢杠判定跨步）。
 * viewer ＝ "只报本家"的本家座位。
 */
export function stepVoiceSegments(events: readonly GameEvent[], ruleId: SessionRuleId, kind: VoiceStepKind, mapState: VoiceMapState, viewer: number): readonly VoiceSegment[] {
  const c: Ctx = { entries: SCRIPT.filter((x) => x.rules.includes(ruleId)), st: mapState, viewer, ruleId };
  if (kind === 'round') mapState.handWon = false; // 新的一盘（五个规则集都不发 RoundStarted，⑦）
  const out: ScriptEntry[] = kind === 'round' ? c.entries.filter((x) => has(x.trigger, 'step')) : [];
  let flowered = false;
  for (const ev of events) {
    out.push(...eventEntries(ev, c, flowered));
    if (ev.t === 'FlowerRevealed') flowered = true;
  }
  return out.map((x) => ({ key: x.key, priority: x.priority, capClass: kind === 'round' || (has(x.trigger, 'event') && PRE_ROUND.has(x.trigger.event)) ? 'end' : x.priority }));
}
