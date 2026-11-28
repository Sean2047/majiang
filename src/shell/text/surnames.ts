// shell/text/surnames.ts —— 16 个 AI 身份的四语言姓（TASK-103：CHARACTER_PROFILES_v0.2 §2 名牌姓）（TASK-098 §0 / §1.1，DEC-328 ☑-1；每个姓都是该语言原名的子串）
//
// 用途：英文界面的桌面名牌只显示姓（☑-2，app/people.ts surnameOf：修改值 ?? 本表）；其余语言、其余位置一律显示姓名。
// 四种语言各存一份，供用户在任一语言下编辑（"更换"面板 → 修改）。日 / 简 / 繁里两位西方人物用英文字母（☑-2b / ☑-7，同 names.ts）。
// 单独成文件而不并入 names.ts：scan-ui-ja 的 jaPersonNames 取 names.ts 里全部 ja 值作剔除表（TASK-098 F6），姓不应进那张表。
// 非简体的值（zh-Hant / ja / en 三列）按键名由 scan-ui-hans 放行（同 names.ts）。本文件是叶子：只引同目录的 locale.ts（depcruise shell-text-is-leaf）。
import type { Locale } from './locale.js';

/** AiId → 四语言姓；顺序 AI-01..AI-16 */
export const PERSON_SURNAMES = {
  'AI-01': { 'zh-Hans': '高桥', 'zh-Hant': '高橋', ja: '高橋', en: 'Takahashi' },
  'AI-02': { 'zh-Hans': '唐', 'zh-Hant': '唐', ja: '唐', en: 'Tang' },
  'AI-03': { 'zh-Hans': '梁', 'zh-Hant': '梁', ja: '梁', en: 'Leung' },
  'AI-04': { 'zh-Hans': 'Reed', 'zh-Hant': 'Reed', ja: 'Reed', en: 'Reed' },
  'AI-05': { 'zh-Hans': '林', 'zh-Hant': '林', ja: '林', en: 'Lin' },
  'AI-06': { 'zh-Hans': '韩', 'zh-Hant': '韓', ja: '韓', en: 'Han' },
  'AI-07': { 'zh-Hans': '小林', 'zh-Hant': '小林', ja: '小林', en: 'Kobayashi' },
  'AI-08': { 'zh-Hans': '吴', 'zh-Hant': '吳', ja: '呉', en: 'Wu' },
  'AI-09': { 'zh-Hans': '何', 'zh-Hant': '何', ja: '何', en: 'Ho' },
  'AI-10': { 'zh-Hans': '苏', 'zh-Hant': '蘇', ja: '蘇', en: 'Su' },
  'AI-11': { 'zh-Hans': '藤原', 'zh-Hant': '藤原', ja: '藤原', en: 'Fujiwara' },
  'AI-12': { 'zh-Hans': 'Holloway', 'zh-Hant': 'Holloway', ja: 'Holloway', en: 'Holloway' },
  'AI-13': { 'zh-Hans': '沈', 'zh-Hant': '沈', ja: '沈', en: 'Shen' },
  'AI-14': { 'zh-Hans': '区', 'zh-Hant': '區', ja: '区', en: 'Au' },
  'AI-15': { 'zh-Hans': 'Lane', 'zh-Hant': 'Lane', ja: 'Lane', en: 'Lane' },
  'AI-16': { 'zh-Hans': '樱井', 'zh-Hant': '櫻井', ja: '桜井', en: 'Sakurai' },
} satisfies Readonly<Record<string, Readonly<Record<Locale, string>>>>;
