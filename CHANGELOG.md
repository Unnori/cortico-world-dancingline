# 更新日志

## 0.4.1

- **桌宠断连存活检测与离线自动回退（Mod `hid.dll` v0.5.1）**：
  - 修复开启「伴侣代玩」进关等待秘籍期间若退出或关闭桌宠，游戏内发车键一直锁定无法开始的问题。
  - 新增双向心跳与进程存活检查：服务端 WebSocket 保活缩至 `4s` 并在关闭时主动下发 `bye`；游戏端 C++ Mod 新增每 `3s` `ping`/`pong` 探测、`10s` 超时判定与宿主 PID 存活检测，一旦断连立即解除发车/转向锁，自动切回「陪玩模式」并同步写入 `dl_companion/config.json`。
  - 强化台词库磁盘兜底同步：World 启动、连线 `onHello`、切换目录/检测游戏目录及所有台词修改与预设切换均直接写入游戏目录 `dl_companion/lines.json`，桌宠离线后伴侣仍可凭本地台词表继续陪玩互动。

## 0.4.0

- **自动中英双语与简洁面板梳理（署名保留于元数据：`云纪`）**：
  - WebUI 控制面板、配置 Schema、安装指引、预设名（新增英文内置预设 `companion_en`）及提示词简介按宿主界面语言自动显示中文或英文；`README.md` 与 `README_zh.md` 拆分为可切换的纯英文与纯中文文档。
  - 内置 C++ 伴侣 Mod（`hid.dll` v0.5.0）支持由宿主界面语言自动同步，并在默认 `"auto"` 模式下自动识别 Windows 系统界面语言（`GetUserDefaultUILanguage`），局内快捷键、模式切换提示及内置默认语料自动随语言生效，移除冗余手动切换控件与括号注释。
  - 作者署名 `云纪` 规范保留在 `package.json`、`LICENSE`（MIT）、`dl_companion/mod.json`、`config.json`、WebSocket `hello`、`companion.log` 及 `hid.dll` Win32 `VS_VERSION_INFO` 元数据中。
  - 更换 World 图标为 `assets/icon.png`，并声明 Cortico 官方标签 `game`、`external-setup`、`companion`、`experimental`。
- **Cortico 核心设计规范对齐**：
  - 将 `PlaybookStore` 数据目录隔离至 `<dataDir>/dancingline-playbooks/`（兼容迁移旧 `playbooks/`），并在 `webUi().storage` 声明 `dancingline-lines`、`dancingline-history`、`dancingline-catalog`、`dancingline-playbooks` 四个存储单元。
  - 事件时间戳统一采用 `nowIso(timezone)`、`senderKey` 采用 `dancingline.<lane>` 格式，清理事件正文中跨层的口吻要求与启发式“疑似”措辞，保持事件客观可验证与 Persona-World 解耦。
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
