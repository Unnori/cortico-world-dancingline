# Dancing Line Companion Mod (v0.5.1)

<p>
  English ｜ <a href="./README_zh.md">简体中文</a>
</p>

**Author:** 云纪

A Windows x64 overlay Mod (`hid.dll`) for Steam **Dancing Line** rendering a 2D beat-reactive companion sprite with switchable English / Simplified Chinese (`"language": "auto" | "zh" | "en"`) speech bubbles, hot-reloadable expression sprite slots, authenticated localhost WebSocket telemetry (`127.0.0.1`), and experimental Guide-Path Autopilot (`[Beta]`).

## Directory Layout

```text
Dancing Line\
├── Dancing Line.exe
├── hid.dll                     <-- Mod entry (Win32 FileVersion 0.5.1, Author: 云纪)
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

## Default Sprite Attribution & License

- Source code follows the repository's **MIT License** (`LICENSE`), which does **not** cover the bundled default sprites (`dl_companion/sprites/companion.png` and `dl_companion/sprites/expressions/*.png`).
- Those 7 bundled default PNGs are AI-assisted derivative expression edits based on the chibi reference of **DeepSeek Whale-chan** from [`Neko3000/deepseek-whalechan`](https://github.com/Neko3000/deepseek-whalechan) (known original creators credited upstream: Bilibili [ZipZipPipe](https://space.bilibili.com/4168597) and [上善无形](https://space.bilibili.com/4456176); DeepSeek branding belongs to its respective rights holders).
- They are included strictly as **non-commercial out-of-the-box placeholders** (upstream spec docs are CC BY-NC-SA 4.0 and reference artwork retains third-party rights per upstream `THIRD-PARTY-NOTICES.md`). Commercial use is prohibited without separate permission. See `ASSETS_LICENSE.md` and `docs/CUSTOM_SPRITES.md` in the repository root for full terms and custom sprite replacement instructions.
