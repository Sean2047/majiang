// src/ai/decide.ts —— 同步决策核心 + Baseline 规则（TASK-025 §1.4；AI_DESIGN AI-9.3，DEC-089 ④/DEC-091）
//
// decide 是同步纯函数：同输入恒同输出（INV-B1），无模块级可变状态、无计时、无随机。
// readDepth 1 加 C 层 exposure 轴（惩罚项）；readDepth 2 加筋/壁（TASK-028 §1.4）；B 层 value 轴与立直决策（commitThreshold，§1.3）。
// TASK-028b/028d：foldThreshold 启用时 D 层（威胁门控 + 逐候选押し引き）可改打他牌（'fold'），callThreshold 启用时响应窗口里可 Pon/Chi（'call'）；缺省/null ＝ 不弃攻、不鸣（现行行为）。
// 其余规则优先序不变（恒和优先）；commitThreshold=0 时门清听牌即立直（现行硬规则）。
// Baseline（readDepth 0）不消耗随机数：ε=0、平局规则确定，rngState 原样返回。
// TASK-029：ε（epsilon > 0 ∧ readDepth ≥ 1 时每次 decide 恒消耗 1 个随机数，只作用于 argmax 弃牌）与牌型偏好（只在 shantenAfter 相同的候选间重排，INV-B8 3 级自校验）；两者缺省时行为逐位不变。
// TASK-037：discardModel 'ev' 时弃牌候选三轴换点数口径（ev.ts），平局先比 A 层 progress；立直判定仍读现行 value 口径；与 foldThreshold 互斥（抛错）。缺省 'linear' 逐位不变。
// TASK-038：入口校验 discardModel/tableSet 取值与互斥（assertParamsShape）；ev 按 tableSet 选表组（tableSet.ts）。
// TASK-058：按 params.rule 取规则工具包（ruleKit.ts；缺省 ＝ RIICHI_KIT，即现行函数本身，立直逐位不变；'macau' ＝ macau/kit.ts）——
//   分解口径、B 层 value、鸣牌可否、鸣后禁打由工具包给出；港式另有 A 层门槛修正（hanGate 缺省开）。'macau' 与 discardModel 'ev' 互斥（抛错）。
// TASK-066：'taiwan' ＝ taiwan/kit.ts（progress 不在 6 处夹取：kit.shantenCap 10）；与 ev、foldThreshold 互斥同港式。
// TASK-073：'sichuan' ＝ sichuan/kit.ts——A 层走定缺修正（kit.voidCorrection）、C 层他家定缺门安全（kit.safeAgainst）、
//   局前两步（kit.collect，rule 'collect'）与最小开杠（kit.kan，rule 'kan'）排在恒和之后、弃牌之前；四个字段缺省时不进入（立直 / 港 / 台逐位不变）。
// TASK-084：'xueliu' ＝ xueliu/kit.ts（川式工具包展开 + 锁牌家开杠 + kit.oppState 锁牌对手按立直档）；oppState 缺省时不进入（其余规则集逐位不变）。
// 规则优先序：恒和 →（川式：局前两步 → 开杠）→ 弃牌（取 progress 最大；门清听牌则立直；D 层可改为弃攻）→ 响应窗口鸣牌（仅 Pon/Chi，门槛见 call.ts）→ Pass（永不杠/宣九种九牌）→ fallback。

import { Action } from '../families/mahjong/actions.js';
import { MahjongPlayerView } from '../families/mahjong/view.js';
import { isRedTileId, typeOf } from '../families/mahjong/types.js';
import { Selector } from '../ruleset/riichi/mappings.js';
import { remainingCounts } from '../families/mahjong/view.js';
import { Seat } from '../platform/seat.js';
import type { Axes, Candidate, Decision, DecisionRule } from './decision.js';
import { isEnabled, type ResolvedParams } from './params.js';
import { evaluateEfficiency, progressOf, remainingTotal } from './efficiency.js';
import { exposureOf } from './danger.js';
import { DANGER_MODEL_V0, DANGER_MODEL_V1, type DangerModel } from './dangerTable.v1.js';
import type { OppState } from './dangerTable.js';
import { attackOf, kOf, riskOf, threatOf } from './fold.js';
import { isCallAction, pickCall, progressAfterCall, progressNow } from './call.js';
import { handAfterDiscard } from './value.js';
import { RIICHI_KIT, type RuleKit } from './ruleKit.js';
import { MACAU_KIT } from './macau/kit.js';
import { TAIWAN_KIT } from './taiwan/kit.js';
import { SICHUAN_KIT } from './sichuan/kit.js';
import { XUELIU_KIT } from './xueliu/kit.js';
import { affinity, reordersDiscards, shapeAfterDiscard } from './preference.js';
import { epsilonSeed, nextRandom } from './rng.js';
import { evAxes, evInputs } from './ev.js';
import { generatedTableSet, isTableSetName } from './tableSet.js';

type DiscardAction = Extract<Action, { t: 'Discard' }>;

const ZERO_AXES: Axes = { progress: 0, value: 0, exposure: 0, urgency: 0 };

/** exposure 是惩罚项（TASK-027 §1.2、AI_DESIGN v0.1g）：越危险得分越低；其余三轴为加分项 */
function dot(w: ResolvedParams['w'], a: Axes): number {
  return w.progress * a.progress + w.value * a.value - w.exposure * a.exposure + w.urgency * a.urgency;
}

/** 立直增益 → 阈值的换算系数：阈值 = TAU_SCALE × commitThreshold（v0 手工，TD-A46） */
export const TAU_SCALE = 0.4;

/** 规则工具包（TASK-058 §1.1） */
function kitOf(params: ResolvedParams): RuleKit {
  return params.rule === 'macau' ? MACAU_KIT : params.rule === 'taiwan' ? TAIWAN_KIT : params.rule === 'sichuan' ? SICHUAN_KIT : params.rule === 'xueliu' ? XUELIU_KIT : RIICHI_KIT;
}

/**
 * A 层结果按牌种索引（摸牌后手牌之外的异常情形取 0，不抛）。shantenAfter 为门槛修正后的向听（progress、偏好资格、INV-B8 用）；
 * valueShanten 为修正前的真实向听（B 层求值用：听牌就按听牌精确求值）。立直工具包无修正，两者相同。
 */
type EffOf = (tile: number) => { progress: number; shantenAfter: number; ukeire: number; valueShanten: number };

function discardEfficiency(view: MahjongPlayerView<unknown>, params: ResolvedParams, kit: RuleKit): EffOf {
  const sum = kit.voidCorrection ? kit.voidCorrection.remainingTotal(view) : remainingTotal(view);
  const raw = kit.voidCorrection ? kit.voidCorrection.discards(view) : evaluateEfficiency(view, kit.handOptions);
  const gated = kit.gate && params.hanGate !== false ? kit.gate(view, raw) : raw;
  const byType = new Map(gated.map((e, i) => [e.tile, { progress: progressOf(e, sum, kit.shantenCap), shantenAfter: e.shantenAfter, ukeire: e.ukeire, valueShanten: raw[i].shantenAfter }]));
  return (tile) => byType.get(typeOf(tile)) ?? { progress: 0, shantenAfter: Number.POSITIVE_INFINITY, ukeire: 0, valueShanten: Number.POSITIVE_INFINITY };
}

function evOn(params: ResolvedParams): boolean {
  return params.discardModel === 'ev';
}

/** B 层只在 w.value > 0 或（立直决策启用 ∧ readDepth ≥ 1）时计算，否则 value ≡ 0（行为与成本均不变）；ev 恒计算（G 需要 E[base]） */
function valueLayerOn(params: ResolvedParams): boolean {
  return evOn(params) || params.w.value > 0 || (params.commitThreshold > 0 && params.readDepth >= 1);
}

/** C 层危险度表选择（params.dangerModel：缺省/0 ＝ v0，1 ＝ v1） */
function dangerModelOf(params: ResolvedParams): DangerModel {
  return params.dangerModel === 1 ? DANGER_MODEL_V1 : DANGER_MODEL_V0;
}

function discardAxes(view: MahjongPlayerView<unknown>, a: DiscardAction, params: ResolvedParams, eff: EffOf, remaining: Int8Array | undefined, kit: RuleKit): Axes {
  const e = eff(a.tile);
  if (evOn(params)) return evAxes(evInputs(view, a.tile, e, params.readDepth, remaining, dangerModelOf(params), generatedTableSet(params.tableSet)));
  const safe = kit.safeAgainst ? (opp: Seat, t: number): boolean => kit.safeAgainst!(view, opp, t) : undefined;
  const oppState = kit.oppState && params.lockedAsRiichi !== false ? (opp: Seat): OppState | null => kit.oppState!(view, opp) : undefined; // lockedAsRiichi false ＝ 生效扫描"关"臂
  const exposure = params.readDepth >= 1 ? exposureOf(view, typeOf(a.tile), params.readDepth, remaining, dangerModelOf(params), safe, oppState) : 0; // readDepth 0：danger ≡ 0（AI_DESIGN AI-2.3）
  const value = valueLayerOn(params) ? kit.valueOfHand(view, handAfterDiscard(view, a.tile), a.riichi, e.valueShanten) : 0;
  return { ...ZERO_AXES, progress: e.progress, value, exposure };
}

/** 鸣牌启用（需要 C 层输入，readDepth 0 恒不鸣，AI-9.3） */
function callOn(params: ResolvedParams): boolean {
  return params.readDepth >= 1 && isEnabled(params.callThreshold);
}

function foldOn(params: ResolvedParams): boolean {
  return params.readDepth >= 1 && isEnabled(params.foldThreshold);
}

/** 响应窗口候选的 progress 轴（仅鸣牌启用时）：Pass ＝ 不鸣的 progress，Pon/Chi ＝ 鸣后的 progress */
function respondAxes(view: MahjongPlayerView<unknown>, action: Action, params: ResolvedParams, now: () => number, kit: RuleKit): Axes {
  if (!callOn(params)) return ZERO_AXES;
  if (action.t === 'Pass') return { ...ZERO_AXES, progress: now() };
  return isCallAction(action) ? { ...ZERO_AXES, progress: progressAfterCall(view, action, kit) } : ZERO_AXES;
}

function buildCandidates(view: MahjongPlayerView<unknown>, legalActions: readonly Action[], params: ResolvedParams, remaining: Int8Array | undefined, eff: EffOf | null, kit: RuleKit): Candidate[] {
  let passProgress: number | null = null;
  const now = (): number => (passProgress ??= legalActions.some(isCallAction) ? progressNow(view, kit) : 0);
  return legalActions.map((action) => {
    const axes: Axes = action.t === 'Discard' && eff ? discardAxes(view, action, params, eff, remaining, kit) : respondAxes(view, action, params, now, kit);
    return { action, axes, score: dot(params.w, axes) };
  });
}

/** 确定性平局：非赤牌优先，再 TileId 小者（不用 rngState） */
function compareDiscards(a: DiscardAction, b: DiscardAction): number {
  return Number(isRedTileId(a.tile)) - Number(isRedTileId(b.tile)) || a.tile - b.tile;
}

/** score 相等时的比较器（< 0 ⇒ a 优先） */
type Tie = (a: Candidate, b: Candidate) => number;

const linearTie: Tie = (a, b) => compareDiscards(a.action as DiscardAction, b.action as DiscardAction);

/** ev 的平局（TASK-037 §1.2）：同一 T1 桶内 P 相同，先比 A 层 progress（高者优先）再 compareDiscards；linear 不变 */
function tieOf(params: ResolvedParams, eff: EffOf | null): Tie {
  if (!evOn(params) || !eff) return linearTie;
  return (a, b) => {
    const pa = eff((a.action as DiscardAction).tile).progress;
    const pb = eff((b.action as DiscardAction).tile).progress;
    return pa !== pb ? pb - pa : linearTie(a, b);
  };
}

function indexOfBest(cands: readonly Candidate[], indices: readonly number[], tie: Tie = linearTie): number {
  let best = indices[0];
  for (const i of indices) {
    const c = cands[i];
    const b = cands[best];
    if (c.score !== b.score ? c.score > b.score : tie(c, b) < 0) best = i;
  }
  return best;
}

/** 立直判定用的 value（TASK-037 §1.3）：恒为现行口径 valueOfDiscard（E[base]/2000，荣和）——linear 即 axes.value，ev 按需重算 */
function commitValueOf(view: MahjongPlayerView<unknown>, c: Candidate, params: ResolvedParams, eff: EffOf | null): number {
  if (!evOn(params) || !eff) return c.axes.value;
  const a = c.action as DiscardAction;
  return valueLayerOn(params) ? RIICHI_KIT.valueOfHand(view, handAfterDiscard(view, a.tile), a.riichi, eff(a.tile).valueShanten) : 0; // ev 只在立直（港式与 ev 互斥）
}

/**
 * 规则 2：先在非立直变体里取 score 最大者定牌种，若该牌种有立直变体：
 * commitThreshold=0 或 readDepth 0 → 取立直变体（门清听牌即立直）；否则立直 ⟺ value 增益 ≥ TAU_SCALE × commitThreshold，否则默听（'dama'）。
 * 支配规则（偏离 §1.3 字面，见 TASK-028 §7）：默听 value = 0（无役/待牌已绝）时不可能靠默听和牌，立直恒不劣 → 立直，与阈值无关。
 */
function pickDiscard(view: MahjongPlayerView<unknown>, cands: readonly Candidate[], params: ResolvedParams, eff: EffOf | null): { index: number; rule: DecisionRule } {
  const plain: number[] = [];
  cands.forEach((c, i) => {
    if (c.action.t === 'Discard' && !c.action.riichi) plain.push(i);
  });
  // 立直中只有摸切、L 只给 riichi:false；若 L 只给了 riichi:true 变体则退化为在全部 Discard 里取
  const pool = plain.length > 0 ? plain : cands.flatMap((c, i) => (c.action.t === 'Discard' ? [i] : []));
  const tie = tieOf(params, eff);
  const top0 = indexOfBest(cands, pool, tie);
  const top = preferenceOn(params) && eff ? preferTop(view, cands, pool, top0, params, eff, tie) : top0;
  const topType = typeOf((cands[top].action as DiscardAction).tile);
  const riichiVariants: number[] = [];
  cands.forEach((c, i) => {
    if (c.action.t === 'Discard' && c.action.riichi && typeOf(c.action.tile) === topType) riichiVariants.push(i);
  });
  if (riichiVariants.length === 0) return { index: top, rule: 'discard' };
  const best = indexOfBest(cands, riichiVariants, tie);
  if (plain.length === 0 || !(params.commitThreshold > 0) || params.readDepth < 1) return { index: best, rule: 'riichi' };
  const dama = commitValueOf(view, cands[top], params, eff);
  const gain = commitValueOf(view, cands[best], params, eff) - dama;
  return dama <= 0 || gain >= TAU_SCALE * params.commitThreshold ? { index: best, rule: 'riichi' } : { index: top, rule: 'dama' };
}

function preferenceOn(params: ResolvedParams): boolean {
  const p = params.preference;
  return p !== undefined && p.strength > 0 && reordersDiscards(p.kind);
}

/** 偏好容差（AI_DESIGN AI-5.4 preferenceTolerance，默认 0）：偏好只在 shantenAfter 与不加偏好时的选择相同的候选间生效 */
export const PREFERENCE_TOLERANCE = 0;

/** 偏好重排的候选资格（TASK-029 §1.5 + TASK-039 §1.3）：向听与 top0 相差 ≤ 容差；ev 下另须 exposure ≤ top0 的（linear 不看 exposure） */
export function preferenceAdmits(ev: boolean, top0: { readonly shantenAfter: number; readonly exposure: number }, c: { readonly shantenAfter: number; readonly exposure: number }): boolean {
  if (Math.abs(c.shantenAfter - top0.shantenAfter) > PREFERENCE_TOLERANCE) return false;
  return !ev || c.exposure <= top0.exposure;
}

/**
 * 牌型偏好重排（TASK-029 §1.5）：在 shantenAfter 与 top0（不加偏好时的选择）相差 ≤ PREFERENCE_TOLERANCE 的候选里，
 * 取 score + strength·affinity(打出后的手) 最大者（平局 compareDiscards）。
 * [INV-B8 3 级] 所选 shantenAfter 必须等于 top0 的，否则抛错——过滤已在构造上保证该等式，抛错即实现缺陷，不是可恢复路径。
 * TASK-039 §1.3（ev 下）：候选另须 exposure ≤ top0 的（偏好只在不更危险的牌之间改选），平局用 ev 规则（tie）；
 * 所选 exposure > top0 的 ⇒ 抛错（同 INV-B8 手法的缺陷探针，不新增不变量编号）。linear 不变。
 */
function preferTop(view: MahjongPlayerView<unknown>, cands: readonly Candidate[], pool: readonly number[], top0: number, params: ResolvedParams, eff: EffOf, tie: Tie): number {
  const pref = params.preference as NonNullable<ResolvedParams['preference']>;
  const tileOf = (i: number): number => (cands[i].action as DiscardAction).tile;
  const s0 = eff(tileOf(top0)).shantenAfter;
  const ev = evOn(params);
  const x0 = cands[top0].axes.exposure;
  const ref = { shantenAfter: s0, exposure: x0 };
  const breaksTie = (i: number, b: number): boolean => (ev ? tie(cands[i], cands[b]) < 0 : compareDiscards(cands[i].action as DiscardAction, cands[b].action as DiscardAction) < 0);
  const byType = new Map<number, number>();
  const adjusted = (i: number): number => {
    const t = typeOf(tileOf(i));
    let a = byType.get(t);
    if (a === undefined) byType.set(t, (a = affinity(pref.kind, shapeAfterDiscard(view.ownHand, view.ownMelds, tileOf(i)))));
    return cands[i].score + pref.strength * a;
  };
  let best = top0;
  let bestScore = adjusted(top0);
  for (const i of pool) {
    if (!preferenceAdmits(ev, ref, { shantenAfter: eff(tileOf(i)).shantenAfter, exposure: cands[i].axes.exposure })) continue;
    const sc = adjusted(i);
    if (sc > bestScore || (sc === bestScore && breaksTie(i, best))) {
      best = i;
      bestScore = sc;
    }
  }
  if (eff(tileOf(best)).shantenAfter !== s0) throw new Error(`INV-B8: preference ${pref.kind} chose shantenAfter ${eff(tileOf(best)).shantenAfter} ≠ ${s0}`);
  if (ev && cands[best].axes.exposure > x0) throw new Error(`TASK-039 §1.3: preference ${pref.kind} chose exposure ${cands[best].axes.exposure} > ${x0} under ev`);
  return best;
}

/** ε 的替代弃牌：score 第二名的非立直弃牌（与所选不同牌种；无则 -1） */
function secondBest(cands: readonly Candidate[], chosen: number, tie: Tie): number {
  const t = typeOf((cands[chosen].action as DiscardAction).tile);
  const others = cands.flatMap((c, i) => (c.action.t === 'Discard' && !c.action.riichi && typeOf(c.action.tile) !== t ? [i] : []));
  return others.length > 0 ? indexOfBest(cands, others, tie) : -1;
}

function epsilonOn(params: ResolvedParams): boolean {
  return params.readDepth >= 1 && isEnabled(params.epsilon) && params.epsilon > 0;
}

/**
 * D 层（TASK-028d §1.3）：门控（threatOf，或 foldGate 'always'）通过且未立直时，对非立直候选按牌种去重（取 compareDiscards 较小者代表），
 * 选 argmax(attack_j − k·risk_j)，k ＝ kOf(foldThreshold)；平局取 progress 高者、再 compareDiscards。
 * 与 pickDiscard 衔接：所选牌种 ＝ pick 的牌种 ⇒ 原样返回 pick（保留立直/默听判定）；否则返回所选非立直变体，rule='fold'。
 * 排序只读 attack/risk，不读 Candidate.score/axes.exposure（§1.4）。
 */
function foldCheck(view: MahjongPlayerView<unknown>, cands: readonly Candidate[], params: ResolvedParams, remaining: Int8Array | undefined, eff: EffOf | null, pick: { index: number; rule: DecisionRule }): { index: number; rule: DecisionRule } {
  const chosen = cands[pick.index].action;
  if (!foldOn(params) || chosen.t !== 'Discard' || !eff || view.riichi[view.seat].declared) return pick;
  if (params.foldGate !== 'always' && !threatOf(view)) return pick;
  const byType = new Map<number, number>();
  cands.forEach((c, i) => {
    if (c.action.t !== 'Discard' || c.action.riichi) return;
    const t = typeOf(c.action.tile);
    const rep = byType.get(t);
    if (rep === undefined || compareDiscards(c.action, cands[rep].action as DiscardAction) < 0) byType.set(t, i);
  });
  if (byType.size === 0) return pick;
  const k = kOf(params.foldThreshold as number);
  let best = -1;
  let bestNet = 0;
  for (const i of byType.values()) {
    const tile = (cands[i].action as DiscardAction).tile;
    const net = attackOf(view, tile, eff(tile)) - k * riskOf(view, typeOf(tile), params.readDepth, remaining, dangerModelOf(params));
    const better =
      best < 0 ||
      (net !== bestNet ? net > bestNet : cands[i].axes.progress !== cands[best].axes.progress ? cands[i].axes.progress > cands[best].axes.progress : compareDiscards(cands[i].action as DiscardAction, cands[best].action as DiscardAction) < 0);
    if (better) {
      best = i;
      bestNet = net;
    }
  }
  return typeOf((cands[best].action as DiscardAction).tile) === typeOf(chosen.tile) ? pick : { index: best, rule: 'fold' };
}

function select(view: MahjongPlayerView<unknown>, cands: readonly Candidate[], params: ResolvedParams, remaining: Int8Array | undefined, eff: EffOf | null, kit: RuleKit): { index: number; rule: DecisionRule } {
  const win = cands.findIndex((c) => c.action.t === 'Tsumo' || c.action.t === 'Ron');
  if (win >= 0) return { index: win, rule: 'win' };
  const legal = kit.collect || kit.kan ? cands.map((c) => c.action) : [];
  if (kit.collect && legal.some((a) => a.t === 'SwapThree' || a.t === 'DeclareVoid')) {
    const i = kit.collect(view, legal);
    if (i >= 0) return { index: i, rule: 'collect' };
  }
  if (kit.kan && legal.some((a) => a.t === 'Kan')) {
    const i = kit.kan(view, legal);
    if (i >= 0) return { index: i, rule: 'kan' };
  }
  if (cands.some((c) => c.action.t === 'Discard')) return foldCheck(view, cands, params, remaining, eff, pickDiscard(view, cands, params, eff));
  if (callOn(params)) {
    const call = pickCall(view, cands, params.callThreshold as number, kit);
    if (call >= 0) return { index: call, rule: 'call' };
  }
  const pass = cands.findIndex((c) => c.action.t === 'Pass');
  if (pass >= 0) return { index: pass, rule: 'pass' };
  return { index: 0, rule: 'fallback' };
}

const DISCARD_MODELS: readonly unknown[] = [undefined, 'linear', 'ev'];
const RULES: readonly unknown[] = [undefined, 'macau', 'taiwan', 'sichuan', 'xueliu'];

/** 入口校验（TASK-038 §1.4；REVIEW-TASK-037 I2）：取值不在允许集合 / 互斥组合 ⇒ 抛错。表组未生成在选表时抛错（tableSet.ts） */
export function assertParamsShape(params: ResolvedParams): void {
  if (params.readDepth > 2) throw new Error(`readDepth ${params.readDepth} not implemented before S6`);
  if (!DISCARD_MODELS.includes(params.discardModel)) throw new Error(`discardModel ${JSON.stringify(params.discardModel)} 不在 linear/ev 之内（TASK-038 §1.4）`);
  if (params.tableSet !== undefined && !isTableSetName(params.tableSet)) throw new Error(`tableSet ${JSON.stringify(params.tableSet)} 不在 default/b1/b2/b3/b3r 之内（TASK-038 §1.4）`);
  if (evOn(params) && isEnabled(params.foldThreshold)) throw new Error('discardModel ev 与 foldThreshold 互斥（TASK-037 §1.5）');
  if (!RULES.includes(params.rule)) throw new Error(`rule ${JSON.stringify(params.rule)} 不在 立直（缺省）/macau/taiwan/sichuan/xueliu 之内（TASK-058 §1.1，TASK-066 §1.1，TASK-073 §1.1，TASK-084 §1.1）`);
  if (params.rule === 'macau' && evOn(params)) throw new Error('rule macau 与 discardModel ev 互斥：港式 v0 只用线性模型（TASK-058 ▢-3）');
  if (params.rule === 'macau' && isEnabled(params.foldThreshold)) throw new Error('rule macau 与 foldThreshold 互斥：D 层按立直口径读视图（REVIEW-TASK-058 I6，TASK-058b ▢-7）');
  if (params.rule === 'taiwan' && evOn(params)) throw new Error('rule taiwan 与 discardModel ev 互斥：台式 v0 只用线性模型（TASK-066 §1.1）');
  if (params.rule === 'taiwan' && isEnabled(params.foldThreshold)) throw new Error('rule taiwan 与 foldThreshold 互斥：D 层按立直口径读视图（TASK-066 §1.1）');
  if (params.rule === 'sichuan' && evOn(params)) throw new Error('rule sichuan 与 discardModel ev 互斥：川式 v0 只用线性模型（TASK-073 §1.1）');
  if (params.rule === 'sichuan' && isEnabled(params.foldThreshold)) throw new Error('rule sichuan 与 foldThreshold 互斥：D 层按立直口径读视图（TASK-073 §1.1）');
  if (params.rule === 'xueliu' && evOn(params)) throw new Error('rule xueliu 与 discardModel ev 互斥：血流 v0 只用线性模型（TASK-084 §1.1）');
  if (params.rule === 'xueliu' && isEnabled(params.foldThreshold)) throw new Error('rule xueliu 与 foldThreshold 互斥：D 层按立直口径读视图（TASK-084 §1.1）');
  if (params.tableSet === undefined || params.tableSet === 'default') return;
  if (!evOn(params)) throw new Error(`tableSet ${params.tableSet} 只供 discardModel ev（TASK-038 §1.4）`);
  if (params.dangerModel !== undefined) throw new Error(`tableSet ${params.tableSet} 与 dangerModel 互斥：T2 由表组给出（TASK-038 §1.4）`);
}

export function decide(
  view: MahjongPlayerView<unknown>,
  legalActions: readonly Action[],
  params: ResolvedParams,
  rngState: number,
): Decision {
  assertParamsShape(params);
  const hasDiscard = legalActions.some((a) => a.t === 'Discard');
  const remaining = params.readDepth >= 2 && hasDiscard ? remainingCounts(view) : undefined;
  const kit = kitOf(params);
  const eff = hasDiscard ? discardEfficiency(view, params, kit) : null; // A 层只算一次，候选构造与 D 层共用
  const candidates = buildCandidates(view, legalActions, params, remaining, eff, kit);
  let { index, rule } = select(view, candidates, params, remaining, eff, kit);
  let nextState = rngState;
  if (epsilonOn(params)) {
    // 恒消耗 1 个（无论是否弃牌决策）：同步路径与宿主路径的决策点对齐（decisionHost 不跳过任何决策点）
    const r = nextRandom(rngState);
    nextState = r.state;
    const alt = rule === 'discard' && r.value < (params.epsilon as number) ? secondBest(candidates, index, tieOf(params, eff)) : -1;
    if (alt >= 0) {
      index = alt;
      rule = 'epsilon';
    }
  }
  return {
    action: candidates[index].action,
    trace: { kind: 'ai', readDepth: params.readDepth, rule, candidates, chosen: index },
    rngState: nextState,
  };
}

/**
 * 同步 Selector 薄壳：闭包持有 rngState。Baseline 下 rngState 恒不变，仍经 decide 以保证
 * "同步路径 ≡ 宿主路径"在 TASK-030 接入 Worker 时成立。本任务不导出到 ai/index.ts。
 */
export function createAiSelector(matchSeed: number, seat: Seat, params: ResolvedParams): Selector<MahjongPlayerView<unknown>, Action> {
  let rngState = epsilonSeed(matchSeed, seat); // ε 流（TASK-029 §1.4；不启用 ε 时不消耗，原 seedRandomState 亦从未被消耗）
  return (view, legalActions) => {
    const d = decide(view, legalActions, params, rngState);
    rngState = d.rngState;
    return d.action;
  };
}
