# Dancing Line Companion Mod (v0.5.0)

<p>
  English ｜ <a href="./README_zh.md">简体中文</a>
</p>

**Author:** 云纪

A Windows x64 overlay Mod (`hid.dll`) for Steam **Dancing Line** rendering a 2D beat-reactive companion sprite with switchable English / Simplified Chinese (`"language": "auto" | "zh" | "en"`) speech bubbles, hot-reloadable expression sprite slots, authenticated localhost WebSocket telemetry (`127.0.0.1`), and experimental Guide-Path Autopilot (`[Beta]`).

## Directory Layout

```text
Dancing Line\
├── Dancing Line.exe
├── hid.dll                     <-- Mod entry (Win32 FileVersion 0.5.0, Author: 云纪)
└── dl_companion\
    ├── mod.json                <-- Mod metadata (version, author: 云纪, languages)
    ├── sprites\
    │   ├── companion.png       <-- Default base sprite (transparent RGBA PNG)
    │   ├── expressions\        <-- Mood slots (auto-detected & hot-reloaded)
    │   │   ├── normal.png
    │   │   ├── focus.png
    │   │   ├── happy.png
    │   │   ├── celebrate.png
    │   │   ├── sad.png
    │   │   └── shock.png
    │   └── AGENT_SPRITE_WORKFLOW.md
    ├── config.json             <-- language ("auto"|"zh"|"en"), author, scale, position, mode
    ├── lines.json              <-- Local cue lines (with bundled_default EN fallback)
    ├── events.jsonl            <-- Key gameplay milestone events
    └── companion.log           <-- Runtime log
```

## Controls & Hotkeys

- **Drag to Move**: Hold Left-click on the sprite in menus, or Right-click / `Alt + Left-click` anytime (auto-saved to `config.json`).
- **Scroll to Resize**: Hover over the sprite and scroll the mouse wheel (auto-saved to `config.json`).
- `F7`: Toggle sprite track-following in Autopilot mode.
- `F8`: Show / hide companion sprite and speech bubbles.
- `F9`: Trigger a manual greeting or status bubble.
- `F10`: Cycle through expression sprite slots (`normal -> focus -> happy -> celebrate -> sad -> shock -> auto`).
