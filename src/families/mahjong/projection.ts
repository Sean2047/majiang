// src/families/mahjong/projection.ts —— 与规则无关的投影原语：PublicPhase 转换与 ProjectEvent（TASK-057 §1.5，DEC-209 ▢-7）
//
// 原在 src/ruleset/riichi/mappings.ts（TASK-010）；港式逐行相同地要用，按"只下沉逐行相同的辅助"（DEC-181 ⑥）移到本层，
// 函数体逐字搬运。立直原处保留同名再导出（projectEvent），调用点不改。可见性原语 canSeeTile 在 view.ts。

import { Seat } from '../../platform/seat.js';
import { GameEvent } from './actions.js';
import { Phase } from './state.js';
import { PublicPhase, canSeeTile } from './view.js';

/** PublicPhase 转换对全体观察者一致——Act.drawn 已被类型本身排除（该牌已并入 hands[seat]，
 *  INV-D13）；Respond/Chankan/Collect 的 declared 一律裁剪，pending 原样保留（DEC-031）。 */
export function toPublicPhase(phase: Phase): PublicPhase {
  switch (phase.t) {
    case 'Deal':
      return { t: 'Deal' };
    case 'Draw':
      return { t: 'Draw', seat: phase.seat };
    case 'Act':
      return { t: 'Act', seat: phase.seat };
    case 'Respond':
      return { t: 'Respond', discarder: phase.discarder, tile: phase.tile, pending: phase.pending };
    case 'Chankan':
      return { t: 'Chankan', kanSeat: phase.kanSeat, tile: phase.tile, pending: phase.pending };
    case 'Collect':
      return { t: 'Collect', kind: phase.kind, pending: phase.pending };
    case 'Ended':
      return { t: 'Ended', result: phase.result };
  }
}

// ─────────────────────────────────────────────────────────────────────────
// ProjectEvent : GameEvent × (Seat | 'spectator') → GameEvent | null —— TASK-010 真实实现
// （docs/contracts/CONTRACT_NOTES.md A10 裁决："投影后置 null"；与 π 同源，故放在同一文件）。
// 穷尽 switch，不留 default 兜底——避免未来新增变体时静默漏判（比照 TD-A28 的教训）。
// ─────────────────────────────────────────────────────────────────────────

export function projectEvent(e: GameEvent, viewer: Seat | 'spectator'): GameEvent | null {
  switch (e.t) {
    case 'HandDealt':
      return canSeeTile(e.seat, viewer) ? e : { ...e, tiles: null };
    case 'TileDrawn':
      return canSeeTile(e.seat, viewer) ? e : { ...e, tile: null };
    case 'ReplacementDrawn':
      return canSeeTile(e.seat, viewer) ? e : { ...e, tile: null };
    case 'FuritenSet':
      // ownFuriten 是结构性私有信息（view.ts MahjongPlayerView 注释"仅自己"）——把"某座位
      // 刚刚振听"广播给其他座位等价于绕过该屏障。契约冻结时这个字段没有 TileId|null 设计，
      // 因为需要屏蔽的不是某个 payload 字段，而是整个事件（TASK-010 §1.3 新发现，不改写
      // payload 形状，只决定何时整体返回 null，不升级 OPEN_DECISIONS）。
      return canSeeTile(e.seat, viewer) ? e : null;
    case 'ExhaustiveDraw':
      // 听牌方摊牌是规则要求的公开动作（RS-D1）；noten 方手牌不摊牌。canSeeTile(i, viewer)
      // 在 owner=i（逐座位，非固定值）时天然覆盖"看自己"与"spectator 全见"两种情形。
      return {
        ...e,
        hands: e.hands.map((h, i) => (e.tenpai[i] || canSeeTile(i, viewer) ? h : null)),
      };
    // 以下 16 类均为规则要求的公开行为或已公开信息的再表达，原样透传——逐条排除记录见
    // docs/tasks/TASK-010-projection-layer.md §1.3.1。
    case 'RoundStarted':
    case 'TileDiscarded':
    case 'MeldCalled':
    case 'KanDeclared':
    case 'RiichiDeclared':
    case 'DoraRevealed':
    case 'CallPassed':
    case 'HandWon':
    case 'AbortiveDraw':
    case 'ScoreChanged':
    case 'RoundEnded':
    case 'GameEnded':
    case 'SwapThreeCompleted':
    case 'VoidSuitDeclared':
    case 'PlayerFinished':
    // 亮花是规则要求的公开动作（RH-B1，TASK-055 §1.3）；立直中不产生，原样投影给所有 viewer 与 'spectator'
    case 'FlowerRevealed':
      return e;
  }
}
