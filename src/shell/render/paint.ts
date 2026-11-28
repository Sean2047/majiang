// shell/render/paint.ts —— TableLayout → DOM（薄：只遍历，无业务分支，TASK-019 §1.1 / §7.3 / §7.7）
//
// 可测逻辑都在 layout.ts / intent.ts / text.ts；本文件只把它们的产物翻成节点，靠浏览器验证（DoD 9/17）。
// 每次重绘整棵替换，不做 diff。牌桌是固定尺寸舞台（STAGE_W×STAGE_H 逻辑像素），窗口变小时整体等比缩放，
// 各区域尺寸在 src/app/style.css 里写死，与牌数无关（§7.7）。
// TASK-059：中央框按 CenterLayout 的样式字段出行（本场 / 供托、宝牌、规则小字）；中央框最下一行另可为过水提示（ScreenModel.status，
//   人机对局；与牌谱查看的状态行同一位置）。花牌（SeatLayout.flowers 非 null 时）是露牌的一部分（开发者试玩裁决 2026-10-28）：
//   他家副露区分两排——外侧吃 / 碰 / 杠，内侧（靠牌桌中央）花牌；本家花牌挂在名牌（观战为名牌空位）右侧（TASK-059c）。
//   港式 AI 手牌背面、副露、花牌、牌河同为 24×32（DEC-227）。无花牌行时副露区与此前逐字相同。
import type { TileFace } from './face.js';
import { text } from '../text/index.js';
import { avatarNode, el, tileNode } from './dom.js';
import { choiceBarNode, overlayNode } from './paintResult.js';
import type { ChoiceBar, Overlay } from './paintResult.js';
import type { AssistCell } from './assist.js';

export type { Overlay };
import type { Click, Controls } from './intent.js';
import { AVATAR_END_OF, RIVER_ROWS } from './layout.js';
import type { CenterLayout, DiscardTile, HandLayout, MeldLayout, SeatLayout, TableLayout, WinStripTile } from './layout.js';

/** 舞台逻辑尺寸（与 style.css 的区域尺寸一起构成固定牌桌）。缩放上限避免大屏过度放大 */
export const STAGE_W = 960;
export const STAGE_H = 918; // TASK-032：+80（辅助显示卡槽 76 + 间距 4）；TASK-053：−52（顶栏 30 + 底栏 22，二者无外边距）
const MAX_SCALE = 1.25;

/** 操作条右侧三键（TASK-048 §1.2–1.4）；整场结束后不出现。TASK-047：自动（托管）接通；结果浮层开着时帮助置灰（REVIEW-TASK-048 I1） */
export interface SideKeys {
  /** null ＝ 置灰（局结果浮层开着：帮助浮层在其下一层，点了看不见） */
  readonly onHelp: (() => void) | null;
  readonly onLeave: () => void;
  /** "自动"托管：on ＝ 开着（高亮，文字"自动中"），点击切换 */
  readonly auto: { readonly on: boolean; readonly onToggle: () => void };
}

/** 观战速度三档（与 app 的 PacingSpeed 同值；渲染器不引 app） */
export type SpectateSpeed = 'skip' | 'fast' | 'normal';

/** 牌谱查看（TASK-050 §1.4，mockup rev050 B ＝ node5b 变体）：控制条多「⏮ 上一局 / 下一局 ⏭」、无「导出牌谱」、「退出牌谱」。
 *  TASK-053（DEC-173 ②）：进度不显示，只挂在舞台数据属性上；出错位置 / 载入中显示在中央信息框最下一行 */
export interface ReplayKeys {
  /** 第几局（舞台 data-replay-round） */
  readonly round: number;
  /** 总局数；未知为 null（舞台不设 data-replay-rounds） */
  readonly rounds: number | null;
  /** 出错位置 / 载入中；平时 null（中央框不出这一行） */
  readonly status: string | null;
  /** null ＝ 置灰 */
  readonly onPrevRound: (() => void) | null;
  readonly onNextRound: (() => void) | null;
}

/** 观战（node5b，TASK-047 §1.4）：四家向听格、观战控制条（替代玩家操作条）。TASK-053：模式不显示（原顶栏徽标），舞台 data-mode 标明 */
export interface SpectatorModel {
  /** 四格，按座位；label "東 · 名字"，值来自 analyze（app 给出） */
  readonly cells: readonly AssistCell[];
  readonly paused: boolean;
  readonly canBack: boolean;
  readonly canStep: boolean;
  readonly speed: SpectateSpeed;
  readonly onBack: () => void;
  /** null ＝ 置灰（牌谱查看载入中 / 出错，TASK-050） */
  readonly onTogglePause: (() => void) | null;
  readonly onStep: () => void;
  /** null ＝ 三键置灰（同上） */
  readonly onSpeed: ((s: SpectateSpeed) => void) | null;
  readonly onExport: () => void;
  readonly onLeave: () => void;
  /** 牌谱查看（TASK-050）；缺省 / null ＝ 观战 */
  readonly replay?: ReplayKeys | null;
  /** 整场已结束（终局浮层开着）：不画控制条，舞台仍标观战 / 牌谱（TASK-050：此前终局时整个观战模型置空，退回人机对局） */
  readonly ended?: boolean;
}
/** 帮助浮层（规则摘要，TASK-048 §1.3）：行由 app 从 RuleConfig 格式化传入（渲染器不碰 RuleConfig） */
export interface HelpPanel {
  readonly rows: readonly (readonly [string, string])[];
  readonly note: string;
  readonly onClose: () => void;
}

export interface ScreenModel {
  readonly layout: TableLayout;
  /** 非决策暂停点（局末/场末）为 null：操作条灰显不可点 */
  readonly controls: Controls | null;
  /** 局末选项条：非 null 时占用操作条位置 */
  readonly choice: ChoiceBar | null;
  readonly onClick: (c: Click) => void;
  readonly overlay: Overlay | null;
  readonly eventLine: string;
  /** 本场 seed：只出现在帮助浮层末行（TASK-053，DEC-173 ③） */
  readonly seed: number;
  /** 提示（?seed= 无效等）；TASK-053 起对局屏不显示（主界面已显示），字段保留 */
  readonly notice: string | null;
  /** 辅助显示格（TASK-032）：值只来自 analyze（INV-B3）；空数组＝不出卡，卡槽仍占位（舞台尺寸不变） */
  readonly assist: readonly AssistCell[];
  /** 操作条右侧三键（TASK-048）；缺省 / null ＝ 不画 */
  readonly side?: SideKeys | null;
  /** 帮助浮层：叠在结果浮层之下一层；缺省 / null ＝ 关闭 */
  readonly help?: HelpPanel | null;
  /** 观战（TASK-047）：非空时辅助卡槽画四家向听、操作条换成观战控制条（controls / choice / side 不画）；缺省 / null ＝ 人机对局 */
  readonly spectator?: SpectatorModel | null;
  /** 中央框最下一行的提示（TASK-059：过水；app 给出中性文字）；缺省 / null ＝ 不出。牌谱查看的状态行优先 */
  readonly status?: string | null;
}

/** 中央框最下一行：牌谱查看的出错 / 载入中（data-replay="status"），或人机对局的提示（data-center="status"，过水） */
interface CenterStatus {
  readonly text: string;
  readonly kind: 'replay' | 'match';
}

function discardNode(d: DiscardTile, side: boolean): HTMLElement {
  return tileNode(d.face, `sm${side ? ' side' : ''}${d.called ? ' dn' : ''}${d.riichi ? ' riichi' : ''}${d.latest ? ' latest' : ''}`);
}

function meldNode(m: MeldLayout, size: string, vertical: boolean): HTMLElement {
  const box = el('div', `meld${vertical ? ' v' : ''}`);
  m.tiles.forEach((t) => box.appendChild(tileNode(t.face, `${size}${t.sideways !== vertical ? ' side' : ''}`)));
  return box;
}

function riverNode(s: SeatLayout): HTMLElement {
  const river = el('div', `river ${s.position}`);
  river.dataset.overflow = String(s.river.overflow);
  s.river.rows.forEach((row) => {
    const r = el('div', 'rrow');
    row.forEach((d) => r.appendChild(discardNode(d, s.vertical || d.riichi)));
    river.appendChild(r);
  });
  return river;
}

/** 座位标签；有名牌（TASK-045）时为名牌：名字一行 + "方位 · 风 · 庄 · 点数"一行（头像不在名牌里，贴在手牌的右手端，TASK-053） */
function labelNode(s: SeatLayout): HTMLElement {
  const riichi = s.riichi ? text().paint.riichiMark : '';
  if (s.plate === null) {
    const label = el('div', 'seat-label', `${s.label}${riichi}`);
    if (s.mark !== undefined) label.appendChild(markNode(s.mark));
    return label;
  }
  const box = el('div', 'seat-label plate');
  box.dataset.plate = s.plate.name;
  const t = el('div', 'plate-text');
  const t1 = el('div', 't1', `${s.plate.name}${riichi}`);
  if (s.mark !== undefined) t1.appendChild(markNode(s.mark));
  t.append(t1, el('div', 't2', s.plate.detail));
  box.appendChild(t);
  return box;
}

/** 座位标签后的标记（"缺万"，TASK-075） */
function markNode(mark: string): HTMLElement {
  const n = el('span', 'seat-mark', mark);
  n.dataset.mark = mark;
  return n;
}

/** "已和"标记（TASK-075） */
function wonMark(note: string): HTMLElement {
  const n = el('span', 'won-note', note);
  n.dataset.wonNote = note;
  return n;
}

/** 已和者推倒（TASK-075）：手牌明牌 + 和牌张单列 + 标记；替代背面 */
function wonNode(s: SeatLayout): HTMLElement | null {
  if (s.won === undefined) return null;
  const size = `sm${s.vertical ? ' side' : ''}`;
  const box = el('div', 'hand won');
  box.dataset.won = s.won.note;
  s.won.tiles.forEach((f) => box.appendChild(tileNode(f, size)));
  box.appendChild(tileNode(s.won.winningTile, `${size} win`));
  if (s.info === undefined) box.appendChild(wonMark(s.won.note)); // 有信息栏时标记在信息栏第二行
  return box;
}

const avatarOf = (s: SeatLayout): string | null => s.plate?.avatar ?? null;

/** 头像贴在手牌行（列）的右手端（TASK-053 §1.3）：端点由 AVATAR_END_OF 给出；无头像（人机对局的下方座位）不放。
 *  DEC-175：行内只占 56 px 槽位（手牌位置不变），槽上挂"人像"——112 px 头像 + 其下名牌两行，伸出槽外、不占版面、不挡点击；
 *  头像加载失败即移除，名牌留在原处 */
function handLine(cls: string, s: SeatLayout, content: readonly HTMLElement[]): HTMLElement {
  const line = el('div', cls);
  const url = avatarOf(s);
  const slot: HTMLElement[] = [];
  if (url !== null) {
    const fig = el('div', 'figure');
    fig.append(avatarNode(url, 's112'), labelNode(s));
    const box = el('div', 'av-slot');
    box.appendChild(fig);
    slot.push(box);
  }
  line.append(...(AVATAR_END_OF[s.position] === 'start' ? [...slot, ...content] : [...content, ...slot]));
  return line;
}

/** 座位标签位：有头像时名牌挂在头像下，这里只留等高空位（手牌位置不变，DEC-175） */
const labelSlot = (s: SeatLayout): HTMLElement => (avatarOf(s) === null ? labelNode(s) : el('div', 'plate-gap'));

function seatNode(s: SeatLayout): HTMLElement {
  const box = el('div', `seat ${s.position}`);
  box.appendChild(labelSlot(s));
  const body = el('div', 'seat-body');
  const back = el('div', 'hand backs');
  for (let i = 0; i < s.backCount; i++) back.appendChild(tileNode(null, `sm${s.vertical ? ' side' : ''}`));
  (s.shown ?? []).forEach((f) => back.appendChild(tileNode(f, `sm${s.vertical ? ' side' : ''}`)));
  const line = handLine('hand-line', s, [wonNode(s) ?? back]);
  if (s.extra !== undefined) line.dataset.extra = String(s.extra); // 对家：多出的那张在人像侧，人像外移一张牌位（style.css）
  body.appendChild(line);
  body.appendChild(meldsNode(s, 'melds', 'xs'));
  box.appendChild(body);
  return box;
}

/** 副露区：无花牌行 ⇒ 一排副露（同此前）；有 ⇒ 副露一排 + 花牌一排（DOM 先副露后花；朝向由 CSS 按座位定，花牌在靠牌桌中央一侧）；
 *  withFlowers 为假（本家，花牌挂在名牌位，TASK-059c）⇒ 只有副露一排 */
function meldsNode(s: SeatLayout, cls: string, size: string, withFlowers = true): HTMLElement {
  const twoRows = s.flowers !== null || s.info !== undefined; // 信息栏（TASK-075）与花牌行同位置、同版面
  const box = el('div', twoRows ? `${cls} fl` : cls);
  if (!twoRows) {
    s.melds.forEach((m) => box.appendChild(meldNode(m, size, s.vertical)));
    return box;
  }
  const row = el('div', 'meld-row');
  s.melds.forEach((m) => row.appendChild(meldNode(m, size === 'sm' ? 'xs' : 'fx', s.vertical)));
  box.appendChild(row);
  if (withFlowers) box.appendChild(s.flowers !== null ? flowersNode(s.flowers, s.vertical) : infoNode(s.info ?? [], s.vertical, s.winStrip));
  return box;
}

/** 信息栏（TASK-075，截图门开发者意见）：花牌行的位置出两行文字（缺门 / 已和）；左右家竖排（两列）。
 *  strip（TASK-085）：和牌张条接在信息栏之后（同一行 / 列）；不给 ⇒ 只有信息栏（DOM 同此前） */
function infoNode(lines: readonly string[], vertical: boolean, strip?: readonly WinStripTile[]): HTMLElement {
  const box = el('div', `info${vertical ? ' v' : ''}`);
  box.dataset.info = lines.filter((x) => x !== '').join(' / ');
  lines.forEach((text, i) => box.appendChild(el('div', i === 0 ? 'info-l mark' : 'info-l won', text)));
  if (strip === undefined) return box;
  const wrap = el('div', `info-wrap${vertical ? ' v' : ''}`);
  wrap.append(box, winStripNode(strip, vertical));
  return wrap;
}

/** 和牌张条（TASK-085 §1.4）：每次和牌那张按次序；点和张加"点"角标 */
function winStripNode(strip: readonly WinStripTile[], vertical: boolean): HTMLElement {
  const box = el('div', 'wstrip');
  box.dataset.wins = strip.map((x) => `${x.face.main}${x.face.suit}${x.called ? '*' : ''}`).join(' ');
  strip.forEach((x) => {
    const t = tileNode(x.face, `wx${vertical ? ' side' : ''}${x.called ? ' wcalled' : ''}`, x.called ? text().badges.called : undefined);
    box.appendChild(t);
  });
  return box;
}

/** 中央信息框；status 非空（牌谱查看出错 / 载入中，TASK-053；过水，TASK-059）时最下一行显示。哪些行出现由 CenterLayout 的样式字段决定 */
function centerNode(c: CenterLayout, status: CenterStatus | null): HTMLElement {
  const box = el('div', 'center');
  const t = text().paint;
  box.appendChild(el('div', 'round', c.roundLabel));
  if (c.showCounters) box.appendChild(el('div', 'sub', t.counters(c.honba, c.riichiSticks)));
  if (c.showStreak) {
    const streak = el('div', 'sub', t.streak(c.honba)); // 台式：honba ＝ 连庄次数（TASK-068 F4）
    streak.dataset.center = 'streak';
    box.appendChild(streak);
  }
  box.appendChild(el('div', 'sub', t.wallRemaining(c.wallRemaining)));
  if (c.ruleNote !== null) {
    const note = el('div', 'sub rule-note', c.ruleNote);
    note.dataset.center = 'rule';
    box.appendChild(note);
  }
  if (c.showDora) {
    const dora = el('div', 'dora');
    dora.appendChild(el('span', 'lab', t.doraIndicator));
    const row = el('div', 'dora-row');
    c.dora.forEach((f) => row.appendChild(tileNode(f, 'sm')));
    dora.appendChild(row);
    box.appendChild(dora);
  }
  (c.lines ?? []).forEach((text) => {
    const line = el('div', 'sub line', text); // TASK-075：app 给的附加行（最近一笔 / 换牌方向 / 等待他家）
    line.dataset.center = 'line';
    box.appendChild(line);
  });
  if (status !== null) {
    const st = el('div', status.kind === 'replay' ? 'status' : 'status pass', status.text);
    if (status.kind === 'replay') st.dataset.replay = 'status';
    else st.dataset.center = 'status';
    box.appendChild(st);
  }
  return box;
}

/** 花牌一排（TASK-059）：小标"花" + 该家亮出的花；无花时只留小标（版面不跳）。左右家同副露横置 */
function flowersNode(flowers: readonly TileFace[], vertical: boolean): HTMLElement {
  const box = el('div', 'flowers');
  box.dataset.flowers = String(flowers.length);
  box.appendChild(el('span', 'lab', text().tiles.flower));
  flowers.forEach((f) => box.appendChild(tileNode(f, `fx${vertical ? ' side' : ''}`)));
  return box;
}

/** 本家：名牌位 + 手牌行。有花牌行时花牌一排挂在名牌（或名牌空位）右侧，副露区只留副露一排（TASK-059c，mockup rev059c B / E） */
function ownNode(layout: TableLayout, controls: Controls | null, onClick: (c: Click) => void): HTMLElement {
  const own = layout.seats[0];
  const box = el('div', 'own');
  const label = labelSlot(own);
  if (own.flowers !== null) label.appendChild(flowersNode(own.flowers, own.vertical));
  if (own.info !== undefined) label.appendChild(infoNode(own.info, false, own.winStrip)); // TASK-075：信息栏挂在名牌右侧（同本家花牌）；TASK-085：其后接和牌张条
  else if (own.won !== undefined) label.appendChild(wonMark(own.won.note)); // TASK-075：本家已和（手牌照常在手牌行）
  box.appendChild(label);
  box.appendChild(handLine('own-row', own, [handNode(layout.hand, controls, onClick), meldsNode(own, 'melds own-melds', 'sm', false)]));
  return box;
}

function handNode(h: HandLayout, controls: Controls | null, onClick: (c: Click) => void): HTMLElement {
  const box = el('div', 'hand own-hand');
  const picked = controls?.collect?.picked ?? [];
  const add = (f: TileFace, extra: string): void => {
    const enabled = controls !== null && controls.enabledTiles.has(f.id);
    // TASK-075：换三张已选（抬起）、换来的"新"牌、定缺门的牌（变暗）——只在 extras / 局前给出时出现
    const marks = `${picked.includes(f.id) ? ' picked' : ''}${h.fresh?.includes(f.id) === true ? ' fresh' : ''}${h.trailing?.includes(f.id) === true ? ' voidt' : ''}`;
    const dim = controls !== null && controls.collect?.kind !== 'void'; // 非决策暂停点（局末亮牌）与定缺（无牌可点，TASK-075）不变暗
    const n = tileNode(f, `${extra}${dim ? (enabled ? ' can' : ' off') : enabled ? ' can' : ''}${marks}`, h.fresh?.includes(f.id) === true ? text().badges.fresh : undefined);
    if (enabled) n.addEventListener('click', () => onClick({ k: 'tile', tile: f.id }));
    box.appendChild(n);
  };
  h.tiles.forEach((f) => add(f, ''));
  if (h.drawn !== null) add(h.drawn, 'drawn');
  return box;
}

/** 辅助显示卡（node5:136-145 的 KPI 横排）：固定高度卡槽，格子为空时只留空槽；观战时画四家向听（data-spectate="shanten"） */
function assistNode(cells: readonly AssistCell[], spectate = false): HTMLElement {
  const slot = el('div', 'assist-slot');
  if (cells.length === 0) return slot;
  const card = el('div', 'assist kpi');
  card.dataset.assist = String(cells.length);
  if (spectate) card.dataset.spectate = 'shanten';
  cells.forEach((c) => {
    const cell = el('div', 'kcell');
    cell.dataset.key = c.key;
    const v = el('div', 'v', c.value);
    if (c.unit !== '') v.appendChild(el('span', 'u', c.unit));
    cell.append(el('div', 'k', c.label), v);
    if (c.sub !== null) cell.appendChild(el('div', 'ksub', c.sub));
    card.appendChild(cell);
  });
  slot.appendChild(card);
  return slot;
}

/** 一个小按钮：on 为 null ＝ 置灰不可点 */
function smallKey(cls: string, id: string, label: string, on: (() => void) | null): HTMLElement {
  const b = el('button', cls, label) as HTMLButtonElement;
  b.dataset.btn = id;
  if (on === null) b.disabled = true;
  else b.addEventListener('click', on);
  return b;
}

/** 分隔线 + 自动 / 帮助 / 退出；z 序高于浮层（局结果浮层开着时也可退出，§1.2）。自动开着时高亮、文字"自动中" */
function sideNodes(side: SideKeys | null | undefined): HTMLElement[] {
  if (side === undefined || side === null) return [];
  const t = text().paint;
  const auto = smallKey(`btn ${side.auto.on ? 'primary' : 'ghost'} sm side`, 'auto', side.auto.on ? t.autoOn : t.auto, side.auto.onToggle);
  auto.setAttribute('aria-pressed', String(side.auto.on));
  return [el('span', 'sep'), auto, smallKey('btn ghost sm side', 'help', t.help, side.onHelp), smallKey('btn ghost sm side', 'leave', t.leave, side.onLeave)];
}

/** 观战 / 牌谱查看的三档速度（键名取自 text().paint.speeds） */
const SPEEDS: readonly SpectateSpeed[] = ['skip', 'fast', 'normal'];

function speedKeys(s: SpectatorModel): HTMLElement[] {
  return SPEEDS.map((speed) => {
    const on = s.onSpeed;
    const b = smallKey(`btn ${speed === s.speed ? 'primary' : 'ghost'} sm`, 'speed', text().paint.speeds[speed], on === null ? null : () => on(speed));
    b.dataset.speed = speed;
    b.setAttribute('aria-pressed', String(speed === s.speed));
    return b;
  });
}

/** 观战控制条（node5b 三组）：‹ 上一步 · 暂停/继续 · 下一步 › ｜ 跳过演出 · 快速 · 正常 ｜ 导出牌谱 · 退出观战。
 *  牌谱查看（rev050 B）：⏮ 上一局 · ‹ 上一步 · 暂停/继续 · 下一步 › · 下一局 ⏭ ｜ 三档速度 ｜ 退出牌谱 */
function spectatorBarNode(s: SpectatorModel): HTMLElement {
  const wrap = el('div', 'barwrap');
  const bar = el('div', 'bar spectate');
  const r = s.replay ?? null;
  const t = text().paint;
  const pause = smallKey('btn primary sm', 'pause', s.paused ? t.resume : t.pause, s.onTogglePause);
  pause.dataset.paused = String(s.paused); // 与语言无关的暂停态（冒烟按它判断，TASK-095 §1.5）
  const steps = [
    smallKey('btn ghost sm', 'back', t.stepBack, s.canBack ? s.onBack : null),
    pause,
    smallKey('btn ghost sm', 'step', t.step, s.canStep ? s.onStep : null),
  ];
  if (r !== null) bar.append(smallKey('btn ghost sm', 'prev-round', t.prevRound, r.onPrevRound), ...steps, smallKey('btn ghost sm', 'next-round', t.nextRound, r.onNextRound));
  else bar.append(...steps);
  bar.append(el('span', 'sep'), ...speedKeys(s), el('span', 'sep'));
  if (r !== null) bar.append(smallKey('btn ghost sm', 'leave-replay', t.leaveReplay, s.onLeave));
  else bar.append(smallKey('btn ghost sm', 'export', t.exportRecord, s.onExport), smallKey('btn ghost sm', 'leave-spectate', t.leaveSpectate, s.onLeave));
  wrap.appendChild(bar);
  return wrap;
}

/** 帮助浮层；末行本场 seed（复现一局的出口之一，TASK-053：原在底栏） */
function helpNode(h: HelpPanel, seed: number): HTMLElement {
  const box = el('div', 'overlay help');
  const card = el('div', 'card');
  const t = el('table', 'rt');
  h.rows.forEach(([k, v]) => {
    const tr = el('tr', '');
    tr.append(el('td', '', k), el('td', 'num', v));
    t.appendChild(tr);
  });
  const tx = text().paint;
  const close = el('button', 'btn primary', tx.close);
  close.dataset.btn = 'help-close';
  close.addEventListener('click', h.onClose);
  const foot = el('div', 'rfoot');
  foot.appendChild(close);
  const seedLine = el('div', 'rnote', tx.seed(seed));
  seedLine.dataset.help = 'seed';
  card.append(el('h2', '', tx.rules), t, el('div', 'rnote', h.note), seedLine, foot);
  box.appendChild(card);
  return box;
}

function barNode(controls: Controls | null, onClick: (c: Click) => void, tail: readonly HTMLElement[]): HTMLElement {
  const wrap = el('div', 'barwrap');
  const bar = el('div', 'bar');
  const cands = el('div', 'cands');
  const collect = controls?.collect;
  if (collect !== undefined) {
    const prompt = el('span', 'collect-prompt', collect.prompt); // TASK-075 局前两步：提示行在槽之前
    prompt.dataset.collect = collect.kind;
    bar.appendChild(prompt);
  }
  (controls?.slots ?? []).forEach((s) => {
    const b = el('button', `btn${s.lit ? '' : ' off'}${s.on ? ' on' : ''}`, s.label) as HTMLButtonElement;
    b.disabled = !s.lit;
    b.dataset.slot = s.id; // 与语言无关的选择器（冒烟 / 探针按槽找按钮，TASK-095 §1.5；原只在局前两步设）
    b.addEventListener('click', () => onClick({ k: 'slot', slot: s.id }));
    bar.appendChild(b);
  });
  bar.append(...tail);
  (controls?.candidates ?? []).forEach((c, index) => {
    const b = el('button', 'btn cand', c.label);
    b.addEventListener('click', () => onClick({ k: 'candidate', index }));
    cands.appendChild(b);
  });
  wrap.append(bar, cands);
  return wrap;
}

function tableNode(layout: TableLayout, status: CenterStatus | null): HTMLElement {
  const table = el('div', layout.seats.some((s) => s.flowers !== null || s.info !== undefined) ? 'table fl' : 'table'); // 有花牌行 / 信息栏：牌河小一档（style.css .table.fl）
  const bySeat = new Map(layout.seats.map((s) => [s.position, s]));
  for (const pos of ['top', 'left', 'right'] as const) table.appendChild(seatNode(bySeat.get(pos)!));
  for (const pos of ['top', 'left', 'right', 'bottom'] as const) table.appendChild(riverNode(bySeat.get(pos)!));
  table.appendChild(centerNode(layout.center, status));
  return table;
}

/** 牌谱查看的状态行优先；人机对局的提示其次（二者实际不会同时出现：过水只在人机对局给出） */
function centerStatusOf(replay: string | null, match: string | null): CenterStatus | null {
  if (replay !== null) return { text: replay, kind: 'replay' };
  return match === null ? null : { text: match, kind: 'match' };
}

/** 模式与牌谱进度只作舞台数据属性（不显示，DEC-173 ②）：data-mode match | spectate | replay；牌谱另有 data-replay-round(s) */
function markMode(stage: HTMLElement, sp: SpectatorModel | null, rp: ReplayKeys | null): void {
  stage.dataset.mode = sp === null ? 'match' : rp === null ? 'spectate' : 'replay';
  if (rp === null) return;
  stage.dataset.replayRound = String(rp.round);
  if (rp.rounds !== null) stage.dataset.replayRounds = String(rp.rounds);
}

/** 舞台整体等比缩放：外壳占缩放后的尺寸（不产生滚动条），舞台本身保持固定逻辑尺寸 */
function fit(stage: HTMLElement, shell: HTMLElement): void {
  const s = Math.min(MAX_SCALE, window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
  stage.style.transform = `scale(${s})`;
  shell.style.width = `${STAGE_W * s}px`;
  shell.style.height = `${STAGE_H * s}px`;
}

export function paintTable(root: HTMLElement, m: ScreenModel): void {
  const shell = el('div', 'shell');
  const stage = el('div', 'stage');
  stage.style.width = `${STAGE_W}px`;
  stage.style.height = `${STAGE_H}px`;
  const sp = m.spectator ?? null;
  const rp = sp?.replay ?? null;
  markMode(stage, sp, rp);
  stage.dataset.handSlots = String(m.layout.seats[0]?.area.handSlots ?? 0); // 手牌槽数（中性，不认规则集）：style.css 十六张版面按它分（TASK-068 G-1 / G-3）
  const riverRows = m.layout.seats[0]?.river.rows.length ?? RIVER_ROWS;
  if (riverRows !== RIVER_ROWS) stage.dataset.riverRows = String(riverRows); // 牌河行数（中性，不认规则集）：style.css 五行牌河按它分（TASK-075 ▢-5）
  const tail = sideNodes(m.side);
  const bar = sp !== null ? (sp.ended === true ? el('div', 'barwrap') : spectatorBarNode(sp)) : m.choice !== null ? choiceBarNode(m.choice, tail) : barNode(m.controls, m.onClick, tail);
  const status = centerStatusOf(rp?.status ?? null, m.status ?? null);
  stage.append(tableNode(m.layout, status), ownNode(m.layout, m.controls, m.onClick), assistNode(sp?.cells ?? m.assist, sp !== null), bar);
  stage.append(el('div', 'events', m.eventLine));
  if (m.help !== undefined && m.help !== null) stage.appendChild(helpNode(m.help, m.seed));
  if (m.overlay !== null) stage.appendChild(overlayNode(m.overlay));
  shell.appendChild(stage);
  fit(stage, shell);
  root.replaceChildren(shell);
}
