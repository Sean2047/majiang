// src/ai/macau/kit.ts —— 港式规则工具包（TASK-058 §1.2–§1.5）
//
// 与立直工具包（ruleKit.ts RIICHI_KIT）同接口：分解口径七对 allowQuad；value 走港式值层（value.ts）；
// 鸣牌可否 ＝ 鸣后番源估计 ≥ 起糊门槛（§1.5）；鸣后禁打恒空（RH-M3 不设食替限制）；
// 另有 A 层门槛修正（§1.4）：听牌但所有剩余待牌都不够番的弃牌候选，按一向听计（进张数不变）。
// 只经 view 取信息（INV-A2）：ext 经 macauView 收窄后才读。

import type { MahjongPlayerView } from '../../families/mahjong/view.js';
import { typeOf } from '../../families/mahjong/types.js';
import type { DiscardEfficiency } from '../efficiency.js';
import type { CallAction, RuleKit } from '../ruleKit.js';
import { hypotheticalViewAfter } from '../call.js';
import { handAfterDiscard } from '../value.js';
import { macauView } from './context.js';
import { MACAU_HAND, estimatedHan, macauValueOfHand, tenpaiValue } from './value.js';

/** §1.5：鸣后假想手牌的番源估计（鸣后无门前清）≥ minHan ⇒ 允许 */
function macauCallAllowed(view: MahjongPlayerView<unknown>, action: CallAction): boolean {
  const hyp = hypotheticalViewAfter(view, action);
  if (!hyp) return false;
  const mv = macauView(hyp);
  return estimatedHan(mv, mv.ownHand) >= mv.ext.rule.minHan;
}

/** §1.4 门槛修正：shantenAfter 0 且 winnable 0 ⇒ 记 1（只改听牌一档；未听牌的番源不足只经值层体现） */
function macauGate(view: MahjongPlayerView<unknown>, effs: readonly DiscardEfficiency[]): DiscardEfficiency[] {
  const mv = macauView(view);
  return effs.map((e) => {
    if (e.shantenAfter !== 0) return e;
    const id = mv.ownHand.find((x) => typeOf(x) === e.tile);
    if (id === undefined) return e;
    return tenpaiValue(mv, handAfterDiscard(mv, id)).winnable === 0 ? { ...e, shantenAfter: 1 } : e;
  });
}

export const MACAU_KIT: RuleKit = {
  handOptions: MACAU_HAND,
  valueOfHand: (view, hand, _riichi, shantenAfter) => macauValueOfHand(macauView(view), hand, shantenAfter),
  callAllowed: (view, action) => macauCallAllowed(view, action),
  forbiddenAfterCall: () => [],
  gate: macauGate,
};
