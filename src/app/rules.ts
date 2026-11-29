// app/rules.ts —— 规则摘要的显示格式化（TASK-046 §1.6）：准备屏"规则"区块六行 + VenueSelect 的规则行
//
// 单一来源：值从 RuleConfig 取（同 session.ts ruleLabel 的做法），不抄 mockup——node4 的"国士抢暗杠 否"曾被 DEC-048 取代，TASK-106（DEC-351）起默认又为否。
// 只做字符串格式化，不判断规则。未知枚举值显示原值（不抛错）。
// TASK-059 §1.7：港式摘要六行与脚注（取值从 MacauRuleConfig 格式化）、中央框规则小字；rulesFor 按会话规则集分派（立直六行逐字不变）。
// TASK-068 §1.6：台式摘要六行与脚注（取值从 TaiwanRuleConfig 格式化）、中央框规则小字与局结果脚注；rulesFor 按 SessionRuleId 穷举（F1）。
// TASK-075 §1.6：川式摘要六行与脚注（盘数 / 底分 / 封顶从 SichuanRuleConfig 格式化）、中央框规则小字与局结果页脚。
import type { RuleConfig } from '../families/mahjong/index.js';
import type { MacauRuleConfig } from '../ruleset/macau/index.js';
import { TAIWAN_LIANZHUANG_CAP } from '../ruleset/taiwan/index.js';
import type { TaiwanRuleConfig } from '../ruleset/taiwan/index.js';
import type { SichuanRuleConfig } from '../ruleset/sichuan/index.js';
import { sessionRuleModule } from '../ruleset/registry.js';
import type { SessionRuleId } from '../ruleset/registry.js';
import type { Venue } from './venues.js';

// TASK-093：文字取自文案表 text().rules（立直 / 港 / 台 / 川 / 血流各一组）；本文件只做取值与拼接。
import { text } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';

const label = (table: Readonly<Record<string, string>>, v: string): string => (Object.hasOwn(table, v) ? table[v]! : v);

/** 赤五总枚数（m5 + p5 + s5） */
const akaCount = (c: RuleConfig): number => c.akaDora.m5 + c.akaDora.p5 + c.akaDora.s5;

function akaLabel(c: RuleConfig): string {
  const on = (['m5', 'p5', 's5'] as const).filter((k) => c.akaDora[k] > 0);
  if (on.length === 0) return text().rules.riichi.none;
  return text().rules.riichi.aka(akaCount(c), on.join(' '));
}

/** "规则"区块的脚注（准备屏与对局屏帮助浮层共用，TASK-048）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const RULES_NOTE = zhHans.rules.riichiNote;

/** 准备屏"规则"区块与对局屏帮助浮层（TASK-048）：[行名, 值]，行名与顺序按 node4 */
export function ruleSummary(c: RuleConfig): readonly (readonly [string, string])[] {
  const t = text().rules.riichi;
  return [
    [t.rows.length, label(t.gameLength, c.gameLength)],
    [t.rows.aka, akaLabel(c)],
    [t.rows.multiRon, label(t.multiRon, c.multiRon)],
    [t.rows.abortive, c.abortiveDraws.length === 0 ? t.none : c.abortiveDraws.map((d) => label(t.abortive, d)).join(' · ')],
    [t.rows.kanDora, label(t.kanDora, c.kanDoraTiming)],
    [t.rows.kokushi, c.kokushiChankanOnAnkan ? t.yes : t.no],
  ];
}

/** 主场卡片的规则行：静态 tagline 优先（港式维持静态，TASK-059 ▢-9）；null ＝ 立直，从 RuleConfig 派生。
 *  TASK-093：静态 tagline 是文案键（venues.ts 只存键，INV-A6），经 venueText 解析 */
export const venueTaglineOf = (v: Venue): string => (v.display.tagline === null ? venueTagline(sessionRuleModule('riichi').defaultConfig) : venueText(v.display.tagline));

/** VenueSelect 卡片的规则行：立直 · <局制> · 赤宝牌 <N> 张 · <多家荣和>（N = 0 ⇒ "无赤宝牌"） */
export function venueTagline(c: RuleConfig): string {
  const t = text().rules.riichi;
  const n = akaCount(c);
  return [t.tagline.head, label(t.gameLength, c.gameLength), n === 0 ? t.tagline.noAka : t.tagline.aka(n), label(t.multiRon, c.multiRon)].join(' · ');
}

// ── 港式（TASK-059 §1.7，mockup rev059 B / F；RULESET_hk RH-F1/W2/S2/W5/B4/R1）──

/** 港式局制的短名（终局副标题 / 存档摘要："東風圈" / "四圈"） */
export const macauLengthLabel = (c: MacauRuleConfig): string => label(text().rules.macau.lengthShort, String(c.rounds));

/** 港式"规则"区块的脚注：设七对 / 人糊 / 花糊（DEC-185，非 DEC-184 原文）；包牌不计放铳（DEC-214 ②）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const MACAU_RULES_NOTE = zhHans.rules.macau.note;

/** 港式"规则"区块六行：局制 / 起糊 / 上限 / 多家和 / 花牌 / 过水（mockup rev059 B） */
export function macauRuleSummary(c: MacauRuleConfig): readonly (readonly [string, string])[] {
  const t = text().rules.macau;
  return [
    [t.rows.length, label(t.rounds, String(c.rounds))],
    [t.rows.minHan, t.minHan(c.minHan)],
    [t.rows.cap, t.cap(c.hanCap)],
    [t.rows.multiRon, label(t.multiRon, c.multiRon)],
    [t.rows.flowers, t.flowers],
    [t.rows.pass, t.pass],
  ];
}

const cnNumber = (n: number): string => {
  const digits = text().rules.cnDigits;
  return Number.isInteger(n) && n >= 0 && n < digits.length ? digits[n]! : String(n);
};

/** 对局屏中央框规则小字："三番起糊 · 十番封顶"（mockup rev059 C） */
export const macauCenterNote = (c: MacauRuleConfig): string => text().rules.macau.centerNote(cnNumber(c.minHan), cnNumber(c.hanCap));

// ── 台式（TASK-068 §1.6；RULESET_tw RT-F1/F3/S2/W4/R1/M5/K2/P1/T3）──

/** 台式局制的短名（终局副标题 / 存档摘要："東風圈" / "四圈"） */
export const taiwanLengthLabel = (c: TaiwanRuleConfig): string => label(text().rules.taiwan.lengthShort, String(c.rounds));

/** 台式"规则"区块的脚注（竞技规则两条与四处措辞解释为本作自定，DEC-233 ③）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const TAIWAN_RULES_NOTE = zhHans.rules.taiwan.note;

/** 台式"规则"区块六行：局制 / 计分 / 多家胡 / 花牌 / 过水 / 竞技规则（TASK-068 §1.6）；未知局制显示原值 */
export function taiwanRuleSummary(c: TaiwanRuleConfig): readonly (readonly [string, string])[] {
  const t = text().rules.taiwan;
  const head = Object.hasOwn(t.rounds, String(c.rounds)) ? (t.rounds as Readonly<Record<string, string>>)[String(c.rounds)]! : null;
  return [
    [t.rows.length, head === null ? String(c.rounds) : t.lengthValue(head, TAIWAN_LIANZHUANG_CAP)],
    [t.rows.scoring, t.scoring(c.base, c.perHan)],
    [t.rows.multiRon, t.multiRon],
    [t.rows.flowers, t.flowers],
    [t.rows.pass, t.pass],
    [t.rows.competition, t.competition],
  ];
}

/** 对局屏中央框规则小字："底 300 · 每台 100" */
export const taiwanCenterNote = (c: TaiwanRuleConfig): string => text().rules.taiwan.centerNote(c.base, c.perHan);

/** 台式局结果脚注（按支付方式；有庄家台时接 dealerNote，TASK-068 §1.4） */
export function taiwanPayNotes(c: TaiwanRuleConfig): { readonly tsumoNote: string; readonly ronNote: string; readonly dealerNote: string } {
  const t = text().rules.taiwan;
  const formula = t.formula(c.base, c.perHan);
  return { tsumoNote: t.tsumoNote(formula), ronNote: t.ronNote(formula), dealerNote: t.dealerNote };
}

// ── 川式（TASK-075 §1.6；RULESET_sc RC-F1/F3/C1/C2/C3/X1/W4/S1–S4/D2/P1）──

/** 川式局制的短名（终局副标题 / 存档摘要："8 盘"） */
export const sichuanLengthLabel = (c: SichuanRuleConfig): string => text().rules.sichuan.lengthShort(c.hands);

/** 封顶的文字："不封顶" / "N 番封顶" */
const sichuanCap = (c: SichuanRuleConfig): string => (c.hanCap === null ? text().rules.sichuan.noCap : text().rules.sichuan.cap(c.hanCap));

/** 川式"规则"区块六行：局制 / 局前 / 缺一门 / 血战到底 / 计分 / 刮风下雨（§1.6 表；⑯ 改写等价见规格 §1.12 表 A） */
export function sichuanRuleSummary(c: SichuanRuleConfig): readonly (readonly [string, string])[] {
  const t = text().rules.sichuan;
  return [
    [t.rows.length, t.length(c.hands)],
    [t.rows.preRound, t.preRound],
    [t.rows.missingSuit, t.missingSuit],
    [t.rows.bloodBattle, t.bloodBattle],
    [t.rows.scoring, t.scoring(c.base, sichuanCap(c))],
    [t.rows.kongs, t.kongs],
  ];
}

/** 川式"规则"区块的脚注（§1.6；RC-D2 三步、RC-X1 三家和不查）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const SICHUAN_RULES_NOTE = zhHans.rules.sichuan.note;

/** 对局屏中央框规则小字："底分 100 · 不封顶" */
export const sichuanCenterNote = (c: SichuanRuleConfig): string => text().rules.sichuan.centerNote(c.base, sichuanCap(c));

/** 川式局结果页脚（TASK-075 §1.5 ⑥） */
export const sichuanResultNote = (c: SichuanRuleConfig): string => text().rules.sichuan.resultNote(c.base);

// ── 血流成河（TASK-085 §1.6；RULESET_sc §15 RC-L1~L9、SC-18~24；⑯ 改写等价见规格 §1.12 表 A 末段）──

/** 血流"规则"区块六行：局制 / 局前 / 缺一门 / 血流成河 / 和后锁牌 / 计分 */
export function xueliuRuleSummary(c: SichuanRuleConfig): readonly (readonly [string, string])[] {
  const t = text().rules.xueliu;
  return [
    [t.rows.length, t.length(c.hands)],
    [t.rows.preRound, t.preRound],
    [t.rows.missingSuit, t.missingSuit],
    [t.rows.bloodRiver, t.bloodRiver],
    [t.rows.locked, t.locked],
    [t.rows.scoring, t.scoring(c.base, sichuanCap(c))],
  ];
}

/** 血流"规则"区块的脚注（§1.6）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const XUELIU_RULES_NOTE = zhHans.rules.xueliu.note;

/** 血流局结果页脚（TASK-085 §1.5 ⑥） */
export const xueliuResultNote = (c: SichuanRuleConfig): string => text().rules.xueliu.resultNote(c.base);

type RulesBlock = { readonly rows: readonly (readonly [string, string])[]; readonly note: string };

/** 各规则集的"规则"区块（穷举：再加一个会话规则集而漏写，typecheck 即报错，TASK-068 F1） */
const RULES_BLOCK: Readonly<Record<SessionRuleId, () => RulesBlock>> = {
  riichi: () => ({ rows: ruleSummary(sessionRuleModule('riichi').defaultConfig), note: text().rules.riichiNote }),
  macau: () => ({ rows: macauRuleSummary(sessionRuleModule('macau').defaultConfig), note: text().rules.macau.note }),
  taiwan: () => ({ rows: taiwanRuleSummary(sessionRuleModule('taiwan').defaultConfig), note: text().rules.taiwan.note }),
  sichuan: () => ({ rows: sichuanRuleSummary(sessionRuleModule('sichuan').defaultConfig), note: text().rules.sichuan.note }),
  xueliu: () => ({ rows: xueliuRuleSummary(sessionRuleModule('xueliu').defaultConfig), note: text().rules.xueliu.note }),
};

/** 本场规则集的"规则"区块（准备屏与帮助浮层同一份）：六行 + 脚注 */
export const rulesFor = (ruleId: SessionRuleId): RulesBlock => RULES_BLOCK[ruleId]();

/** 主场文字（TASK-093 ▢-2 A）：venues.ts 的 display.name / blurb / tagline 与玩法名存文案键（INV-A6：venues.ts 只引 platform），
 *  经此解析为当前语言的文字；空串 ＝ 无（blurb 可空）；未知键原样返回（venues.test 守全部键可解析） */
export function venueText(key: string): string {
  if (key === '') return '';
  const table: Readonly<Record<string, string>> = text().venues;
  return Object.hasOwn(table, key) ? table[key]! : key;
}
