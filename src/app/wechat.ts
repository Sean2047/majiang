// app/wechat.ts —— 返回微信（TASK-110 §1.4，☑-3：安卓与 iPhone 微信实测 closeWindow 都回到聊天，§7.1）
//
// 只在 UA 含 MicroMessenger 且 WeixinJSBridge 可用时给动作（否则 null ⇒ 主界面不画键）。点后若在全屏先退出全屏，再 invoke('closeWindow')。
// 对局每手存档（存档 v9），关闭页面不丢；不另确认、无异步写入（M4）。不用微信 JS-SDK（需公众号签名与网络请求）。

export interface WechatBridge {
  invoke(name: string, args: object, cb?: (res: unknown) => void): void;
}

export interface WechatEnv {
  readonly ua: string;
  /** WeixinJSBridge（此刻没有 ⇒ undefined；它在 WeixinJSBridgeReady 事件后才出现） */
  bridge(): WechatBridge | undefined;
  fullscreenElement(): unknown;
  exitFullscreen(): Promise<void>;
}

export const isWechat = (ua: string): boolean => /MicroMessenger/i.test(ua);

/** 返回微信的动作；不在微信或桥不可用 ⇒ null */
export function wechatBackOf(env: WechatEnv): (() => void) | null {
  if (!isWechat(env.ua) || env.bridge() === undefined) return null;
  return () => {
    const close = (): void => env.bridge()?.invoke('closeWindow', {});
    const fs = env.fullscreenElement();
    if (fs !== null && fs !== undefined) void env.exitFullscreen().catch(() => undefined).then(close);
    else close();
  };
}

/** 浏览器里的真实环境 */
export function browserWechatEnv(): WechatEnv {
  const w = window as unknown as { WeixinJSBridge?: WechatBridge };
  return {
    ua: navigator.userAgent,
    bridge: () => (typeof w.WeixinJSBridge === 'object' ? w.WeixinJSBridge : undefined),
    fullscreenElement: () => document.fullscreenElement,
    exitFullscreen: () => (typeof document.exitFullscreen === 'function' ? document.exitFullscreen() : Promise.resolve()),
  };
}
