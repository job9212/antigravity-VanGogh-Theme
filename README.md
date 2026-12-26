<div align="center">

# 🎨 antigravity-VanGogh-Theme

**将梵高的色彩、笔触与宣纸留白带入 Google Antigravity 桌面端**  
*Three museum-grade Van Gogh themes & a zero-dependency full-viewport canvas engine for Google Antigravity*

[![License: MIT](https://img.shields.io/badge/License-MIT-3D6470.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.4.0-356644.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/Dependencies-0-8E6B32.svg)](package.json)
[![Themes](https://img.shields.io/badge/Themes-3%20(2%20Light%20%7C%201%20Dark)-A25035.svg)](#launch-themes--首发主题)
[![WCAG AA](https://img.shields.io/badge/Syntax%20WCAG%20AA-108%2F108%20Pass-2E6655.svg)](tests/theme-schema.test.mjs)

[首发主题](#launch-themes--首发主题) · [双层架构](#two-tier-architecture--双层架构) · [快速开始](#quick-start--快速开始) · [CLI 命令](#cli-reference--命令一览) · [字体排版](#typography--字体排版与回退) · [贡献新画作](#add-a-painting--贡献新画作主题) · [安全与许可](#security--license--安全边界与许可)

</div>

---

## Launch Themes | 首发主题

项目首发包含 **三套梵高名作主题（2 浅色 + 1 深色）**，每套均配有官方 Home/Chat 壁纸、7 层非拉伸全视口画布资产、完整 UI 色板与 18 项严格通过 WCAG AA（`>= 4.5:1`）的代码语法高亮色：

| **Almond Blossom · Ripples（浅色）** | **Almond Blossom · 对话四角构图** |
| :---: | :---: |
| ![Almond Blossom Home Preview](docs/previews/almond-home.jpg) | ![Almond Blossom Chat Preview](docs/previews/almond-chat.jpg) |
| 暖宣纸 `#F4F1EA` × 杏色花枝华盖 × 深黛石青 `#2C5E6B` 强调色与半透明釉面 | 左宽右窄非对称四角构图 × 固定像素暖茶青海波（拖拽侧栏零拉伸） |

| **Wheat Field · Cypresses（浅色）** | **The Starry Night（深色）** |
| :---: | :---: |
| ![Wheat Field Home Preview](docs/previews/wheatfield-home.jpg) | ![The Starry Night Home Preview](docs/previews/starrynight-home.jpg) |
| 暖宣纸 `#F4F1EA` × 船板深森绿 `#386B4B` 撞色 × 金麦与柏树 | 午夜天鹅绒蓝 `#101417` × 琥珀星光 `#D4A857` × 同心星轨弧线 |

> 每份画作资产的博物馆馆藏编号、数字来源授权依据与完整 SHA-256 哈希均记录在 [`ARTWORK_SOURCES.md`](ARTWORK_SOURCES.md) 与各主题的 `provenance.json` 中。

---

## Highlights | 核心特性

- **双层安全解耦**：默认安装即为 **100% 合规的官方独立主题插件**（通过 `agy plugin validate` 零告警校验，无需后台进程）；如需跨顶栏/左右侧栏的全视口画布与定制排版，可通过 `--with-runtime` 显式启用可选增强层。
- **7 层全视口画布引擎**：底层固定画布无缝贯穿顶栏、透明左侧栏、主界面与轻质右侧栏（概览/产物/文件列表，含**侧边栏最大化全画布贯通**与还原渐显防重影）；左侧栏吸顶标题转为自然滚动防重影；打开 Monaco 代码编辑、Diff、终端或内置浏览器等密集右侧栏时自动切回纯净底色，并为画布右缘叠加 `68px` 柔和羽化退让。
- **三层人文排版体系**：
  1. **UI 界面**：西文直连 `Google Sans Flex` 可变字体（微调字宽/字重），中文直连 `Noto Sans SC` / `Sarasa UI SC`；
  2. **对话正文**：支持 `霞鹜文楷（LXGW WenKai Screen，默认，持久化于 config.json）`、`思源宋体（Noto Serif SC）`、`思源黑体（Noto Sans SC）` 三套中文预设，衬线/文楷模式下西文自动配对 `Anthropic Serif`，完整 `h1–h4` 标题字号阶梯；
  3. **代码与终端**：Monaco 编辑器、行内代码、文件胶囊与 xterm 终端统一接管为 `Anthropic Mono` + `Sarasa Mono Slab SC`。
- **单层撞色输入框、半透明釉面与微透浮层**：单层 `2px` 主题色焦点框（杏花深黛石青 `#2C5E6B` / 麦田深森绿 `#386B4B` / 星夜星蓝 `#6F96B8`）、协调发送按钮、主题化 `::selection` 选区高亮、半透明侧栏釉面，以及微透暖宣纸浮层菜单/概览（`88%`）与 Usage Monitor 数据卡（`92%–94%`）。
- **零依赖、零侵入、可逆卸载**：纯 Node.js ESM（0 npm 依赖），绝不修改 `app.asar`；所有安装基于 staging + SHA-256 所有权清单事务提交，重装保留用户新增与手改文件，卸载绝不误删外部或用户自定义文件；内置 `chuanban-antigravity-theme-patch` fail-closed 冲突保护。

---

## Two-Tier Architecture | 双层架构

| 层级 | 安装方式 | 核心能力 | 运行边界 |
| :--- | :--- | :--- | :--- |
| **Layer 1：Official Theme Plugin（默认）** | `node src/cli/index.mjs install` | 三套官方主题色板、18 项 WCAG AA 代码高亮、官方 Home/Chat 壁纸 | 纯静态插件目录，**无需 CDP、无守护进程、零后台开销** |
| **Layer 2：Full-Viewport Canvas Runtime（可选）** | `node src/cli/index.mjs install --with-runtime` | 跨顶栏/左右侧栏 7 层全画布、三层字体排版、单层输入框、外观设置控制卡 | **默认关闭**；仅显式启用后经本机 `127.0.0.1` 回环 CDP 注入，支持一键 `teardown` 无痕撤销 |

---

## Quick Start | 快速开始

> **环境要求**：`Node.js >= 22.4.0`（使用 Node 原生全局 `WebSocket` 与 `node:test`，无需 `npm install`）。

```sh
git clone https://github.com/job9212/antigravity-VanGogh-Theme.git
cd antigravity-VanGogh-Theme
```

### 方式一：仅安装官方独立主题插件（推荐新手 · 零后台）

```sh
npm run build
node src/cli/index.mjs install
```

安装完成后，在 Antigravity 客户端中打开 **Plugins / 扩展 → Van Gogh · Masterpieces**，点击任意主题卡片的 **Apply**（或前往 **Settings → Appearance → Preset** 随时切换 / 恢复 `Default`）。

### 方式二：新电脑完整启用全视口画布 + 三层字体（推荐）

> **注意**：仅执行方式一（`install`）只会启用 Antigravity 官方静态壁纸（左侧栏和顶栏不透明、不包含自定义字体）。要获得预览图中的**全客户端透明底层画布 + 三层字体 + 单层石青输入框**，请按下面 4 步启用 Layer 2 运行时：

1. **构建并启用运行时配置**（若本机正在运行 `chuanban-antigravity-theme-patch`，冲突检测会自动以退出码 `5` 安全拒绝，不会改动船板配置）：

   ```sh
   npm run build
   node src/cli/index.mjs install --with-runtime
   ```

2. **创建独立的 Van Gogh 启动快捷方式**（桌面会生成 `Antigravity - Van Gogh Theme.lnk` / 启动脚本，携带 `--remote-debugging-port=0`，**不修改官方原快捷方式**）：

   ```sh
   node src/cli/index.mjs create-shortcut
   ```

3. **启动后台热重载守护进程**（无黑框驻留后台；之后关闭并双击桌面 `Antigravity - Van Gogh Theme` 快捷方式打开客户端即可自动生效）：

   ```sh
   node src/cli/index.mjs start-daemon

   # 如需查看实时状态或手动单次注入：
   node src/cli/index.mjs doctor
   node src/cli/index.mjs inject --once
   ```

4. **（新电脑必看）安装并注册三层字体**：
   - 运行 `node src/cli/index.mjs doctor` 查看 `Fonts:` 是否有缺失；
   - 将以下五组字体 `.ttf` 或 `.zip` 放入同一目录，执行一键安装与系统注册（Windows 自动写 UTF-16 注册表并刷新字体缓存，无需手动解压 `.zip`）：
     - 西文人文衬线与等宽：你合法获取的 `AnthropicSerif-*.ttf`、`AnthropicMono-*.ttf`；
     - 默认中文人文楷体：开源 **霞鹜文楷屏幕阅读版**（[LXGW WenKai Screen Releases](https://github.com/lxgw/LxgwWenKai-Screen/releases) 中的 `LXGWWenKaiScreen.ttf` / `LXGWWenKai-Regular.ttf` / `LXGWWenKai-Medium.ttf`）；
     - 开源更纱黑体拆分版（[Sarasa Gothic Releases](https://github.com/be5invis/Sarasa-Gothic/releases) 中的 `SarasaUiSC` / `SarasaMonoSlabSC`）。

   ```sh
   node src/cli/index.mjs install-fonts --from "<你的字体目录或.zip路径>"
   ```

   安装完成后重开一次 Antigravity 即可生效。

5. **随时无痕撤回或彻底卸载**：

   ```sh
   # 停止后台守护并从当前窗口无痕移除运行时注入（恢复基线 DOM）
   node src/cli/index.mjs stop-daemon
   node src/cli/index.mjs inject --teardown

   # 按所有权清单安全卸载（自动保留你手改或新增的文件）
   node src/cli/index.mjs uninstall --dry-run
   node src/cli/index.mjs uninstall
   ```

运行时配置中 `activeTheme` 默认为 `auto`，会自动跟随当前选中的官方主题明暗模式；也可以在设置页外观卡片或配置文件中手动固定单套主题，或随时一键关闭。

---

## CLI Reference | 命令一览

| 命令 | 说明 |
| :--- | :--- |
| `node src/cli/index.mjs build` | 离线确定性构建 `dist/plugin/`、`dist/bundle.js` 与 `dist/manifest.json` |
| `node src/cli/index.mjs verify` | 校验 `dist/` 哈希完整性、官方字节上限与隐私脱敏规则 |
| `node src/cli/index.mjs install [--dry-run] [--with-runtime]` | 事务化安装官方主题插件（加 `--with-runtime` 显式启用增强层） |
| `node src/cli/index.mjs uninstall [--dry-run] [--force]` | 基于 `install-manifest.json` 安全回滚卸载（防 junction 越界） |
| `node src/cli/index.mjs doctor [--json]` | 只读环境诊断（Node 版本、本地字体、冲突状态、守护与 CDP 连通性） |
| `node src/cli/index.mjs status [--json]` | 机器可读的只读状态摘要 |
| `node src/cli/index.mjs inject [--once] [--teardown]` | 向已验证的本地回环工作台执行单次注入或无痕卸载 |
| `node src/cli/index.mjs daemon` | 在前台启动本机回环 CDP 热重载守护进程（检测到外部冲突自动 teardown 并退出） |
| `node src/cli/index.mjs start-daemon` | 在后台静默启动守护进程（自动等待客户端打开与重开） |
| `node src/cli/index.mjs stop-daemon` | 安全停止本项目的后台守护进程 |
| `node src/cli/index.mjs create-shortcut [--dry-run]` | 在桌面生成独立的 `Antigravity - Van Gogh Theme` 快捷方式（`--remote-debugging-port=0`） |
| `node src/cli/index.mjs install-fonts --from <目录或zip>` | 一键解压、安装并注册本机字体（Windows 自动写入 UTF-16 字体注册表） |
| `node src/cli/index.mjs relaunch [--allow-self-relaunch]` | 检查活跃会话防自断守卫并输出隔离启动参数计划 |

统一退出码：`0` 成功 · `1` 未预期错误 · `2` 参数错误 · `3` 校验失败 · `4` 环境不支持 · `5` 外部补丁冲突 · `6` 所有权不匹配 · `7` 安装/回滚失败 · `8` 超时。

---

## Typography | 字体排版与回退

本仓库**不捆绑任何第三方专有字体文件**。运行时通过 `@font-face` 的 `src: local(...)` 引用本机已安装字体，缺失任一字体时会自动优雅回退到系统字体栈，不影响正常使用：

| 层级 | 首选字体栈 | 回退字体 |
| :--- | :--- | :--- |
| **UI 界面** | `Google Sans Flex`, `Google Sans`, `Noto Sans SC`, `Sarasa UI SC` | `PingFang SC`, `Microsoft YaHei UI`, `system-ui` |
| **对话正文** | `Anthropic Serif`, `LXGW WenKai Screen`（可切 `Noto Serif SC` / `Noto Sans SC`） | `Georgia`, `Cambria`, `Times New Roman`, `serif` |
| **代码 / Monaco / 终端** | `Anthropic Mono`, `Sarasa Mono Slab SC` | `Cascadia Mono`, `Consolas`, `monospace` |

运行 `node src/cli/index.mjs doctor` 即可只读检查本机上述五组首选字体的安装情况。

---

## Project Structure | 目录结构

```text
antigravity-VanGogh-Theme/
├── src/
│   ├── shared/          # 严格主题 Schema、WCAG/SVG 安全校验、确定性编译器与脱敏路径工具
│   ├── runtime/         # 模块化 7 层画布、透明通道、三层字体排版、设置卡片与纯逻辑分类器
│   ├── daemon/          # 127.0.0.1 回环原生 WebSocket CDP 客户端、冲突守卫与热重载守护进程
│   └── cli/             # 事务化安装/卸载、只读 doctor、隔离启动器与统一 CLI 入口
├── themes/              # 数据驱动的主题包（almond-blossom / wheatfield-cypresses / starry-night）
├── tools/               # 可复现的 Python/Pillow 调色与 SVG 纹样生成脚本
├── tests/               # 10 套 Node 原生测试（200+ 项用例：Schema、生命周期、冲突、传输、隐私等）
├── docs/previews/       # 三套主题视觉预览图
├── ARTWORK_SOURCES.md   # 画作馆藏编号、授权依据与 27 份资产 SHA-256 清单
├── SECURITY.md          # 安全模型、CDP 信任边界与已知限制
├── NOTICE               # 第三方架构致谢声明
└── LICENSE              # MIT License
```

---

## Reproducible Assets | 可复现资产生成

如需从原始画作重新生成 27 份主题资产（需要 Python 3、NumPy 与 Pillow）：

```sh
python -m pip install numpy pillow

# 仅重建 Almond Blossom 的 9 份资产
python tools/generate_almond.py --source artwork-src/almond.jpg --out themes/almond-blossom/assets

# 重建全部三套主题资产（artwork-src/ 需包含 almond.jpg, wheatfield_cypresses.jpg, starry_night.jpg）
python tools/generate_trio.py --source artwork-src --out themes

# 校验并重构建
npm test && npm run build && npm run verify
```

---

## Add a Painting | 贡献新画作主题

主题包完全数据驱动，新增画作无需改动一行引擎代码。只需创建 `themes/<id>/`（详见 [`CONTRIBUTING.md`](CONTRIBUTING.md)）：

- 包含 `theme.json`、`palette.json`、`artwork.json`、`provenance.json` 与 `assets/`（官方 Home/Chat + 7 个画布槽位）；
- 所有资源路径限定在当前主题 `assets/` 内，拒绝符号链接逃逸、SVG 危险标签/脚本/外链/DTD 及超大解码像素；
- 所有前景与 18 项语法色须通过 WCAG AA `>= 4.5:1` 检查；
- 提交前运行 `npm test && npm run build && npm run verify`。

---

## Security & License | 安全边界与许可

- **安全边界**：主题包纯数据化零代码执行；可选 CDP 引擎默认关闭，仅限 `127.0.0.1` 回环连接并禁用 HTTP 重定向，仅附着白名单 Workbench HTML 页面，绝不修改 `app.asar`、不关闭 `webSecurity`、不记录 DevTools URL 或会话内容。详见 [`SECURITY.md`](SECURITY.md)。
- **开源许可**：项目源码采用 [**MIT License**](LICENSE)。
- **致谢**：双层主题分离与本机回环 CDP 注入的架构灵感源自 [**chuanban-antigravity-theme-patch**](https://github.com/Anarcadia/chuanban-antigravity-theme-patch)（Copyright © 2026 忒修斯的船板 / Anarcadia，MIT License）；本项目为完全独立实现，详见 [`NOTICE`](NOTICE)。画作资产依据各自公共领域 / CC0 许可分发，详见 [`ARTWORK_SOURCES.md`](ARTWORK_SOURCES.md)。
