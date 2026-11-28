// shell/render/yakuNames.ts —— YakuId → 可读中文（数据取自 yaku_riichi_v0.1.json 的 zh 字段；JSON 为权威，本表是展示层副本）
// TASK-059：另有港式表（yaku_macau_v0.1.json）；两套 id 无重名，yakuName 依次查两表。TASK-068：台式表由样式传入、先查。
// 缺项时调用方显示原 id 而非崩溃（TASK-019 §7.2）。render/ 不 import JSON（INV-A7），故以常量表落地。
// TASK-093：四张表移入文案表 text().yaku（本文件只做查表）；下列常量是测试用别名（恒取简体表，TASK-094 DoD 8），查表经 text() 现取。
import { text } from '../text/index.js';
import { zhHans } from '../text/zh-Hans.js';

/** 立直役种名（yaku_riichi_v0.1.json 的 zh） */
export const YAKU_NAMES: Readonly<Record<string, string>> = zhHans.yaku.riichi;

/** 港式番种 id → 中文（TASK-059 §1.6；数据取自 yaku_macau_v0.1.json 的 zh 字段，同上为展示层副本；两套 id 无重名，yakuNames.test.ts 对账） */
export const MACAU_YAKU_NAMES: Readonly<Record<string, string>> = zhHans.yaku.macau;

const has = (t: Readonly<Record<string, string>>, id: string): boolean => Object.prototype.hasOwnProperty.call(t, id);

/** 先查样式给的表（台式，TASK-068）、再立直表、再港式表（立直 / 港式两表无重名）；都没有 ⇒ 原 id */
export function yakuName(id: string, first: Readonly<Record<string, string>> | null = null): string {
  const riichi: Readonly<Record<string, string>> = text().yaku.riichi;
  const macau: Readonly<Record<string, string>> = text().yaku.macau;
  if (first !== null && has(first, id)) return first[id];
  if (has(riichi, id)) return riichi[id];
  return has(macau, id) ? macau[id] : id;
}

/** 台式台种名（TASK-068 §1.3，yaku_taiwan_v0.1.json 的 zh，31 项，含 dealer 庄家 / lianzhuang 连庄拉庄）；20 个 id 与港式同名、其中 6 个中文名不同（F3），
 *  故不并入 yakuName 的回退链，由 app 经桌面样式（TableStyle.yakuNames）选给渲染器 */
export const TAIWAN_YAKU_NAMES: Readonly<Record<string, string>> = zhHans.yaku.taiwan;

/** 川式番种名（TASK-075 F8，yaku_sichuan_v0.1.json 的 zh，19 项；root 根按个数计）。与立直 / 港式 / 台式同 id 不同名者有 4 个（对对和 / 天和 / 地和 / 杠上花），
 *  故不并入回退链，由 app 经桌面样式（TableStyle.yakuNames）选给渲染器；与 JSON 的一致性由 app 层测试对账（DoD 10 ③） */
export const SICHUAN_YAKU_NAMES: Readonly<Record<string, string>> = zhHans.yaku.sichuan;
