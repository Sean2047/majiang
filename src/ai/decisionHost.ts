// src/ai/decisionHost.ts —— 决策宿主：Worker 内的纯数据请求/应答处理器（TASK-024 §1.1-4）
//
// 持有每座位的 PRNG 状态与本场对手设定；无 class（INV-D10，评审项）、无平台 API。
// TASK-029：载荷由 RandomAgent 换为 decide——阶段 0 用 GATE_PARAMS，阶段 4 起按场抽样人格 + 偏好、按局 resolveParams（opponent.ts）；
// RandomAgent 仍留给 headless/测试/牌谱 v2 重放。
// TASK-042：init 的 aiVersion 决定行为（旧版本的进行中对局按旧行为继续，修 REVIEW-TASK-039 I2）；resumeDecisions[s] ＝ n 时
// 座位 s 的 ε 流从 n 步之后起——浏览器对手 ε 恒启用（包络下限 > 0、readDepth ≥ 1），每次 decide 恒消耗 1 个随机数（decide.ts 头注释）。
// TASK-047：init 的 sampleScope（缺省 ＝ seats）只进 sampleOpponents；替哪些座位决策仍按 seats。
// TASK-055：init 的 ruleId 须为有 AI 的规则集，其余（含缺失）抛错，不回退立直。
// TASK-058 §1.6：有 AI 的规则集增 'macau'（TASK-066 增 'taiwan'，TASK-073 增 'sichuan'，TASK-084 增 'xueliu'）；init 另校验 ruleId 与 aiVersion 的规则集一致（AI_BEHAVIORS 行的 rule，缺省 ＝ 立直），不一致抛错。
// TASK-066 §1.6：有 AI 的规则集增 'taiwan'（须配台式 aiVersion 'tw-066-1'；一致性校验同上，不改）。
import type { Seat } from '../platform/seat.js';
import { decide } from './decide.js';
import { assertDifficulty } from './difficulty.js';
import { createSampledAiSelector, paramsCache, sampleOpponents, type SampledSeatContext } from './opponent.js';
import type { ResolvedParams } from './params.js';
import { aiBehaviorOf } from './params.js';
import { advanceRandom, epsilonSeed } from './rng.js';
import type { HostRequest, HostResponse } from './hostProtocol.js';
import type { Action } from '../families/mahjong/actions.js';
import type { MahjongPlayerView } from '../families/mahjong/view.js';
import type { Selector } from '../ruleset/riichi/mappings.js';

/** 与宿主逐决策等价的同步对手：牌谱 v3 重放、同步路径对照用（改动对手行为须同步递增 AI_VERSION） */
export function createOpponentSelector(matchSeed: number, seat: Seat, ctx: SampledSeatContext): Selector<MahjongPlayerView<unknown>, Action> {
  return createSampledAiSelector(matchSeed, seat, ctx);
}

/** aiVersion 缺失/非字符串/未知 ⇒ 抛错（与 difficulty 同口径：不落到缺省值） */
function assertAiVersion(v: unknown): asserts v is string {
  if (typeof v !== 'string') throw new Error(`decisionHost: aiVersion must be a string, got ${String(v)}`);
  aiBehaviorOf(v);
}

/** 有 AI 的规则集（港式 AI v0 自 TASK-058 接入；台式 AI v0 自 TASK-066 接入） */
const AI_RULE_IDS: readonly string[] = ['riichi', 'macau', 'taiwan', 'sichuan', 'xueliu'];

/** ruleId 缺失 / 没有 AI ⇒ 抛错（文本含规则集名） */
function assertAiRuleId(v: unknown): void {
  if (typeof v !== 'string' || !AI_RULE_IDS.includes(v)) throw new Error(`decisionHost: 该规则集的 AI 尚未实现（ruleId ${JSON.stringify(v)}）`);
}

/** resumeDecisions：缺省 ⇒ 全 0；长度 ≠ seatCount 或含负数/非整数 ⇒ 抛错 */
function resumeCounts(v: unknown, seatCount: number): readonly number[] {
  if (v === undefined) return Array.from({ length: seatCount }, () => 0);
  if (!Array.isArray(v) || v.length !== seatCount) throw new Error(`decisionHost: resumeDecisions must be an array of length ${seatCount}`);
  if (!v.every((n) => Number.isInteger(n) && n >= 0)) throw new Error(`decisionHost: resumeDecisions must be non-negative integers, got ${JSON.stringify(v)}`);
  return v as number[];
}

/** sampleScope：缺省 ⇒ seats；须为 [0, seatCount) 内互不相同的整数、至少一个，否则抛错 */
function scopeOf(v: unknown, seats: readonly Seat[], seatCount: number): readonly Seat[] {
  if (v === undefined) return seats;
  const ok = Array.isArray(v) && v.length >= 1 && v.every((s) => Number.isInteger(s) && s >= 0 && s < seatCount) && new Set(v).size === v.length;
  if (!ok) throw new Error(`decisionHost: sampleScope must be distinct seats in [0, ${seatCount}), got ${JSON.stringify(v)}`);
  return v as Seat[];
}

/** ruleId 与 aiVersion 所属规则集须一致（TASK-058 §1.6）：例 ruleId 'macau' 配 's7-041-1'、ruleId 'riichi' 配 'hk-058-1' 都拒绝 */
function assertRuleMatchesVersion(ruleId: string, aiVersion: string): void {
  const rule = aiBehaviorOf(aiVersion).rule ?? 'riichi';
  if (rule !== ruleId) throw new Error(`decisionHost: ruleId ${JSON.stringify(ruleId)} 与 aiVersion ${JSON.stringify(aiVersion)}（规则集 ${rule}）不一致`);
}

export interface DecisionHost {
  handle(req: HostRequest): HostResponse;
}

interface SeatState {
  rngState: number;
  readonly paramsAt: (roundOrdinal: number) => ResolvedParams;
}

export function createDecisionHost(): DecisionHost {
  let seats = new Map<Seat, SeatState>();
  return {
    handle(req: HostRequest): HostResponse {
      if (req.t === 'init') {
        // 替换旧表：一个 Worker 可先后服务多场。difficulty / aiVersion 缺失也拒绝（不落到 sampleOpponents 的缺省值，TASK-034/042）
        assertAiRuleId(req.ruleId);
        assertDifficulty(req.difficulty);
        assertAiVersion(req.aiVersion);
        assertRuleMatchesVersion(req.ruleId, req.aiVersion);
        const done = resumeCounts(req.resumeDecisions, req.seatCount);
        const scope = scopeOf(req.sampleScope, req.seats, req.seatCount);
        const table = sampleOpponents(req.matchSeed, req.seatCount, scope, req.difficulty, req.aiVersion);
        const start = (seat: Seat): number => advanceRandom(epsilonSeed(req.matchSeed, seat), done[seat]);
        seats = new Map(req.seats.map((seat) => [seat, { rngState: start(seat), paramsAt: paramsCache(table, seat) }]));
        return { t: 'ready' };
      }
      // W6①（DEC-112）：roundOrdinal 驱动按局抖动，非法值会静默解析出另一套参数——宿主边界上拒绝
      if (!Number.isInteger(req.roundOrdinal) || req.roundOrdinal < 0) throw new Error(`decisionHost: roundOrdinal must be a non-negative integer, got ${req.roundOrdinal}`);
      const s = seats.get(req.seat);
      if (s === undefined) throw new Error(`decisionHost: seat ${req.seat} not initialised`);
      // 不得跳过任何到达这里的决策点，包括 legalActions.length === 1：同步路径（createOpponentSelector）
      // 在这些点也经 decide（round.ts stepRound 对每个决策座位都询问）；ε 启用时每次 decide 消耗 1 个随机数，跳过则其后每个决策错位。
      const d = decide(req.view, req.legalActions, s.paramsAt(req.roundOrdinal), s.rngState);
      s.rngState = d.rngState;
      return { t: 'decision', id: req.id, seat: req.seat, action: d.action, trace: d.trace };
    },
  };
}
