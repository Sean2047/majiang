// src/ai/ruleKit.ts —— 规则工具包（TASK-058 §1.2，DEC-215 ▢-2）
//
// 决策骨架（decide：恒和 → 弃牌 → 鸣牌 → Pass）只经下列入口接触规则；按 ResolvedParams.rule 取工具包（decide.ts kitOf）。
// 立直工具包的成员就是现行函数本身（value.ts valueOfHand、立直食替、有役判断），不是复制品——立直路径由构造保证逐位不变。
// 港式工具包在 macau/kit.ts（本文件不 import 它：避免依赖环，INV 见 .dependency-cruiser no-circular）。
// 台式工具包在 taiwan/kit.ts（TASK-066，第三个实现；同样不被本文件 import）。
// M1：两个实现（立直、港式）才抽接口；不为台 / 川预设字段。shantenCap 是有两种取值（缺省 6 / 台式 10）才加的字段（TASK-066 §1.4）；仍不抽值层基类。
// 川式工具包在 sichuan/kit.ts（TASK-073，第四个实现；同样不被本文件 import）。voidCorrection / safeAgainst / collect / kan 四个可选字段各只有川式一个实现，
// 是决策骨架上的可选分支（缺省 ＝ 立直 / 港 / 台现行路径），不抽基类、不拆 decide 骨架（TASK-073 §1.2）。
// 血流工具包在 xueliu/kit.ts（TASK-084，川式工具包展开 + 两处）：oppState 可选字段只有血流一个实现，同上法（M1）。

import type { Action } from '../families/mahjong/actions.js';
import type { Seat } from '../platform/seat.js';
import type { DecomposeOptions } from '../families/mahjong/decompose.js';
import type { Meld } from '../families/mahjong/state.js';
import { Suit, TileId, TileType, isTerminalOrHonor, suitOf, typeOf } from '../families/mahjong/types.js';
import type { MahjongPlayerView } from '../families/mahjong/view.js';
import { kuikaeForbiddenTypes } from '../ruleset/riichi/calls.js';
import { DEFAULT_RULE_CONFIG } from '../ruleset/riichi/types.js';
import type { DiscardEfficiency } from './efficiency.js';
import type { OppState } from './dangerTable.js';
import { valueOfHand } from './value.js';

export type CallAction = Extract<Action, { t: 'Pon' | 'Chi' }>;

export interface RuleKit {
  /** A 层与鸣牌估算用的分解口径（立直 undefined ＝ decompose 缺省；港式七对 allowQuad） */
  readonly handOptions: DecomposeOptions | undefined;
  /** B 层：一手（13 张等价）牌的 value ∈ [0,1]，签名同 value.ts valueOfHand */
  readonly valueOfHand: (view: MahjongPlayerView<unknown>, hand: readonly TileId[], riichi: boolean, shantenAfter: number, tsumo?: boolean) => number;
  /** 鸣牌可否（meld ＝ 该鸣牌形成的新副露） */
  readonly callAllowed: (view: MahjongPlayerView<unknown>, action: CallAction, meld: Meld) => boolean;
  /** 鸣后禁打的牌种 */
  readonly forbiddenAfterCall: (meld: Meld) => readonly TileType[];
  /** A 层结果修正（只港式有：门槛修正 §1.4）；立直缺省 */
  readonly gate?: (view: MahjongPlayerView<unknown>, effs: readonly DiscardEfficiency[]) => DiscardEfficiency[];
  /** progress 的向听夹取上限（TASK-066 §1.4）：缺省 ＝ MAX_SHANTEN_BUCKET（6，立直 / 港式现行）；台式 2 × TAIWAN_SET_COUNT（10） */
  readonly shantenCap?: number;
  /** A 层定缺修正（TASK-073 §1.3，只川式）：给出时打牌候选 / 不鸣时口径 / 进张分母一律走它，替代 evaluateEfficiency 与族层朴素向听 */
  readonly voidCorrection?: VoidCorrection;
  /** 打出 type 对未和对手 opp 是否绝对安全（TASK-073 §1.6，只川式：该家定缺门的牌）；安全 ⇒ C 层对该家危险度取 0 */
  readonly safeAgainst?: (view: MahjongPlayerView<unknown>, opp: Seat, type: TileType) => boolean;
  /** 局前两步（TASK-073 §1.4，只川式）：L 为换三张 / 定缺时返回所选下标，否则 -1 */
  readonly collect?: (view: MahjongPlayerView<unknown>, legal: readonly Action[]) => number;
  /** 开杠（TASK-073 §1.7，只川式）：返回所选 Kan 的下标，不杠 ⇒ -1 */
  readonly kan?: (view: MahjongPlayerView<unknown>, legal: readonly Action[]) => number;
  /** C 层对手状态档覆盖（TASK-084 §1.4，只血流：锁牌对手 ⇒ OppState.Riichi）；返回 null ⇒ 现行 oppStateOf */
  readonly oppState?: (view: MahjongPlayerView<unknown>, opp: Seat) => OppState | null;
}

/** A 层定缺修正的三个入口（TASK-073 §1.3） */
export interface VoidCorrection {
  /** 摸牌 / 鸣牌后，每个合法打法牌种的修正向听与进张（同 evaluateEfficiency 的形状） */
  readonly discards: (view: MahjongPlayerView<unknown>) => DiscardEfficiency[];
  /** 不鸣时（13 张等价）的修正向听与进张 */
  readonly now: (view: MahjongPlayerView<unknown>) => { shanten: number; ukeire: number };
  /** progress 的进张归一化分母基数 */
  readonly remainingTotal: (view: MahjongPlayerView<unknown>) => number;
}

/** 断幺路线允许保留的非断幺牌（幺九/字）上限：至多 1 张可被下一次弃牌清掉 */
const TANYAO_MAX_STRAYS = 1;

function isYakuhaiType(view: MahjongPlayerView<unknown>, type: number): boolean {
  return suitOf(type) === Suit.Dragon || type === view.roundWind || type === view.seatWinds[view.seat];
}

/** 立直：有役的保守可能性——役牌刻子（新副露或已有副露/杠）∨ 断幺可行（kuitan 且鸣后非断幺牌 ≤ 1 张）（原 call.ts yakuPossible 的判断体，TASK-028b） */
function riichiCallAllowed(view: MahjongPlayerView<unknown>, action: CallAction, meld: Meld): boolean {
  const triplet = (m: Meld): boolean => m.kind !== 'chi' && isYakuhaiType(view, typeOf(m.tiles[0]));
  if (triplet(meld) || view.ownMelds.some(triplet)) return true;
  if (!DEFAULT_RULE_CONFIG.kuitan) return false;
  const rest = view.ownHand.filter((id) => !action.tiles.includes(id));
  const strays = [...rest, ...view.ownMelds.flatMap((m) => m.tiles), ...meld.tiles].filter((id) => isTerminalOrHonor(typeOf(id))).length;
  return strays <= TANYAO_MAX_STRAYS;
}

/** 立直工具包：现行函数本身 */
export const RIICHI_KIT: RuleKit = {
  handOptions: undefined,
  valueOfHand,
  callAllowed: riichiCallAllowed,
  forbiddenAfterCall: kuikaeForbiddenTypes,
};
