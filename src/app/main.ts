// 浏览器入口（TASK-016 占位 → TASK-019 对局界面 → TASK-020 整场闭环）：探测精灵图，启动 app。
// 种子来自 URL ?seed=（复现一局用，只覆盖首次开局）；?start=1 跳过主界面直接开局；app 是顶层，允许平台 API。
// TASK-044 §1.3：生产构建注册 Service Worker（离线 PWA；dev 服务器下不注册，免得开发时被缓存）。
import './style.css';
import { startApp } from './game.js';
import { startDiag } from './diag.js';
import { text } from '../shell/text/index.js';
import spriteUrl from '../assets/mahjong-tiles.webp';

// 精灵图探测：加载成功才给 <html> 加 .sprites（显示图片牌面）；缺失/失败保持文字牌，整局照常可玩（INV-A8 占位回退）
const probe = new Image();
probe.onload = () => document.documentElement.classList.add('sprites');
probe.src = spriteUrl;

const root = document.getElementById('app');
if (root) {
  const fail = (e: unknown): void => {
    root.textContent = text().app.startFailed(e instanceof Error ? e.message : String(e));
  };
  try {
    const params = new URLSearchParams(location.search);
    // TASK-110 §1.1：?diag=1 ⇒ 检测页（不进游戏：不读写存档、不建 Worker）；SW 注册照常（要测它）
    if (params.has('diag')) startDiag(root);
    else startApp(root, params.get('seed'), params.get('start') !== null).catch(fail); // 先读存档（TASK-042），读完才画首屏
  } catch (e) {
    fail(e);
  }
}

// SW 注册放在 load 之后：首次访问时预缓存的下载不与首屏争带宽；失败（不支持 / 非安全上下文）不影响游戏
// TASK-107：离线包（file:// 打开，__OFFLINE__ 由 vite.offline.config.mjs 定义为 true）不注册——file:// 不支持 SW，产物里也没有 sw.js
if (import.meta.env.PROD && !__OFFLINE__ && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
