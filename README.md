# 麻将 · Offline Mahjong

An offline, single-player mahjong game that runs in the browser. You play against three computer opponents under four rule sets — Japanese Riichi, Hong Kong, Taiwanese and Sichuan (Bloody Battle and Blood River) — with the interface in Simplified Chinese, Traditional Chinese, Japanese or English. It installs as a PWA and works fully offline: it makes no network requests while you play and collects no data. The documentation below is in Chinese.

**在线试玩：** <https://sean2047.github.io/majiang/>

## 这是什么

离线单机麻将（网页，TypeScript）。你与三名电脑对手对局，四套规则：

- **立直麻将**（日本）
- **港式麻将**（香港）
- **台湾麻将**（16 张）
- **四川麻将**：血战到底、血流成河

界面可在简体中文、繁體中文、日本語、English 之间切换。可安装为应用（PWA），首次打开后断网也能玩。

## 安全与隐私

- **运行期零网络请求。** 游戏代码不调用 `fetch`、`XMLHttpRequest`、`WebSocket`、`sendBeacon` 等任何网络接口；Service Worker 只在安装时从同一网站预缓存游戏自身的文件，之后只从缓存应答、不回落网络。
- **不收集任何数据。** 没有统计、广告或账号；存档（对局进度、设置、你换上的人物形象）只保存在你本机这个浏览器里（IndexedDB），可在"设置 › 存档"里导出 / 导入 / 删除。
- **可自行构建并对照。** 线上版本由本仓库的 GitHub Actions 工作流（`.github/workflows/pages.yml`）从 `main` 构建部署；"设置 › 关于 › 引擎构建"显示的提交号即构建所用的提交。你可以检出同一提交、按下文自行构建，比对产物。

## 本机运行与自行构建

需要 Node.js 26。

```sh
npm ci            # 安装构建工具（vite、typescript；只在构建时使用）
npm run dev       # 开发服务器（浏览器打开终端里显示的地址）
npm run build     # 生产构建，产物在 dist-web/
npm run preview   # 在本机预览 dist-web/（Service Worker 只在生产构建里注册）
npm run typecheck # 类型检查
```

`dist-web/` 可原样放到任意支持 https 的静态托管（含子路径，如 GitHub Pages 的项目页），不需要服务器配置。直接双击 `dist-web/index.html`（`file://`）不能运行，请用 `npm run preview` 或任一本地静态服务器。

## 目录

| 位置 | 内容 |
|---|---|
| `src/platform/` | 与游戏无关的底层原语（座位等） |
| `src/families/mahjong/` | 麻将族的共用引擎：牌、手牌分解、合法动作、状态转移、视图投影 |
| `src/ruleset/` | 四套规则（`riichi` / `macau` / `taiwan` / `sichuan`，四川含血战与血流）各自的规则与结算 |
| `src/ai/` | 电脑对手（在 Web Worker 中运行，只能看到自己座位可见的信息） |
| `src/shell/` | 界面模型、渲染与四种语言的文案 |
| `src/app/` | 浏览器入口：页面、存档、语音播放、Worker 通道 |
| `src/assets/` | 牌面图、人物立绘、语音包 |
| `src/sw/` | Service Worker 模板（构建时生成 `sw.js`） |
| `public/` | 应用清单、图标、素材说明 `CREDITS.txt` |

本仓库为游戏的发布快照；源码注释中的 TASK / DEC / ADR 等编号指向未公开的开发记录。

## 许可

Copyright 2026 Sean2047

代码与素材（牌面图、人物立绘、语音）均以 [Apache License 2.0](LICENSE) 发布。素材来源说明见 [`public/CREDITS.txt`](public/CREDITS.txt)（游戏内"设置 › 关于"同文）；构建工具及其许可见 [`THIRD_PARTY.md`](THIRD_PARTY.md)。
