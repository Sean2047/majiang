// app/personEdit.ts —— "更换"面板里的人物文字编辑：表单 → 预览 → 确认（TASK-098 §1.2，DEC-328）
//
// 面板右栏换成表单（左栏立绘不动；选人格与"取消 / 换上"在编辑与预览期间不出现，swapPanel.ts）。状态在 app 层（game.ts c.swap.edit），
// 同"更换"面板的做法；输入只改 draft 与本行计数（不重画，免得丢焦点），"预览"时整理 + 校验（people.ts，与 v6 migrate 同一函数），
// 不通过则就地标出、不进预览；"确认修改"才写修改表与存档（☑-9：不自动保存）。全程可取消（M4）。薄 DOM，文字一律 textContent（098-7）。
import { LOCALE_NAMES, currentLocale, text } from '../shell/text/index.js';
import { cleanText, isProfileField, parseAge, personText, TEXT_FIELDS, TEXT_LIMITS, validText, widthOf } from './people.js';
import type { PersonDraft, TextError, TextField } from './people.js';
import type { AiProfile } from './roster.js';

/** 编辑中的输入（原样，未整理）：输入框直接改这里 */
export interface EditDraft {
  text: Record<TextField, string>;
  age: string;
}

export type EditError = TextError | 'age';

export interface EditState {
  readonly stage: 'form' | 'preview';
  readonly draft: EditDraft;
  /** 上一次"预览"校验出的错误（按字段）；无 ⇒ {} */
  readonly errors: Partial<Record<TextField | 'age', EditError>>;
}

/** 打开表单：预填当前值（修改值 ?? 原文，当前语言） */
export function startEdit(p: AiProfile): EditState {
  const l = currentLocale();
  const t = {} as Record<TextField, string>;
  for (const f of TEXT_FIELDS) t[f] = personText(p.id, l, f);
  return { stage: 'form', draft: { text: t, age: String(p.age) }, errors: {} };
}

/** "预览"：整理 + 校验；通过 ⇒ 预览（draft 换成整理后的值，"返回修改"时看到的即将保存的样子）；不通过 ⇒ 仍为表单，带错误 */
export function previewEdit(st: EditState): EditState {
  const t = {} as Record<TextField, string>;
  const errors: Partial<Record<TextField | 'age', EditError>> = {};
  for (const f of TEXT_FIELDS) {
    t[f] = cleanText(f, st.draft.text[f]);
    const e = validText(f, t[f]);
    if (e !== null) errors[f] = e;
  }
  const age = parseAge(st.draft.age);
  if (age === null) errors.age = 'age';
  if (Object.keys(errors).length > 0) return { stage: 'form', draft: st.draft, errors };
  return { stage: 'preview', draft: { text: t, age: String(age) }, errors: {} };
}

/** 预览中的 draft → 写入用的值（只在 stage 'preview' 时调用：已整理、已校验） */
export const draftOf = (st: EditState): PersonDraft => ({ text: { ...st.draft.text }, age: Number(st.draft.age) });

/** 桌面名牌上会出现的名字：英文界面为姓，其余为姓名（§1.4） */
export const plateNameOf = (t: Readonly<Record<TextField, string>>): string => (currentLocale() === 'en' ? t.surname : t.name);

export interface EditModel {
  readonly profile: AiProfile;
  readonly state: EditState;
  readonly onCancel: () => void;
  readonly onPreview: () => void;
  readonly onBack: () => void;
  readonly onConfirm: () => void;
}

// ── 绘制 ──

function node(tag: string, cls: string, s?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (s !== undefined) n.textContent = s;
  return n;
}

function button(cls: string, id: string, label: string, f: () => void): HTMLElement {
  const b = node('button', cls, label);
  b.dataset.btn = id;
  b.addEventListener('click', f);
  return b;
}

const labelOf = (f: TextField | 'age'): string => {
  const tx = text().swap;
  if (f === 'origin' || f === 'temperament' || f === 'history' || f === 'creed') return tx[f];
  return tx.edit.fields[f];
};

const errorText = (e: EditError): string => {
  const t = text().swap.edit;
  return e === 'empty' ? t.empty : e === 'long' ? t.long : t.badAge;
};

/** 计数文字与超限标记（按整理后的值计宽） */
function paintCount(n: HTMLElement, f: TextField, raw: string): void {
  const used = widthOf(cleanText(f, raw));
  n.textContent = text().swap.edit.count(used, TEXT_LIMITS[f]);
  n.className = used > TEXT_LIMITS[f] ? 'edit-count over' : 'edit-count';
}

/** 一行：标签 | 输入框 | 计数；有错误时下一行就地标出 */
function fieldRow(f: TextField | 'age', st: EditState): HTMLElement {
  const row = node('div', 'edit-row');
  row.dataset.edit = f;
  const input = document.createElement(f !== 'age' && isProfileField(f) ? 'textarea' : 'input') as HTMLInputElement;
  input.className = 'edit-input';
  input.dataset.field = f;
  if (f === 'age') input.inputMode = 'numeric';
  else input.setAttribute('rows', '2');
  input.value = f === 'age' ? st.draft.age : st.draft.text[f];
  const count = node('span', 'edit-count');
  if (f === 'age') {
    input.addEventListener('input', () => void (st.draft.age = input.value));
  } else {
    paintCount(count, f, input.value);
    input.addEventListener('input', () => {
      st.draft.text[f] = input.value;
      paintCount(count, f, input.value);
    });
  }
  row.append(node('label', 'edit-label', labelOf(f)), input, count);
  const err = st.errors[f];
  if (err !== undefined) {
    const e = node('div', 'edit-err', errorText(err));
    e.dataset.editError = f;
    row.appendChild(e);
  }
  return row;
}

const FORM_ORDER: readonly (TextField | 'age')[] = ['name', 'surname', 'region', 'gender', 'age', 'origin', 'temperament', 'history', 'creed'];

/** 表单（右栏）：标题、范围说明、九行、取消 / 预览 */
export function editFormNode(m: EditModel): HTMLElement {
  const t = text().swap.edit;
  const box = node('div', 'swap-profile edit-form');
  box.dataset.editStage = 'form';
  box.append(node('div', 'swap-name', t.title(personText(m.profile.id, currentLocale(), 'name'))), node('div', 'settings-note edit-scope', t.scope(LOCALE_NAMES[currentLocale()])));
  for (const f of FORM_ORDER) box.appendChild(fieldRow(f, m.state));
  const acts = node('div', 'prep-actions edit-actions');
  acts.append(button('btn ghost', 'edit-cancel', text().swap.cancel, m.onCancel), button('btn primary', 'edit-preview', t.preview, m.onPreview));
  box.appendChild(acts);
  return box;
}

/** 预览（右栏）：面板现有的档案显示（新值）＋ 桌面名牌示意 ＋ 不可撤销提示；返回修改 / 确认修改 */
export function editPreviewNode(m: EditModel): HTMLElement {
  const t = text().swap.edit;
  const d = m.state.draft;
  const box = node('div', 'swap-profile edit-preview');
  box.dataset.editStage = 'preview';
  const title = node('div', 'swap-title');
  title.append(node('span', 'swap-name', d.text.name), node('span', 'settings-note', `${m.profile.id} · ${d.text.region} · ${d.text.gender} · ${d.age}`));
  const table = node('table', 'settings-table prof');
  for (const f of ['origin', 'temperament', 'history', 'creed'] as const) {
    const tr = node('tr', '');
    tr.append(node('td', '', labelOf(f)), node('td', '', d.text[f]));
    table.appendChild(tr);
  }
  const demo = node('div', 'plate-demo');
  const tag = node('span', 'plate-demo-name', plateNameOf(d.text));
  tag.dataset.plateDemo = '1';
  demo.append(node('span', 'settings-note', t.plateDemo), tag);
  const warn = node('div', 'edit-warn', t.irreversible);
  const acts = node('div', 'prep-actions edit-actions');
  acts.append(button('btn ghost', 'edit-back', t.back, m.onBack), button('btn primary', 'edit-confirm', t.confirm, m.onConfirm));
  box.append(title, table, demo, warn, acts);
  return box;
}

export const editNode = (m: EditModel): HTMLElement => (m.state.stage === 'form' ? editFormNode(m) : editPreviewNode(m));
