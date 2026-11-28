# Dancing Line Companion Mod (v0.5.0)

**Author / 作者：** 云纪

在《跳舞的线》（Steam x64 IL2CPP 版）固定屏幕一角显示 2D 伴侣立绘，随玩家点击节拍律动跳动、在头顶弹出**中英双语（EN/ZH）**气泡、根据关卡阶段自动切换情绪差分立绘，并只向日志/桌宠桥接推送关键节点事件。

A Windows x64 overlay Mod for Steam **Dancing Line** rendering a 2D rhythm-bouncing companion with bilingual (`zh` / `en` / `auto` OS UI language) speech bubbles, expression sprite slots, local WebSocket bridge (`127.0.0.1`), and experimental Guide-Path Autopilot (`[Beta]`).

## 目录结构 / Directory Layout

```text
Dancing Line\
├── Dancing Line.exe
├── hid.dll                     <-- Mod 入口 (Win32 FileVersion 0.5.0, Author: 云纪)
└── dl_companion\
    ├── mod.json                <-- Mod 元数据 (version, author: 云纪, languages)
    ├── sprites\
    │   ├── companion.png       <-- 默认伴侣立绘（透明底 PNG）
    │   ├── expressions\        <-- 情绪差分目录（放入即自动生效 & 热加载）
    │   │   ├── normal.png      <-- 平常/待机
    │   │   ├── focus.png       <-- 预警专注
    │   │   ├── happy.png       <-- 高潮/连点段
    │   │   ├── celebrate.png   <-- 吃钻/吃皇冠/通关欢呼
    │   │   ├── sad.png         <-- 漏钻遗憾
    │   │   └── shock.png       <-- 失误炸毛
    │   └── AGENT_SPRITE_WORKFLOW.md
    ├── config.json             <-- language ("auto"|"zh"|"en"), author, position, scale, mode
    ├── lines.json              <-- 预注入本地台词（0ms 触发，支持 bundled_default 英文自动回退）
    ├── events.jsonl            <-- 关键节点事件记录
    └── companion.log           <-- 运行日志
```

## 交互与快捷键 / Controls & Hotkeys

- **拖动调整位置 / Drag**：在选关/休息界面左键按住立绘拖动，或任意时候右键按住立绘拖动（也支持 `Alt + 左键拖动`） / Drag in menu (Left-click) or anytime (Right-click / `Alt + Left`).
- **滚轮缩放大小 / Wheel Resize**：鼠标悬停立绘滚动滚轮实时放大/缩小 / Scroll over companion sprite.
- `F7`：切换代玩时立绘是否飞入赛道跟随线头 / Toggle Autopilot track follow.
- `F8`：显示 / 隐藏伴侣与气泡 / Toggle companion visibility.
- `F9`：手动弹出当前状态 / 问候气泡 / Trigger greeting or status bubble.
- `F10`：循环预览全部情绪差分槽位（`normal -> focus -> happy -> celebrate -> sad -> shock -> auto`） / Cycle expression slots.
