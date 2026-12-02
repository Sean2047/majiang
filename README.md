# 麻将 · Offline Mahjong

An offline, single-player mahjong game that runs in the browser. You play against three computer opponents under four rule sets — Japanese Riichi, Hong Kong, Taiwanese and Sichuan (Bloody Battle and Blood River) — with the interface in Simplified Chinese, Traditional Chinese, Japanese or English. It installs as a PWA and works fully offline: it makes no network requests while you play and collects no data. The documentation below is in Chinese.

**在线试玩：** <https://sean2047.github.io/majiang/>

**无法访问境外网站？** 下载[离线版](#离线版)：解压后双击 `index.html` 即可在电脑浏览器里玩，全程不联网。

**手机：** 用手机浏览器打开上面的在线试玩网址，**横过来**玩（竖着拿时会提示横过来）；牌桌在手机横屏下用专门的宽版面，主界面标题行与牌桌操作条上的全屏键（四角图标，全屏后变为"恢复"）可隐藏浏览器地址栏（iPhone 的 Safari 不支持全屏，无此键）。在浏览器菜单里选"添加到主屏幕"即可像应用一样从桌面打开，首次打开后断网也能玩。离线版压缩包只面向电脑。

## 在微信里玩

安卓与 iPhone 的微信都可以直接玩（已在两种手机的微信里实测）：

1. 把在线试玩网址发到任一聊天（例如"文件传输助手"），点开即可。
2. **首次打开**会先把游戏内容（约 3 MB）下载到手机，主界面显示"正在下载游戏内容 xx%"，期间"开始新对局"等按钮暂不可点；下载完成后页面自动刷新一次，即可开局，之后再打开不用等、断网也能玩。网络不好时会显示"下载未完成"：点"重试"从断处接着下，或点"仍然开始"直接玩（未下完的部分可能卡顿）。
3. 把手机**横过来**；主界面右上角的全屏键可隐藏微信的标题栏，"返回微信"键回到聊天。
4. 对局每一手都自动存档，中途退出再打开可"继续对局"。存档保存在微信内置浏览器里，清理微信缓存可能会删掉它，重要的进度请先在"设置 › 存档"里导出。

## 这是什么

离线单机麻将（网页，TypeScript）。你与三名电脑对手对局，四套规则：

- **立直麻将**（日本）
- **港式麻将**（香港）
- **台湾麻将**（16 张）
- **四川麻将**：血战到底、血流成河

界面可在简体中文、繁體中文、日本語、English 之间切换。可安装为应用（PWA），首次打开后断网也能玩。

## 离线版

给不方便打开上面网址的玩家（例如无法访问境外网站、不使用 Google 服务）：一个压缩包，解压后用电脑浏览器打开，运行时不访问任何网站。

1. **下载**：在本仓库的 [Releases](https://github.com/Sean2047/majiang/releases) 页下载 `majiang-offline-v<版本>.zip` 与同名的 `.zip.sha256`（也可能由他人转发，请照第 2 步校验）。
2. **校验（可选）**：Windows 在压缩包所在文件夹打开"命令提示符"运行 `certutil -hashfile majiang-offline-v<版本>.zip SHA256`，macOS / Linux 运行 `shasum -a 256 majiang-offline-v<版本>.zip`；算出的值与 `.sha256` 文件里的一致即完整、未被改动。
3. **解压**到任意文件夹（不要在压缩软件里直接打开），进入 `majiang-offline-v<版本>` 文件夹。
4. **双击 `index.html`**。推荐 Edge、360 浏览器、QQ 浏览器、Firefox；Chrome 等其他电脑浏览器亦可。

**存档**保存在当前浏览器里（不在文件夹里）：关掉浏览器再打开 `index.html` 可"继续对局"；换浏览器或换电脑请用"设置 › 存档 › 导出存档 / 导入存档"；用 Firefox 时不要挪动或改名文件夹（否则读不到原来的存档）；清除浏览器的网站数据会删掉存档。

**设备：** Windows 电脑已实测；macOS / Linux 电脑按同一方式应可使用；安卓手机不保证；iPhone / iPad 不支持。压缩包里的 `README.txt` 是同样内容的中文说明。

**自行构建离线版**：检出本仓库里该版本的提交（`package.json` 的 `version` 与压缩包名里的版本相同），运行 `npm ci && npm run build:offline`，产物在 `dist-offline/`，与压缩包里除 `LICENSE`、`THIRD_PARTY.md`、`README.txt` 以外的文件逐字节相同。离线版的构建号固定为版本号（启动画面与"设置 › 关于 › 引擎构建"显示 `v<版本>`），与提交号无关；在线版显示的仍是提交号。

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
npm run build:offline # 离线版构建，产物在 dist-offline/（双击 index.html 即可运行，见上文"离线版"）
npm run preview   # 在本机预览 dist-web/（Service Worker 只在生产构建里注册）
npm run typecheck # 类型检查
```

`dist-web/` 可原样放到任意支持 https 的静态托管（含子路径，如 GitHub Pages 的项目页），不需要服务器配置。直接双击 `dist-web/index.html`（`file://`）不能运行，请用 `npm run preview` 或任一本地静态服务器；要双击运行请用 `dist-offline/`。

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
