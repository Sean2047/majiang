// app/prep.ts —— 对局准备屏（TASK-035 §1.2）：难度存取（localStorage）+ 准备屏（node4；TASK-046 起含规则与你的座位）
//
// 难度存档位名而不是数值（DEC-125 ▢-2）：K 或档位取值将来改了，存档仍指向"同一档"。不进存档格式。
// 每处读写都包 try/catch（同 settings.ts）：读失败 / 解析失败 / 未知值 / 非字符串一律回落中级；写失败静默，本次打开期间按内存值生效。
// 准备屏（node4）：标题 + 主场标 → 规则 → 难度 → 对手编成（TASK-045 §1.5）→ 你的座位 → 返回/开始对局（TASK-046 §1.6）。薄 DOM。
// 对手编成每行：方位、头像 40 px、名字、"AI-04 · 大陆"、更换（无"风格"列：打法每场随机，与人物无关，DEC-140 ③）。
// 有进行中对局时「开始对局」两步确认（TASK-046 §1.7，DEC-155 ④）：武装状态在 app 层（game.ts，twoStep），这里只画。
// TASK-047：你的座位「由你操作 / 交给 AI」两键可选；交给 AI 时对手编成为四行（你的座位一行也可更换），开始即观战（不经两步确认）。
// TASK-099 §1.2：由你操作时两键之下加"你的角色"一行（头像 40 px、名字、"AI-01 · 日本"或"未选择"，按钮"选择"开本家模式的"更换"面板）；交给 AI 时不出现。
import { DIFFICULTY_LEVELS } from '../ai/index.js';
import { avatarNode } from '../shell/render/index.js';
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';

export type DifficultyLevel = keyof typeof DIFFICULTY_LEVELS;

export const DIFFICULTY_STORAGE_KEY = 'majiang.difficulty.v1';
export const DEFAULT_LEVEL: DifficultyLevel = 'normal';
const LEVELS: readonly DifficultyLevel[] = ['easy', 'normal', 'hard'];
/** 档位名（牌谱屏"难度取设置里的档位（当前：中级）"，TASK-050）；文字取自 text().prep.levels */
export const levelLabel = (l: DifficultyLevel): string => text().prep.levels[l];

/** 只用到的 Storage 子集；取得它本身也可能抛，故以 getter 注入 */
export type PrepStore = Pick<Storage, 'getItem' | 'setItem'>;

const isLevel = (v: unknown): v is DifficultyLevel => typeof v === 'string' && (LEVELS as readonly string[]).includes(v);

/** 档位 → 全桌 difficulty 数值 */
export const levelValue = (l: DifficultyLevel): number => DIFFICULTY_LEVELS[l];

export function loadLevel(store: () => PrepStore): DifficultyLevel {
  try {
    const raw = store().getItem(DIFFICULTY_STORAGE_KEY);
    if (raw === null) return DEFAULT_LEVEL;
    const v: unknown = JSON.parse(raw);
    return isLevel(v) ? v : DEFAULT_LEVEL;
  } catch {
    return DEFAULT_LEVEL;
  }
}

export function saveLevel(store: () => PrepStore, l: DifficultyLevel): void {
  try {
    store().setItem(DIFFICULTY_STORAGE_KEY, JSON.stringify(l));
  } catch {
    // 写失败（配额 / 禁用）：静默，内存值照常生效
  }
}

// ── 准备屏（薄 DOM） ──

export interface PrepModel {
  /** 标题行右侧的主场标："日本街机 · jp-arcade" */
  readonly venueLabel: string;
  /** 规则区块六行 [行名, 值]（app 由 rules.ts ruleSummary 格式化） */
  readonly rules: readonly (readonly [string, string])[];
  /** 规则区块脚注（TASK-059：按规则集；缺省 ＝ 立直的 RULES_NOTE） */
  readonly rulesNote?: string;
  readonly level: DifficultyLevel;
  readonly onLevel: (l: DifficultyLevel) => void;
  readonly onBack: () => void;
  readonly onStart: () => void;
  /** 开新局确认已武装：将被放弃的进行中对局摘要；null ＝ 未武装 */
  readonly confirm: string | null;
  /** 对手编成（TASK-045）：按座位顺序的 AI 座位 */
  readonly opponents: readonly OpponentRow[];
  readonly onReroll: () => void;
  /** 打开某座位的"更换"面板 */
  readonly onSwap: (seat: number) => void;
  /** 你的座位（TASK-047）：human ＝ 由你操作，ai ＝ 交给 AI（观战） */
  readonly seatMode: 'human' | 'ai';
  readonly onSeatMode: (m: 'human' | 'ai') => void;
  /** 玩法卡（TASK-085 §1.2）：主场有多种玩法时给出（按钮 id ＝ 规则集 id、文字、是否所选）；缺 ＝ 不出玩法卡（其余主场准备屏逐字不变） */
  readonly variants?: readonly PrepVariant[];
  readonly onVariant?: (id: string) => void;
  /** 你的角色（TASK-099）：由你操作时给出（who ＝ 所选人物，null ＝ 未选择）；缺 ＝ 不出这一行（交给 AI） */
  readonly own?: OwnRow;
}

/** "你的角色"一行（TASK-099） */
export interface OwnRow {
  readonly who: { readonly id: string; readonly name: string; readonly caption: string; readonly avatar: string | null } | null;
  readonly onChoose: () => void;
}

/** 玩法卡的一项 */
export interface PrepVariant {
  readonly id: string;
  readonly name: string;
  readonly selected: boolean;
}

/** 对手编成的一行 */
export interface OpponentRow {
  readonly seat: number;
  /** 下家 / 对家 / 上家 */
  readonly relation: string;
  readonly name: string;
  /** "AI-04 · 大陆" */
  readonly caption: string;
  readonly avatar: string | null;
}

/** 两步确认武装后「开始对局」的文字——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const CONFIRM_START = zhHans.prep.confirmStart;

function node(tag: string, cls: string, text?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function button(cls: string, text: string, onClick: (() => void) | null): HTMLElement {
  const b = node('button', cls, text);
  if (onClick === null) b.setAttribute('disabled', '');
  else b.addEventListener('click', onClick);
  return b;
}

function card(id: string, title: string, ...body: HTMLElement[]): HTMLElement {
  const c = node('div', 'settings-card');
  c.dataset.prep = id;
  c.append(node('h2', '', title), ...body);
  return c;
}

function rulesCard(m: PrepModel): HTMLElement {
  const t = node('table', 'settings-table');
  for (const [k, v] of m.rules) {
    const tr = node('tr', '');
    tr.append(node('td', '', k), node('td', 'num', v));
    t.appendChild(tr);
  }
  return card('rules', text().prep.rules, t, node('div', 'settings-note', m.rulesNote ?? text().rules.riichiNote));
}

/** 玩法卡（TASK-085）："血战到底 / 血流成河"两键，所选者高亮；规则卡随所选换 */
function variantCard(vs: readonly PrepVariant[], onVariant: (id: string) => void): HTMLElement {
  const row = node('div', 'prep-levels');
  for (const v of vs) {
    const b = button(`btn sm ${v.selected ? 'primary' : 'ghost'}`, v.name, () => onVariant(v.id));
    b.dataset.variant = v.id;
    b.setAttribute('aria-pressed', String(v.selected));
    row.appendChild(b);
  }
  return card('variant', text().prep.variant, row);
}

function difficultyCard(m: PrepModel): HTMLElement {
  const row = node('div', 'prep-levels');
  for (const l of LEVELS) {
    const b = button(`btn sm ${l === m.level ? 'primary' : 'ghost'}`, levelLabel(l), () => m.onLevel(l));
    b.dataset.level = l;
    b.setAttribute('aria-pressed', String(l === m.level));
    row.appendChild(b);
  }
  const t = text().prep;
  const note = node('div', 'settings-note', t.difficultyNote[0]);
  note.append(node('b', '', t.difficultyNote[1]), t.difficultyNote[2]);
  return card('difficulty', t.difficulty, row, note);
}

/** 名字 + 小字（头像在前；无头像只留文字） */
function whoCell(r: { readonly name: string; readonly caption: string; readonly avatar: string | null }, size: string): HTMLElement {
  const who = node('span', 'who');
  if (r.avatar !== null) who.appendChild(avatarNode(r.avatar, size));
  const t = node('span', '');
  t.append(node('b', '', r.name), node('small', '', r.caption));
  who.appendChild(t);
  return who;
}

function opponentsCard(m: PrepModel): HTMLElement {
  const head = node('div', 'prep-head');
  const tx = text().prep;
  const reroll = button('btn sm ghost', tx.reroll, m.onReroll);
  reroll.dataset.btn = 'reroll';
  head.append(node('h2', '', tx.opponents), reroll);
  const note = node('div', 'settings-note', tx.opponentsNote[0]);
  note.append(node('b', '', tx.opponentsNote[1]), tx.opponentsNote[2]);
  const t = node('table', 'settings-table prep-opponents');
  for (const r of m.opponents) {
    const tr = node('tr', '');
    tr.dataset.opponent = String(r.seat);
    const swap = button('btn sm ghost', tx.swap, () => m.onSwap(r.seat));
    swap.dataset.btn = 'swap';
    const cell = node('td', '');
    cell.appendChild(whoCell(r, 's40'));
    const act = node('td', 'num');
    act.appendChild(swap);
    tr.append(node('td', '', r.relation), cell, act);
    t.appendChild(tr);
  }
  const c = node('div', 'settings-card');
  c.dataset.prep = 'opponents';
  c.append(head, note, t);
  return c;
}

/** 你的座位：「由你操作」/「交给 AI（四 AI 自动对局）」，选中者高亮（TASK-047 接通观战） */
function seatCard(m: PrepModel): HTMLElement {
  const row = node('div', 'prep-levels');
  const t = text().prep;
  for (const [mode, label] of [['human', t.seatHuman], ['ai', t.seatAi]] as const) {
    const b = button(`btn sm ${mode === m.seatMode ? 'primary' : 'ghost'}`, label, () => m.onSeatMode(mode));
    b.dataset.seat = mode;
    b.setAttribute('aria-pressed', String(mode === m.seatMode));
    row.appendChild(b);
  }
  const note = node('div', 'settings-note', t.seatNote[0]);
  note.append(node('b', '', t.seatNote[1]), t.seatNote[2]);
  return card('seat', t.seat, row, ...(m.own === undefined ? [] : ownRow(m.own)), note);
}

/** 你的角色（TASK-099 §1.2）：一行表格（同对手编成的行样式）；已选时下方小字"只对本场有效" */
function ownRow(o: OwnRow): HTMLElement[] {
  const t = text().prep.own;
  const table = node('table', 'settings-table prep-opponents');
  const tr = node('tr', '');
  tr.dataset.own = o.who?.id ?? ''; // 冒烟 / 测试：所选人物 id，未选为空
  const cell = node('td', '');
  cell.appendChild(o.who === null ? node('span', 'settings-note', t.none) : whoCell(o.who, 's40'));
  const choose = button('btn sm ghost', t.choose, o.onChoose);
  choose.dataset.btn = 'own';
  const act = node('td', 'num');
  act.appendChild(choose);
  tr.append(node('td', '', t.label), cell, act);
  table.appendChild(tr);
  return o.who === null ? [table] : [table, node('div', 'settings-note', t.note)];
}

function actions(m: PrepModel): HTMLElement[] {
  const box = node('div', 'prep-actions');
  const t = text().prep;
  const back = button('btn ghost', t.back, m.onBack);
  back.dataset.btn = 'back';
  const start = button(m.confirm === null ? 'btn primary' : 'btn danger', m.confirm === null ? t.start : t.confirmStart, m.onStart);
  start.dataset.btn = 'start';
  box.append(back, start);
  if (m.confirm === null) return [box];
  const warn = node('div', 'settings-message prep-confirm', t.willAbandon(m.confirm));
  warn.dataset.prepConfirm = '1';
  return [warn, box];
}

export function paintPrep(root: HTMLElement, m: PrepModel): void {
  const box = node('div', 'settings prep');
  const head = node('div', 'settings-head');
  head.append(node('h1', '', text().prep.title), node('span', 'badge', m.venueLabel));
  const variant = m.variants === undefined || m.onVariant === undefined ? [] : [variantCard(m.variants, m.onVariant)];
  box.append(head, ...variant, rulesCard(m), difficultyCard(m), opponentsCard(m), seatCard(m), ...actions(m));
  root.replaceChildren(box);
}
