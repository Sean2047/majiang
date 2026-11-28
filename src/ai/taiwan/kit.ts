// src/ai/taiwan/kit.ts —— 台式规则工具包（TASK-066 §1.2；第三个 RuleKit 实现，DEC-243）
//
// 与立直 / 港式工具包同接口：分解口径 TAIWAN_HAND（五面子、无七对 / 国士）；value 走台源值层（value.ts）；
// 鸣牌可否恒真（▢-4：台式无起和门槛 RT-W2，失去门清的代价经鸣牌增益里的 Δvalue 进入）；
// 鸣后禁打 ＝ 族层食替 kuikaeForbiddenTypes（与台式 L 的 RT-M3 同一函数，F2）；无门槛修正；
// progress 的向听夹取上限 2 × TAIWAN_SET_COUNT（＝ 10，§1.4：17 张一般形向听上限，"向听少一级严格更大"在台式成立）。
// 只经 view 取信息（INV-A2）：ext 经 taiwanView 收窄后才读。

import { kuikaeForbiddenTypes } from '../../families/mahjong/calls.js';
import { TAIWAN_HAND, TAIWAN_SET_COUNT } from '../../ruleset/taiwan/types.js';
import type { RuleKit } from '../ruleKit.js';
import { taiwanView } from './context.js';
import { taiwanValueOfHand } from './value.js';

/** 一般形每组面子至多 2 向听（hand.ts：2·remaining − t + jantouCost − 1） */
const SHANTEN_PER_SET = 2;

export const TAIWAN_KIT: RuleKit = {
  handOptions: TAIWAN_HAND,
  valueOfHand: (view, hand, _riichi, shantenAfter) => taiwanValueOfHand(taiwanView(view), hand, shantenAfter),
  callAllowed: (view) => {
    taiwanView(view);
    return true;
  },
  forbiddenAfterCall: kuikaeForbiddenTypes,
  shantenCap: SHANTEN_PER_SET * TAIWAN_SET_COUNT,
};
