# cortico-world-dancingline

<p>
  English ｜ <a href="./README_zh.md">简体中文</a>
</p>

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Cortico World API](https://img.shields.io/badge/Cortico-World%20API%20v6-6366f1.svg)](https://github.com/Pal-AI-Lab/cortico-extensions)

**Author:** 云纪  
**Repository:** <https://github.com/Unnori/cortico-world-dancingline>

A Cortico World extension and bundled Windows x64 overlay Mod (`hid.dll` v0.5.1) for **Dancing Line** (Steam AppID `4395300`), with automatic English / Simplified Chinese localization for both the control panel and the in-game overlay.

---

## Key Features

1. **One-Click Reversible Steam Detection & Mod Injection**
   - Automatically locates Steam Dancing Line via the Windows Registry, `libraryfolders.vdf`, and `appmanifest_4395300.acf` (with manual directory browsing in WebUI).
   - Deploys `hid.dll` (proxy DLL + IL2CPP Hook) and `dl_companion/` without modifying game executables or save files (`mod.json` & Win32 `VS_VERSION_INFO` attributed to `云纪`).
   - One-click **Uninstall** removes managed files cleanly, restores any backed-up third-party `hid.dll`, and preserves custom PNG sprites via SHA-256 verification.

2. **Automatic Bilingual Overlay, Cue Presets & Pet AI Generator**
   - WebUI and the in-game Mod automatically match your Cortico host language (`zh` / `en`) and fall back to Windows UI language (`GetUserDefaultUILanguage`) when `"language": "auto"` is active offline — no manual language toggle required.
   - Ships with 6 built-in presets (`companion_neutral`, `companion_en`, `coach`, `chill`, `minimal`, `silent`), player custom preset CRUD (built-in presets protected), hot-reload over localhost WebSocket (`127.0.0.1` + ephemeral token), and one-click `dancingline.lines.request` push so your bot can author custom cue packs.
   - Drop transparent RGBA PNGs into `dl_companion/sprites/` (see `AGENT_SPRITE_WORKFLOW.md` for single-image expression batch generation).

3. **Companion Mode (Stable) & Experimental Guide-Path Autopilot `[Beta]`**
   - **Companion Mode (`companion`)**: Manual play stays untouched; crashes and retries log silently and report objective recaps only on `dancingline.level.cleared` or unfinished `dancingline.session.summary`. Separates Manual vs. Autopilot history records and holds the celebration portrait on the victory screen.
   - **Autopilot Mode (`autopilot · [Beta]`)**: Reads the built-in official `HintTapField` Guide Path on level enter to draft a v1 Playbook and patches local timing/step windows on drift. Includes bidirectional WS heartbeat + host PID liveness detection: if Cortico disconnects or exits while waiting or playing, the Mod unlocks controls and automatically falls back to offline **Companion Mode** using synced `dl_companion/lines.json`. **Honest limitations**: Autopilot strictly follows the built-in official Guide Path and does not invent new routes — off-guide diamonds (e.g., *The Plains*), alternate endings (e.g., *The War*), and maps whose official guide data mismatches geometry (e.g., *The Desert*) are beyond Autopilot.

## Cortico Tags

- `game` · `external-setup` · `companion` · `experimental`

## Tools & Events

- **Tools**: `dl_status`, `dl_say`, `dl_set_lines`, `dl_catalog`, `dl_set_mode`, `dl_read_intel`, `dl_write_playbook`, `dl_patch_playbook`, `dl_exec_control`
- **Events**: `dancingline.level.cleared`, `dancingline.session.summary`, `dancingline.autopilot.briefing`, `dancingline.autopilot.crashed`, `dancingline.autopilot.status`, `dancingline.lines.request`

## Repository Layout

- `src/` — TypeScript Cortico World (`DancingLineWorld`), localhost bridge, Steam installer, playbook store, and WebUI client.
- `mod/` — Prebuilt Windows x64 `hid.dll` + `dl_companion/` default sprites, `config.json`, `lines.json`, and `mod.json`.
- `native-mod/` — Open-source C++17 / Win32 / Direct2D / IL2CPP Hook source code and `build.bat` for building `hid.dll`.
- `assets/icon.png` — Extension icon for Cortico WebUI.

## Development & Verification

```bash
pnpm install
pnpm build:webui
pnpm typecheck
pnpm test
```

To mount in a Cortico bot deployment, install `"cortico-world-dancingline"` and set `worlds.dancingline.enabled = true`.
