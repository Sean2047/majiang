// app/roster.ts —— AI 身份名册（TASK-045 §1.2；TASK-103 起 16 人：CHARACTER_PROFILES_v0.2 §1/§2/§4，DEC-343；名册即全表、人数不写进 ADR，ADR-035）
//
// 身份只是皮肤（ADR-029 ②）：行为参数每场从区间抽样、与 AiId 脱钩，本文件不含也不得含任何打法字段。
// 档案只取不涉打法的四项（籍贯/职业、性格、麻将经历、麻将观）；§4 的"打法 / 优点 / 缺点"是旧设计的残留（TD-A70），不进代码。
// TASK-093（▢-3 A，DEC-308）：名字按语言区分（Record<Locale, string>，§2 四列，表在 shell/text/names.ts），界面取 nameOf(p)（当前语言）；
//   地区 / 性别 / 档案四项是界面文字，在文案表 text().roster.people（取值时按当前语言现取）。头像 / 立绘 URL 是构建期产物，在 portraits.ts，不在这里。
// TASK-098（DEC-328）：取值层——nameOf / surnameOf / age 与地区、性别、档案四项的 getter 经 people.ts 先查修改表（存档 people）、无则取原文；
//   name 字段仍是 §2 原文表（names.ts）。
// 纯数据：文件末 RosterIsDataOnly 断言守"无函数字段"（1 级，同 venues.ts 的做法；本表有 age，故放行 number）。
import { currentLocale } from '../shell/text/index.js';
import type { Locale } from '../shell/text/index.js';
import { PERSON_NAMES } from '../shell/text/names.js';
import { personAge, personText } from './people.js';
import type { TextField } from './people.js';

export type AiId = 'AI-01' | 'AI-02' | 'AI-03' | 'AI-04' | 'AI-05' | 'AI-06' | 'AI-07' | 'AI-08' | 'AI-09' | 'AI-10' | 'AI-11' | 'AI-12' | 'AI-13' | 'AI-14' | 'AI-15' | 'AI-16';

export interface AiProfile {
  readonly id: AiId;
  /** §2 四语言姓名原文（zh-Hans / zh-Hant / ja / en）；界面取 nameOf（含用户修改） */
  readonly name: Readonly<Record<Locale, string>>;
  /** §1 地区（当前语言） */
  readonly region: string;
  /** §1 性别（当前语言） */
  readonly gender: string;
  /** 年龄（含用户修改，不分语言） */
  readonly age: number;
  /** 年龄原文（修改表里与它相同即不存，TASK-098 §1.2） */
  readonly baseAge: number;
  /** §4 籍贯 / 职业 */
  readonly origin: string;
  /** §4 性格 */
  readonly temperament: string;
  /** §4 麻将经历 */
  readonly history: string;
  /** §4 麻将观 */
  readonly creed: string;
}

/** 一人的档案：姓名取 §2 四语言表；年龄与地区 / 性别 / 四项取值时现取（当前语言，修改值 ?? 原文，people.ts） */
function profile(id: AiId, age: number): AiProfile {
  const t = (f: TextField): string => personText(id, currentLocale(), f);
  return {
    id,
    name: PERSON_NAMES[id],
    get region() {
      return t('region');
    },
    get gender() {
      return t('gender');
    },
    get age() {
      return personAge(id, age);
    },
    baseAge: age,
    get origin() {
      return t('origin');
    },
    get temperament() {
      return t('temperament');
    },
    get history() {
      return t('history');
    },
    get creed() {
      return t('creed');
    },
  };
}

/** 顺序 AI-01..AI-16（☑-1：设定稿 M1–M6、F1–F6、荷官 D1–D4）；文字逐字取自 CHARACTER_PROFILES_v0.2 §2（名字）与 §4（档案四项） */
export const ROSTER: readonly AiProfile[] = [
  profile('AI-01', 20),
  profile('AI-02', 20),
  profile('AI-03', 30),
  profile('AI-04', 30),
  profile('AI-05', 50),
  profile('AI-06', 50),
  profile('AI-07', 18),
  profile('AI-08', 18),
  profile('AI-09', 25),
  profile('AI-10', 25),
  profile('AI-11', 36),
  profile('AI-12', 36),
  profile('AI-13', 18),
  profile('AI-14', 18),
  profile('AI-15', 18),
  profile('AI-16', 18),
];

/** 界面上的名字：当前语言（修改值 ?? 原文，TASK-098） */
export const nameOf = (p: AiProfile): string => personText(p.id, currentLocale(), 'name');

/** 姓：当前语言（修改值 ?? surnames.ts 原文）；只用于英文界面的桌面名牌（TASK-098 §1.4） */
export const surnameOf = (p: AiProfile): string => personText(p.id, currentLocale(), 'surname');

/** id → 档案；未知 id 为 undefined */
export const profileOf = (id: AiId): AiProfile | undefined => ROSTER.find((p) => p.id === id);

/** 是否为已知 AiId（牌谱 / 存档校验用） */
export const isAiId = (v: unknown): v is AiId => typeof v === 'string' && ROSTER.some((p) => p.id === v);

/** 1 级：T 的每个字段（递归、含可选）都是字符串 / 数字 / 布尔 / null 或只含这些的对象时为 true；出现函数类型即为 false */
type DataOnly<T> = T extends string | number | boolean | null
  ? true
  : T extends (...a: never[]) => unknown
    ? false
    : T extends object
      ? ({ [K in keyof T]-?: DataOnly<T[K]> }[keyof T] extends true ? true : false)
      : false;
type AssertTrue<T extends true> = T;
/** 编译期断言（无运行期产物）：给 AiProfile 加函数字段 ⇒ 此行 TS2344 */
export type RosterIsDataOnly = AssertTrue<DataOnly<AiProfile>>;
