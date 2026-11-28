# cortico-world-dancingline

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Cortico World API](https://img.shields.io/badge/Cortico-World%20API%20v6-6366f1.svg)](https://github.com/Pal-AI-Lab/cortico-extensions)

**Author / 作者：** 云纪  
**Repository / 开源仓库：** <https://github.com/Unnori/cortico-world-dancingline>

Bilingual (**中文 / English**) Cortico / Coopanion World extension and bundled Windows x64 overlay Mod (`hid.dll` v0.5.0) for **Dancing Line** (Steam AppID `4395300`).

《跳舞的线》（Dancing Line，Steam AppID `4395300`）的 Cortico / Coopanion 中英双语伴侣 World 扩展与内置桌面伴侣 Mod（`hid.dll` v0.5.0）。

---

## Key Features / 核心能力

1. **One-Click Reversible Steam Detection & Mod Injection / 一键可逆 Steam 识别与注入**：
   - Auto-detects Dancing Line via Windows Registry, `libraryfolders.vdf`, and `appmanifest_4395300.acf`, or manual folder browse in WebUI.
   - Deploys reversible `hid.dll` (proxy DLL + IL2CPP Hook) + `dl_companion/` assets without touching game executables or saves (`mod.json` & Win32 `VS_VERSION_INFO` attributed to `云纪`).
   - One-click **Uninstall (Clean)** restores any backed-up third-party `hid.dll` and preserves custom PNG sprites via SHA-256 checks.
2. **Bilingual Overlay, Cue Presets & Pet AI Generator / 中英双语立绘气泡、预设库与 AI 生成**：
   - Built-in bilingual Mod (`config.json` `"language": "auto" | "zh" | "en"`, Win32 OS UI language fallback) + WebUI switcher + English `companion_en` default preset alongside `companion_neutral`, `coach`, `chill`, `minimal`, and `silent`.
   - Player custom preset create/rename/delete (system presets protected), live hot-push via authenticated localhost WebSocket (`127.0.0.1` + ephemeral token), and one-click `dancingline.lines.request` push to let your desktop pet write custom cue packs.
   - Drop transparent RGBA PNGs into `dl_companion/sprites/` (with built-in `AGENT_SPRITE_WORKFLOW.md` for single-image 6-expression generation).
3. **Companion Watch Mode (Stable) & Experimental Guide-Path Autopilot [Beta] / 手操陪玩（稳定）与实验性引导线代打（Beta）**：
   - **Companion Mode (`companion`)**: Manual play stays pure; crashes/retries log silently and summarize objectively to your pet only on `dancingline.level.cleared` or unfinished `dancingline.session.summary`. Separate history stats for Manual vs. Autopilot, and celebrates through the post-clear screen.
   - **Experimental Autopilot (`autopilot` · `[Beta]`)**: Drafts v1 Playbook directly from the official in-game `HintTapField` Guide Path on enter and patches local timing/beat windows on drift. **Honest limitations**: Autopilot strictly follows built-in official Guide Path lines and cannot explore custom routes — off-guide diamonds (e.g. *The Plains*), alternate endings (e.g. *The War*), and maps with misaligned official guide data (e.g. *The Desert*) are beyond Autopilot.

## Cortico Tags / 官方标签

- `game` · `external-setup` · `companion` · `experimental`

## Tools & Events / 暴露的工具与事件

- **Tools**：`dl_status`、`dl_say`、`dl_set_lines`、`dl_catalog`、`dl_set_mode`、`dl_read_intel`、`dl_write_playbook`、`dl_patch_playbook`、`dl_exec_control`
- **Events**：`dancingline.level.cleared`、`dancingline.session.summary`、`dancingline.autopilot.briefing`、`dancingline.autopilot.crashed`、`dancingline.autopilot.status`、`dancingline.lines.request`

## Repository Layout / 仓库结构

- `src/` — TypeScript Cortico World (`DancingLineWorld`), bridge server, installer, playbook store, and WebUI client.
- `mod/` — Prebuilt Windows x64 `hid.dll` + default `dl_companion/` sprites, `config.json`, `lines.json`, `mod.json`.
- `native-mod/` — Open-source C++17 / Win32 / Direct2D / IL2CPP Hook source code and Visual Studio `build.bat` for `hid.dll`.
- `assets/icon.png` — Extension icon (`dancingline` World badge).

## Development & Verification / 本地开发与验证

```bash
pnpm install
pnpm build:webui
pnpm typecheck
pnpm test
```

Mount into Coopanion with `"cortico-world-dancingline": "file:.../extensions/cortico-world-dancingline"` and set `worlds.dancingline.enabled = true`.
