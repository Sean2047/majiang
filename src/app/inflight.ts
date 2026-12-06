// app/inflight.ts —— 在途写入登记（TASK-111 §1.3，TD-A76）：存档写入、立绘写入、导入 / 删除各自 track 一次，
// 主界面在 SW 装好待重载（installed）时先问 idle()：有在途写入 ⇒ 等它们全部结束（成功或失败都算）再判，免得重载打断正在写的存档。
// 无 DOM，node 可测。M5：每次写入一次 Set 增删；idle() 只在主界面 installed 时调（每次会话至多等一轮）。

export interface Inflight {
  /** 登记一笔写入：结束（兑现或拒绝）即除名；原样返回 p */
  track<T>(p: Promise<T>): Promise<T>;
  /** 此刻无在途写入 ⇒ null；否则在此刻登记的全部写入都结束后兑现（不拒绝） */
  idle(): Promise<void> | null;
}

export function createInflight(): Inflight {
  const live = new Set<Promise<unknown>>();
  return {
    track(p) {
      live.add(p);
      const drop = (): void => void live.delete(p);
      p.then(drop, drop);
      return p;
    },
    idle: () => (live.size === 0 ? null : Promise.allSettled([...live]).then(() => undefined)),
  };
}
