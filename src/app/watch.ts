// app/watch.ts —— 无人在场的两个牌桌屏：观战（node5b，TASK-047）与牌谱查看（node5b 变体，TASK-050 mockup rev050 B）
//
// 推进机器的状态（spectate.ts 的 SpectateState）→ ScreenModel → paintTable。两屏的牌桌、四家明牌、四格向听相同；
// 牌谱查看只改控制条（上一局 / 下一局、无导出、退出牌谱）与舞台数据属性（模式、第几局；TASK-053 起不显示），终局浮层只有「返回牌谱」（▢-8）。
// 称呼（§1.6，REVIEW-TASK-047 I1）：无人在场，句子里指代座位用风位（東家 / 南家…：放铳、包牌、事件行）；
//   列出玩家处用名字——人机牌谱的人类座位（身份 null）称"玩家"，v2–v4 牌谱（无身份）四家都用风位称呼。人机对局屏不经本文件。
// 自 game.ts 搬出（TASK-050，game.ts 已近 500 行）；观战屏逻辑逐字不变，只换了 facesOf → watchFaces（四项身份时结果相同）与称呼参数。
// TASK-059：桌面样式、终局副标题与统计按牌谱的规则集（tableStyle.ts）；无人在场，不出过水提示。
// TASK-075：川式牌桌附加数据（watch 场合：局前行写"换三张中…"）与 'blood' 局结果数据，称呼用名字。
import { viewportMode, riverRowCountsOf, layoutTable, drawnTileOf, eventLineOf, roundResultView, matchResultView, paintTable, SUPPORTED_SEAT_COUNT, windCall } from '../shell/render/index.js';
import type { AssistCell, Overlay, ResultButtonId, SeatFaces, SpectatorModel, TableLayout } from '../shell/render/index.js';
import type { TableView } from '../shell/model/index.js';
import { shantenCells } from './spectate.js';
import type { SpectateState } from './spectate.js';
import { faultText } from './replay.js';
import type { Replay } from './replay.js';
import { downloadRecord, identitiesOf, sessionRuleOf } from './matchRecord.js';
import { bloodInputOf, tableExtrasOf, tableStyleOf } from './tableStyle.js';
import type { MatchRecord } from './matchRecord.js';
import { profileOf } from './roster.js';
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';
import { championOf, personFace } from './portraits.js';
import { VIEWER } from './session.js';
import { matchSummaryOf, resultLabel } from './matchSummary.js';
import type { PacingSpeed } from './pacing.js';

/** 人机牌谱里人类座位的称呼（无人在场时不叫"你"，▢-5）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const RECORD_PLAYER = zhHans.replay.player;

/** 无人在场时按座位的名字与头像：有身份 ⇒ 名字 + 头像；身份 null ⇒ "玩家"；牌谱无身份（v2–v4）⇒ 四家风位称呼（按当局 seatWinds） */
export function watchFaces(record: MatchRecord, table: TableView): SeatFaces {
  const ids = identitiesOf(record);
  const winds = table.view.seatWinds;
  return winds.map((_, seat) => {
    if (ids === null) return { name: windCall(seat, winds), avatar: null };
    const id = ids[seat] ?? null;
    const p = id === null ? undefined : profileOf(id);
    return id === null || p === undefined ? { name: text().replay.player, avatar: null } : personFace(p);
  });
}

/** 四家向听格：按座位，label "<风> · <名字>"（值来自帧里的 analyze 结果） */
function watchCells(layout: TableLayout, faces: SeatFaces, shanten: readonly AssistCell[], winds: boolean): readonly AssistCell[] {
  return [...layout.seats]
    .sort((a, b) => a.seat - b.seat)
    .map((s) => ({ ...shanten[s.seat]!, label: winds ? `${s.wind} · ${faces[s.seat]?.name ?? s.label}` : (faces[s.seat]?.name ?? s.label) })); // 川式不写风位（TASK-075 F4）
}

/** 牌桌、四家明牌、四格向听：两屏共用 */
interface Board {
  readonly st: SpectateState;
  readonly faces: SeatFaces;
  readonly layout: TableLayout;
  readonly record: MatchRecord;
  /** 手机横屏版面（TASK-109）：与 layout 的牌河每行张数同一次判定 */
  readonly phone: boolean;
}

function boardOf(st: SpectateState, record: MatchRecord): Board {
  const { out, lastDiscard, roundEvents } = st.frame;
  const faces = watchFaces(record, out.table);
  const rule = sessionRuleOf(record);
  const extras = tableExtrasOf(rule, out.table, roundEvents, (seat) => faces[seat]?.name ?? '', 'watch'); // 川式附加数据（TASK-075）；其余 undefined
  const mode = viewportMode(); // 手机横屏宽舞台（TASK-109）
  return { st, faces, layout: layoutTable(out.table, drawnTileOf(out.table, out.events), lastDiscard, faces, tableStyleOf(rule), extras, riverRowCountsOf(mode)), record, phone: mode === 'phone' };
}

/** 终局视图（不出四项统计：那是 viewer 座位的数）；第 1 名为 AI 时带立绘（TASK-052） */
function finalView(b: Board) {
  const { table } = b.st.frame.out;
  const champion = championOf(table.match.finalRanking, identitiesOf(b.record));
  const rule = sessionRuleOf(b.record);
  const { stats: _s, statsNote: _n, ...view } = matchResultView(table, resultLabel(b.st.rounds, rule), b.faces, matchSummaryOf(table, [], rule), champion, tableStyleOf(rule));
  return view;
}

/** 局结果浮层（到达即开，"下一局"/"返回牌桌"）；句中称呼用风位 */
function roundOverlay(b: Board, choose: (id: 'next' | 'back') => void): Overlay | null {
  const { frame, resultOpen } = b.st;
  if (frame.out.table.pause.t !== 'roundResult' || !resultOpen) return null;
  const rule = sessionRuleOf(b.record);
  const blood = bloodInputOf(rule, frame.roundEvents, (seat) => b.faces[seat]?.name ?? ''); // 川式（TASK-075 §1.5）；其余 undefined
  const view = roundResultView(frame.out.table, frame.roundEvents, b.faces, 'wind', tableStyleOf(rule), blood);
  return { t: 'round', view, onButton: (id) => choose(id === 'next' ? 'next' : 'back') };
}

function paintBoard(root: HTMLElement, b: Board, seed: number, overlay: Overlay | null, spectator: SpectatorModel): void {
  const { out } = b.st.frame;
  const style = tableStyleOf(sessionRuleOf(b.record));
  paintTable(root, {
    layout: b.layout,
    controls: null,
    choice: null,
    onClick: () => undefined,
    overlay,
    eventLine: eventLineOf(out.events, VIEWER, SUPPORTED_SEAT_COUNT, out.table.view.seatWinds, style.redFives, style.seatWinds ? undefined : b.faces.map((f) => f.name)), // 川式称名字（TASK-075 F4）
    seed,
    notice: null,
    assist: [],
    spectator,
    phone: b.phone,
  });
}

/** 观战屏的推进与按钮（spectate.ts 的 Spectate，及 flow 的去向） */
export interface SpectateHandle {
  readonly seed: number;
  readonly state: SpectateState;
  togglePause(): void;
  step(): void;
  back(): void;
  setSpeed(s: PacingSpeed): void;
  choose(id: 'next' | 'back'): void;
}
export interface SpectateExits {
  readonly onAgain: () => void;
  readonly onHome: () => void;
}

/** 观战屏（node5b）：四家明牌（showdown 每个暂停点都有）、名牌四家都是名字 + 头像、四家向听、观战控制条 */
export function paintSpectate(root: HTMLElement, sp: SpectateHandle, exits: SpectateExits): void {
  const st = sp.state;
  const b = boardOf(st, st.record);
  const ended = st.frame.out.table.pause.t === 'matchEnded';
  const onButton = (id: ResultButtonId): void => (id === 'again' ? exits.onAgain() : id === 'home' ? exits.onHome() : id === 'export' ? downloadRecord(st.record) : undefined);
  const overlay: Overlay | null = ended ? { t: 'match', view: finalView(b), onButton } : roundOverlay(b, (id) => sp.choose(id));
  const el = document.documentElement; // 冒烟：请求数暂停后不再增长；显示指针 / 本局缓存帧数（上一步 / 下一步）
  el.setAttribute('data-spectate-requests', String(st.requests));
  el.setAttribute('data-spectate-cursor', `${st.cursor}/${st.frameCount}`);
  const spectator: SpectatorModel = {
    cells: watchCells(b.layout, b.faces, shantenCells(st.frame, st.analyze), tableStyleOf(sessionRuleOf(st.record)).seatWinds),
    paused: st.paused,
    canBack: st.canBack,
    canStep: st.canStep,
    speed: st.speed,
    onBack: () => sp.back(),
    onTogglePause: () => sp.togglePause(),
    onStep: () => sp.step(),
    onSpeed: (s) => sp.setSpeed(s),
    onExport: () => downloadRecord(st.record),
    onLeave: exits.onHome,
  };
  paintBoard(root, b, sp.seed, overlay, { ...spectator, ended });
}

/** 中央框最下一行（TASK-053，开发者 2026-10-19 裁决）：出错位置 / 载入中；平时 null（"第 k / n 局"不显示，DEC-173 ②） */
export function replayStatus(st: SpectateState): string | null {
  if (st.fault !== null) return faultText(st.fault);
  return st.loading ? text().replay.loading(st.liveRound) : null;
}

/** 牌谱查看的控制条：出错后只余「上一步 / 上一局 / 退出牌谱」（F6）；载入中只余「退出牌谱」 */
function replayKeys(rp: Replay, st: SpectateState, onLeave: () => void): SpectatorModel {
  const live = st.fault === null && !st.loading;
  return {
    cells: [],
    paused: st.paused,
    canBack: st.canBack,
    canStep: st.canStep,
    speed: st.speed,
    onBack: () => rp.back(),
    onTogglePause: live ? () => rp.togglePause() : null,
    onStep: () => rp.step(),
    onSpeed: live ? (s) => rp.setSpeed(s) : null,
    onExport: () => undefined,
    onLeave,
    replay: { round: st.round, rounds: st.total, status: replayStatus(st), onPrevRound: st.canPrevRound ? () => rp.prevRound() : null, onNextRound: st.canNextRound ? () => rp.nextRound() : null },
  };
}

/** 牌谱查看屏（rev050 B）：牌桌同观战；终局浮层只有「返回牌谱」 */
export function paintReplay(root: HTMLElement, rp: Replay, onLeave: () => void): void {
  const st = rp.state;
  const b = boardOf(st, rp.record);
  const ended = st.frame.out.table.pause.t === 'matchEnded';
  const back = { id: 'home', label: text().replay.backToRecords, primary: true } as const;
  const overlay: Overlay | null = ended ? { t: 'match', view: { ...finalView(b), buttons: [back] }, onButton: (id) => (id === 'home' ? onLeave() : undefined) } : roundOverlay(b, (id) => rp.choose(id));
  const el = document.documentElement; // 冒烟：第几局 : 显示指针 / 本局帧数；快进中
  el.setAttribute('data-replay-at', `${st.round}:${st.cursor}/${st.frameCount}`);
  el.setAttribute('data-replay-loading', String(st.loading));
  const keys = replayKeys(rp, st, onLeave);
  paintBoard(root, b, rp.record.matchSeed, overlay, { ...keys, cells: watchCells(b.layout, b.faces, shantenCells(st.frame, st.analyze), tableStyleOf(sessionRuleOf(st.record)).seatWinds), ended });
}
