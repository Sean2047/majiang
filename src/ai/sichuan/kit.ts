// src/ai/sichuan/kit.ts —— 川式规则工具包（TASK-073 §1.2；第四个 RuleKit 实现，DEC-262）
//
// 与立直 / 港 / 台工具包同接口：分解口径 SICHUAN_HAND（七对 allowQuad、无国士）；value 走番源值层（value.ts）；
// 鸣牌可否恒真（RC-W2 无起和门槛；定缺门的牌不进 L）；鸣后禁打恒空（川式无食替；缺门先打由定缺修正的候选集给出）；progress 夹取缺省 6。
// 四个可选字段只有本工具包给出（M1：骨架上的可选分支，不是新的抽象层）：
//   voidCorrection —— A 层定缺修正向听（§1.3，efficiency.ts）；safeAgainst —— 他家定缺门的牌对该家安全（§1.6，F5）；
//   collect —— 局前两步（§1.4，collect.ts）；kan —— 最小开杠（§1.7，▢-4：暗杠 / 直杠在修正向听不升时杠，面下杠不杠 F8；只比向听，不估杠分）。
// 只经 view 取信息（INV-A2）：ext 经 sichuanView 收窄后才读。

import type { Action } from '../../families/mahjong/actions.js';
import { handCounts, toTypeMelds } from '../../families/mahjong/counts.js';
import { TILES_PER_KIND, type Meld, suitOf } from '../../families/mahjong/types.js';
import { SICHUAN_HAND } from '../../ruleset/sichuan/types.js';
import type { RuleKit } from '../ruleKit.js';
import { pickCollect } from './collect.js';
import { ownVoid, sichuanView } from './context.js';
import { sichuanDiscards, sichuanNow, sichuanRemainingTotal, voidShanten } from './efficiency.js';
import { sichuanValueOfHand } from './value.js';

/** 碰 / 直杠用掉的暗手张数（直杠 ＝ 手中三张 + 他家打出的一张） */
const OPEN_KAN_FROM_HAND = TILES_PER_KIND - 1;

/**
 * [§1.7] 开杠：暗杠（Act）now ＝ 合法打法的最小修正向听（14 张口径），after ＝ 去掉四张、副露加一组暗杠后的修正向听；
 * 直杠（Respond）now ＝ 当前 13 张的修正向听，after ＝ 去掉三张、副露加一组杠后的修正向听。after ≤ now ⇒ 杠（多个取 L 序第一个）；无 ⇒ -1。
 */
function pickKan(view0: Parameters<RuleKit['valueOfHand']>[0], legal: readonly Action[]): number {
  const view = sichuanView(view0);
  const v = ownVoid(view);
  const counts = handCounts(view.ownHand);
  const melds = toTypeMelds(view.ownMelds);
  let nowClosed: number | null = null;
  for (let i = 0; i < legal.length; i++) {
    const a = legal[i];
    if (a.t !== 'Kan' || a.kind === 'added') continue;
    const used = a.kind === 'closed' ? TILES_PER_KIND : OPEN_KAN_FROM_HAND;
    const now = a.kind === 'closed' ? (nowClosed ??= Math.min(...sichuanDiscards(view).map((e) => e.shantenAfter))) : voidShanten(counts, melds, v);
    const kan: Meld = { kind: 'kan', concealed: a.kind === 'closed', tiles: Array<number>(TILES_PER_KIND).fill(a.tile) };
    const rest = counts.slice();
    rest[a.tile] -= used;
    if (voidShanten(rest, [...melds, kan], v) <= now) return i;
  }
  return -1;
}

export const SICHUAN_KIT: RuleKit = {
  handOptions: SICHUAN_HAND,
  valueOfHand: (view, hand, _riichi, shantenAfter) => sichuanValueOfHand(sichuanView(view), hand, shantenAfter),
  callAllowed: (view) => {
    sichuanView(view);
    return true;
  },
  forbiddenAfterCall: () => [],
  voidCorrection: {
    discards: (view) => sichuanDiscards(sichuanView(view)),
    now: (view) => sichuanNow(sichuanView(view)),
    remainingTotal: (view) => sichuanRemainingTotal(sichuanView(view)),
  },
  safeAgainst: (view, opp, type) => {
    const v = sichuanView(view).ext.voidSuits[opp];
    return v !== null && suitOf(type) === suitOf(v);
  },
  collect: (view, legal) => pickCollect(sichuanView(view), legal),
  kan: pickKan,
};
