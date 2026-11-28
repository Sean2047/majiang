// app/venues.ts —— 四个主场（TASK-046 §1.5；ENVIRONMENT EV-2.1/EV-2.2，DEC-030 mo-club）
//
// INV-A6：Venue 不含任何逻辑，只含配置与指针；不得知道牌墙组成、手牌数或任何规则内容。
//   ① 类型层（1 级，"不含逻辑"半句）：字段只有字符串 / 布尔 / null / 嵌套只读对象——由文件末 VenueIsDataOnly 断言守：
//      Venue 的任何字段（含嵌套、可选）出现函数类型 ⇒ typecheck 报 TS2344（REVIEW-TASK-046 W1）。
//   ② depcruise venue-is-config-only（2 级，"不得知道规则内容"半句）：本文件不得引用 src/ 下 platform 以外的任何模块。
// 本文件没有 import——规则行（"立直 · 东风战 · 赤宝牌 3 张 · 头跳"）由 app 从 RuleConfig 格式化（rules.ts venueTagline），不写在这里。
// EV-2.1 的 assetPackId / defaultDifficulty / theme / locale 现无消费者，按 M1 不加。
// TASK-093（▢-2 A，DEC-308）：显示文字（名字 / 说明 / 规则行 / 玩法名）存"文案键"（键 ＝ 字符串，INV-A6 两半句不变），
//   由 app 读取处经 rules.ts venueText 解析为当前语言（文案表 src/shell/text，本文件不得引它——venue-is-config-only）。

/** 主场 id（EV-2.2） */
export type VenueId = 'jp-arcade' | 'sc-street' | 'tw-teahouse' | 'mo-club';
/** 规则集 id（EV-2.2）。权威定义在 src/ruleset/registry.ts（TASK-055）；本文件不得 import 引擎（INV-A6 ②），故逐字复写，
 *  两处相同由 app/session.ts 的编译期断言 VenueRuleIdMatchesRegistry 守（不同 ⇒ TS2344） */
export type RuleId = 'riichi' | 'sichuan' | 'taiwan' | 'macau' | 'xueliu';

export interface VenueDisplay {
  /** 名字的文案键 */
  readonly name: string;
  /** 场景描述的文案键（空串 ＝ 无描述） */
  readonly blurb: string;
  /** 规则行的文案键；null ＝ 由 app 从该规则集的 RuleConfig 派生（只有已接入的规则集可派生） */
  readonly tagline: string | null;
}

/** 主场内的一种玩法（TASK-085 §1.2：四川茶馆"血战到底 / 血流成河"）：规则集 id + 准备屏按钮文字的文案键 */
export interface VenueVariant {
  readonly ruleId: RuleId;
  readonly name: string;
}

export interface Venue {
  readonly id: VenueId;
  /** 主场的缺省规则集（有玩法时 ＝ 准备屏缺省所选） */
  readonly ruleId: RuleId;
  /** 可选玩法（TASK-085，DEC-270 ③）：有则准备屏出"玩法"卡、按所选玩法开局；缺 ＝ 只有 ruleId 一种 */
  readonly variants?: readonly VenueVariant[];
  /** 可进入（jp-arcade；mo-club 自 TASK-059、tw-teahouse 自 TASK-068、sc-street 自 TASK-075 起）；其余置灰、标"开发中"、不移除（产品契约 §1.1） */
  readonly available: boolean;
  readonly display: VenueDisplay;
}

/** 顺序 ＝ node3 卡片顺序；名字与说明按 mockup（文字在文案表 venues 组），id 按 EV-2.2（DEC-155 ①） */
export const VENUES: readonly Venue[] = [
  { id: 'jp-arcade', ruleId: 'riichi', available: true, display: { name: 'venue.jp-arcade.name', blurb: 'venue.jp-arcade.blurb', tagline: null } },
  {
    id: 'sc-street',
    ruleId: 'sichuan',
    variants: [
      { ruleId: 'sichuan', name: 'venue.variant.sichuan' },
      { ruleId: 'xueliu', name: 'venue.variant.xueliu' },
    ],
    available: true,
    display: { name: 'venue.sc-street.name', blurb: '', tagline: 'venue.sc-street.tagline' },
  }, // TASK-075：开放；TASK-085：加玩法（血战 / 血流），规则行改写（▢-3）
  { id: 'tw-teahouse', ruleId: 'taiwan', available: true, display: { name: 'venue.tw-teahouse.name', blurb: '', tagline: 'venue.tw-teahouse.tagline' } }, // TASK-068：开放（规则行维持静态）
  { id: 'mo-club', ruleId: 'macau', available: true, display: { name: 'venue.mo-club.name', blurb: '', tagline: 'venue.mo-club.tagline' } }, // TASK-059：开放（规则行维持静态，▢-9）
];

/** 缺省主场（?start=1、缺省规则集；另有 mo-club（TASK-059）、tw-teahouse（TASK-068）、sc-street（TASK-075）可进入） */
export const DEFAULT_VENUE_ID: VenueId = 'jp-arcade';

/** INV-A6 1 级：T 的每个字段（递归、含可选：可选字段的 undefined 计为数据）都是字符串 / 布尔 / null、只含这些的对象或其只读数组时为 true；出现函数类型即为 false
 *  （TASK-085：数组按元素类型判，玩法表 variants） */
type DataOnly<T> = T extends string | boolean | null | undefined
  ? true
  : T extends (...a: never[]) => unknown
    ? false
    : T extends readonly (infer E)[]
      ? DataOnly<E>
      : T extends object
      ? ({ [K in keyof T]-?: DataOnly<T[K]> }[keyof T] extends true ? true : false)
      : false;
type AssertTrue<T extends true> = T;
/** 编译期断言（无运行期产物）：给 Venue 加函数字段 ⇒ 此行 TS2344 */
export type VenueIsDataOnly = AssertTrue<DataOnly<Venue>>;
