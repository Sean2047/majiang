// app/records.ts —— 牌谱屏（node8，TASK-050 §1.3，mockup rev050 A）。薄 DOM，无业务分支。
// 左上「返回」；两卡：导入牌谱文件（选择文件… → 读文本交 onImport；失败信息显示在本卡）· 按 seed 观战（输入框 + 开始观战；难度取设置档位）。
// 种子输入框的值不存档（app 层内存里保留，重绘不丢）；解析同 ?seed=（parseSeedParam），另判空串（Number('') === 0）。
// TASK-059 ▢-6（mockup rev059 F）：按 seed 观战增"立直 / 港式"二选一（缺省立直；同一 seed 在两套规则下是两场不同的对局）。
import { parseSeedParam } from './flow.js';
import { fileButton } from './settings.js';
import type { SessionRuleId } from '../ruleset/registry.js';
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';

export interface RecordsModel {
  readonly onBack: () => void;
  /** 选中的牌谱文件的文本 */
  readonly onImport: (text: string) => void;
  /** 导入失败的信息；null ＝ 无 */
  readonly importError: string | null;
  /** 输入框当前文字 */
  readonly seedText: string;
  readonly onSeedText: (text: string) => void;
  /** 种子无效的提示；null ＝ 无 */
  readonly seedError: string | null;
  /** 设置里的难度档位名（"中级"） */
  readonly levelLabel: string;
  /** 按 seed 观战所选的规则集 */
  readonly rule: SessionRuleId;
  readonly onRule: (r: SessionRuleId) => void;
  readonly onSpectate: () => void;
}

/** 规则选择（顺序 ＝ mockup；TASK-068 增台式、TASK-075 增川式、TASK-085 增血流）；按钮文字取自 text().records.rules */
const RULE_CHOICES: readonly SessionRuleId[] = ['riichi', 'macau', 'taiwan', 'sichuan', 'xueliu'];

/** 种子无效时的卡内提示——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const SEED_INVALID = zhHans.records.seedInvalid;

/** 输入框里的种子：首尾空白去掉后为空 ⇒ 无效；其余同 ?seed=（合法整数 ⇒ 种子，否则无效）。无效为 null */
export function parseSeedInput(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const { seed, invalid } = parseSeedParam(t);
  return invalid ? null : seed;
}

function node(tag: string, cls: string, text?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function button(cls: string, id: string, text: string, onClick: () => void): HTMLElement {
  const b = node('button', cls, text);
  b.dataset.btn = id;
  b.addEventListener('click', onClick);
  return b;
}

function importCard(m: RecordsModel): HTMLElement {
  const card = node('div', 'settings-card records-card');
  card.dataset.records = 'import';
  const actions = node('div', 'home-entry-actions');
  const t = text().records;
  actions.appendChild(fileButton('btn primary', 'import-record', t.chooseFile, m.onImport));
  card.append(node('h2', '', t.importTitle), node('div', 'home-sub', t.importSub), actions);
  if (m.importError !== null) {
    const err = node('div', 'records-error', m.importError);
    err.dataset.recordsError = '1';
    card.appendChild(err);
  }
  return card;
}

function seedCard(m: RecordsModel): HTMLElement {
  const card = node('div', 'settings-card records-card');
  card.dataset.records = 'seed';
  const input = document.createElement('input');
  input.className = 'records-seed';
  input.inputMode = 'numeric';
  input.value = m.seedText;
  input.dataset.recordsSeed = '1';
  input.addEventListener('input', () => m.onSeedText(input.value));
  const rules = node('div', 'settings-row seg');
  rules.dataset.recordsRule = m.rule;
  const t = text().records;
  RULE_CHOICES.forEach((id) => {
    const b = button(`btn sm ${id === m.rule ? 'primary' : 'ghost'}`, 'seed-rule', t.rules[id], () => m.onRule(id));
    b.dataset.rule = id;
    b.setAttribute('aria-pressed', String(id === m.rule));
    rules.appendChild(b);
  });
  const row = node('div', 'settings-row home-entry-actions');
  row.append(input, button('btn primary', 'spectate-seed', t.startSpectate, m.onSpectate));
  card.append(node('h2', '', t.seedTitle), node('div', 'home-sub', t.seedSub), rules, row);
  if (m.seedError !== null) {
    const err = node('div', 'records-error', m.seedError);
    err.dataset.seedError = '1';
    card.appendChild(err);
  }
  card.appendChild(node('div', 'settings-note', t.levelNote(m.levelLabel)));
  return card;
}

export function paintRecords(root: HTMLElement, m: RecordsModel): void {
  const box = node('div', 'settings records');
  const head = node('div', 'settings-head');
  head.append(button('btn ghost sm', 'back', text().records.back, m.onBack), node('h1', '', text().records.title));
  const grid = node('div', 'settings-grid');
  grid.append(importCard(m), seedCard(m));
  box.append(head, grid);
  root.replaceChildren(box);
}
