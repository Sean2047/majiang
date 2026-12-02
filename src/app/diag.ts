// app/diag.ts —— 检测页（TASK-110 §1.1，DoD 0）：网址带 ?diag=1 时不进游戏，列出本机浏览器（含微信内置浏览器）对本游戏要用到的能力，
//   供开发者在安卓 / iPhone 微信里真机截图；另带试按键（试全屏 / 退出全屏、试返回微信、试横屏锁定）。不带 ?diag=1 时界面不变。
//
// 只读：不进 startApp（不读写存档、不建 Worker）；INV-A9：不发任何网络请求（Cache Storage / IndexedDB / storage 都是本机接口）；
//   UA 原文只显示在屏上，不写存档、不外传。
// 存档是否存在：只用 indexedDB.databases() 看库名，库在才以无版本号方式打开并只读计数——库不在时绝不 open('majiang')：
//   无版本号的 open 会新建一个 1 版空库（无对象仓库），游戏之后 open(…, 1) 不触发 upgradeneeded ⇒ 存档仓库永远缺失。
//   databases() 不可用（旧 Safari 等）⇒ "无法判断"。IndexedDB 能否打开另用一个探测库（majiang-diag-probe），打开即关闭并删除。
// 能力集合以 DiagEnv 注入（单测给缺能力的假对象：无 serviceWorker / caches / storage / WeixinJSBridge 各一例，DoD 6）。
// 语言：不读存档，按 navigator.language 选四语之一（localeOf）。
import { text, setLocale } from '../shell/text/index.js';
import type { Locale } from '../shell/text/index.js';

/** 检测页要读的本机能力；缺的能力为 undefined（单测注入） */
export interface DiagEnv {
  readonly ua: string;
  readonly language: string;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  /** matchMedia('(orientation: landscape)')；不可用为 null */
  readonly landscape: boolean | null;
  readonly online: boolean | undefined;
  readonly serviceWorker?: {
    readonly controller: unknown;
    getRegistration(): Promise<{ active?: { state: string } | null; installing?: unknown; waiting?: unknown } | undefined>;
  };
  readonly caches?: { keys(): Promise<string[]>; open(name: string): Promise<{ keys(): Promise<readonly unknown[]> }> };
  readonly storage?: { estimate?: () => Promise<{ usage?: number; quota?: number }>; persisted?: () => Promise<boolean> };
  readonly indexedDB?: IDBFactory;
  readonly fullscreenEnabled: boolean | undefined;
  readonly orientationLock: boolean;
  /** WeixinJSBridge 此刻是否存在 */
  readonly bridge: () => boolean;
}

export interface DiagRow {
  readonly key: keyof ReturnType<typeof text>['diag']['rows'];
  readonly value: string;
}

/** 游戏存档库名（同 idbStore.ts DB_NAME）与仓库名 */
const SAVE_DB = 'majiang';
const SAVE_STORE = 'save';
const PROBE_DB = 'majiang-diag-probe';
/** 本机 IndexedDB 回调可能永不到（个别内置浏览器）：超时即"无法判断" */
const IDB_TIMEOUT_MS = 3000;

/** navigator.language → 界面语言：zh-TW / zh-HK / zh-MO / zh-Hant ⇒ 繁体；其余 zh ⇒ 简体；ja、en；其他 ⇒ 简体 */
export function localeOf(language: string): Locale {
  const l = language.toLowerCase();
  if (l.startsWith('zh')) return /hant|tw|hk|mo/.test(l) ? 'zh-Hant' : 'zh-Hans';
  if (l.startsWith('ja')) return 'ja';
  if (l.startsWith('en')) return 'en';
  return 'zh-Hans';
}

/** UA → 系统 */
export function osOf(ua: string): string {
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  return text().diag.osOther;
}

/** UA → 是否微信内置浏览器（含版本号段） */
export function wechatOf(ua: string): string {
  const t = text().diag;
  const m = /MicroMessenger\/([\d.]+)/i.exec(ua);
  if (m) return `${t.yes} · ${m[1]}`;
  return /MicroMessenger/i.test(ua) ? t.yes : t.no;
}

const yesNo = (b: boolean): string => (b ? text().diag.yes : text().diag.no);
const errMsg = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));
const mb = (n: number): string => `${(n / 1048576).toFixed(1)} MB`;

/** 取一项：抛错 ⇒ "出错：…"（任何一项失败不影响其余各项） */
async function safe(f: () => Promise<string> | string): Promise<string> {
  try {
    return await f();
  } catch (e) {
    return text().diag.failed(errMsg(e));
  }
}

function withTimeout<T>(p: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback), IDB_TIMEOUT_MS);
    p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e: unknown) => (clearTimeout(timer), reject(e instanceof Error ? e : new Error(String(e)))),
    );
  });
}

async function swState(env: DiagEnv): Promise<string> {
  const t = text().diag;
  if (!env.serviceWorker) return t.unsupported;
  const reg = await env.serviceWorker.getRegistration();
  if (!reg) return t.none;
  const parts: string[] = [];
  if (reg.active) parts.push(`active: ${reg.active.state}`);
  if (reg.installing) parts.push('installing');
  if (reg.waiting) parts.push('waiting');
  return parts.length > 0 ? parts.join(' · ') : t.none;
}

async function cacheState(env: DiagEnv): Promise<string> {
  const t = text().diag;
  if (!env.caches) return t.unsupported;
  const names = (await env.caches.keys()).filter((k) => k.startsWith('majiang-'));
  if (names.length === 0) return t.none;
  const parts: string[] = [];
  for (const n of names) parts.push(`${n} · ${t.entries((await (await env.caches.open(n)).keys()).length)}`);
  return parts.join(' | ');
}

async function storageState(env: DiagEnv): Promise<string> {
  const t = text().diag;
  if (!env.storage?.estimate) return t.unsupported;
  const e = await env.storage.estimate();
  return `${e.usage === undefined ? '?' : mb(e.usage)} / ${e.quota === undefined ? '?' : mb(e.quota)}`;
}

async function persistedState(env: DiagEnv): Promise<string> {
  if (!env.storage?.persisted) return text().diag.unsupported;
  return yesNo(await env.storage.persisted());
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IDBRequest failed'));
  });
}

/** 探测库：打开即关闭并删除（不碰游戏存档库） */
async function idbState(env: DiagEnv): Promise<string> {
  const t = text().diag;
  const idb = env.indexedDB;
  if (!idb) return t.unsupported;
  const db = await withTimeout(request(idb.open(PROBE_DB)), null);
  if (db === null) return t.unknown;
  db.close();
  idb.deleteDatabase(PROBE_DB);
  return t.yes;
}

/** 存档：只在 databases() 列出游戏库时才打开（见文件头），只读计数 */
async function saveState(env: DiagEnv): Promise<string> {
  const t = text().diag;
  const idb = env.indexedDB;
  if (!idb) return t.unsupported;
  if (typeof idb.databases !== 'function') return t.unknown;
  const list = await withTimeout(idb.databases(), null);
  if (list === null) return t.unknown;
  if (!list.some((d) => d.name === SAVE_DB)) return t.none;
  const db = await withTimeout(request(idb.open(SAVE_DB)), null);
  if (db === null) return t.unknown;
  try {
    if (!db.objectStoreNames.contains(SAVE_STORE)) return t.none;
    const n = await request(db.transaction(SAVE_STORE, 'readonly').objectStore(SAVE_STORE).count());
    return n === 0 ? t.none : `${t.yes} · ${t.entries(n)}`;
  } finally {
    db.close();
  }
}

/** 全部检测项（顺序即屏上顺序）；bridgeReady ＝ 已收到 WeixinJSBridgeReady 事件 */
export async function collectDiag(env: DiagEnv, bridgeReady: boolean): Promise<DiagRow[]> {
  const t = text().diag;
  const build = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : t.unknown;
  const rows: [DiagRow['key'], () => Promise<string> | string][] = [
    ['build', () => build],
    ['wechat', () => wechatOf(env.ua)],
    ['os', () => osOf(env.ua)],
    ['viewport', () => `${env.width} × ${env.height} @ ${env.dpr}`],
    ['orientation', () => (env.landscape === null ? t.unknown : env.landscape ? t.landscape : t.portrait)],
    ['online', () => (env.online === undefined ? t.unknown : yesNo(env.online))],
    ['sw', () => yesNo(env.serviceWorker !== undefined)],
    ['swState', () => swState(env)],
    ['controlled', () => (env.serviceWorker ? yesNo(env.serviceWorker.controller != null) : t.unsupported)],
    ['cache', () => cacheState(env)],
    ['storage', () => storageState(env)],
    ['persisted', () => persistedState(env)],
    ['idb', () => idbState(env)],
    ['save', () => saveState(env)],
    ['fullscreen', () => (env.fullscreenEnabled === undefined ? t.unsupported : yesNo(env.fullscreenEnabled))],
    ['orientationLock', () => yesNo(env.orientationLock)],
    ['bridge', () => (bridgeReady ? t.bridgeReady : env.bridge() ? t.yes : t.no)],
    ['ua', () => env.ua],
  ];
  return Promise.all(rows.map(async ([key, f]) => ({ key, value: await safe(f) })));
}

type Loose = Record<string, unknown>;

/** 浏览器里的真实能力 */
export function browserEnv(): DiagEnv {
  const nav = navigator as unknown as Loose;
  const doc = document as unknown as Loose;
  const scr = screen as unknown as { orientation?: { lock?: unknown } };
  const mm = typeof window.matchMedia === 'function' ? window.matchMedia('(orientation: landscape)').matches : null;
  const fs = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled;
  return {
    ua: navigator.userAgent,
    language: navigator.language,
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: window.devicePixelRatio,
    landscape: mm,
    online: typeof navigator.onLine === 'boolean' ? navigator.onLine : undefined,
    serviceWorker: 'serviceWorker' in navigator ? (nav.serviceWorker as DiagEnv['serviceWorker']) : undefined,
    caches: typeof caches === 'object' ? caches : undefined,
    storage: (nav.storage as DiagEnv['storage']) ?? undefined,
    indexedDB: typeof indexedDB === 'object' ? indexedDB : undefined,
    fullscreenEnabled: typeof fs === 'boolean' ? fs : undefined,
    orientationLock: typeof scr.orientation?.lock === 'function',
    bridge: () => typeof (window as unknown as Loose).WeixinJSBridge === 'object',
  };
}

/** 试按键的动作（真实浏览器 actions()；单测可换假对象） */
export interface DiagActions {
  fullscreen(): Promise<void>;
  exitFullscreen(): Promise<void>;
  /** WeixinJSBridge.invoke('closeWindow')；回调结果（err_msg）原样返回 */
  closeWindow(): Promise<string>;
  lockLandscape(): Promise<void>;
}

type FsFn = (this: unknown) => Promise<void> | void;

export function browserActions(): DiagActions {
  const call = async (o: unknown, names: string[]): Promise<void> => {
    const rec = o as Record<string, FsFn | undefined>;
    const f = names.map((n) => rec[n]).find((x) => typeof x === 'function');
    if (!f) throw new Error(text().diag.unsupported);
    await f.call(o);
  };
  return {
    fullscreen: () => call(document.documentElement, ['requestFullscreen', 'webkitRequestFullscreen']),
    exitFullscreen: () => call(document, ['exitFullscreen', 'webkitExitFullscreen']),
    closeWindow: () =>
      new Promise((resolve, reject) => {
        const b = (window as unknown as { WeixinJSBridge?: { invoke(n: string, a: object, cb: (r: unknown) => void): void } }).WeixinJSBridge;
        if (!b) return reject(new Error(text().diag.unsupported));
        b.invoke('closeWindow', {}, (r) => resolve(JSON.stringify(r)));
      }),
    lockLandscape: async () => {
      const o = (screen as unknown as { orientation?: { lock?: (o: string) => Promise<void> } }).orientation;
      if (typeof o?.lock !== 'function') throw new Error(text().diag.unsupported);
      await o.lock('landscape');
    },
  };
}

function el(tag: string, cls: string, txt?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (txt !== undefined) n.textContent = txt;
  return n;
}

function table(rows: readonly DiagRow[]): HTMLElement {
  const t = text().diag;
  const tbl = el('table', 'diag-table');
  for (const r of rows) {
    const tr = el('tr', '');
    const v = el('td', '', r.value);
    v.dataset.diag = r.key;
    tr.append(el('th', '', t.rows[r.key]), v);
    tbl.appendChild(tr);
  }
  return tbl;
}

export interface DiagModel {
  readonly rows: readonly DiagRow[];
  /** 最近一次试按键的结果；null ＝ 无 */
  readonly status: string | null;
  readonly bridge: boolean;
  readonly onTry: (what: 'fullscreen' | 'exitFullscreen' | 'close' | 'lock') => void;
  readonly onRecheck: () => void;
}

/** 画检测页（纯绘制） */
export function paintDiag(root: HTMLElement, m: DiagModel): void {
  const t = text().diag;
  const box = el('div', 'diag');
  const btn = (id: string, label: string, f: (() => void) | null): HTMLElement => {
    const b = el('button', 'btn sm', label);
    b.dataset.btn = id;
    if (f === null) b.setAttribute('disabled', '');
    else b.addEventListener('click', f);
    return b;
  };
  const bar = el('div', 'diag-actions');
  const enter = el('a', 'btn sm', t.enter);
  enter.setAttribute('href', './');
  bar.append(
    btn('fullscreen', t.tryFullscreen, () => m.onTry('fullscreen')),
    btn('exitFullscreen', t.exitFullscreen, () => m.onTry('exitFullscreen')),
    btn('close', t.tryClose, m.bridge ? () => m.onTry('close') : null),
    btn('lock', t.tryLock, () => m.onTry('lock')),
    btn('recheck', t.recheck, m.onRecheck),
    enter,
  );
  box.append(el('h1', 'diag-title', t.title), el('div', 'settings-note', t.note), bar);
  if (m.status !== null) {
    const s = el('div', 'diag-status', m.status);
    s.dataset.diagStatus = '1';
    box.appendChild(s);
  }
  box.appendChild(table(m.rows));
  root.replaceChildren(box);
}

const LABEL = { fullscreen: 'tryFullscreen', exitFullscreen: 'exitFullscreen', close: 'tryClose', lock: 'tryLock' } as const;

/** 检测页入口（main.ts 读到 ?diag 时调用）：选语言、检测、画；WeixinJSBridgeReady 到达、全屏切换、窗口尺寸变化或点"重新检测"时重测重画。
 *  envOf 每次重测都重新取（视口、方向、联网随时会变） */
export function startDiag(root: HTMLElement, envOf: () => DiagEnv = browserEnv, act: DiagActions = browserActions()): void {
  const l = localeOf(envOf().language);
  setLocale(l);
  document.documentElement.lang = l === 'zh-Hans' ? 'zh-CN' : l;
  document.title = text().diag.title;
  root.dataset.diag = 'loading';
  let bridgeReady = false;
  let status: string | null = null;
  let rows: readonly DiagRow[] = [];
  let bridgeNow = false;
  const draw = (): void => paintDiag(root, { rows, status, bridge: bridgeReady || bridgeNow, onTry, onRecheck: run });
  function run(): void {
    const env = envOf();
    bridgeNow = env.bridge();
    void collectDiag(env, bridgeReady).then((r) => {
      rows = r;
      draw();
      root.dataset.diag = 'ready';
    });
  }
  function onTry(what: keyof typeof LABEL): void {
    const t = text().diag;
    const p: Promise<string | void> =
      what === 'fullscreen' ? act.fullscreen() : what === 'exitFullscreen' ? act.exitFullscreen() : what === 'close' ? act.closeWindow() : act.lockLandscape();
    p.then(
      (r) => (status = t.outcome(t[LABEL[what]], typeof r === 'string' ? `${t.ok} · ${r}` : t.ok)),
      (e: unknown) => (status = t.outcome(t[LABEL[what]], t.failed(errMsg(e)))),
    ).finally(run);
  }
  document.addEventListener('WeixinJSBridgeReady', () => {
    bridgeReady = true;
    run();
  });
  document.addEventListener('fullscreenchange', run);
  window.addEventListener('resize', run);
  run();
}
