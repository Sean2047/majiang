// shell/render/viewport.ts —— 按视口选版面（TASK-109 §1.1，☑-2）：同一网址、同一份产物，运行期按视口判定。
//
// 判定条件只在这里定义（CSS 不另写媒体条件：app 每次绘制把结果写到 <html data-layout>，style.css 按该属性分）。
//   phone    ＝ 横屏且视口高 ≤ 500 CSS px ⇒ 牌桌宽舞台、菜单屏紧凑
//   portrait ＝ 竖屏且视口宽 ≤ 500 CSS px ⇒ 竖屏提示层（不画挤坏的版面）
//   desktop  ＝ 其余（现行版面，逐项不变）
// 无 matchMedia（node 测试的假 window）⇒ desktop。
import { DESKTOP_RIVER_ROW_COUNTS, PHONE_RIVER_ROW_COUNTS } from './layout.js';
import type { RiverRowCounts } from './layout.js';

export const PHONE_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 500px)';
export const PHONE_PORTRAIT_QUERY = '(orientation: portrait) and (max-width: 500px)';

export type ViewportMode = 'desktop' | 'phone' | 'portrait';

export function viewportMode(): ViewportMode {
  const w = typeof window === 'undefined' ? undefined : window;
  if (w === undefined || typeof w.matchMedia !== 'function') return 'desktop';
  if (w.matchMedia(PHONE_LANDSCAPE_QUERY).matches) return 'phone';
  if (w.matchMedia(PHONE_PORTRAIT_QUERY).matches) return 'portrait';
  return 'desktop';
}

/** 牌河行数按版面（手机横屏：上下两家 3 行） */
export const riverRowCountsOf = (mode: ViewportMode): RiverRowCounts => (mode === 'phone' ? PHONE_RIVER_ROW_COUNTS : DESKTOP_RIVER_ROW_COUNTS);
