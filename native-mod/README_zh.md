# Dancing Line Companion Mod (v0.5.1)

<p>
  <a href="./README.md">English</a> ｜ 简体中文
</p>

**作者：** 云纪

在《跳舞的线》（Steam x64 IL2CPP 版）画面角落或赛道旁渲染 2D 伴侣立绘：随玩家点击节拍跳动、弹出支持中英切换（`"language": "auto" | "zh" | "en"`）的气泡台词、根据关卡阶段自动切换表情差分，并通过本地 WebSocket（`127.0.0.1`）与日志向桌面伴侣发送关键节点事件。

## 目录结构

```text
Dancing Line\
├── Dancing Line.exe
├── hid.dll                     <-- Mod 入口（Win32 文件版本 0.5.1，作者：云纪）
└── dl_companion\
    ├── mod.json                <-- Mod 元数据（version、author: 云纪、languages）
    ├── sprites\
    │   ├── companion.png       <-- 默认基础立绘（透明底 PNG）
    │   ├── expressions\        <-- 情绪差分立绘目录（热加载生效）
    │   │   ├── normal.png      <-- 平常 / 待机
    │   │   ├── focus.png       <-- 预警专注
    │   │   ├── happy.png       <-- 高潮 / 连点段
    │   │   ├── celebrate.png   <-- 吃钻 / 吃皇冠 / 通关欢呼
    │   │   ├── sad.png         <-- 漏钻遗憾
    │   │   └── shock.png       <-- 失误惊慌
    │   └── AGENT_SPRITE_WORKFLOW.md
    ├── config.json             <-- 语言（"auto"|"zh"|"en"）、位置、缩放、模式设置
    ├── lines.json              <-- 本地预置台词（含 bundled_default 英文自动回退）
    ├── events.jsonl            <-- 关键节点事件记录
    └── companion.log           <-- 运行日志
```

## 交互与快捷键

- **拖动调整位置**：在选关界面左键按住立绘拖动，或任意时刻右键按住立绘拖动（也支持 `Alt + 左键拖动`），松手自动保存至 `config.json`。
- **滚轮缩放大小**：鼠标悬停在立绘上滚动滚轮实时放大/缩小（自动保存至 `config.json`）。
- `F7`：切换代玩时立绘是否飞入赛道跟随线头。
- `F8`：显示 / 隐藏伴侣立绘与气泡。
- `F9`：手动弹出当前状态 / 问候气泡。
- `F10`：循环预览全部情绪差分槽位（`normal -> focus -> happy -> celebrate -> sad -> shock -> 自动`）。

## 默认立绘出处与许可说明

- 本仓库源代码遵循根目录 **MIT 协议**（`LICENSE`），**不适用于随包默认的 7 张局内立绘**（`dl_companion/sprites/companion.png` 与 `dl_companion/sprites/expressions/*.png`）。
- 上述默认立绘系基于开源社区仓库 [`Neko3000/deepseek-whalechan`](https://github.com/Neko3000/deepseek-whalechan) 收录的「DeepSeek 女仆鲸鱼娘」Q 版参考图经 AI 辅助二次创作生成；角色源自社区共创，上游仓库署名的已知原始创作者为 Bilibili [ZipZipPipe](https://space.bilibili.com/4168597) 与 [上善无形](https://space.bilibili.com/4456176)，DeepSeek 相关品牌权利归各自权利人所有。
- 这些立绘仅作**非商业开源项目的默认开箱占位**（上游规范文档采用 CC BY-NC-SA 4.0，参考图片原始权利保留于各自作者，见上游 `THIRD-PARTY-NOTICES.md`），未经相关权利人许可禁止商用。完整条款与自制立绘替换说明请见仓库根目录 `ASSETS_LICENSE.md` 与 `docs/CUSTOM_SPRITES.md`。
