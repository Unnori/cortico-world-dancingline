# Changelog

## 0.4.0

- **Bilingual EN/ZH Mod & WebUI + Attribution (`云纪`)**:
  - Full English and Chinese localization across the WebUI control panel (`client.ts`, `world.ts`, `config.ts`, `lines.ts`, `installer.ts`) and bundled C++ Companion Mod (`hid.dll` v0.5.0: `config.json` `language` `'auto'|'zh'|'en'`, OS UI language auto-detection, localized in-game bubbles/hotkeys/mode notices, and English `companion_en` cue bank).
  - Author attribution (`云纪`) added across package metadata (`package.json`, `LICENSE`, WebUI header badge), Mod manifests (`dl_companion/mod.json`, `config.json`, `.managed_by_cortico.json`, WebSocket `hello`), and Win32 `VS_VERSION_INFO` embedded in `hid.dll`.
  - Replaced extension icon with custom `assets/icon.png` and added official Cortico tags (`game`, `external-setup`, `companion`, `experimental`).
- **Phase 5/6 引导线增强与轻量化架构（Beta · 实验性代打）**：
  - 全量改用 `HintTapField` 官方引导线提取并引入单点飞线毛刺过滤、空间锚点防漂移（`spatial_plane`）、变速曲线对齐与开局首拍 `StartLevel` 向量对齐，大幅提升《海洋》《钢琴》《西部世界》等关卡表现；自动升级旧版截断秘籍，并修复失败/通关结算弹窗误退选关及暗场（如《万圣节》40%+）局部点/聚光灯响应。
  - 大幅精简工具回执与事件体积（省 Token 流）：初次进关自动按全量引导线生成 v1，仅在失败或漏钻时推送局部±时间窗、空间断裂标记与首偏根因，支持退关后局部修补（保留错题 `✗` 留痕）。
  - 如实说明引导线机制边界：明确标注实验性 `[Beta]`、手操陪玩/伴侣代打分开记账战绩、通关结算持续欢呼立绘、以及引导线外钻石（《田野》）、多结局（《战殇》）与官方引导线错位关（《沙漠》等）的真实边界。
- **公共立绘目录与 WebUI 梳理**：立绘迁移至 `dl_companion/sprites/`，内置单图自动生成 6 套差分的 Agent 工作流文档与「打开立绘目录」快捷按钮；新增多句随机台词池、自制预设增删（系统预设保护）与直推桌宠 AI 批量生成台词。

## 0.3.0

- Phase 2 Cortico World 扩展上线：支持本机 Steam（AppID `4395300`）自动定位、`hid.dll` + `dl_companion/` 一键可逆注入与「清空注入」。
- WebUI 控制面板集成内置台词预设切换（`companion_neutral` / `coach` / `chill` / `minimal` / `silent`）、可视化台词编辑器与台词一键生成流程。
- 实装桌宠事件克制路由：失误重开静默记账，仅在通关（`dancingline.level.cleared`）与非通关退回选关（`dancingline.session.summary`）时推送完整客观战绩给桌宠。
- C++ Mod 升级至 v0.3.0：修复 `PostClearModal` +9ms 假重启、移除通关/退回选关的本地套词、升级双线程 WinHTTP WebSocket 客户端并支持远程表情立绘指令 `mood`。
