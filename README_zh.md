# cortico-world-dancingline

<p>
  <a href="./README.md">English</a> ｜ 简体中文
</p>

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Cortico World API](https://img.shields.io/badge/Cortico-World%20API%20v6-6366f1.svg)](https://github.com/Pal-AI-Lab/cortico-extensions)

**作者：** 云纪  
**开源仓库：** <https://github.com/Unnori/cortico-world-dancingline>

《跳舞的线》（Dancing Line，Steam AppID `4395300`）的 Cortico World 扩展与内置 Windows x64 桌面伴侣 Mod（`hid.dll` v0.5.1），控制台面板与游戏内 Mod 均自动跟随系统或宿主语言显示中文或英文。

---

## 核心能力

1. **一键可逆 Steam 识别与 Mod 注入**
   - 自动检索本机 Steam 注册表、`libraryfolders.vdf` 与 `appmanifest_4395300.acf` 定位游戏目录，亦支持在 WebUI 手动浏览选择。
   - 一键部署 `hid.dll`（代理 DLL + IL2CPP Hook）及 `dl_companion/` 配置、台词库与立绘目录，不改动游戏本体程序或存档（`mod.json` 与 Win32 `VS_VERSION_INFO` 署名 `云纪`）。
   - 点击「卸载注入」可完整移除托管文件（若原存在第三方 `hid.dll` 会自动还原备份），并基于 SHA-256 校验保护玩家自制 PNG 立绘不被覆盖或误删。

2. **自动双语立绘气泡、预设库与 AI 台词生成**
   - 控制台与游戏内 Mod 语言自动同步 Cortico 宿主界面语言，并在离线默认态按本机 Windows 系统语言（`GetUserDefaultUILanguage`）自动识别，无需手动切换。
   - 内置 6 套预设（`companion_neutral`、`companion_en`、`coach`、`chill`、`minimal`、`silent`），支持随机不重复抽句、自制预设增删改（系统预设受保护）、通过本地回环 WebSocket（`127.0.0.1` + 随机端口 + 临时 Token）实时热推送，以及一键推送 `dancingline.lines.request` 让桌宠编写台词。
   - 支持将透明底 RGBA PNG 放入 `dl_companion/sprites/` 替换默认形象与 6 个表情差分（目录内附单图批量生成工作流 `AGENT_SPRITE_WORKFLOW.md`）。

3. **手操陪玩（稳定主体验）与实验性引导线代打（Beta）**
   - **陪玩模式（`companion`）**：保持纯手操体验；失误、重开与复活仅静默记账，只在 `dancingline.level.cleared` 或未通关退回选关 `dancingline.session.summary` 时向桌宠汇报客观战绩。手操与代打战绩分开统计，并在通关结算界面维持欢呼立绘。
   - **伴侣代打（`autopilot · Beta 实验性`）**：进关时严格按游戏官方内置引导线（`HintTapField`）生成 v1 秘籍，失误时围绕局部时间窗与空间断点修补；内置双向心跳与宿主进程存活检测，桌宠意外退出或断连时立即解除发车/转向锁，自动退回离线陪玩并继续使用已同步写入 `dl_companion/lines.json` 的台词库。**机制边界**：代打仅遵循官方内置引导线并做局部微调，不会自主探索新路线——引导线外钻石（如《田野》离线钻石）、多结局支线（如《战殇》）及官方引导与实景未匹配的关卡（如《沙漠》等）不在代打能力范围内。

## 官方标签（Cortico Tags）

- `game` · `external-setup` · `companion` · `experimental`

## 暴露的工具与事件

- **工具**：`dl_status`、`dl_say`、`dl_set_lines`、`dl_catalog`、`dl_set_mode`、`dl_read_intel`、`dl_write_playbook`、`dl_patch_playbook`、`dl_exec_control`
- **事件**：`dancingline.level.cleared`、`dancingline.session.summary`、`dancingline.autopilot.briefing`、`dancingline.autopilot.crashed`、`dancingline.autopilot.status`、`dancingline.lines.request`

## 仓库目录结构

- `src/` — TypeScript Cortico World（`DancingLineWorld`）、本地桥接服务、Steam 注入器、秘籍存储与 WebUI 面板代码。
- `mod/` — 预编译 Windows x64 `hid.dll` 与默认 `dl_companion/` 立绘、`config.json`、`lines.json`、`mod.json`。
- `native-mod/` — 开源 C++17 / Win32 / Direct2D / IL2CPP Hook 源码与 `build.bat` 编译脚本。
- `assets/icon.png` — Cortico WebUI 扩展图标。

## 本地开发与验证

```bash
pnpm install
pnpm build:webui
pnpm typecheck
pnpm test
```

挂载到 Cortico / Coopanion 部署时，安装 `cortico-world-dancingline` 并在配置中启用 `worlds.dancingline.enabled = true`。
