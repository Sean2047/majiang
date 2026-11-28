// app/venueSelect.ts —— 主场选择屏（node3，TASK-046 §1.5）。薄 DOM，无业务分支。
// 四张卡（顺序 ＝ VENUES）：名字 + 徽标 + 说明行（blurb + 规则行）+ id 小字 + 按钮。
// available: false 的卡置灰、徽标"开发中"、按钮"敬请期待"不可点（disabled，不挂监听）；不移除（产品契约 §1.1）。
// 规则行由调用方给出（tagline 为 null 的主场由 app 从 RuleConfig 派生，INV-A6：Venue 不知道规则内容）。
// TASK-093：文字取自文案表（text().venueSelect）；主场名 / 说明存文案键，经 rules.ts venueText 解析。
import type { Venue, VenueId } from './venues.js';
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';
import { venueText } from './rules.js';

export interface VenueCard {
  readonly venue: Venue;
  /** 规则行（已派生） */
  readonly tagline: string;
}

export interface VenueSelectModel {
  readonly cards: readonly VenueCard[];
  readonly onEnter: (id: VenueId) => void;
  readonly onBack: () => void;
}

/** 副标题：mockup"规则、AI 编成与视觉基调"中的"AI 编成"按 ADR-025 已不成立（主场不决定编成），改写——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const VENUE_SUBTITLE = zhHans.venueSelect.subtitle;

function node(tag: string, cls: string, text?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function card(c: VenueCard, onEnter: (id: VenueId) => void): HTMLElement {
  const { venue: v } = c;
  const box = node('div', v.available ? 'settings-card venue-card' : 'settings-card venue-card dim');
  box.dataset.venue = v.id;
  const head = node('div', 'venue-head');
  const t = text().venueSelect;
  head.append(node('h2', '', venueText(v.display.name)), node('span', v.available ? 'badge' : 'badge dev', v.available ? t.available : t.inDev));
  const foot = node('div', 'venue-foot');
  const b = node('button', v.available ? 'btn primary' : 'btn ghost', v.available ? t.enter : t.comingSoon);
  b.dataset.btn = 'enter';
  if (v.available) b.addEventListener('click', () => onEnter(v.id));
  else b.setAttribute('disabled', '');
  foot.append(node('code', 'venue-id', v.id), b);
  box.append(head, node('div', 'home-sub', `${venueText(v.display.blurb)}${c.tagline}`), foot);
  return box;
}

export function paintVenueSelect(root: HTMLElement, m: VenueSelectModel): void {
  const box = node('div', 'settings venue-select');
  const head = node('div', 'settings-head');
  const t = text().venueSelect;
  const back = node('button', 'btn ghost', t.back);
  back.dataset.btn = 'back';
  back.addEventListener('click', m.onBack);
  const title = node('div', '');
  title.append(node('h1', '', t.title), node('div', 'home-sub', t.subtitle));
  head.append(back, title); // 左上「返回」（DEC-155 ⑧）
  const grid = node('div', 'venue-grid');
  for (const c of m.cards) grid.appendChild(card(c, m.onEnter));
  box.append(head, grid);
  root.replaceChildren(box);
}
