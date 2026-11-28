// app/people.ts —— 人物文字的修改表与取值层（TASK-098 §1.1 / §1.3，DEC-328）
//
// 修改表 PeopleEdits 存在存档 v6 顶层 people（save.ts）：每个 (人物, 语言, 字段) 至多一个现行值，没有历史（☑-2）；年龄不分语言（☑-1）。
// 取值层：模块级"当前修改表"（setPeopleEdits 由 game.ts 在每次绘制前与 applyLocale 同处设定），
//   roster.ts 的 nameOf / surnameOf / 档案 getter 经 personText / personAge 先查修改表、无则取原文——界面、回放、历史记录一处生效（K3）。
// 原文：姓名 names.ts、姓 surnames.ts、地区 / 性别 / 档案四项 各语言文案表 roster.people（TABLES[locale]，不随当前语言）。
// 校验（validText / parseAge）同时用于编辑表单与 v6 migrate（存档里不会出现表单拒绝的值，§1.3）。
// 本模块不引 roster.ts（depcruise no-circular 计类型引用）：人物 id 的类型取 names.ts 的键，与 roster.ts AiId 同一并集。
// M5：每次取值两次表查（O(1)）。纯数据、结构化克隆安全（INV-D10）。
import { LOCALES, TABLES } from '../shell/text/index.js';
import type { Locale } from '../shell/text/index.js';
import { PERSON_NAMES } from '../shell/text/names.js';
import { PERSON_SURNAMES } from '../shell/text/surnames.js';

/** 人物 id（＝ roster.ts AiId） */
export type PersonId = keyof typeof PERSON_NAMES;

/** 可改的文字字段：姓名、姓、地区、性别、籍贯 / 职业、性格、麻将经历、麻将观 */
export type TextField = 'name' | 'surname' | 'region' | 'gender' | 'origin' | 'temperament' | 'history' | 'creed';
export const TEXT_FIELDS: readonly TextField[] = ['name', 'surname', 'region', 'gender', 'origin', 'temperament', 'history', 'creed'];

export interface PersonEdit {
  readonly age?: number;
  readonly text?: Partial<Record<Locale, Partial<Record<TextField, string>>>>;
}
export type PeopleEdits = Partial<Record<PersonId, PersonEdit>>;

/** 档案四项（多行框；换行存为空格，☑-5） */
const PROFILE_FIELDS: readonly TextField[] = ['origin', 'temperament', 'history', 'creed'];
export const isProfileField = (f: TextField): boolean => PROFILE_FIELDS.includes(f);

/** 宽度上限（§1.3 / ☑-3，姓名由 30 改 20，☑-2）：全角 2、其余 1 */
export const TEXT_LIMITS: Readonly<Record<TextField, number>> = { name: 20, surname: 10, region: 20, gender: 20, origin: 140, temperament: 140, history: 140, creed: 140 };
export const AGE_MIN = 1;
export const AGE_MAX = 99;

/** 计 2 的码位区间（§1.3：与 S14 草案 §5.1 实测口径一致，`・` U+30FB 计 2、`·` U+00B7 计 1） */
const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x20000, 0x10ffff],
];

/** 显示宽度：逐码位，落在 WIDE 内计 2、其余计 1 */
export function widthOf(s: string): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    w += WIDE.some(([a, b]) => c >= a && c <= b) ? 2 : 1;
  }
  return w;
}

/** 输入整理（☑-5）：档案四项的换行（含 \r\n）换成一个空格；去掉控制字符 U+0000–001F、U+007F；去首尾空白 */
export function cleanText(field: TextField, raw: string): string {
  const lines = isProfileField(field) ? raw.replace(/\r\n|[\r\n]/g, ' ') : raw;
  return lines.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

export type TextError = 'empty' | 'long';

/** 已整理的值是否合格：空 ⇒ 'empty'；超上限 ⇒ 'long'；合格 ⇒ null */
export function validText(field: TextField, value: string): TextError | null {
  if (value === '') return 'empty';
  return widthOf(value) > TEXT_LIMITS[field] ? 'long' : null;
}

/** 年龄输入（去首尾空白后）须为 1–99 的十进制整数；否则 null */
export function parseAge(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return validAge(n) ? n : null;
}

const validAge = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= AGE_MIN && (n as number) <= AGE_MAX;

// ── 原文 ──

/** 原文：姓名 names.ts、姓 surnames.ts、其余 该语言文案表 roster.people */
export function originalText(id: PersonId, locale: Locale, field: TextField): string {
  if (field === 'name') return PERSON_NAMES[id][locale];
  if (field === 'surname') return PERSON_SURNAMES[id][locale];
  return TABLES[locale].roster.people[id][field];
}

// ── 当前修改表与取值 ──

let current: PeopleEdits = {};

/** 设定当前修改表（game.ts drawScreen 每次绘制前设定：读档、导入、删除存档、确认修改后都随之生效） */
export function setPeopleEdits(e: PeopleEdits): void {
  current = e;
}

export const peopleEdits = (): PeopleEdits => current;

/** 取值：修改值 ?? 原文 */
export function personText(id: PersonId, locale: Locale, field: TextField): string {
  return current[id]?.text?.[locale]?.[field] ?? originalText(id, locale, field);
}

/** 年龄：修改值 ?? 原文（不分语言） */
export function personAge(id: PersonId, original: number): number {
  return current[id]?.age ?? original;
}

// ── 写入（确认修改）──

/** 一次确认的内容：当前语言的八个文字字段（已整理、已校验）与年龄 */
export interface PersonDraft {
  readonly text: Readonly<Record<TextField, string>>;
  readonly age: number;
}

/**
 * 把 draft 并入修改表（只动 (id, locale) 与该人的年龄）：与原文相同的字段从修改表删去（存档里不留与原文相同的"修改"，§1.2）；
 * 删空的层级一并删去。返回新表，不改入参。
 */
export function withPersonEdit(edits: PeopleEdits, id: PersonId, locale: Locale, draft: PersonDraft, originalAge: number): PeopleEdits {
  const prev = edits[id] ?? {};
  const fields: Partial<Record<TextField, string>> = {};
  for (const f of TEXT_FIELDS) if (draft.text[f] !== originalText(id, locale, f)) fields[f] = draft.text[f];
  const { [locale]: _old, ...otherLocales } = prev.text ?? {};
  const text = Object.keys(fields).length === 0 ? otherLocales : { ...otherLocales, [locale]: fields };
  const person: PersonEdit = { ...(draft.age === originalAge ? {} : { age: draft.age }), ...(Object.keys(text).length === 0 ? {} : { text }) };
  const { [id]: _p, ...others } = edits;
  return Object.keys(person).length === 0 ? others : { ...others, [id]: person };
}

// ── 恢复默认（TASK-103 §1.5）──

/** 去掉一人的全部文字修改（四种语言与年龄，整项删键，不留空对象）；没有该人 ⇒ 返回原表。不改入参 */
export function withoutPerson(edits: PeopleEdits, id: PersonId): PeopleEdits {
  if (edits[id] === undefined) return edits;
  const { [id]: _p, ...others } = edits;
  return others;
}

// ── 存档校验（v6 migrate 用，与表单同一校验函数）──

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPersonId = (k: string): k is PersonId => Object.hasOwn(PERSON_NAMES, k);
const isTextField = (k: string): k is TextField => (TEXT_FIELDS as readonly string[]).includes(k);

/** 一个语言下的字段表：键为八个字段之一，值为字符串、已是整理后的形态（cleanText 不改变它）且 validText 通过 */
function validFields(v: unknown): boolean {
  if (!isObj(v)) return false;
  return Object.entries(v).every(([f, s]) => isTextField(f) && typeof s === 'string' && cleanText(f, s) === s && validText(f, s) === null);
}

function validPerson(v: unknown): boolean {
  if (!isObj(v) || !Object.keys(v).every((k) => k === 'age' || k === 'text')) return false;
  if (v.age !== undefined && !validAge(v.age)) return false;
  if (v.text === undefined) return true;
  return isObj(v.text) && Object.entries(v.text).every(([l, f]) => (LOCALES as readonly string[]).includes(l) && validFields(f));
}

/** 存档 v6 的 people：键为已知人物 id，各项形状与取值都合格 */
export function isPeopleEdits(v: unknown): v is PeopleEdits {
  return isObj(v) && Object.entries(v).every(([id, p]) => isPersonId(id) && validPerson(p));
}
