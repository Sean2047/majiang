// app/saveControl.ts —— 设置屏"存档"区块的动作（TASK-043 §1.4）：导出文本 / 导入 / 两步删除；无 DOM，node 可测
//
// 导入：importSave 校验 → 迁移 → 写入，成功才回调 onReplaced（内存存档、设置、主界面卡片随之更新）；失败只给出原因，原存档不动。
// 删除：两步确认（settings.ts twoStep）；clearSave 成功后内存存档置为只含当前设置的空存档。
// 显示文案（当前存档 / 大小 / 持久化）也在这里算，settings.ts 只画。
// TASK-100 §1.2：导出带换上的图（portraits）；导入成功 / 删除成功连同图一起交 onReplaced；"存档大小"含图（图片部分按 PortraitSet 缓存，M5）。
import { clearSave, emptySave, exportSave, importSave } from './save.js';
import type { KvStore, ProgressSummary, SaveData } from './save.js';
import { portraitsExtraBytes } from './portraitStore.js';
import type { PortraitSet } from './portraitStore.js';
import { twoStep } from './settings.js';
import type { Schedule } from './pacing.js';
import { asSessionRule, DEFAULT_RULE_ID, ruleLabel } from './session.js';
import { ruleOf } from './matchRecord.js';
import type { MatchRecord } from './matchRecord.js';
import { scoreUnitOf } from './tableStyle.js';
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';

// 测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text().settings 取
export const IMPORTED_NOTICE = zhHans.settings.imported;
export const DELETED_NOTICE = zhHans.settings.deleted;
export const DELETE_FAILED_NOTICE = zhHans.settings.deleteFailed;
export const NO_PROGRESS = zhHans.settings.noProgress;

/** 主界面卡片与设置屏共用的摘要行："日本街机 · 東風戦 · 東2局 1 本场 · 你 25,400 点（第 2 位）"；
 *  主场名、局制与分数单位按存档牌谱的规则集（TASK-059 §1.8："港式麻雀馆 · 東風圈 · 東2局 · 你 −8 分（第 3 位）"）；不传牌谱 ＝ 缺省主场 */
export function progressLabel(p: ProgressSummary, record?: MatchRecord): string {
  const rule = record === undefined ? undefined : asSessionRule(ruleOf(record));
  const unit = scoreUnitOf(rule ?? DEFAULT_RULE_ID);
  return text().settings.progress(ruleLabel(rule), p.roundLabel, p.score.toLocaleString('en-US'), unit, p.place);
}

/** 导出文件名：majiang-save-YYYYMMDD-HHmm.json（本地时间） */
export function saveFileName(d: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `majiang-save-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.json`;
}

/** 导出文本的 UTF-8 字节数（"存档大小"）：不带图的导出文本 ＋ 图片部分（只在图片变化时重算，TASK-100 M5） */
export const saveBytes = (s: SaveData, portraits: PortraitSet = {}): number => new TextEncoder().encode(exportSave(s)).length + portraitsExtraBytes(portraits);

/** <html data-storage-persisted> 的值 → 显示文案 */
export function persistedLabel(attr: string | null): string {
  const t = text().settings;
  if (attr === 'true') return t.persisted;
  if (attr === 'false') return t.notPersisted;
  return t.checking;
}

export interface SaveControl {
  /** 上一次导入 / 删除的结果；null ＝ 无 */
  readonly message: string | null;
  readonly deleteArmed: boolean;
  exportText(): string;
  importText(text: string): Promise<void>;
  deleteClick(): void;
  dispose(): void;
}

export interface SaveControlDeps {
  readonly kv: KvStore;
  readonly current: () => SaveData;
  /** 换上的图（TASK-100）：导出时带上 */
  readonly portraits: () => PortraitSet;
  /** 导入 / 删除成功：以 next 替换内存存档（调用方同步设置、旧键与 flow.adopt），图换成 portraits（删除 ⇒ {}） */
  readonly onReplaced: (next: SaveData, portraits: PortraitSet) => void;
  readonly schedule: Schedule;
  /** 状态变化（消息、删除按钮文案）后重绘 */
  readonly onChange: () => void;
  /** 导入 / 删除的写入登记为在途（TASK-111 §1.3：主界面重载前等它结束）；缺省不登记 */
  readonly track?: <T>(p: Promise<T>) => Promise<T>;
}

export function saveControl(d: SaveControlDeps): SaveControl {
  // 存取字函数而非字符串：导入他语言存档时，提示须按新语言绘制（applyLocale 在重绘时才生效，REVIEW-TASK-094 W1）
  let message: (() => string) | null = null;
  const track = d.track ?? (<T,>(p: Promise<T>): Promise<T> => p);
  const done = (m: () => string): void => ((message = m), d.onChange());
  const confirmDelete = (): void => {
    void track(clearSave(d.kv)).then((ok) => {
      if (ok) d.onReplaced(emptySave(d.current().settings), {});
      done(ok ? () => text().settings.deleted : () => text().settings.deleteFailed);
    });
  };
  const del = twoStep(d.schedule, confirmDelete, d.onChange);
  return {
    get message() {
      return message === null ? null : message();
    },
    get deleteArmed() {
      return del.armed;
    },
    exportText: () => exportSave(d.current(), d.portraits()),
    async importText(body) {
      const r = await track(importSave(d.kv, body));
      if (r.ok) d.onReplaced(r.save, r.portraits);
      done(r.ok ? () => text().settings.imported : () => text().settings.importFailed(r.reason));
    },
    deleteClick: () => ((message = null), del.click()),
    dispose: () => del.dispose(),
  };
}
