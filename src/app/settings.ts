// app/settings.ts —— 辅助显示开关（TASK-032 §1.5）：localStorage 读写 + 设置屏（node2b 四区块，TASK-043 §1.4）
//
// 开关存 localStorage（DEC-117 ⑧；TASK-042 起另存进存档、双写）。每处读写都包 try/catch：读失败 / 解析失败 / 字段缺失或非布尔
// 一律回落默认值（三项全开，DEC-120 ④）；写失败静默忽略，本次打开期间仍按内存值生效。
// 设置屏（结构对齐 node2b）：①辅助显示 三开关 +"若和了的期望打点 暂不提供"（DEC-117 ①推迟，不留关着的开关）+"危险牌提示 不提供"；
// ②演出速度 三档 + AI 思考延迟区间 + 结算自动前进开关；③存档 当前存档 / 大小 / 持久化 + 导出 / 导入 / 删除（两步确认，不弹对话框）；
// ④关于 规则集 / AI 版本 / 构建 / 网络 + 牌面图署名 / 许可 / 出处 / 改动 / 人物立绘（TASK-049 §1.2；URI 为纯文本，不做链接，DEC-154 ⑨）。薄 DOM：显示数据全部由 game.ts 给出，本文件不读存档、不算节奏。
// TASK-087 §1.4：第五区块"声音"——一个开关"语音播报"（缺省开，▢-2，无音量滑杆）；关于加第七行"语音"。
// TASK-094 §1.3：第六区块"语言"（▢-6 A：声音之后、关于之前）——四个分段按钮（各语言以自己的文字写名，LOCALE_NAMES），未接入的置灰"开发中"。
import type { AssistKey, AssistToggles } from '../shell/render/index.js';
import { DELAY_RANGE, PACING_SPEEDS } from './pacing.js';
import type { PacingPolicy, PacingSpeed, Schedule } from './pacing.js';
import { currentLocale, LOCALE_NAMES, LOCALES, text } from '../shell/text/index.js';
import type { Locale } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';

export const ASSIST_STORAGE_KEY = 'majiang.assist.v1';
export const DEFAULT_TOGGLES: AssistToggles = { shanten: true, waits: true, remaining: true };
const KEYS: readonly AssistKey[] = ['shanten', 'waits', 'remaining'];

/** 只用到的 Storage 子集；取得它本身也可能抛（隐私模式 / 禁用站点数据），故以 getter 注入 */
export type AssistStore = Pick<Storage, 'getItem' | 'setItem'>;

export function loadToggles(store: () => AssistStore): AssistToggles {
  try {
    const raw = store().getItem(ASSIST_STORAGE_KEY);
    if (raw === null) return DEFAULT_TOGGLES;
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return DEFAULT_TOGGLES;
    const o = v as Record<string, unknown>;
    if (!KEYS.every((k) => typeof o[k] === 'boolean')) return DEFAULT_TOGGLES;
    return { shanten: o.shanten as boolean, waits: o.waits as boolean, remaining: o.remaining as boolean };
  } catch {
    return DEFAULT_TOGGLES;
  }
}

export function saveToggles(store: () => AssistStore, t: AssistToggles): void {
  try {
    store().setItem(ASSIST_STORAGE_KEY, JSON.stringify({ shanten: t.shanten, waits: t.waits, remaining: t.remaining }));
  } catch {
    // 写失败（配额 / 禁用）：静默，内存值照常生效
  }
}

export const anyOn = (t: AssistToggles): boolean => t.shanten || t.waits || t.remaining;

// ── 删除存档的两步确认（DEC-147 ▢-5：不用浏览器对话框） ──

/** 第一次点击后等这么久仍未再点即复原 */
export const DELETE_CONFIRM_MS = 3000;

export interface TwoStep {
  /** 已点过一次、等待确认 */
  readonly armed: boolean;
  click(): void;
  dispose(): void;
}

/** 第一次 click 武装（onChange 重绘按钮文案），DELETE_CONFIRM_MS 内再点 ⇒ onConfirm，否则复原 */
export function twoStep(schedule: Schedule, onConfirm: () => void, onChange: () => void): TwoStep {
  let cancel: (() => void) | null = null;
  const disarm = (): void => {
    cancel?.();
    cancel = null;
  };
  return {
    get armed() {
      return cancel !== null;
    },
    click(): void {
      if (cancel !== null) return (disarm(), onConfirm());
      cancel = schedule(() => ((cancel = null), onChange()), DELETE_CONFIRM_MS);
      onChange();
    },
    dispose: disarm,
  };
}

// ── 设置屏（薄 DOM） ──

export interface SaveSection {
  /** 进行中对局的摘要，或"无进行中的对局" */
  readonly current: string;
  /** "约 42 KB"（exportSave 文本的字节数） */
  readonly size: string;
  /** 存储持久化状态（navigator.storage.persist 的结果） */
  readonly persisted: string;
  /** 上一次导入 / 删除的结果；null ＝ 无 */
  readonly message: string | null;
  readonly deleteArmed: boolean;
  readonly onExport: () => void;
  /** 选中文件的文本（读文件在本文件，校验与写入在 game.ts） */
  readonly onImport: (text: string) => void;
  readonly onDelete: () => void;
}

export interface AboutSection {
  readonly ruleset: string;
  readonly aiVersion: string;
  readonly build: string;
  readonly network: string;
  /** 以下两项来自 shell/render/credits.ts（TASK-049 §1.1；TASK-086 删许可 / 出处 / 改动），由 game.ts 填 */
  readonly tileArt: string;
  readonly portraits: string;
  /** 语音来源（TASK-087，credits.ts VOICE_NOTE） */
  readonly voice: string;
  /** 许可（TASK-104，text().credits.license） */
  readonly license: string;
}

export interface SettingsModel {
  readonly toggles: AssistToggles;
  readonly onToggle: (key: AssistKey) => void;
  readonly onBack: () => void;
  readonly pacing: PacingPolicy;
  readonly onSpeed: (s: PacingSpeed) => void;
  readonly onAutoAdvance: () => void;
  /** 语音播报开关（TASK-087） */
  readonly voice: boolean;
  readonly onVoice: () => void;
  /** 音量 0–100 %（TASK-102）：拖动中（input）只调播放器增益、不重画不写档；松手（change）写档、重画、试听 */
  readonly volume: number;
  readonly onVolumeInput: (v: number) => void;
  readonly onVolumeChange: (v: number) => void;
  /** 界面语言（TASK-094）：点选即切换、重画、写存档 */
  readonly locale: Locale;
  readonly onLocale: (l: Locale) => void;
  readonly save: SaveSection;
  readonly about: AboutSection;
}

/** 音量范围与步长（TASK-102 §1.1：0–100 %、步长 5 %；存档校验 save.ts isVolume 同用） */
export const VOLUME_MAX = 100;
export const VOLUME_STEP = 5;

/** 辅助显示三项（行名取自 text().settings.assistRows） */
const ROWS: readonly AssistKey[] = ['shanten', 'waits', 'remaining'];

/** 演出速度档名——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text().settings.speeds 取 */
export const SPEED_LABEL: Readonly<Record<PacingSpeed, string>> = zhHans.settings.speeds;

/** "200–800 ms"；跳过档 "0 ms" */
export function delayLabel(speed: PacingSpeed): string {
  const [min, max] = DELAY_RANGE[speed];
  return min === max ? `${min} ms` : `${min}–${max} ms`;
}

const KB = 1024;

/** 字节数 → "约 42 KB"（< 1 KB 写字节；≥ 1 MB 一位小数） */
export function sizeLabel(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  if (bytes < KB * KB) return text().settings.sizeKb(Math.round(bytes / KB));
  return text().settings.sizeMb((bytes / KB / KB).toFixed(1));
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

function row(label: string, value: HTMLElement | string): HTMLElement {
  const tr = node('tr', '');
  const cell = node('td', 'num');
  if (typeof value === 'string') cell.textContent = value;
  else cell.appendChild(value);
  tr.append(node('td', '', label), cell);
  return tr;
}

function switchOf(label: string, on: boolean, onClick: () => void, key: string): HTMLElement {
  const sw = node('button', `sw${on ? ' on' : ''}`);
  sw.appendChild(node('i', ''));
  sw.dataset.toggle = key;
  sw.setAttribute('aria-pressed', String(on));
  sw.setAttribute('aria-label', label);
  sw.addEventListener('click', onClick);
  return sw;
}

const badge = (cls: string, text: string): HTMLElement => node('span', `badge ${cls}`, text);

function card(id: string, title: string, ...body: HTMLElement[]): HTMLElement {
  const c = node('div', 'settings-card');
  c.dataset.settings = id;
  c.append(node('h2', '', title), ...body);
  return c;
}

function table(rows: HTMLElement[]): HTMLElement {
  const t = node('table', 'settings-table');
  t.append(...rows);
  return t;
}

function assistCard(m: SettingsModel): HTMLElement {
  const t = text().settings;
  const rows = ROWS.map((k) => row(t.assistRows[k], switchOf(t.assistRows[k], m.toggles[k], () => m.onToggle(k), k)));
  rows.push(row(t.expectedValue, badge('dev', t.notYet)), row(t.dangerHint, badge('dev', t.notProvided)));
  return card('assist', t.assist, table(rows), node('div', 'settings-note', t.assistNote));
}

function pacingCard(m: SettingsModel): HTMLElement {
  const seg = node('div', 'settings-row');
  for (const sp of PACING_SPEEDS) {
    const on = sp === m.pacing.speed;
    const b = button(`btn sm ${on ? 'primary' : 'ghost'}`, `speed-${sp}`, text().settings.speeds[sp], () => m.onSpeed(sp));
    b.dataset.speed = sp;
    b.setAttribute('aria-pressed', String(on));
    seg.appendChild(b);
  }
  const t = text().settings;
  const auto = switchOf(t.autoAdvance, m.pacing.autoAdvance, m.onAutoAdvance, 'autoAdvance');
  const note = node('div', 'settings-note', t.pacingNote);
  return card('pacing', t.pacing, seg, table([row(t.aiDelay, delayLabel(m.pacing.speed)), row(t.autoAdvance, auto)]), note);
}

/** "85 %"（数字与 % 之间半角空格，四语相同，DEC-340 ☑-5） */
export const volumeLabel = (v: number): string => `${v} %`;

/** 音量滑块 ＋ 百分数（原生 range，同 portraitCrop 缩放滑块写法）；开关关时仍可调 */
function volumeControl(m: SettingsModel, label: string): HTMLElement {
  const wrap = node('span', 'volume-ctl');
  const slider = document.createElement('input') as HTMLInputElement;
  slider.type = 'range';
  slider.className = 'volume-slider';
  slider.min = '0';
  slider.max = String(VOLUME_MAX);
  slider.step = String(VOLUME_STEP);
  slider.value = String(m.volume);
  slider.setAttribute('aria-label', label);
  slider.dataset.volume = '1';
  const pct = node('span', 'volume-pct', volumeLabel(m.volume));
  pct.dataset.volumePct = '1';
  const read = (): number => Number(slider.value);
  slider.addEventListener('input', () => ((pct.textContent = volumeLabel(read())), m.onVolumeInput(read())));
  slider.addEventListener('change', () => m.onVolumeChange(read()));
  wrap.append(slider, pct);
  return wrap;
}

function voiceCard(m: SettingsModel): HTMLElement {
  const t = text().settings;
  const sw = switchOf(t.voice, m.voice, m.onVoice, 'voice');
  const note = node('div', 'settings-note', t.voiceNote);
  return card('voice', t.sound, table([row(t.voice, sw), row(t.volume, volumeControl(m, t.volume))]), note);
}

function languageCard(m: SettingsModel): HTMLElement {
  const t = text().settings;
  const seg = node('div', 'settings-row');
  for (const l of LOCALES) {
    const on = l === m.locale;
    const b = button(`btn sm ${on ? 'primary' : 'ghost'}`, `locale-${l}`, LOCALE_NAMES[l], () => m.onLocale(l));
    b.dataset.locale = l;
    b.lang = l; // 语言名以该语言的字形与字体显示（繁体界面里"简体中文"不落到缺字回退字体）
    b.setAttribute('aria-pressed', String(on));
    seg.appendChild(b);
  }
  return card('language', t.language, seg, node('div', 'settings-note', t.languageNote));
}

/** 隐藏的文件选择框 + 按钮：选中即读文本交给 onText（读失败交空文本，由调用方的校验报错）；牌谱屏导入共用（TASK-050） */
export function fileButton(btnCls: string, id: string, label: string, onText: (text: string) => void): HTMLElement {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.hidden = true;
  input.dataset.importFile = id;
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (f !== undefined) void f.text().then(onText, () => onText(''));
  });
  const wrap = node('span', '');
  wrap.append(button(btnCls, id, label, () => input.click()), input);
  return wrap;
}

/** 存档导入：读失败交空文本，由校验报"不是有效的 JSON" */
const importButton = (onImport: (text: string) => void): HTMLElement => fileButton('btn sm', 'import', text().settings.importSave, onImport);

function saveCard(m: SaveSection): HTMLElement {
  const actions = node('div', 'settings-row');
  const t = text().settings;
  const del = button(`btn sm ${m.deleteArmed ? 'danger' : 'ghost'}`, 'delete', m.deleteArmed ? t.deleteConfirm : t.deleteSave, m.onDelete);
  del.dataset.armed = String(m.deleteArmed);
  actions.append(button('btn sm', 'export', t.exportSave, m.onExport), importButton(m.onImport), del);
  const body = [table([row(t.currentSave, m.current), row(t.saveSize, m.size), row(t.persistence, m.persisted)]), actions];
  if (m.message !== null) body.push(node('div', 'settings-message', m.message));
  body.push(node('div', 'settings-note', t.saveNote));
  return card('save', t.save, ...body);
}

function aboutCard(a: AboutSection): HTMLElement {
  const t = text().settings.aboutRows;
  return card(
    'about',
    text().settings.about,
    table([
      row(t.ruleset, a.ruleset),
      row(t.aiVersion, a.aiVersion),
      row(t.build, a.build),
      row(t.network, badge('on', a.network)),
      row(t.tileArt, a.tileArt),
      row(t.portraits, a.portraits),
      row(t.voice, a.voice),
      row(t.license, a.license),
    ]),
    maker(),
  );
}

/** 署名（TASK-111 §1.1，☑-1）：八行表下方一行小字，与区块"注"同样式、不加行名；不进表、不进 credits / CREDITS.txt */
function maker(): HTMLElement {
  const n = node('div', 'settings-note', text().settings.maker);
  n.dataset.maker = '1';
  return n;
}

/** 区块（与顶栏）：id → [绘制, 该块显示所依赖的数据]。数据（连同界面语言）不变的块不重画（TASK-111 §1.4） */
type Part = readonly [build: () => HTMLElement, data: unknown];

function partsOf(m: SettingsModel): Readonly<Record<string, Part>> {
  const s = m.save;
  return {
    head: [() => headOf(m), null],
    assist: [() => assistCard(m), m.toggles],
    pacing: [() => pacingCard(m), m.pacing],
    save: [() => saveCard(s), [s.current, s.size, s.persisted, s.message, s.deleteArmed]],
    voice: [() => voiceCard(m), [m.voice, m.volume]],
    language: [() => languageCard(m), m.locale],
    about: [() => aboutCard(m.about), m.about],
  };
}

function headOf(m: SettingsModel): HTMLElement {
  const head = node('div', 'settings-head');
  head.append(node('h1', '', text().settings.title), button('btn ghost', 'back', text().settings.back, m.onBack));
  return head;
}

/** 已画出的设置屏：容器、各块的节点与签名（界面语言 ＋ 数据） */
interface Painted {
  readonly box: HTMLElement;
  readonly nodes: Map<string, { el: HTMLElement; sig: string }>;
}
const painted = new WeakMap<HTMLElement, Painted>();

const sigOf = (data: unknown): string => `${currentLocale()}|${JSON.stringify(data)}`;

/** 控件的身份（重画后按它找回焦点）：开关 / 按钮 / 滑块的 data-* */
const FOCUS_KEYS = ['toggle', 'btn', 'volume'] as const;
function focusKeyOf(el: Element | null | undefined): [string, string] | null {
  const ds = (el as HTMLElement | null | undefined)?.dataset;
  if (ds === undefined) return null;
  for (const k of FOCUS_KEYS) if (ds[k] !== undefined) return [k, ds[k]];
  return null;
}
function findIn(el: HTMLElement, key: readonly [string, string]): HTMLElement | null {
  if (el.dataset?.[key[0]] === key[1]) return el;
  for (const c of Array.from(el.children as unknown as ArrayLike<HTMLElement | string>)) {
    if (typeof c === 'string') continue;
    const hit = findIn(c, key);
    if (hit !== null) return hit;
  }
  return null;
}

/**
 * 设置屏。第一次（或从别的屏回来）整屏画；此后再画（点开关 / 速度档 / 存档区动作 / 切换语言）只换数据变了的那几块：
 * .settings 容器与其余块原样保留（滚动位置不变），被换块里原本有焦点的控件在新块里找回同一控件再聚焦（TASK-111 §1.4，☑-2）。
 * 切换语言 ⇒ 签名含界面语言，全部块都换（文字全变），容器仍保留、滚动位置照旧。返回本次新建的块数（M5）。
 */
export function paintSettings(root: HTMLElement, m: SettingsModel): number {
  const parts = partsOf(m);
  const prev = painted.get(root);
  if (prev !== undefined && prev.box.parentNode === root) return refresh(prev, parts);
  const nodes = new Map<string, { el: HTMLElement; sig: string }>();
  const make = (id: string): HTMLElement => {
    const [build, data] = parts[id]!;
    const el = build();
    nodes.set(id, { el, sig: sigOf(data) });
    return el;
  };
  const box = node('div', 'settings');
  const grid = node('div', 'settings-grid');
  grid.append(make('pacing'), make('save'));
  box.append(make('head'), make('assist'), grid, make('voice'), make('language'), make('about'));
  root.replaceChildren(box);
  painted.set(root, { box, nodes });
  return nodes.size;
}

function refresh(p: Painted, parts: Readonly<Record<string, Part>>): number {
  const top = p.box.scrollTop;
  const active = (globalThis as { document?: { activeElement?: Element | null } }).document?.activeElement ?? null;
  let n = 0;
  for (const [id, cur] of p.nodes) {
    const [build, data] = parts[id]!;
    const sig = sigOf(data);
    if (sig === cur.sig) continue;
    const key = active !== null && cur.el.contains(active) ? focusKeyOf(active) : null;
    const el = build();
    cur.el.replaceWith(el);
    p.nodes.set(id, { el, sig });
    n += 1;
    if (key !== null) findIn(el, key)?.focus({ preventScroll: true });
  }
  if (typeof top === 'number' && p.box.scrollTop !== top) p.box.scrollTop = top;
  return n;
}
