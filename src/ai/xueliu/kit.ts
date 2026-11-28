// src/ai/xueliu/kit.ts —— 血流规则工具包（TASK-084 §1.2–§1.4，DEC-278；第五个 RuleKit 实现）
//
// XUELIU_KIT ＝ SICHUAN_KIT 展开 + 两处（SICHUAN_KIT 本身一字不改，sc-073-1 逐位不变）：
//   kan —— 本家未和：同川式最小开杠；本家锁牌（ext.wins[seat] 非空）：L 里有杠就杠（暗 / 直 / 加，取 L 序第一个；▢-3）。
//          L 已保证锁牌家只用摸到的牌 / 他家舍牌开杠且待牌不变（TASK-083 RC-L5），AI 不复核（INV-B5：只从 L 选）。
//   oppState —— 锁牌对手 ⇒ OppState.Riichi（手牌固定、恒摸切、恒听牌，F3；▢-4）；其余 ⇒ null（现行 oppStateOf）。
// 和前决策（A / B 层、鸣牌、定缺门安全、局前两步）同川式（▢-8）。只经 view 取信息（INV-A2）：ext 经 xueliuView 收窄后才读。
// M1：oppState 只有血流一个实现，是骨架上的可选分支，不抽基类。

import type { Action } from '../../families/mahjong/actions.js';
import type { MahjongPlayerView } from '../../families/mahjong/view.js';
import type { Seat } from '../../platform/seat.js';
import type { SichuanViewExt, XueliuWin } from '../../ruleset/sichuan/types.js';
import { OppState } from '../dangerTable.js';
import type { RuleKit } from '../ruleKit.js';
import { sichuanView } from '../sichuan/context.js';
import { SICHUAN_KIT } from '../sichuan/kit.js';

export type XueliuView = MahjongPlayerView<SichuanViewExt & { readonly wins: readonly (readonly XueliuWin[])[] }>;

/**
 * 血流工具包的入口收窄：川式视图（sichuanView）且 ext.wins 为长度 ＝ 座位数、元素为数组的数组（血流 π 的形状，TASK-083 §1.1），否则抛错——
 * 血战视图误入血流工具包即实现缺陷，不是可恢复路径。
 */
export function xueliuView(view: MahjongPlayerView<unknown>): XueliuView {
  const v = sichuanView(view);
  const wins = v.ext.wins;
  if (!(Array.isArray(wins) && wins.length === v.discards.length && wins.every((w) => Array.isArray(w)))) {
    throw new Error(`xueliu AI: view.ext 不是血流视图（缺 wins），实为 ${JSON.stringify(view.ext)}`);
  }
  return v as XueliuView;
}

/** 座位 s 已和（锁牌）⇔ 本局和牌记录非空（TASK-083 §1.1） */
export function isLocked(view: XueliuView, s: Seat): boolean {
  return view.ext.wins[s].length > 0;
}

/** [§1.3] 开杠：本家锁牌 ⇒ L 中第一个 Kan；否则同川式最小开杠 */
function pickKan(view0: MahjongPlayerView<unknown>, legal: readonly Action[]): number {
  const view = xueliuView(view0);
  if (isLocked(view, view.seat)) return legal.findIndex((a) => a.t === 'Kan');
  return SICHUAN_KIT.kan!(view, legal);
}

export const XUELIU_KIT: RuleKit = {
  ...SICHUAN_KIT,
  kan: pickKan,
  oppState: (view, opp) => (isLocked(xueliuView(view), opp) ? OppState.Riichi : null),
};
