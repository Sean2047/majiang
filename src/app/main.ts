// 浏览器入口（TASK-016 占位 → TASK-019 对局界面 → TASK-020 整场闭环）：探测精灵图，启动 app。
// 种子来自 URL ?seed=（复现一局用，只覆盖首次开局）；?start=1 跳过主界面直接开局；app 是顶层，允许平台 API。
// TASK-044 §1.3：生产构建注册 Service Worker（离线 PWA；dev 服务器下不注册，免得开发时被缓存）。
// TASK-110 §1.3：下载完再开局——readiness 判定本页是否已由 SW 接管；未接管（首次打开）时立即注册 SW 并以其安装进度挡住开局，
//   不支持 SW 时页面自己预加载。离线包 / 开发服务器 / ?start=1 恒就绪。
import './style.css';
import { startApp } from './game.js';
import { startDiag } from './diag.js';
import { alwaysReady, createReadiness } from './readiness.js';
import type { ReadinessHandle } from './readiness.js';
import { preloadAll } from './preload.js';
import { browserWechatEnv } from './wechat.js';
import { text } from '../shell/text/index.js';
import spriteUrl from '../assets/mahjong-tiles.webp';

/** 重载标记（会话存储）：SW 装好后为接管重载过一次 */
const RELOAD_KEY = 'majiang-sw-reload';
const SW_SUPPORTED = import.meta.env.PROD && !__OFFLINE__ && 'serviceWorker' in navigator;

function browserReadiness(): ReadinessHandle {
  const sw = SW_SUPPORTED ? navigator.serviceWorker : null;
  return createReadiness({
    controlled: sw?.controller !== null && sw?.controller !== undefined,
    sw:
      sw === null
        ? null
        : {
            register: () => sw.register('./sw.js'),
            onMessage: (cb) => {
              sw.addEventListener('message', (e) => cb(e.data));
              sw.startMessages();
            },
          },
    preload: preloadAll, // 不支持 SW ⇒ 主路；支持 ⇒ 注册被拒时的后备（TASK-111 §1.2，TD-A74）
    reloadedOnce: () => {
      try {
        const v = sessionStorage.getItem(RELOAD_KEY) !== null;
        sessionStorage.removeItem(RELOAD_KEY);
        return v;
      } catch {
        return false;
      }
    },
    reload: () => {
      try {
        sessionStorage.setItem(RELOAD_KEY, '1');
      } catch {
        return false;
      }
      location.reload();
      return true;
    },
    schedule: (ms, f) => {
      const id = setTimeout(f, ms);
      return () => clearTimeout(id);
    },
  });
}

// 精灵图探测：加载成功才给 <html> 加 .sprites（显示图片牌面）；缺失/失败保持文字牌，整局照常可玩（INV-A8 占位回退）
// TASK-110：下载未完成时推迟到就绪（首次打开时 SW 也在下这张图，页面先取会下两遍，F2）
function probeSprites(): void {
  const probe = new Image();
  probe.onload = () => document.documentElement.classList.add('sprites');
  probe.src = spriteUrl;
}

const root = document.getElementById('app');
if (root) {
  const fail = (e: unknown): void => {
    root.textContent = text().app.startFailed(e instanceof Error ? e.message : String(e));
  };
  try {
    const params = new URLSearchParams(location.search);
    // TASK-110 §1.1：?diag=1 ⇒ 检测页（不进游戏：不读写存档、不建 Worker）；SW 注册照常（要测它）
    if (params.has('diag')) {
      probeSprites();
      startDiag(root);
    } else {
      const autoStart = params.get('start') !== null;
      const readiness = import.meta.env.PROD && !__OFFLINE__ && !autoStart ? browserReadiness() : alwaysReady();
      if (readiness.state().kind === 'ready') probeSprites();
      else {
        let probed = false;
        readiness.onChange(() => void (readiness.state().kind === 'ready' && !probed && ((probed = true), probeSprites())));
      }
      startApp(root, params.get('seed'), autoStart, undefined, { readiness, wechat: browserWechatEnv() }).catch(fail); // 先读存档（TASK-042），读完才画首屏
    }
  } catch (e) {
    fail(e);
  }
}

// SW 注册放在 load 之后：首次访问时预缓存的下载不与首屏争带宽；失败（不支持 / 非安全上下文）不影响游戏
// TASK-107：离线包（file:// 打开，__OFFLINE__ 由 vite.offline.config.mjs 定义为 true）不注册——file:// 不支持 SW，产物里也没有 sw.js
// TASK-110：未受控时 readiness 已在启动时注册；这里照旧（已受控的页面借此检查新版本；重复注册无副作用）
if (SW_SUPPORTED) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
