// app/home.ts —— 主界面（node2，TASK-046 §1.4；原 TASK-020 占位）。薄 DOM，无业务分支。
// 标题区（"麻 雀" + 副标题 + 版本标）→ 五张入口卡：继续对局（TASK-042，仅有进行中对局时）· 开始新对局（→ VenueSelect）·
// 观战 · 设置 · 牌谱。观战与牌谱在 TASK-047 之前置灰"即将开放"（DEC-155 ②：入口位置先就位，不隐藏）；TASK-047 接通观战（→ VenueSelect，准备屏预选"交给 AI"），
// 牌谱留 TASK-050（DEC-162 ①），TASK-050 接通（→ 牌谱屏 node8）。
// INV-B2：无排行榜、任务、货币入口。底部说明行 + 提示（种子无效 / 存档读不懂 / 读取超时）。
// TASK-093：界面文字取自文案表 text().home。
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';

export interface ResumeCard {
  /** "日本街机 · 東風戦 · 東2局 1 本场 · 你 25,400 点（第 2 位）"（node2 卡片摘要行的格式） */
  readonly summary: string;
  /** 上一次「继续」失败的提示；null ＝ 无 */
  readonly error: string | null;
  readonly onContinue: () => void;
  readonly onAbandon: () => void;
}

export interface HomeModel {
  readonly notice: string | null;
  /** 开始新对局 → 主场选择 */
  readonly onNew: () => void;
  readonly onSettings: () => void;
  /** 观战 → 主场选择（TASK-047）；缺省 ＝ 置灰 */
  readonly onSpectate?: () => void;
  /** 牌谱 → 牌谱屏（TASK-050）；缺省 ＝ 置灰 */
  readonly onRecords?: () => void;
  /** 可继续的对局；null ＝ 不画卡片 */
  readonly resume?: ResumeCard | null;
}

/** 置灰入口的按钮文字（牌谱：TASK-050 接通前）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const SOON = zhHans.home.soon;
/** 底部说明（node2 原文改为玩家用语：去掉 ADR 编号与 IndexedDB 字样）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const SAVE_NOTE = zhHans.home.saveNote;

function node(tag: string, cls: string, text?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** onClick 为 null ＝ 置灰不可点（disabled，不挂监听） */
function button(cls: string, id: string, text: string, onClick: (() => void) | null): HTMLElement {
  const b = node('button', cls, text);
  b.dataset.btn = id;
  if (onClick === null) b.setAttribute('disabled', '');
  else b.addEventListener('click', onClick);
  return b;
}

function resumeCard(r: ResumeCard): HTMLElement {
  const card = node('div', 'settings-card resume-card');
  card.dataset.resume = r.error === null ? 'ready' : 'failed';
  const t = text().home;
  const box = node('div', 'resume-text');
  box.append(node('h2', '', t.resumeTitle), node('div', 'home-sub', r.summary));
  if (r.error !== null) box.appendChild(node('div', 'resume-error', r.error));
  const actions = node('div', 'resume-actions');
  if (r.error === null) actions.appendChild(button('btn primary', 'continue', t.resume, r.onContinue));
  actions.appendChild(button('btn ghost sm', 'abandon', t.abandon, r.onAbandon));
  card.append(box, actions);
  return card;
}

/** 入口卡：标题 + 一行说明 + 按钮；按钮 null 回调 ⇒ 卡片与按钮置灰 */
function entryCard(id: string, title: string, sub: string, btnCls: string, btnText: string, onClick: (() => void) | null): HTMLElement {
  const card = node('div', onClick === null ? 'settings-card home-entry dim' : 'settings-card home-entry');
  card.dataset.home = id;
  const actions = node('div', 'home-entry-actions');
  actions.appendChild(button(btnCls, id, onClick === null ? text().home.soon : btnText, onClick));
  card.append(node('h2', '', title), node('div', 'home-sub', sub), actions);
  return card;
}

function titleRow(): HTMLElement {
  const row = node('div', 'home-head');
  const left = node('div', '');
  const t = text().home;
  left.append(node('h1', 'home-title', t.title), node('div', 'home-sub', t.subtitle));
  row.append(left, node('span', 'badge', 'v0.1 MVP'));
  return row;
}

export function paintHome(root: HTMLElement, m: HomeModel): void {
  const box = node('div', 'home');
  const grid = node('div', 'home-grid');
  if (m.resume) grid.appendChild(resumeCard(m.resume));
  const t = text().home;
  grid.append(
    entryCard('new', t.newTitle, t.newSub, 'btn primary', t.newBtn, m.onNew),
    entryCard('spectate', t.spectateTitle, t.spectateSub, 'btn', t.spectateBtn, m.onSpectate ?? null),
    entryCard('settings', t.settingsTitle, t.settingsSub, 'btn', t.settingsBtn, m.onSettings),
    entryCard('replay', t.recordsTitle, t.recordsSub, 'btn', t.recordsBtn, m.onRecords ?? null),
  );
  box.append(titleRow(), grid, node('div', 'settings-note home-note', t.saveNote));
  if (m.notice !== null) box.appendChild(node('div', 'home-notice', m.notice));
  root.replaceChildren(box);
}
