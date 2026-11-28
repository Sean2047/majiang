// app/swapPanel.ts —— 准备屏"对手编成"的显示数据与"更换"面板（TASK-045 §1.5；修订 mockup v3 B，DEC-157 ③⑥⑦）
//
// 面板不是新的 flow 屏：开着时 flow 仍在 prep，面板状态（哪个座位、预览谁）在 app 层（game.ts），同开新局确认的做法。
// 档案只显示不涉打法的四项 + 注"打法每场随机，与人物无关"（ADR-029）；全身立绘只出现在这里，一次一张。
// 已坐在其他座位的人置灰、注方位、不可点（DEC-157 ⑥，不做互换）。薄 DOM。
// TASK-098 §1.2：右栏大名旁"修改"⇒ 右栏换成编辑表单 / 预览（personEdit.ts）；编辑与预览期间选人格与"取消 / 换上"不出现。
// TASK-099 §1.2：本家模式（SwapState.own）——标题"选择你的角色"；正坐在对手座位的人注方位但可点（state 'seated'，☑-3），预览这样的人时右栏出说明行；
//   当前本家角色标"（当前）"；底部 取消 ·"不使用角色"（当前未选时置灰）·"使用 {名}"（预览即当前时置灰）。对手模式下本家角色按已坐处理（置灰"（你的座位）"，F6）。
// TASK-100 §1.3：大名一行"修改"之后"更换形象"（带隐藏的图片选择框；原 DEC-332 ☑-5 为"更换头像""更换立绘"两个，开发者 2026-11-24 改为一个、
//   立绘与头像一起换，DEC-待编号（100-6））；读不出 / 过大的报错在右栏（data-image-error）；
//   取景页（SwapState.crop，portraitCrop.ts cropNode：立绘 → 头像两步）期间格子与"取消 / 换上"不出现，同编辑期间。
// TASK-103 §1.5：大名一行第三个按钮"恢复默认"（该人既无文字修改也无换上的图时置灰）→ 右栏档案表下方确认行（说明 ＋ 取消 / 确认恢复，SwapState.restore）；
//   写入在途（restore 'saving'）时 取消 / 确认恢复 / 修改 / 更换形象 都不可点；失败在右栏报"恢复失败，未更改"（restoreFailed）。点格子换人 ⇒ 确认行收起。
import { avatarNode, relationOf } from '../shell/render/index.js';
import type { Identities } from './identities.js';
import type { OpponentRow } from './prep.js';
import { nameOf, ROSTER } from './roster.js';
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';
import type { AiId, AiProfile } from './roster.js';
import { avatarOf, fullOf } from './portraits.js';
import { editNode } from './personEdit.js';
import type { EditModel, EditState } from './personEdit.js';
import { cropNode } from './portraitCrop.js';
import type { CropModel, CropState } from './portraitCrop.js';

/** 选图后就地报的错（不进取景页）：解码失败 / 文件过大 */
export type ImageError = 'unreadable' | 'tooLarge';

/** 面板开着时的 app 层状态：更换哪个座位、当前预览谁 */
export interface SwapState {
  readonly seat: number;
  readonly preview: AiId;
  /** 本家模式（TASK-099：选你的角色；seat ＝ viewer）；缺省 ＝ 对手模式 */
  readonly own?: true;
  /** 编辑当前预览的人（TASK-098）；缺省 ＝ 不在编辑 */
  readonly edit?: EditState;
  /** 取景页（TASK-100）；缺省 ＝ 不在取景 */
  readonly crop?: CropState;
  /** 上一次选图的报错（TASK-100）；缺省 ＝ 无 */
  readonly imageError?: ImageError;
  /** 恢复默认（TASK-103）：confirm ＝ 确认行；saving ＝ 写入在途；缺省 ＝ 无 */
  readonly restore?: 'confirm' | 'saving';
  /** 上一次恢复失败（TASK-103）；缺省 ＝ 无 */
  readonly restoreFailed?: true;
}

/** 恢复默认的确认行（TASK-103 §1.5） */
export interface RestoreModel {
  /** 写入在途：确认行两个按钮与大名一行的 修改 / 更换形象 不可点（DEC-336 ④） */
  readonly saving: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

const profile = (id: AiId): AiProfile => ROSTER.find((p) => p.id === id)!;
const caption = (p: AiProfile): string => `${p.id} · ${p.region}`;
/** 观战编成里你的座位那一行（TASK-047：四行编成，你的座位也由 AI 坐）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const OWN_SEAT_LABEL = zhHans.prep.seat;
/** 方位词；viewer 座位本身（只在观战编成里有身份）为"你的座位" */
const relOf = (seat: number, viewer: number, n: number): string => (seat === viewer ? text().prep.seat : relationOf(seat, viewer, n));

/** 准备屏对手编成的行（按座位顺序，跳过人类座位；观战编成四行）；human ⇒ viewer 位（本家角色，TASK-099 F7）也跳过 */
export function opponentRowsOf(lineup: Identities, viewer: number, human = false): readonly OpponentRow[] {
  return lineup.flatMap((id, seat) => {
    if (id === null || (human && seat === viewer)) return [];
    const p = profile(id);
    return [{ seat, relation: relOf(seat, viewer, lineup.length), name: nameOf(p), caption: caption(p), avatar: avatarOf(id) }];
  });
}

export interface SwapCell {
  readonly id: AiId;
  readonly name: string;
  readonly avatar: string | null;
  /** current ＝ 本座位当前的人；taken ＝ 坐在其他座位（不可选）；seated ＝ 坐在对手座位、本家模式下可选（TASK-099 ☑-3）；free ＝ 可选 */
  readonly state: 'current' | 'taken' | 'seated' | 'free';
  /** taken / seated 时为其座位的方位词 */
  readonly takenBy: string | null;
  readonly selected: boolean;
}

export interface SwapModel {
  /** 更换的座位："下家"（本家模式为"你的座位"） */
  readonly relation: string;
  /** 本家模式（TASK-099） */
  readonly own: boolean;
  /** 当前的人；本家模式未选为 null（不出"当前"标） */
  readonly currentName: string | null;
  readonly preview: AiProfile;
  readonly full: string | null;
  readonly cells: readonly SwapCell[];
  /** 预览项即当前的人：确认按钮置灰 */
  readonly unchanged: boolean;
  /** 本家模式下预览的人正坐在对手座位：右栏出"该座位会换成另一位人物"（TASK-099 ☑-3） */
  readonly seatNote: boolean;
  readonly onPick: (id: AiId) => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** 本家模式"不使用角色"；当前未选时为 null（置灰）；对手模式不出 */
  readonly onNone: (() => void) | null;
  /** 大名旁"修改"（TASK-098） */
  readonly onEdit: () => void;
  /** 编辑中（表单或预览）：右栏换成 editNode；null ＝ 不在编辑 */
  readonly edit: EditModel | null;
  /** 选了图片文件（TASK-100）：由 game.ts 检查大小、解码、进取景页（立绘 → 头像两步） */
  readonly onImage: (file: Blob) => void;
  /** 右栏报错文字；null ＝ 无 */
  readonly imageError: string | null;
  /** 取景页；null ＝ 不在取景 */
  readonly crop: CropModel | null;
  /** 该人有文字修改或换上的图（TASK-103）：否则"恢复默认"置灰 */
  readonly canRestore: boolean;
  /** 大名一行"恢复默认"⇒ 出确认行 */
  readonly onRestore: () => void;
  /** 确认行；null ＝ 未出 */
  readonly restore: RestoreModel | null;
  /** 右栏报"恢复失败，未更改" */
  readonly restoreFailed: boolean;
}

export function swapModelOf(
  lineup: Identities,
  st: SwapState,
  viewer: number,
  h: Pick<SwapModel, 'onPick' | 'onConfirm' | 'onCancel' | 'onNone' | 'onEdit' | 'edit' | 'onImage' | 'imageError' | 'crop' | 'canRestore' | 'onRestore' | 'restore' | 'restoreFailed'>,
): SwapModel {
  const own = st.own === true;
  const current = lineup[st.seat] ?? null;
  const cells = ROSTER.map((p): SwapCell => {
    const at = lineup.indexOf(p.id);
    const state = p.id === current ? 'current' : at < 0 ? 'free' : own ? 'seated' : 'taken';
    const takenBy = state === 'taken' || state === 'seated' ? relOf(at, viewer, lineup.length) : null;
    return { id: p.id, name: nameOf(p), avatar: avatarOf(p.id), state, takenBy, selected: p.id === st.preview };
  });
  const relation = relOf(st.seat, viewer, lineup.length);
  const seatNote = own && st.preview !== current && lineup.includes(st.preview);
  return { relation, own, currentName: current === null ? null : nameOf(profile(current)), preview: profile(st.preview), full: fullOf(st.preview), cells, unchanged: st.preview === current, seatNote, ...h };
}

// ── 绘制 ──

function node(tag: string, cls: string, text?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** 选图按钮（TASK-100；一个按钮换立绘 ＋ 头像，100-6）：按钮点开隐藏的选择框（收 jpg / png / webp）；选中即交 onFile，取消什么都不发生；读后清空，可再选同一文件 */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';
function imageButton(label: string, onFile: ((f: Blob) => void) | null): HTMLElement[] {
  const input = document.createElement('input') as HTMLInputElement;
  input.type = 'file';
  input.accept = IMAGE_ACCEPT;
  input.hidden = true;
  input.dataset.imageFile = '1';
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f !== undefined && onFile !== null) onFile(f);
  });
  const b = node('button', 'btn sm ghost', label);
  b.dataset.btn = 'image';
  if (onFile === null) b.setAttribute('disabled', '');
  else b.addEventListener('click', () => input.click());
  return [b, input];
}

/** 左：全身立绘（加载失败即移除）；右：名字、"AI-01 · 日本 · 女 · 30"、档案四行、注 */
function detailNode(m: SwapModel): HTMLElement {
  const box = node('div', 'swap');
  box.dataset.swapDetail = m.preview.id;
  if (m.full !== null) {
    const img = avatarNode(m.full, 'full');
    img.dataset.full = m.preview.id;
    box.appendChild(img);
  }
  if (m.edit !== null) {
    box.appendChild(editNode(m.edit));
    return box;
  }
  const p = m.preview;
  const right = node('div', 'swap-profile');
  const title = node('div', 'swap-title');
  const tx = text().swap;
  const busy = m.restore?.saving === true;
  const edit = smallButton(tx.edit.button, 'edit', busy ? null : m.onEdit);
  const restore = smallButton(tx.restore.button, 'restore', m.canRestore && m.restore === null ? m.onRestore : null);
  title.append(node('span', 'swap-name', nameOf(p)), edit, ...imageButton(tx.image.button, busy ? null : m.onImage), restore);
  title.appendChild(node('span', 'settings-note', `${p.id} · ${p.region} · ${p.gender} · ${p.age}`));
  const t = node('table', 'settings-table prof');
  for (const [k, v] of [[tx.origin, p.origin], [tx.temperament, p.temperament], [tx.history, p.history], [tx.creed, p.creed]] as const) {
    const tr = node('tr', '');
    tr.append(node('td', '', k), node('td', '', v));
    t.appendChild(tr);
  }
  right.append(title);
  if (m.imageError !== null) {
    const e = node('div', 'records-error', m.imageError);
    e.dataset.imageError = '1';
    right.appendChild(e);
  }
  if (m.restoreFailed) {
    const e = node('div', 'records-error', tx.restore.failed);
    e.dataset.restoreError = '1';
    right.appendChild(e);
  }
  right.append(t, node('div', 'settings-note', tx.styleNote));
  if (m.restore !== null) right.appendChild(restoreRow(nameOf(p), m.restore));
  if (m.seatNote) {
    const n = node('div', 'settings-note', tx.own.seatNote);
    n.dataset.seatNote = '1';
    right.appendChild(n);
  }
  box.appendChild(right);
  return box;
}

/** 大名一行的小按钮（修改 / 恢复默认）；on ＝ null ⇒ 置灰 */
function smallButton(label: string, id: string, on: (() => void) | null): HTMLElement {
  const b = node('button', 'btn sm ghost', label);
  b.dataset.btn = id;
  if (on === null) b.setAttribute('disabled', '');
  else b.addEventListener('click', on);
  return b;
}

/** 恢复默认的确认行（TASK-103 §1.5）：说明 ＋ 取消 / 确认恢复；在途时两个按钮都置灰 */
function restoreRow(name: string, r: RestoreModel): HTMLElement {
  const tx = text().swap;
  const row = node('div', 'swap-restore');
  row.dataset.restore = r.saving ? 'saving' : 'confirm';
  row.appendChild(node('div', 'edit-warn', tx.restore.note(name)));
  const acts = node('div', 'prep-actions edit-actions');
  const cancel = node('button', 'btn ghost', tx.cancel);
  cancel.dataset.btn = 'restore-cancel';
  const ok = node('button', 'btn primary', tx.restore.confirm);
  ok.dataset.btn = 'restore-confirm';
  if (r.saving) {
    cancel.setAttribute('disabled', '');
    ok.setAttribute('disabled', '');
  } else {
    cancel.addEventListener('click', r.onCancel);
    ok.addEventListener('click', r.onConfirm);
  }
  acts.append(cancel, ok);
  row.appendChild(acts);
  return row;
}

function cellNode(c: SwapCell, onPick: (id: AiId) => void): HTMLElement {
  const b = node('button', `c ${c.state === 'current' ? 'cur' : c.state}${c.selected ? ' sel' : ''}`);
  b.dataset.pick = c.id;
  if (c.avatar !== null) b.appendChild(avatarNode(c.avatar, 's56'));
  b.appendChild(node('span', '', c.name));
  if (c.state === 'current') b.appendChild(node('span', '', text().swap.current));
  if (c.state === 'taken' || c.state === 'seated') b.appendChild(node('span', '', text().swap.takenBy(c.takenBy ?? '')));
  if (c.state === 'taken') b.setAttribute('disabled', '');
  else b.addEventListener('click', () => onPick(c.id));
  return b;
}

/** 本家模式"不使用角色"（当前未选时置灰） */
function noneButton(onNone: (() => void) | null): HTMLElement {
  const b = node('button', 'btn ghost', text().swap.own.none);
  b.dataset.btn = 'none';
  if (onNone === null) b.setAttribute('disabled', '');
  else b.addEventListener('click', onNone);
  return b;
}

/** 取景页：标题"更换形象 · {名}"＋ 取景主体（TASK-100） */
function paintCrop(root: HTMLElement, m: SwapModel, c: CropModel): void {
  const box = node('div', 'settings swap-panel cropping');
  box.dataset.swap = m.own ? 'own' : m.relation;
  const head = node('div', 'settings-head');
  head.appendChild(node('h1', '', text().swap.image.title(c.name)));
  box.append(head, cropNode(c));
  root.replaceChildren(box);
}

export function paintSwap(root: HTMLElement, m: SwapModel): void {
  if (m.crop !== null) return paintCrop(root, m, m.crop);
  const box = node('div', m.edit === null ? 'settings swap-panel' : 'settings swap-panel editing');
  box.dataset.swap = m.own ? 'own' : m.relation;
  const head = node('div', 'settings-head');
  const tx = text().swap;
  head.append(node('h1', '', m.own ? tx.own.title : tx.title(m.relation)));
  if (m.currentName !== null) head.appendChild(node('span', 'badge', tx.currentName(m.currentName)));
  const pick = node('div', 'pick');
  m.cells.forEach((c) => pick.appendChild(cellNode(c, m.onPick)));
  const acts = node('div', 'prep-actions');
  const cancel = node('button', 'btn ghost', tx.cancel);
  cancel.dataset.btn = 'cancel';
  cancel.addEventListener('click', m.onCancel);
  const ok = node('button', 'btn primary', m.own ? tx.own.confirm(nameOf(m.preview)) : tx.confirm(nameOf(m.preview)));
  ok.dataset.btn = 'confirm';
  if (m.unchanged) ok.setAttribute('disabled', '');
  else ok.addEventListener('click', m.onConfirm);
  acts.append(cancel);
  if (m.own) acts.appendChild(noneButton(m.onNone));
  acts.appendChild(ok);
  // 编辑 / 预览期间只留标题与右栏（§1.2）
  if (m.edit === null) box.append(head, detailNode(m), pick, acts);
  else box.append(head, detailNode(m));
  root.replaceChildren(box);
}
