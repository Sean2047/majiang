// shell/text/index.ts —— 取当前文案表的唯一入口（TASK-093 §1.2，DEC-308 ▢-1 A；TASK-094 §1.1 按当前语言取表，DEC-310）
//
// 界面代码一律经 text() 取文字（render 与 app 都可引本目录；本目录不引用 src/ 下任何其他模块——depcruise shell-text-is-leaf）。
// 调用约定：在用到文字的那一刻调用 text()（函数体内），不要在模块顶层把文字存成常量——setLocale 之后 text() 返回另一张表，
//   顶层常量不会跟着变（测试用别名显式取简体表 zhHans，见各测试文件）。
// 其他语言表写成 `export const zhHant = { … } satisfies Messages`：缺键、多键或参数签名不符即编译失败（1 级，S13 判据 ③）；
//   函数参数个数与数组长度另由 messages.test.ts 遍历 TABLES 核对（3 级，TASK-094 DoD 4 / TASK-096 DoD 4）。繁体表由 scripts/gen-zh-hant.mjs 生成（勿手改）。
// TASK-096 ▢-10 A：四种语言齐全，TABLES 为完整的 Record<Locale, Messages>（少一种语言即 typecheck 失败，1 级）；"未接入 / 开发中"机制已删。
// M5：text() 每次调用为一次表查找。
import { zhHans } from './zh-Hans.js';
import { zhHant } from './zh-Hant.js';
import { ja } from './ja.js';
import { en } from './en.js';
import type { Messages } from './zh-Hans.js';
import type { Locale } from './locale.js';

export type { Messages } from './zh-Hans.js';
export type { Locale } from './locale.js';
export { LOCALES, LOCALE_NAMES, isLocale } from './locale.js';

/** 四种语言的文案表（简体 093、繁体 094、日文 095、英文 096） */
export const TABLES: Readonly<Record<Locale, Messages>> = { 'zh-Hans': zhHans, 'zh-Hant': zhHant, ja, en };

let current: Locale = 'zh-Hans';

/** 当前界面语言（缺省简体，DEC-298 ④；启动时按存档 settings.locale 设定） */
export function currentLocale(): Locale {
  return current;
}

/** 切换界面语言：之后 text() 返回该语言的表 */
export function setLocale(l: Locale): void {
  current = l;
}

/** 当前语言的文案表 */
export function text(): Messages {
  return TABLES[current];
}
