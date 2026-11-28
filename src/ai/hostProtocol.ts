// src/ai/hostProtocol.ts —— 主线程 ⇄ Worker 决策宿主的边界协议（TASK-024 §1.1-3）
//
// 纯数据，全部类型须结构化克隆安全（INV-D10）：无函数、无 class、无 Map/Set。
// view 只含请求座位自己的 PlayerView（INV-A2）；rngState 不出现在协议里（归宿主）。
// TASK-029：init 增 seatCount（按场抽样覆盖全部座位，viewer 也消耗随机数）；decide 增 roundOrdinal（＝match.history.length，按局解析参数用，不是局面信息）。
// TASK-034（DEC-112 ②，DEC-123）：init 增 difficulty（全桌标量 ∈ [0, 1]，只用于参数解析，不进 decide，不是局面信息；缺失或越界宿主抛错）。
// TASK-042（DEC-112 ②，DEC-145 ▢-2）：init 增 aiVersion（必填，AI_BEHAVIORS 的键；缺失或未知宿主抛错）与 resumeDecisions（可选，按座位索引的
//   已决策次数，长度 ＝ seatCount；缺省 ＝ 全 0 ＝ 新对局）——继续对局时宿主把各座位 ε 流快进到原位置。两者都只用于参数解析/随机流定位，不是局面信息。
// TASK-047（DEC-162，F3）：init 增可选 sampleScope（人格抽样 readDepth 约束的作用域；缺省 ＝ seats，旧调用逐位不变）。
//   seats 只决定宿主替哪些座位决策：人机对局 seats ＝ 全部座位（"自动"托管时宿主替 viewer 决策）、sampleScope ＝ 非 viewer 座位；观战两者都 ＝ 全部座位。
// TASK-055 §1.4：init 增必填 ruleId（规则集；宿主只接受已有 AI 的规则集，其余抛错）。协议形状，不是局面信息。
// TASK-058 §1.6：宿主接受 'macau'（须配港式 aiVersion）；decide 的 view 放宽为 MahjongPlayerView<unknown>（港式 view.ext 为纯数组 / 数字，结构化克隆安全，INV-D10）。
import type { Action } from '../families/mahjong/actions.js';
import type { RuleId } from '../ruleset/registry.js';
import type { MahjongPlayerView } from '../families/mahjong/view.js';
import type { Seat } from '../platform/seat.js';
import type { DecisionTrace } from './decision.js';

export type HostRequest =
  | {
      readonly t: 'init';
      /** 规则集（TASK-055）；宿主对没有 AI 的规则集抛错 */
      readonly ruleId: RuleId;
      readonly matchSeed: number;
      readonly seatCount: number;
      readonly seats: readonly Seat[];
      readonly difficulty: number;
      readonly aiVersion: string;
      readonly resumeDecisions?: readonly number[];
      /** 人格抽样的作用域（⊆ [0, seatCount)、无重复、非空）；缺省 ＝ seats */
      readonly sampleScope?: readonly Seat[];
    }
  | {
      readonly t: 'decide';
      readonly id: number;
      readonly seat: Seat;
      readonly view: MahjongPlayerView<unknown>;
      readonly legalActions: readonly Action[];
      readonly roundOrdinal: number;
    };

export type HostResponse =
  | { readonly t: 'ready' }
  | { readonly t: 'decision'; readonly id: number; readonly seat: Seat; readonly action: Action; readonly trace: DecisionTrace }
  | { readonly t: 'error'; readonly id: number | null; readonly message: string };
