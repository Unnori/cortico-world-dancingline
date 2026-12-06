# Changelog

## 0.4.3

- **默认立绘出处、权利归属与分层许可补充**：
  - 在 `README.md`、`README_en.md`、`ASSETS_LICENSE.md`、`docs/CUSTOM_SPRITES.md`、`mod/dl_companion/sprites/expressions/README.txt` 与 `native-mod/README*.md` 明确写明随包 7 张默认局内立绘（`companion.png` 及 6 张 `expressions/*.png`）的来源为 [`Neko3000/deepseek-whalechan`](https://github.com/Neko3000/deepseek-whalechan) 收录的「DeepSeek 女仆鲸鱼娘」Q 版参考图经 AI 辅助二创生成。
  - 完整署名上游已知原始创作者（Bilibili `ZipZipPipe`、`上善无形`）与社区共创背景及 DeepSeek 品牌权属声明，并明确区分本仓库 `LICENSE`（MIT 仅覆盖源代码与技术文档）与随包默认立绘的非商业占位边界（上游文档采用 CC BY-NC-SA 4.0、参考图保留第三方原始权利，均不适用 MIT）。
  - 明确说明 `assets/icon.png` 自 `v0.4.2` 起已替换为作坊新版 512×512 图标，不再包含鲸鱼娘形象；同步修正 `native-mod/README*.md` 版本标注为 `v0.5.1`。
- **Unnori 开发与发布规范对齐**：
  - 将 WebUI 面板内全部 Unicode Emoji 迁移为 17 枚本地 Phosphor Duotone SVG 矢量图标（`src/webui/icons*.ts`，经 `document.createElementNS` + `currentColor` 本地零外网渲染，随包附带 `assets/icons/phosphor/LICENSE.txt` MIT 许可原文并在 `ASSETS_LICENSE.md` 声明）。
  - 将双语 README 底部扩展家族与赞赏鸣谢区升级为最新云端热更新 `UNNORI-SUITE` 卡片与 `UNNORI-TIP`（微信赞赏 + 爱发电 + 云端鸣谢名单）标准槽位。
  - 强化 `scripts/check-release-package.mjs`，新增对 `README.md`、`README_en.md`、`CHANGELOG.md`、`ASSETS_LICENSE.md`、`LICENSE` 与 `assets/icons/phosphor/LICENSE.txt` 非空打包的强制校验。

## 0.4.2

- **浅/深双主题轻融合 WebUI 改造**：
  - 全面移除面板内硬编码暗色底与浅色字，壳层完整继承 Cortico 宿主 CSS 变量（`--sheet` / `--ink` / `--line` / `--accent`），彻底修复浅色主题下引导横幅文字不可见与灰暗面板问题。
  - 引入 Unnori 5 色低饱和双主题语义胶囊与风险提示条，在实时状态手账票据卡内新增零依赖内联轻 SVG 赛道进度/钻石/皇冠指示条，并补齐所有异步动作的 `ctx.signal.aborted` 卸载守卫。
  - WebUI 产线升级为 12 位 SHA-256 内容哈希文件名（`dist/webui-<hash>.js/.css`）自动防缓存，并新增 `tsconfig.web.json`、`pnpm run verify` 与真实 `.tgz` 打包校验脚本。
- **提示词预算收口与官方双语对齐**：
  - 精简 `src/ENV_PROMPT.md` 至 ~321 估算 Token，统一 9 项工具描述为紧凑中文（均长 31 字），`DL_DESCRIBE_EVENTS` 全部 6 条事件补齐中英双语描述并刷新 `describe.json`。
  - 服务端界面与配置文案统一迁移至 `cortico/core/language.ts` 的 `pick()`，确保日语、韩语、法语等非中文语种一致回退至英文；为高风险代玩配置补充 `x-warning`。
- **发布包装升级**：
  - 替换为新版 512×512 图标，重写可切换的双语 `README.md` / `README_en.md`，新增如实分层版权声明 `ASSETS_LICENSE.md`。

## 0.4.1

- **桌宠断连存活检测与离线自动回退（Mod `hid.dll` v0.5.1）**：
  - 修复开启引导线代玩进关等待秘籍期间若退出或关闭桌宠，游戏内发车键一直锁定无法开始的问题。
  - 新增双向心跳与进程存活检查：服务端 WebSocket 保活缩至 `4s` 并在关闭时主动下发 `bye`；游戏端 C++ Mod 新增每 `3s` `ping`/`pong` 探测、`10s` 超时判定与宿主 PID 存活检测，断连后立即解除发车/转向锁并自动切回手操陪玩模式写入 `dl_companion/config.json`。
  - 强化台词库磁盘兜底同步：World 启动、连线 `onHello`、切换或检测游戏目录以及所有台词修改与预设切换均同步写入游戏目录 `dl_companion/lines.json`，桌宠离线后仍可凭本地台词表继续陪玩互动。

## 0.4.0

- **自动中英双语与简洁面板梳理**：
  - WebUI 面板、配置 Schema、安装指引、预设名（新增英文内置预设 `companion_en`）与提示词简介按宿主界面语言自动显示中文或英文。
  - 内置 C++ Mod（`hid.dll` v0.5.0）自动同步宿主界面语言，并在默认 `"auto"` 模式下识别 Windows 系统界面语言；移除冗余手动语言切换控件与括号注释。
  - 更换 World 图标为 `assets/icon.png`，并声明 Cortico 官方标签 `game`、`external-setup`、`companion`、`experimental`。
- **Cortico 核心设计规范对齐**：
  - 将 `PlaybookStore` 数据目录隔离至 `<dataDir>/dancingline-playbooks/`（兼容迁移旧 `playbooks/`），并在 `webUi().storage` 声明 4 个可清理存储单元。
  - 统一事件时间戳 `nowIso(timezone)` 与 `dancingline.<lane>` 格式，保持事件客观可验证与 Persona-World 解耦。
- **引导线增强与轻量化架构（Beta · 实验性代打）**：
  - 改用 `HintTapField` 全量官方引导线提取并引入单点毛刺过滤、空间锚点防漂移、变速曲线对齐与首拍向量对齐；修复结算弹窗误退选关及暗场（如《万圣节》40%+）局部光源响应。
  - 初次进关自动生成 v1 秘籍，仅在失误或漏钻时推送局部时间窗、空间断裂标记与首偏根因，支持退关后局部修补；如实说明引导线外钻石（《田野》）、多结局（《战殇》）与官方引导异常关（《沙漠》）的能力边界。
- **公共立绘目录与自定义台词**：
  - 立绘迁移至 `dl_companion/sprites/`，内置单图批量生成 6 套差分的 Agent 工作流与「打开立绘目录」快捷按钮；新增多句随机台词池、自制预设增删与向桌宠推送 AI 台词生成请求。

## 0.3.0

- Cortico World 扩展上线：支持本机 Steam（AppID `4395300`）自动定位、`hid.dll` + `dl_companion/` 一键可逆注入与清空还原。
- WebUI 面板集成内置台词预设切换（`companion_neutral` / `coach` / `chill` / `minimal` / `silent`）、可视化台词编辑器与台词一键生成流程。
- 实装桌宠事件静默节流：失误重开仅本地记账，仅在通关（`dancingline.level.cleared`）与非通关退回选关（`dancingline.session.summary`）时推送完整客观战绩。
- C++ Mod 升级至 v0.3.0：修复结算弹窗假重启、移除通关/退回选关本地套词、升级双线程 WinHTTP WebSocket 客户端并支持远程立绘表情指令 `mood`。
