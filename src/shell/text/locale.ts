// shell/text/locale.ts —— 界面语言（TASK-093 §1.2，DEC-308；CHARACTER_PROFILES §2 的四个代码）
//
// 本目录是叶子（depcruise shell-text-is-leaf）：不得引用 src/ 下本目录以外的任何模块。

/** 界面语言：简体中文 · 繁体中文 · 日文 · 英文。简体 093、繁体 094 接入，日 / 英由 095 / 096 接入 */
export type Locale = 'zh-Hans' | 'zh-Hant' | 'ja' | 'en';

/** 四种语言，次序 ＝ CHARACTER_PROFILES §2 的列序 */
export const LOCALES: readonly Locale[] = ['zh-Hans', 'zh-Hant', 'ja', 'en'];

/** 各语言以自己的文字写的名称（设置屏语言按钮；不随界面语言变，TASK-094 §1.1）。非简体三项由 scan-ui-hans 按语言键放行（DEC-309 ①） */
export const LOCALE_NAMES: Readonly<Record<Locale, string>> = { 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文', ja: '日本語', en: 'English' };

/** 是否为四种界面语言之一（存档校验） */
export const isLocale = (v: unknown): v is Locale => typeof v === 'string' && (LOCALES as readonly string[]).includes(v);
