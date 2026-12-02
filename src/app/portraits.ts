// app/portraits.ts —— 12 人的头像 / 全身立绘 URL（TASK-045 §1.2/§1.7；ENVIRONMENT EV-6.4/EV-6.5）
//
// 资产经 Vite 导入后输出到 dist-web/assets/，自动进 SW 预缓存清单（vite.config.mjs 列 outDir 全部文件），离线可用、运行期不发网络请求（INV-A9）。
// 尺寸（头像 256×256、全身 640×1280）由 scripts/check-portraits.mjs 在 verify:architecture 里校验（EV-6.4，2 级）。
// 文件夹名 ai01 ↔ AiId 'AI-01'；缺图返回 null（调用方只显示名字，INV-A8）。
// TASK-100 §1.2（G8）：avatarOf / fullOf 先查"换上的图"表（blob: URL，setPortraitUrls 由 game.ts 在每次绘制前设定，同 setPeopleEdits），
//   没有再取构建期原图——桌面 / 回放名牌、列表头像、终局立绘、准备屏、"更换"面板一处生效，渲染层不改。M5：每次取值多一次表查（O(1)）。
import type { AiId } from './roster.js';
import { nameOf, profileOf, surnameOf } from './roster.js';
import type { AiProfile } from './roster.js';
import { TEXT_LIMITS, widthOf } from './people.js';
import { currentLocale } from '../shell/text/index.js';
import type { Identities } from './identities.js';
import type { Champion, SeatFace } from '../shell/render/index.js';
import type { PortraitKind, PortraitUrls } from './portraitStore.js';

const URLS = import.meta.glob<string>('../assets/ai/*/portrait/*.webp', { eager: true, query: '?url', import: 'default' });

/** 'AI-01' → '../assets/ai/ai01/portrait/<kind>.webp' 的 URL */
function urlOf(id: AiId, kind: 'avatar' | 'full'): string | null {
  return URLS[`../assets/ai/ai${id.slice(id.indexOf('-') + 1)}/portrait/${kind}.webp`] ?? null;
}

/** 全部构建期原图的 URL（TASK-110 §1.3：不支持 SW 的浏览器开局前预加载） */
export const allPortraitUrls = (): string[] => Object.values(URLS);

/** 换上的图（app 层 Gallery 的 URL 表）；缺省空表 ＝ 全部原图 */
let replaced: PortraitUrls = {};
export function setPortraitUrls(u: PortraitUrls): void {
  replaced = u;
}

const pick = (id: AiId, kind: PortraitKind): string | null => replaced[id]?.[kind] ?? urlOf(id, kind);
export const avatarOf = (id: AiId): string | null => pick(id, 'avatar');
export const fullOf = (id: AiId): string | null => pick(id, 'full');

/** 手机横屏牌桌名牌的姓名上限（半角单位，同 people.ts widthOf）：超过则名牌只显示姓（TASK-109，开发者 2026-11-30）。取姓的上限——姓不超过它，名牌恒放得下 */
export const PHONE_PLATE_UNITS = TEXT_LIMITS.surname;

/** 有身份座位的名字与头像（对局 facesOf、观战 / 牌谱 watchFaces 共用）；英文界面另给名牌上的姓（TASK-098 §1.4，☑-2：只有桌面名牌显示姓；繁 / 简 / 日不给 plate）。
 *  TASK-109（开发者 2026-11-30，只限手机牌桌）：繁 / 简 / 日姓名超过 PHONE_PLATE_UNITS 半角单位时另给 phonePlate ＝ 姓；电脑版面不读它（DEC-328 不变） */
export function personFace(p: AiProfile): SeatFace {
  const avatar = avatarOf(p.id);
  if (currentLocale() === 'en') return { name: nameOf(p), plate: surnameOf(p), avatar };
  const name = nameOf(p);
  return widthOf(name) > PHONE_PLATE_UNITS ? { name, phonePlate: surnameOf(p), avatar } : { name, avatar };
}

/**
 * 终局第 1 名的名字与全身立绘（TASK-052 §1.3）：ranking[seat] 为名次（1 起）。第 1 名为人类座位（身份 null）、
 * 牌谱无身份（v2–v4）、无名次或无图 ⇒ undefined（浮层不出立绘栏）。
 */
export function championOf(ranking: readonly number[] | null, ids: Identities | null): Champion | undefined {
  const seat = ranking?.indexOf(1) ?? -1;
  const id = seat < 0 ? null : (ids?.[seat] ?? null);
  const p = id === null ? undefined : profileOf(id);
  const full = id === null ? null : fullOf(id);
  return p === undefined || full === null ? undefined : { name: nameOf(p), full };
}
