// shell/render/text.ts —— 事件行（纯函数；只读 events，不改任何状态，TASK-019 §1.3）
// TASK-081：可选 redFives（桌面样式；港式 / 台式不写"赤"）；不传 ⇒ 写，逐字不变。
// TASK-050 §1.6：可选 seatWinds（无人在场：观战、牌谱查看）⇒ 座位称"東家/南家…"；不传 ⇒ 关系词（自家 / 下家…），逐字不变。
// TASK-075：可选 names（无人在场且样式不写风位：川式观战 / 牌谱查看）⇒ 座位称名字，优先于 seatWinds；不传 ⇒ 逐字不变。
import type { GameEvent, Seat, TileType } from '../model/index.js';
import { relationOf, windCall } from './relations.js';
import { faceText, suitWord } from './face.js';
import { text } from '../text/index.js';

/** 事件行最多保留的条数 */
export const EVENT_LINE_LIMIT = 8;

/** 单个事件的一句话摘要；与观察者无关或无需显示的事件返回 null */
export function eventText(e: GameEvent, viewer: Seat, seatCount: number, seatWinds?: readonly TileType[], redFives = true, names?: readonly string[]): string | null {
  const who = (seat: Seat, v: Seat, n: number): string => names?.[seat] ?? (seatWinds === undefined ? relationOf(seat, v, n) : windCall(seat, seatWinds));
  const tx = text().events;
  switch (e.t) {
    case 'TileDiscarded':
      return tx.discard(who(e.seat, viewer, seatCount), faceText(e.tile, redFives), e.riichiDeclaration);
    case 'MeldCalled':
      return tx.meld(who(e.seat, viewer, seatCount), tx.melds[e.kind]);
    case 'RiichiDeclared':
      return tx.riichi(who(e.seat, viewer, seatCount));
    case 'HandWon':
      return e.winners.map((w) => tx.win(who(w.seat, viewer, seatCount), w.from === null)).join(tx.listSep);
    case 'ExhaustiveDraw':
      return tx.exhaustive;
    case 'AbortiveDraw':
      return tx.abortive;
    case 'FlowerRevealed': // TASK-059：港式亮花补花（立直不产生此事件）
      return tx.flower(who(e.seat, viewer, seatCount));
    // TASK-075 §1.4：川式局前两步与血战（立直 / 港 / 台不产生这三种事件）
    case 'SwapThreeCompleted': {
      const t = e.transfers[0];
      return t === undefined ? null : tx.swap(relationOf(t.to, t.from, seatCount));
    }
    case 'VoidSuitDeclared':
      return tx.void(who(e.seat, viewer, seatCount), suitWord(e.suit));
    case 'PlayerFinished':
      return tx.finished(who(e.seat, viewer, seatCount));
    default:
      return null;
  }
}

export function eventLineOf(events: readonly GameEvent[], viewer: Seat, seatCount: number, seatWinds?: readonly TileType[], redFives = true, names?: readonly string[]): string {
  const texts = events.map((e) => eventText(e, viewer, seatCount, seatWinds, redFives, names)).filter((t): t is string => t !== null);
  return texts.slice(-EVENT_LINE_LIMIT).join(text().events.sep);
}
