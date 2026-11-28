// shell/bridge/spectator.ts —— 观战会话（TASK-047 §1.3，INV-A11；mockup node5b）
//
// 观战 ＝ 普通会话（viewer 座位的决策由 app 交宿主）＋ 每个暂停点都亮出四家手牌的视图：
//   table.showdown 在任意暂停点都是四家手牌的拷贝（人机对局里只在局末出现，INV-A10）；事件按 projectEvent(e, 'spectator') 投影。
// INV-A11（2 级）：这种视图只能由本模块构造——本模块只能被 app/spectate.ts 与测试引用、人机对局路径不得引用 spectate.ts、
//   matchSession.ts 的观战核心不经 index.ts 导出（depcruise 三条 + 反例）。
// 观众看得见 ≠ AI 看得见（ADR-025 C4，INV-A2）：pendingRequest 原样转交（该座位自己的视图）；seatViews 只供四家向听显示。
import type { MahjongPlayerView } from '../../families/mahjong/index.js';
import type { StepOutput, TableView } from '../model/index.js';
import { createSpectatorCore, rulesOf } from './matchSession.js';
import type { MatchSession, MatchSessionOptions } from './matchSession.js';

export interface SpectatorSession extends MatchSession {
  /** 四家各自的 PlayerView（拷贝，按座位）：四家向听用，与辅助显示同一个 analyze（node5b"必须同源"）；不得交给宿主 */
  seatViews(): MahjongPlayerView[];
}

export function createSpectatorSession(options: MatchSessionOptions): SpectatorSession {
  const { session, read } = createSpectatorCore(options);
  const { project } = rulesOf(options); // TASK-055 §1.2：与会话同一个规则模块
  // 会话按暂停点缓存 TableView（同一暂停点同一对象）：亮牌视图也按它缓存，"上一步"可按对象比较
  const lit = new WeakMap<TableView, TableView>();
  const show = (t: TableView): TableView => {
    let d = lit.get(t);
    if (d === undefined) {
      d = { ...t, showdown: read().state.hands.map((h, seat) => ({ seat, tiles: h.slice() })) };
      lit.set(t, d);
    }
    return d;
  };
  const wrap = (o: StepOutput): StepOutput => ({ events: o.events, table: show(o.table) });
  return {
    advance: () => wrap(session.advance()),
    submit: (a) => wrap(session.submit(a)),
    pendingRequest: () => session.pendingRequest(),
    resume: (seat, a) => wrap(session.resume(seat, a)),
    continueRound: () => wrap(session.continueRound()),
    get table() {
      return show(session.table);
    },
    get roundOrdinal() {
      return session.roundOrdinal;
    },
    seatViews: () => {
      const { state } = read();
      return state.hands.map((_, seat) => structuredClone(project(state, seat)));
    },
  };
}
