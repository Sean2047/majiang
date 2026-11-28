// shell/render/dom.ts —— paint / paintResult 共用的 DOM 小工具（薄，无业务分支）
import type { TileFace } from './face.js';
import { BACK_CELL, cellOf } from './face.js';

export function el(tag: string, cls: string, text?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** 牌：外框 .t（尺寸随 size / side）→ .in（正向尺寸，side 时旋转）→ .f（精灵图层）+ .tx（文字回退层） */
/** badge：角标文字（TASK-094 §1.5）——写进 .in 的 data-badge，style.css 的伪元素以 content: attr(data-badge) 显示（新摸牌"新"、点和张"点"） */
export function tileNode(face: TileFace | null, cls: string, badge?: string): HTMLElement {
  const cell = face === null ? BACK_CELL : cellOf(face.type);
  const n = el('span', `t ${cls}${face === null ? ' back' : ''}${face !== null && face.red ? ' red' : ''}${face !== null && face.white ? ' white' : ''}`);
  const inner = el('span', 'in');
  if (badge !== undefined) inner.dataset.badge = badge;
  const f = el('i', 'f');
  f.style.setProperty('--c', String(cell.col));
  f.style.setProperty('--r', String(cell.row));
  if (face !== null) f.dataset.face = String(face.type);
  inner.appendChild(f);
  if (face !== null) inner.appendChild(el('span', 'tx', `${face.main}${face.suit}`));
  n.appendChild(inner);
  return n;
}

/** 头像（TASK-045）：加载失败（无图冒烟删了 *.webp、或缺图）即移除自身、只留名字，不留破图标（INV-A8） */
export function avatarNode(url: string, cls: string): HTMLElement {
  const img = el('img', `av ${cls}`) as HTMLImageElement;
  img.alt = '';
  img.addEventListener('error', () => img.remove());
  img.src = url;
  return img;
}

/** 名字前加头像（列出玩家处）；无头像只给名字 */
export function whoNode(who: string, avatar: string | undefined, cls = 's20'): HTMLElement | string {
  if (avatar === undefined) return who;
  const n = el('span', 'who');
  n.append(avatarNode(avatar, cls), who);
  return n;
}
