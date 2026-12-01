// shell/render/relations.ts —— 座位关系词（layout / text / resultView 共用一处，TASK-020 N1）
// TASK-050 §1.6（REVIEW-TASK-047 I1）：无人在场（观战、牌谱查看）时，句子里指代座位改用风位（東家 / 南家…，按当局 seatWinds），
//   句子里不出现"你 / 自家 / 下家"；名牌第二行的方位词（相对下方座位）照旧（REVIEW-TASK-050 I2）；人机对局不传风位，沿用关系词，逐字不变。
import type { Seat, TileType } from '../model/index.js';
import { windText } from './face.js';
import { text } from '../text/index.js';
import { zhHans } from '../text/zh-Hans.js';

/** 关系词（自家 / 下家 / 对家 / 上家，当前语言；TASK-093 起文字在文案表 text().relations） */
export type Relation = string;
/** 逆时针：观察者本人、下家（seat+1）、对家、上家（seat+3）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 relationWords() 取 */
export const RELATIONS: readonly Relation[] = zhHans.relations.words;

/** 四个关系词（当前语言），下标 ＝ (seat − viewer) mod 座位数 */
export const relationWords = (): readonly Relation[] => text().relations.words;

/** seat 相对 viewer 的关系词；座位数超出词表时退回"座位N"，不崩 */
export function relationOf(seat: Seat, viewer: Seat, seatCount: number): string {
  return relationWords()[(seat - viewer + seatCount) % seatCount] ?? text().relations.seatN(seat);
}

/** 结果表里的玩家称呼：自己叫"你"，其余用关系词（S4 无 AI 人格，不编名字，TASK-020 §6-5） */
export function playerName(seat: Seat, viewer: Seat, seatCount: number): string {
  return seat === viewer ? text().relations.you : relationOf(seat, viewer, seatCount);
}

/** 句中称呼方式（TASK-050 §1.6）：relation ＝ 人机对局（关系词，自己叫"你"）；wind ＝ 无人在场（观战、牌谱查看） */
export type Address = 'relation' | 'wind';

/** 风位称呼："東家"（seatWinds 为当局按座位的风） */
export function windCall(seat: Seat, seatWinds: readonly TileType[]): string {
  return text().relations.windCall(windText(seatWinds[seat]));
}

/** 句中称呼：传 seatWinds（无人在场）⇒ 风位称呼；不传 ⇒ playerName（自己叫"你"） */
export function sentenceName(seat: Seat, viewer: Seat, seatCount: number, seatWinds?: readonly TileType[]): string {
  return seatWinds === undefined ? playerName(seat, viewer, seatCount) : windCall(seat, seatWinds);
}

/**
 * 座位的名字与头像（TASK-045 §1.6）：app 按座位给出（人类座位 { name: '你', avatar: null }）；渲染器只收字符串与 URL，不碰身份数据。
 * 不传（旧牌谱无身份）⇒ 一律退回 playerName 的方位词、不画头像——现有调用与测试期望不变。
 */
export interface SeatFace {
  readonly name: string;
  /** 桌面名牌上的名字（TASK-098 §1.4：英文界面为姓，app 给出）；缺省 ＝ name。其余位置（局结果 / 终局表、逐笔行、观战格标签）一律取 name */
  readonly plate?: string;
  /** 手机横屏牌桌名牌上的名字（TASK-109：繁 / 简 / 日姓名过长时为姓，app 给出）；缺省 ＝ plate ?? name。电脑版面不读 */
  readonly phonePlate?: string;
  readonly avatar: string | null;
}
export type SeatFaces = readonly SeatFace[];

/** 列出玩家处的称呼（名牌、点数移动、和了者、听牌表、终局表）：有 faces 用名字，否则方位词。句子里指代他家仍用 playerName */
export function listName(seat: Seat, viewer: Seat, seatCount: number, faces?: SeatFaces): string {
  return faces?.[seat]?.name ?? playerName(seat, viewer, seatCount);
}

/** 列出玩家处的头像字段：有头像才带 avatar 键（无 faces 时对象形状与本任务之前相同） */
export function avatarField(seat: Seat, faces?: SeatFaces): { readonly avatar?: string } {
  const a = faces?.[seat]?.avatar ?? null;
  return a === null ? {} : { avatar: a };
}
