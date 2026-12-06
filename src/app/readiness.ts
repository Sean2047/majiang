// app/readiness.ts —— 下载完再开局（TASK-110 §1.3，☑-4 / ☑-5 / ☑-6）：游戏内容全部到本机之前，主界面"继续对局 / 开始新对局 / 观战"不可点。
//
// "全部内容"＝ SW 预缓存清单。三条路：
//   ① 本页已由 SW 接管（之前打开过、当前版本已装好）⇒ 一开始就绪（同步判定：首屏与改动前逐字节相同）；
//   ② 支持 SW 但本页未受控（首次打开 / 清过缓存）⇒ 以 SW 安装进度为准（sw.template.js postMessage { t: 'majiang-precache', done, total }）；
//      装好后状态为 installed，**在主界面时重新载入一次**页面（开局被挡着，不打断任何对局；在设置 / 牌谱屏则等回到主界面，reloadNow），
//      之后的页面由 SW 接管、全部资源从缓存取（只下一遍，F2）。
//      已有旧版接管者、新版装好在等待时同样重载：重载后由旧版接管（旧页面 ＋ 旧缓存自洽），新版在全部窗口关闭后生效（不变）。
//      重载最多一次（会话标记）：重载后仍未受控（如浏览器强制刷新绕过 SW）⇒ 不再挡（就绪）。
//   ③ 不支持 SW ⇒ 页面自己预加载（立绘 / 头像 / 牌面图、语音分块、AI 脚本；preload 由 main.ts 给），完成即就绪。
//   ②′ 支持 SW 但注册被拒（如用户关了站点数据，TD-A74，TASK-111 §1.2）⇒ 转走 ③（main.ts 有 SW 时也给 preload 作后备）；此后的重试都走预加载、不再注册。
//      没有 preload（node 测试）⇒ 照旧 failed。注册成功的路径不变。
//   离线包（file://）由 main.ts 直接视为就绪（文件都在本机）；node 测试不给 readiness ⇒ 主界面按就绪画。
// 失败：SW 安装失败（installing 变 redundant）、预加载失败、或 STALL_MS 内进度不动 ⇒ failed（主界面显示"下载未完成"＋"重试"＋"仍然开始"）。
//   失败分两种：停滞（只是慢）之后进度又来 ⇒ 回到下载中；硬失败（安装作废 / 预加载被拒）之后迟到的进度（同批其他文件此刻才下完）不改状态，
//   否则失败行会被迟到的进度盖回"下载中"、要等停滞计时才再显示失败（smoke 第㉓路实测：无 SW 路一张立绘 500 ⇒ 30 s 后才报失败）。
//   重试：SW 路再 register（续传：已缓存的条目 SW 跳过）、预加载路重跑；仍然开始 ⇒ 就绪（玩家自担卡顿）。
//   M4：重试在途（downloading）时"重试"键不画，不会叠两次；离开主界面（设置 / 牌谱）状态照走，回来按当前状态画；关闭页面 ⇒ 下次打开从续传开始。
// M5：每个进度消息一次状态更新 ＋ 一次回调（首次安装 44 个文件 ＋ 起始 1 次）。

export type Readiness =
  | { readonly kind: 'ready' }
  | { readonly kind: 'downloading'; readonly done: number; readonly total: number }
  | { readonly kind: 'failed'; readonly done: number; readonly total: number }
  /** SW 已装好、待重载接管：只在主界面重载（reloadNow，由 game.ts 画主界面时调；在设置 / 牌谱屏时等回到主界面） */
  | { readonly kind: 'installed' };

/** 进度停滞多久算失败（慢网下单个文件最大约 0.5 MB；100 KB/s 时约 5 s） */
export const STALL_MS = 30_000;

/** SW 进度消息 → {done, total}；不是本游戏的消息 ⇒ null */
export function progressOf(data: unknown): { done: number; total: number } | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.t !== 'majiang-precache' || typeof d.done !== 'number' || typeof d.total !== 'number') return null;
  return { done: d.done, total: d.total };
}

/** 百分比（向下取整；总数未知为 0） */
export function percentOf(r: Readiness): number {
  if (r.kind === 'ready' || r.kind === 'installed') return 100;
  return r.total <= 0 ? 0 : Math.min(100, Math.floor((r.done * 100) / r.total));
}

/** ServiceWorker 的子集 */
export interface SwWorker {
  readonly state: string;
  addEventListener(type: 'statechange', cb: () => void): void;
}
export interface SwRegistration {
  readonly installing: SwWorker | null;
  readonly waiting: SwWorker | null;
  readonly active: SwWorker | null;
}

export interface ReadinessEnv {
  /** 本页此刻是否由 SW 接管（navigator.serviceWorker.controller） */
  readonly controlled: boolean;
  /** 支持 SW 时：注册（重复调用 ＝ 重试）与进度消息；不支持为 null */
  readonly sw: { register(): Promise<SwRegistration>; onMessage(cb: (data: unknown) => void): void } | null;
  /** 页面预加载：不支持 SW 时为主路、支持 SW 时为注册被拒的后备（TASK-111）；逐项完成回调进度；null ＝ 无（不支持 SW 时即不挡） */
  readonly preload: ((progress: (done: number, total: number) => void) => Promise<void>) | null;
  /** 本会话是否已为接管重载过一次（读后清除） */
  readonly reloadedOnce: () => boolean;
  /** 记下"已重载"并重新载入页面；记不下（会话存储不可用）⇒ 不重载、返回 false（防重载循环） */
  readonly reload: () => boolean;
  /** 计时（返回取消函数） */
  readonly schedule: (ms: number, f: () => void) => () => void;
}

export interface ReadinessHandle {
  state(): Readiness;
  /** 状态变化时回调（主界面重画） */
  onChange(cb: () => void): void;
  /** failed ⇒ 重新下载；其他状态无动作 */
  retry(): void;
  /** "仍然开始" ⇒ 就绪 */
  force(): void;
  /** installed ⇒ 重新载入页面（只在主界面调）；重载不了 ⇒ 就绪 */
  reloadNow(): void;
}

const READY: Readiness = { kind: 'ready' };

/** 恒就绪（离线包、开发服务器、?start=1 直接开局） */
export function alwaysReady(): ReadinessHandle {
  return { state: () => READY, onChange: () => undefined, retry: () => undefined, force: () => undefined, reloadNow: () => undefined };
}

/** 状态机（createReadiness 的实现；拆成方法以守函数长度 < 50 行，DEC-037） */
class Machine implements ReadinessHandle {
  private st: Readiness = READY;
  private readonly listeners: (() => void)[] = [];
  private cancelStall: () => void = () => undefined;
  /** 当前的 failed 是否为硬失败（迟到的进度不得改回下载中）；重试时清除 */
  private hard = false;
  /** SW 注册被拒过（TASK-111）：此后（含重试）走预加载 */
  private refused = false;

  constructor(private readonly env: ReadinessEnv) {
    const reloaded = env.reloadedOnce(); // 先读（读后清除），无论是否受控
    if (env.controlled || reloaded || (env.sw === null && env.preload === null)) return;
    this.st = { kind: 'downloading', done: 0, total: 0 };
    env.sw?.onMessage((data) => {
      const p = progressOf(data);
      if (p !== null) this.progress(p.done, p.total);
    });
    this.start();
  }

  state(): Readiness {
    return this.st;
  }
  onChange(cb: () => void): void {
    this.listeners.push(cb);
  }
  retry(): void {
    if (this.st.kind !== 'failed') return;
    this.hard = false;
    this.set({ kind: 'downloading', ...this.counts() });
    this.start();
  }
  force(): void {
    this.cancelStall();
    if (this.st.kind !== 'ready') this.set(READY);
  }
  reloadNow(): void {
    if (this.st.kind === 'installed' && !this.env.reload()) this.set(READY);
  }

  private set(s: Readiness): void {
    this.st = s;
    this.listeners.forEach((f) => f());
  }
  private counts(): { done: number; total: number } {
    return this.st.kind === 'downloading' || this.st.kind === 'failed' ? { done: this.st.done, total: this.st.total } : { done: 0, total: 0 };
  }
  /** 下载阶段（downloading / failed）才响应失败与完成；ready / installed 之后一概不动 */
  private loading(): boolean {
    return this.st.kind === 'downloading' || this.st.kind === 'failed';
  }
  /** 进度（SW 消息 / 预加载回调）：下载中，或停滞造成的失败（进度又来 ⇒ 恢复）才生效 */
  private progress(done: number, total: number): void {
    if (this.st.kind !== 'downloading' && !(this.st.kind === 'failed' && !this.hard)) return;
    this.set({ kind: 'downloading', done, total });
    this.arm();
  }
  private readonly fail = (): void => {
    this.cancelStall();
    if (!this.loading()) return;
    this.hard = true;
    this.set({ kind: 'failed', ...this.counts() });
  };
  private readonly stall = (): void => {
    if (this.st.kind === 'downloading') this.set({ kind: 'failed', ...this.counts() });
  };
  private arm(): void {
    this.cancelStall();
    this.cancelStall = this.env.schedule(STALL_MS, this.stall);
  }
  private readonly finish = (): void => {
    this.cancelStall();
    if (this.loading()) this.set({ kind: 'installed' });
  };
  private readonly watch = (reg: SwRegistration): void => {
    const w = reg.installing ?? reg.waiting;
    if (w === null) {
      if (reg.active !== null) this.finish(); // 已装好（本页未受控）
      return;
    }
    // 首次安装：等到 activated 再重载（installed 时重载会与激活竞争）；已有旧版接管者：新版 installed 即在等待，重载由旧版接管
    const settled = (): boolean => w.state === 'activated' || (w.state === 'installed' && reg.active !== null);
    if (settled()) return this.finish();
    w.addEventListener('statechange', () => {
      if (w.state === 'redundant') this.fail();
      else if (settled()) this.finish();
    });
  };
  private start(): void {
    this.arm();
    if (this.env.sw !== null && !this.refused) {
      this.env.sw.register().then(this.watch, this.onRefused);
      return;
    }
    this.preload();
  }
  /** 注册被拒：有预加载 ⇒ 转预加载（进度、停滞、失败、重试同一套）；没有 ⇒ 失败 */
  private readonly onRefused = (): void => {
    if (this.env.preload === null || !this.loading()) return this.fail();
    this.refused = true;
    this.arm();
    this.preload();
  };
  private preload(): void {
    this.env.preload?.((done, total) => this.progress(done, total)).then(() => {
      this.cancelStall();
      if (this.loading()) this.set(READY);
    }, this.fail);
  }
}

export function createReadiness(env: ReadinessEnv): ReadinessHandle {
  return new Machine(env);
}
