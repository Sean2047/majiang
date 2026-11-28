// src/ruleset/sichuan/xueliuModule.ts —— 血流成河的规则模块（TASK-083 §1.5 / §1.6）：与血战共用 ruleset/sichuan 的一局引擎与整场层
//
// 与 sichuanModule 的差别只有四个成员：ruleId 'xueliu'、init（川式 init 后写入 ext.xueliu，DEC-274 ▢-4）、projectEvent（SC-20 ②）、
// analyze（锁牌家返回 null，▢-8）与可选成员 setAsideTiles（自摸和牌张守恒区，▢-2 ①）；其余成员与 sichuanModule 为同一函数（引擎内按 isXueliu 分支）。
// 注册在 src/ruleset/registry.ts（headless 可取；会话 / app / AI 宿主仍挡，084 / 085 接入）。
// 依据：RULESET_sc_v0.2a §15 · DEC-270 ② · DEC-271 ⑦（底分 / 封顶 / 盘数沿用）· DEC-274

import type { Seat } from '../../platform/seat.js';
import type { GameEvent } from '../../families/mahjong/actions.js';
import type { MahjongHandAnalysis, MahjongPlayerView } from '../../families/mahjong/view.js';
import { canSeeTile } from '../../families/mahjong/view.js';
import { init as sichuanInit, projectEvent as sichuanProjectEvent } from './mappings.js';
import type { SichuanRoundSetup } from './mappings.js';
import { analyze as sichuanAnalyze } from './analyze.js';
import { sichuanModule } from './module.js';
import type { SichuanRuleModule } from './module.js';
import type { SichuanRuleConfig, SichuanState, SichuanViewExt } from './types.js';
import { asXueliu, xueliuSetAside } from './xueliuCore.js';

/** 血流一局的起始局面：川式 init（洗牌、换牌方向、发牌）后写入空的和牌记录 */
export function xueliuInit(setup: SichuanRoundSetup, config: SichuanRuleConfig): SichuanState {
  return asXueliu(sichuanInit(setup, config));
}

/**
 * [RC-L9][SC-20 ②][DEC-274 ▢-6] 血流事件投影：HandWon 对座位观察者，他家和者的 hand 置空数组（锁定手牌不公开；和牌张、来源、番种、收付照给）；
 * 本家与 'spectator' 全见；其余变体同川式 projectEvent。
 */
export function xueliuProjectEvent(e: GameEvent, viewer: Seat | 'spectator'): GameEvent | null {
  const out = sichuanProjectEvent(e, viewer);
  if (out === null || out.t !== 'HandWon') return out;
  return { ...out, winners: out.winners.map((w) => (canSeeTile(w.seat, viewer) ? w : { ...w, hand: [] })) };
}

/** [DEC-274 ▢-8] 本家为锁牌家（视图和牌记录非空）⇒ null（锁牌后只有"打摸到的牌 / 和 / 杠"）；未和者同川式，
 *  剩余张数另扣各家公开的自摸和牌张（ext.wins 中 from ＝ null 的 tile，TASK-085 ▢-8 / F7：族层 remainingCounts 不含这一区） */
export function xueliuAnalyze(view: MahjongPlayerView<SichuanViewExt>): MahjongHandAnalysis | null {
  if ((view.ext.wins?.[view.seat]?.length ?? 0) > 0) return null;
  const selfDrawn = (view.ext.wins ?? []).flatMap((ws) => ws.filter((w) => w.from === null).map((w) => w.tile));
  return sichuanAnalyze(view, selfDrawn);
}

export const xueliuModule: SichuanRuleModule = {
  ...sichuanModule,
  ruleId: 'xueliu',
  init: xueliuInit,
  projectEvent: xueliuProjectEvent,
  analyze: xueliuAnalyze,
  setAsideTiles: xueliuSetAside,
};
