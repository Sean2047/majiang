# 第三方软件 / Third-party software

本游戏的产物（`npm run build` 生成的 `dist-web/`）**不包含任何第三方运行期代码**。下表的软件只在构建时使用（`package.json` 的 `devDependencies`），不随产物分发。

The built game (`dist-web/`) contains no third-party runtime code. The packages below are build-time tools only and are not distributed with the build.

| 软件包 | 版本 | 许可 |
|---|---|---|
| `typescript` | 5.6.3 | Apache-2.0 |
| `vite` | 8.3.1 | MIT |

各软件包的许可全文随其 npm 包提供（`node_modules/<软件包>/LICENSE`）。这些软件包自身的依赖由 npm 按 `package-lock.json` 安装，同样只在构建时使用。
