// shell/text/names.ts —— 16 个 AI 身份的四语言姓名（TASK-093 ▢-3 A，DEC-308；逐字取自 CHARACTER_PROFILES_v0.2 §2，TASK-103 换人 ＋ 荷官 AI-13–16）
//
// 姓名是按语言区分的字段 Record<Locale, string>，不随文案表一起切换整表：界面取 name[当前语言]（app/roster.ts nameOf）。
// 非简体的值（zh-Hant / ja / en 三列）是别的语言的专有名词，scan-ui-hans 按键名放行（DEC-待编号（093-1））；zh-Hans 列照扫。
// TASK-098（DEC-328 ☑-2b / ☑-7）：人名不翻译、不注音——日文列华人名去括号注音、西方人名用英文字母；简 / 繁列西方人物（Marcus Reed / Grace Holloway / Vivian Lane）也用英文字母。
//   本表是原文（"回不去的默认值"的唯一来源）；用户修改在存档 people，经 app/people.ts 取值层叠加。
// 本文件是叶子：只引同目录的 locale.ts（depcruise shell-text-is-leaf）。
import type { Locale } from './locale.js';

/** AiId → 四语言姓名；顺序 AI-01..AI-16 */
export const PERSON_NAMES = {
  'AI-01': { 'zh-Hans': '高桥阳斗', 'zh-Hant': '高橋陽斗', ja: '高橋 陽斗', en: 'Haruto Takahashi' },
  'AI-02': { 'zh-Hans': '唐小川', 'zh-Hant': '唐小川', ja: '唐 小川', en: 'Tang Xiaochuan' },
  'AI-03': { 'zh-Hans': '梁家朗', 'zh-Hant': '梁家朗', ja: '梁 家朗', en: 'Leung Ka-long' },
  'AI-04': { 'zh-Hans': 'Marcus Reed', 'zh-Hant': 'Marcus Reed', ja: 'Marcus Reed', en: 'Marcus Reed' },
  'AI-05': { 'zh-Hans': '林国栋', 'zh-Hant': '林國棟', ja: '林 国棟', en: 'Lin Kuo-tung' },
  'AI-06': { 'zh-Hans': '韩振山', 'zh-Hant': '韓振山', ja: '韓 振山', en: 'Han Zhenshan' },
  'AI-07': { 'zh-Hans': '小林葵', 'zh-Hant': '小林葵', ja: '小林 葵', en: 'Aoi Kobayashi' },
  'AI-08': { 'zh-Hans': '吴念念', 'zh-Hant': '吳念念', ja: '呉 念念', en: 'Wu Nien-nien' },
  'AI-09': { 'zh-Hans': '何嘉欣', 'zh-Hant': '何嘉欣', ja: '何 嘉欣', en: 'Ho Ka-yan' },
  'AI-10': { 'zh-Hans': '苏蔓', 'zh-Hant': '蘇蔓', ja: '蘇 蔓', en: 'Su Man' },
  'AI-11': { 'zh-Hans': '藤原静香', 'zh-Hant': '藤原靜香', ja: '藤原 静香', en: 'Shizuka Fujiwara' },
  'AI-12': { 'zh-Hans': 'Grace Holloway', 'zh-Hant': 'Grace Holloway', ja: 'Grace Holloway', en: 'Grace Holloway' },
  'AI-13': { 'zh-Hans': '沈艾琳', 'zh-Hant': '沈艾琳', ja: '沈 艾琳', en: 'Shen Ailin' },
  'AI-14': { 'zh-Hans': '区凤仪', 'zh-Hant': '區鳳儀', ja: '区 鳳儀', en: 'Au Fung-yi' },
  'AI-15': { 'zh-Hans': 'Vivian Lane', 'zh-Hant': 'Vivian Lane', ja: 'Vivian Lane', en: 'Vivian Lane' },
  'AI-16': { 'zh-Hans': '樱井澪', 'zh-Hant': '櫻井澪', ja: '桜井 澪', en: 'Mio Sakurai' },
} satisfies Readonly<Record<string, Readonly<Record<Locale, string>>>>;
