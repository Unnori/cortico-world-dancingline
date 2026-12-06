<p align="center">
  <img src="https://readme.sqnori.com/hero/dancingline.webp" width="170" alt="cortico-world-dancingline" />
</p>

<h1 align="center">跳舞的线 · cortico-world-dancingline</h1>

<p align="center">
  把 Coo 请进 Steam 版《跳舞的线》游戏角落：听着节拍在局内冒泡预警、静默记下每把战绩并在结算后与你复盘，也支持自制透明立绘与实验性引导线代玩。
</p>

<p align="center">
  简体中文 ｜ <a href="./README_en.md">English</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/badge?label=Cortico&amp;value=World%20API%20v6&amp;tone=lavender&amp;mode=dark" />
    <img src="https://readme.sqnori.com/svg/badge?label=Cortico&amp;value=World%20API%20v6&amp;tone=lavender&amp;mode=light" alt="Cortico World API v6" />
  </picture>
  <a href="https://www.npmjs.com/package/cortico-world-dancingline">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/npm/cortico-world-dancingline?mode=dark" />
      <img src="https://readme.sqnori.com/svg/npm/cortico-world-dancingline?mode=light" alt="npm version" />
    </picture>
  </a>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/badge?label=License&amp;value=MIT&amp;tone=sky&amp;mode=dark" />
    <img src="https://readme.sqnori.com/svg/badge?label=License&amp;value=MIT&amp;tone=sky&amp;mode=light" alt="License MIT" />
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/badge?label=Node&amp;value=%3E%3D22&amp;tone=mint&amp;mode=dark" />
    <img src="https://readme.sqnori.com/svg/badge?label=Node&amp;value=%3E%3D22&amp;tone=mint&amp;mode=light" alt="Node >= 22" />
  </picture>
</p>

> **Cortico 分层与标签**：`kind = "world"` · `api = 6` · Tags：`game`、`external-setup`、`companion`、`experimental`

---

<!-- UNNORI-GALLERY:START -->
<p align="center">
  <img src="https://img.sqnori.com/readme/screenshots/dancingline/01-cover.webp" width="840" alt="跳舞的线 宣传首图" />
</p>
<!-- UNNORI-GALLERY:END -->

## ✨ 核心能力

- **一键可逆注入 Steam 版**：自动识别 Windows 本机 Steam 库中的《跳舞的线》（AppID `4395300`），将 `hid.dll` 与 `dl_companion/` 写入游戏目录；若原目录已有第三方 `hid.dll` 会先完整备份，随时点击「清空注入」还原干净目录。
- **局内角落立绘与节拍预警**：游戏内呈现可拖拽、滚轮缩放的透明 PNG 角色与 6 种表情差分（`normal` / `focus` / `happy` / `celebrate` / `sad` / `shock`），在连点前、长直道、吃钻、漏钻与皇冠节点由本地 Mod 直接弹出低延迟气泡，响应场景光照与暗场点光源。
- **克制静默的战绩回报**：你在局内反复撞墙、重开或复活时扩展只做本地静默记账，绝不打断节奏或浪费 Token；仅在通关 `100%` 或未通关退回选关时，向 Coo 推送一份包含进度、钻石、净获皇冠、尝试/复活次数的客观战绩摘要。
- **双模式与实验性引导线代玩（Beta）**：默认稳定主体验为手操陪玩；在明确确认存档风险后可于开跑前切至实验性引导线代玩，读取游戏内置官方引导线自动生成 v1「通关秘籍本」，支持局部拍点微调、增删改错留痕与手操/代打分开记账。
- **浅/深双主题轻融合 WebUI 面板**：面板外壳完整继承 Cortico 宿主明暗主题变量，配以实时赛道进度条与 4 栏标签页（控制台与代玩 / 通关秘籍本 / 台词与预设 / 战绩与歌单），界面与局内 Mod 语言随宿主界面自动中英切换。

---

## 🚀 30 秒本地启用

> **运行环境**：Windows x64 · Steam 正版《跳舞的线》（AppID `4395300`）· Cortico / Coopanion（Node >= 22）。

1. **安装扩展**：打开 Coopanion，进入 **`World 扩展 → 扩展市场`**，搜索并安装 `cortico-world-dancingline` 后启用。
2. **注入局内 Mod**：先关闭《跳舞的线》，打开《跳舞的线》WebUI 面板确认自动识别出的游戏目录，点击 **「一键注入 Mod」**。
3. **启动游戏连线**：从 Steam 正常启动《跳舞的线》，Mod 会通过本机回环发现文件与 Coo 自动握手连线；局内按 `F8` 可开关浮层，拖拽立绘可调位置，鼠标滚轮可缩放高度。

> <img src="https://img.sqnori.com/stickers/Nori_peek.webp" width="58" align="left" alt="Nori 扶墙探头" />
> <strong>连线与离线小提醒</strong>：关闭桌宠或网络断开不会锁死游戏操作——台词库已同步落盘至游戏目录 <code>dl_companion/lines.json</code>，局内 Mod 会在断连 10 秒内自动解锁控制并回退至离线手操陪玩。<br clear="left" />

---

## 🎮 游玩模式、秘籍本与机制边界

| 模式 | 状态 | 控制权 | 存档影响 | 核心说明 |
| :--- | :---: | :--- | :--- | :--- |
| **手操陪玩**（`companion`） | ✅ 稳定默认 | 由你操作 | 仅你本人游玩记录 | Coo 在角落陪跑、播报节拍提示，通关或退关后统一汇报客观战绩 |
| **引导线代玩**（`autopilot`） | ⚠️ 实验性 Beta | 按官方引导线脚本点击 | 直接写入本地与 Steam 存档 | 开跑前须确认风险，奔跑途中锁定模式；支持局部修补秘籍与一命护栏 |

### 实验性引导线代玩的真实边界

本扩展坚持如实说明能力边界，绝不夸大为“AI 自主看图通关”：

1. **严格基于官方内置引导线**：进关时从游戏内置 `HintTapField` 提取引导轨迹自动生成 `v1` 秘籍；Coo 仅在发生偏航或多拍/少拍时，结合首偏根因与局部时间窗调用 `dl_patch_playbook` 微调、补拍或删拍，**不会自主探索全新路线**。
2. **不支持的关卡与收集场景**：
   - **引导线外钻石**：如《田野》中远离官方引导线主路（>= 3.0u）的钻石，循内置引导线无法拾取；
   - **多结局与隐藏支线**：如《战殇》等分支结局路线，内置引导线仅含单一主线，无法触发其他结局；
   - **官方引导线与实景未匹配关卡**：如实测开局 `matched_turns = 0` 且持续触发 `coord_break` 的《沙漠》等关卡，属于官方引导线与实景赛道错位，微调无法通过，遇到时会如实说明并停手。
3. **内置安全护栏**：代玩采用一命策略（禁止 `revive`）、默认单关连败上限（默认 `5` 次，可配 `0~15`）、默认关闭自动发车、默认开启通关即停手保护（`allowContinuousAutopilot = false`），且手操与代打战绩分开记账。

> <img src="https://img.sqnori.com/stickers/Nori_plead.webp" width="58" align="left" alt="Nori 双手合十提醒" />
> <strong>开代玩前请先看一眼</strong>：引导线代玩会直接修改本地与 Steam 存档进度、钻石和皇冠，在玩法上属于自动化脚本辅助；如果你介意存档纯净度，保持默认「手操陪玩」即可完整享受全部互动与战绩复盘。<br clear="left" />

---

## 🎨 自制立绘与双语台词池

- **保护自制立绘**：点击面板中的 **「打开立绘目录」** 直达 `<游戏目录>/dl_companion/sprites/`，放入透明 PNG（`companion.png` 与 `expressions/{normal,focus,happy,celebrate,sad,shock}.png`）即可换装（详阅 [`docs/CUSTOM_SPRITES.md`](./docs/CUSTOM_SPRITES.md)）；目录内附带 `AGENT_SPRITE_WORKFLOW.md` 支持单图批量生成 6 套表情差分。更新或清空注入时**绝不覆盖或删除你的自制 PNG**，仅在你显式确认「恢复默认立绘」时重置。随包默认立绘的来源、权利归属与非商业许可边界详见下方「[许可范围与默认立绘版权归属](#-许可范围与默认立绘版权归属)」与 [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md)。
- **台词预设与 AI 生成**：内置 `companion_neutral`（元气中文）、`companion_en`（英文）、`coach`（节奏教练）、`chill`（佛系陪听）、`minimal`（极简提示）、`silent`（纯静默）6 套受保护系统预设；支持分模式（陪玩 / 代玩）与分关卡多句随机池编辑、另存自制预设，也可在面板点击「AI 生成整套台词」推送请求让 Coo 直接生成并热同步至游戏。

---

## 🛡️ 隐私边界、可逆注入与断连兜底

- **纯本机回环通信**：WebSocket 桥接服务仅监听 `127.0.0.1` 临时随机端口，使用每次启动现生成的随机鉴权 Token，通过 `%LOCALAPPDATA%\Coopanion\dancingline-bridge.json` 完成本机发现，绝不暴露至局域网或公网，不上传任何游戏存档与本地文件。
- **双向心跳与宿主 PID 探活**：服务端每 4 秒保活并在停止时下发 `bye` 帧；游戏端 C++ Mod 每 3 秒发送 `ping` 探测并监测宿主进程 PID。一旦桌宠关闭或断连，10 秒内自动释放所有按键/发车锁并安全切回手操陪玩模式。
- **可逆文件管理与数据清理**：注入记录全部托管文件清单，备份第三方 `hid.dll` 为 `hid.dll.pre_cortico.bak`，卸载时完整还原；扩展在 Cortico `dataDir` 下仅保存 4 组独立数据（台词库、战绩统计、歌单缓存、秘籍本），均已在 `webUi().storage` 注册，可在 Coopanion WebUI 一键查看体积与清空。

---

## 🧩 Cortico 契约、Tags 与 Philosophy 对齐

- **契约与四层边界**：声明 `cortico.kind = "world"`、`cortico.api = 6` 与自动生成的 `describe.json`；严格隔离在自身 `dataDir` 内运行，不读取 `ctx.botDir`、不触碰其他 World 配置或 Bot Memory，也不在事件与提示词中塞入任何 Persona 人设口吻。
- **官方 Tags 依据**：
  - `game`：面向 Steam《跳舞的线》游戏联动与战绩感知；
  - `external-setup`：依赖用户本机已安装的 Steam 正版《跳舞的线》及一键可逆注入步骤；
  - `companion`：以实时局内陪伴气泡、表情差分与通关/退关复盘为核心体验；
  - `experimental`：包含基于官方内置引导线的 Beta 代玩与秘籍修补能力。
- **Philosophy 三原则落点**：
  - **面向未来设计**：通过 `dl_read_intel`、`dl_patch_playbook`、`dl_set_lines` 等低层级原子工具与客观电报事件赋能 Coo，避免写死僵硬脚本流程；
  - **最小先验干预**：仅在真正的硬边界处拦截（游戏运行中防覆盖、开跑中防切模式、未确认风险禁代玩、一命禁复活、通关即停手），其余交由你与 Coo 决定；
  - **诚实的认知论**：只向 Coo 推送实测进度、钻石、净皇冠、根因步骤与空间断裂标记，从不臆测“疑似偏移”或编造情绪指令，并将官方引导线的客观局限明文告知。

> <img src="https://img.sqnori.com/stickers/Nori_idea.webp" width="58" align="left" alt="Nori 亮起小灯泡" />
> <strong>为什么局内连撞都不唤醒 Coo？</strong>：节奏游戏一把只要几十秒，撞墙立刻按空格重开最痛快——所以扩展把高频微反馈留在零延迟的本地 C++ 浮层里，只在通关或退回选关时把整轮战果交到 Coo 手上，既省 Token 又保持聊天窗口清爽。<br clear="left" />

---

## ⚙️ 常用配置项

所有配置均可在 Coopanion WebUI 的「配置」页热更新并即时同步至游戏：

| 配置键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `worlds.dancingline.gameDir` | 自动检测 | Steam 版《跳舞的线》目录，留空自动查找 AppID `4395300` |
| `worlds.dancingline.linePreset` | `companion_neutral` | 当前生效的系统或自制台词预设 ID，自动落盘至游戏目录 |
| `worlds.dancingline.avatarHeightPx` | `220` | 角落立绘基准高度（`90~520px`），游戏内滚轮缩放会同步回写 |
| `worlds.dancingline.lookaheadSec` | `2.6` | 连点与长直道预警提前秒数（`1.0~6.0s`） |
| `worlds.dancingline.warningCooldownSec` | `3.8` | 相邻两条局内气泡的最短冷却间隔（`1.5~15.0s`） |
| `worlds.dancingline.localGameplayCues` | `true` | 是否在连点、直道、钻石、皇冠节点弹出本地提示气泡 |
| `worlds.dancingline.localReactionBubbles` | `true` | 是否在首局开场与失误时弹出本地气泡 |
| `worlds.dancingline.playMode` | `companion` | 游玩模式：`companion`（手操陪玩）或 `autopilot`（实验性代玩） |
| `worlds.dancingline.autopilotRiskAccepted` | `false` | 高风险确认开关：明确知晓代玩写入存档后方可开启 |
| `worlds.dancingline.autopilotFollowHead` | `true` | 代玩时立绘是否飞入赛道跟随线头（游戏内 `F7` 可随时切换） |
| `worlds.dancingline.autopilotDynamicFx` | `true` | 立绘是否随场景灯光、暗场点光源、雾效与视角实时变化 |
| `worlds.dancingline.autopilotAutoStart` | `false` | 秘籍就绪后是否自动发车；默认关闭，等待手动开始 |
| `worlds.dancingline.autopilotMaxRetries` | `5` | 代玩单关连续失误自动重跑上限（`0~15`） |
| `worlds.dancingline.allowContinuousAutopilot` | `false` | 高风险开关：默认通关即停手，开启后允许连续推进下一关 |

---

## 📜 许可范围与默认立绘版权归属

本仓库采取**代码与美术素材分层许可**，完整明细见 [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md)：

- **代码与技术文档（MIT）**：根目录 [`LICENSE`](./LICENSE) 声明的 **MIT 协议仅适用于本扩展源代码与技术文档**，不涵盖随包默认角色立绘、画师约稿表情包及其他第三方/二创视觉素材。
- **随包默认局内立绘（`mod/dl_companion/sprites/companion.png` 及 `mod/dl_companion/sprites/expressions/{normal,focus,happy,celebrate,sad,shock}.png`）**：
  - **立绘来源与制作方式**：上述 7 张默认立绘描绘的是社区二创角色 **「DeepSeek 女仆鲸鱼娘（DeepSeek Whale-chan）」**，系扩展作者参考开源社区仓库 **[Neko3000/deepseek-whalechan](https://github.com/Neko3000/deepseek-whalechan)** 收录的 **Q 版（Chibi）角色设定与参考图**，经 **AI 辅助二次创作生成**的 6 套表情差分，并非作者原创角色设计。
  - **权利归属**：鲸鱼娘角色形象源于广大网友与开源社区的集体共创；上游仓库署名的已知原始创作者为 Bilibili **[ZipZipPipe](https://space.bilibili.com/4168597)** 与 Bilibili **[上善无形](https://space.bilibili.com/4456176)**（原始著作权完整归原作者所有）。相关 DeepSeek 名称与品牌元素归各自权利人所有，本扩展为非官方社区项目，不代表官方认可。
  - **适用许可与非商业边界**：上游仓库 `Neko3000/deepseek-whalechan` 仅脚本代码为 MIT、规范文档与模板为 [**CC BY-NC-SA 4.0**](https://creativecommons.org/licenses/by-nc-sa/4.0/)，且其 [`THIRD-PARTY-NOTICES.md`](https://github.com/Neko3000/deepseek-whalechan/blob/main/THIRD-PARTY-NOTICES.md) 明确说明参考图片不自动纳入 MIT 或 CC 授权。本扩展附带的这 7 张二创差分**不适用本仓库 MIT 许可**，仅作**非商业开源项目的默认开箱占位**；作者不主张独占版权，亦无法授予商业使用或再许可权限，禁止用于任何商业盈利、商业出版或付费衍生品。
  - **自定义替换与权利人联系**：你可以随时在 `<游戏目录>/dl_companion/sprites/` 替换为自己的透明 PNG 立绘（详见 [`docs/CUSTOM_SPRITES.md`](./docs/CUSTOM_SPRITES.md)）；如相关权利人希望下架或替换默认立绘，请通过 [GitHub Issues](https://github.com/Unnori/cortico-world-dancingline/issues) 联系 `@Unnori` 处理。
- **关于 `assets/icon.png` 与 WebUI 矢量图标**：`0.4.0`–`0.4.1` 历史版本曾使用鲸鱼娘图标；自 **`v0.4.2`** 起已更换为 512×512 AI 辅助生成的作坊猫耳与赛道方块图标（不再包含鲸鱼娘形象）。WebUI 内置的 17 枚本地 SVG 界面图标源自 [Phosphor Icons](https://phosphoricons.com/)（`@phosphor-icons/core@2.1.1`，MIT 许可，原文随包见 [`assets/icons/phosphor/LICENSE.txt`](./assets/icons/phosphor/LICENSE.txt)），详见 [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md)。

---

## 🧰 全部暴露工具、推送事件与本地验证

<details>
<summary>📋 查看 9 项暴露工具、6 类推送事件与本地验证命令</summary>

### 暴露给 Coo 的工具（9 项）

| 工具名 | 权限 | 用途说明 |
| :--- | :---: | :--- |
| `dl_status` | 只读 | 查看 Mod 安装状态、WebSocket 连线、当前局态、代玩状态与近期战绩 |
| `dl_say` | 动作 | 在游戏内发送短气泡（< 36 字）并可选切换立绘表情 |
| `dl_set_lines` | 动作 | 切换台词预设、局部修改台词或另存为自制预设并落盘热推 |
| `dl_catalog` | 只读 | 列出已同步全歌单的解锁、通关、完美、最高进度与钻冠 |
| `dl_set_mode` | 动作 | 开跑前切换陪玩/代玩模式（代玩须用户确认后传 `risk_acknowledged=true`） |
| `dl_read_intel` | 只读 | 按局部时间窗查看引导拍点与空间断裂（进关已自动生成 v1，无需全表扫） |
| `dl_write_playbook` | 动作 | 手动重建当前关卡秘籍 |
| `dl_patch_playbook` | 动作 | 局部微调、加拍或删拍修补秘籍，退关后传 `level` 仍可续修 |
| `dl_exec_control` | 动作 | 发送一命代玩控制指令（禁 `revive`，严格遵守连败上限与通关即停） |

### 推送给 Coo 的事件（6 类）

| 事件类型 | 触发策略 | 说明 |
| :--- | :---: | :--- |
| `dancingline.level.cleared` | `flush` | 通关 `100%` 时推送完成度、钻石、净皇冠；未满钻时附漏钻偏离窗口或离线钻石说明 |
| `dancingline.session.summary` | `flush` | 未通关退回选关时汇总尝试次数、复活数、最高进度、失误点与漏钻 |
| `dancingline.autopilot.briefing` | `flush` | 代玩进关并自动生成或载入秘籍后的紧凑单行简报 |
| `dancingline.autopilot.crashed` | `flush` | 代玩失误时推送原因、首偏根因、空间断裂标记与局部拍点窗口 |
| `dancingline.autopilot.status` | `piggyback` | 保留的代玩状态通道，运行中默认静默以节省 Token |
| `dancingline.lines.request` | `flush` | 用户在面板点击「AI 生成整套台词」时推送生成请求 |

### 本地开发与验收命令

```bash
pnpm install
pnpm run verify
```

如需构建 Windows 原生 `hid.dll`（需要 Visual Studio C++ x64 工具链）：

```cmd
native-mod\build.bat
```

</details>

<!-- 1. 明暗自适应四角星渐隐分割线 -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/divider?mode=dark" />
    <img src="https://readme.sqnori.com/svg/divider?mode=light" alt="divider" width="100%" />
  </picture>
</p>

<!-- 2. 云纪的 Cortico 扩展家族（Unnori Suite — 由 templates/unnori-suite.json 一键同步） -->
<details>
<summary>✨ 云纪的 Cortico 扩展家族（Unnori Suite）</summary>

<!-- UNNORI-SUITE:START -->
<p align="center">
  <a href="https://readme.sqnori.com/suite?from=cortico-world-dancingline">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/suite?current=cortico-world-dancingline&amp;mode=dark" />
      <img src="https://readme.sqnori.com/svg/suite?current=cortico-world-dancingline&amp;mode=light" alt="云纪的 Cortico 扩展家族（实时目录）" width="100%" />
    </picture>
  </a>
</p>
<p align="center"><sub>云端实时热更新 — 点击上方卡片打开可点击的 GitHub / npm 传送门：<a href="https://readme.sqnori.com/suite?from=cortico-world-dancingline">readme.sqnori.com/suite</a></sub></p>
<!-- UNNORI-SUITE:END -->

</details>

<!-- 3. 专属动态小纸条卡片 -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/note/@dancingline?mode=dark" />
    <img src="https://readme.sqnori.com/note/@dancingline?mode=light" alt="Cat Note" />
  </picture>
</p>

<!-- 4. 自制 OC 举牌计数器 -->
<p align="center">
  <img src="https://counter.sqnori.com/@Unnori.cortico-world-dancingline?length=5&amp;height=112&amp;gap=2&amp;hd=1" alt="Visits" />
</p>

<!-- 5. 折叠微信赞赏区 -->
<!-- UNNORI-TIP:START -->
<details>
<summary>☕ 请猫猫喝杯奶茶（微信赞赏 · 爱发电与鸣谢名单）</summary>

<p align="center">
  <em>“有钱的捧个钱场，没钱的捧个人场～啥都不捧也可以～祝身体倍儿棒！”</em><br/>
  <strong>优先推荐微信赞赏（0% 平台抽成，直接到账个人钱包）</strong>；微信扫码可<strong>自定义金额</strong>并选择<strong>匿名</strong>或<strong>留言</strong>。
</p>

<p align="center">
  <img src="https://img.sqnori.com/2026/11/d2f19471e015c047bdeaf020ac6a3ea8.jpg" width="210" alt="米诺Minus 的微信赞赏码" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="https://img.sqnori.com/stickers/Nori_love.webp" width="196" alt="云纪递爱心表情包（画师：米画师 @十一飒）" />
</p>

<p align="center">
  也可前往官方爱发电支持（约 6% 平台抽成，同样支持自定义与留言）：<a href="https://ifdian.net/a/nori-studio">ifdian.net/a/nori-studio</a><br/>
  想上鸣谢名单的朋友，请在打赏/发电留言中写下希望展示的昵称；未留言则默认匿名致谢（保护隐私）。
</p>

<p align="center">
  <a href="https://readme.sqnori.com/sponsor?from=cortico-world-dancingline">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/credits?mode=dark" />
      <img src="https://readme.sqnori.com/svg/credits?mode=light" alt="鸣谢名单（仅展示最新几位）" />
    </picture>
  </a>
</p>
<p align="center"><sub>独立赞助与完整鸣谢页（双语同步）：<a href="https://readme.sqnori.com/sponsor?from=cortico-world-dancingline">readme.sqnori.com/sponsor</a></sub></p>

<p align="center">
  <sub>
    右侧表情包画师：米画师 <a href="https://www.mihuashi.com/profiles/368212">@十一飒</a> ｜ 约稿人：@云纪<br/>
    允许日常聊天用作表情包，<strong>严禁 AI 生图/训练投喂、冒作个人 OC 或任何商业用途</strong>，完整条款见 <a href="https://img.sqnori.com/stickers/LICENSE">stickers/LICENSE</a> 与 <a href="./ASSETS_LICENSE.md">ASSETS_LICENSE.md</a>。
  </sub>
</p>

</details>
<!-- UNNORI-TIP:END -->

<!-- 6. 轻量撒花感谢语 + 三 OC 联名署名章 + 分层版权一行说明 -->
<p align="center">
  <img src="https://img.sqnori.com/stickers/Nori_sparkle.webp" width="56" align="middle" alt="Nori 抱爱心撒花" />
  &nbsp;如果这个小扩展正好帮到你，欢迎点颗 Star 或在赞赏栏留句话，三只小家伙都会超开心～
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/crest?mode=dark" />
    <img src="https://readme.sqnori.com/svg/crest?mode=light" alt="Made with love by 云纪 &amp; 云洄 &amp; Gemini" />
  </picture>
</p>

<p align="center">
  <sub>
    代码遵循 MIT（<a href="./LICENSE">LICENSE</a>）；云纪表情包（<code>Nori_*.webp</code>）画师：米画师 <a href="https://www.mihuashi.com/profiles/368212">@十一飒</a>（约稿人 @云纪，见 <a href="https://img.sqnori.com/stickers/LICENSE">stickers/LICENSE</a>）；随包默认局内立绘系基于 <a href="https://github.com/Neko3000/deepseek-whalechan">Neko3000/deepseek-whalechan</a> 的鲸鱼娘 Q 版形象 AI 二创（仅限非商业占位，不适用 MIT）；其余装饰配图与新版图标均为 AI 辅助生成，详见 <a href="./ASSETS_LICENSE.md">ASSETS_LICENSE.md</a>。
  </sub>
</p>
