<p align="center">
  <img src="https://readme.sqnori.com/hero/dancingline.webp" width="170" alt="cortico-world-dancingline" />
</p>

<h1 align="center">Dancing Line · cortico-world-dancingline</h1>

<p align="center">
  Bring Coo into the corner of Steam Dancing Line with a reversible overlay Mod: live rhythm cues, custom transparent sprites, quiet run recaps, and optional experimental Guide-Path Autopilot.
</p>

<p align="center">
  <a href="./README.md">简体中文</a> ｜ English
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

> **Cortico Layer & Tags**: `kind = "world"` · `api = 6` · Tags: `game`, `external-setup`, `companion`, `experimental`

---

<!-- UNNORI-GALLERY:START -->
<p align="center">
  <img src="https://img.sqnori.com/readme/screenshots/dancingline/01-cover-en.webp" width="840" alt="Dancing Line Cover" />
</p>
<!-- UNNORI-GALLERY:END -->

## ✨ Highlights

- **One-Click Reversible Steam Injection**: Automatically detects Steam Dancing Line (AppID `4395300`) on Windows x64 and installs `hid.dll` + `dl_companion/`. Any pre-existing third-party `hid.dll` is backed up safely and restored cleanly upon uninstall.
- **In-Game Transparent Overlay & Rhythm Cues**: Draggable, scroll-resizable transparent PNG character with 6 mood expressions (`normal`, `focus`, `happy`, `celebrate`, `sad`, `shock`). Delivers low-latency local cue bubbles for bursts, long straights, diamonds, and crowns, responding dynamically to scene lighting and dark-level spot lights.
- **Quiet, Non-Spammy Recaps**: Mid-run crashes, retries, and revives are tracked locally without interrupting gameplay or burning tokens. Coo is notified once on a `100%` clear or upon exiting an unfinished run with verified progress, diamonds, net crowns, and attempt/revive counts.
- **Two Play Modes & Experimental Guide-Path Autopilot (Beta)**: Manual Companion Mode is the stable default. After explicitly confirming save risks, you can switch before run start to experimental Autopilot—auto-drafting a v1 Playbook from the game's built-in Guide Path with local timing patches and separate manual/autopilot history tracking.
- **Light & Dark Theme Native WebUI Panel**: Inherits Cortico host CSS theme variables seamlessly across light and dark modes, featuring a live inline SVG track meter and four organized tabs (Play & Setup, Playbooks, Lines & Presets, History & Catalog). Both UI and in-game Mod automatically follow the host language.

---

## 🚀 30-Second Quick Start

> **Requirements**: Windows x64 · Steam Dancing Line (AppID `4395300`) · Cortico / Coopanion (Node >= 22).

1. **Install the Extension**: Open Coopanion, navigate to **`World extensions → Extension market`**, install `cortico-world-dancingline`, and enable it.
2. **Inject the Overlay Mod**: Close Dancing Line, open the Dancing Line WebUI panel to verify the auto-detected game folder, and click **Inject Mod**.
3. **Launch from Steam**: Start Dancing Line normally via Steam. The Mod discovers and connects to Coo over local loopback automatically. Press `F8` in-game to toggle the overlay, drag to reposition, or scroll to resize.

> <img src="https://img.sqnori.com/stickers/Nori_peek.webp" width="58" align="left" alt="Nori peeking" />
> <strong>Offline Resilience</strong>: Closing the desktop pet mid-run never locks your controls. Cue lines are synced directly to <code>dl_companion/lines.json</code> inside the game folder, and the Mod automatically unlocks controls and falls back to offline manual play within 10 seconds of a disconnect.<br clear="left" />

---

## 🎮 Play Modes, Playbooks & Honest Boundaries

| Mode | Status | Control | Save Impact | Summary |
| :--- | :---: | :--- | :--- | :--- |
| **Companion Mode** (`companion`) | ✅ Stable Default | You play manually | Your own gameplay only | Coo watches from the corner, calls rhythm cues, and recaps verified stats on clear or exit |
| **Autopilot** (`autopilot`) | ⚠️ Experimental Beta | Scripted from official Guide Path | Writes directly to local & Steam saves | Requires explicit risk consent before start; locks mode mid-run with one-life & retry-cap guardrails |

### Honest Capabilities & Limits of Experimental Autopilot

This extension states its mechanical limits plainly rather than pretending to autonomously sight-read levels:

1. **Strictly Follows the Official Built-In Guide Path**: On level entry, the extension extracts `HintTapField` data to auto-draft a `v1` Playbook. Coo only applies targeted timing shifts, insertions, or deletions via `dl_patch_playbook` when drift or extra/missing taps occur—**it never explores new routes on its own**.
2. **Unsupported Scenarios**:
   - **Off-Guide Diamonds**: Diamonds located far from the official guide main line (>= 3.0u, such as in *The Plains*) cannot be collected by following the built-in guide;
   - **Alternate Endings & Secret Branches**: Multi-ending tracks (such as *The War*) only contain a single main guide path and cannot trigger alternate branches;
   - **Broken or Misaligned Official Guides**: Tracks where opening turns show `matched_turns = 0` with continuous `coord_break` (such as *The Desert*) reflect mismatched official guide data and cannot be fixed by timing patches—Coo will stop and report this honestly.
3. **Built-In Safety Guardrails**: One-life policy (`revive` blocked), consecutive crash retry cap (default `5`, configurable `0–15`), manual launch by default (`autopilotAutoStart = false`), clear-stop protection (`allowContinuousAutopilot = false`), and separate stats for manual vs. autopilot runs.

> <img src="https://img.sqnori.com/stickers/Nori_plead.webp" width="58" align="left" alt="Nori pleading reminder" />
> <strong>Before Turning On Autopilot</strong>: Autopilot directly saves clears, diamonds, and crowns to your local and Steam saves using scripted input. If you want pure manual save records, stay on the default Companion Mode to enjoy all overlay cues, custom art, and run recaps cleanly.<br clear="left" />

---

## 🎨 Custom Sprites & Bilingual Cue Lines

- **Custom Sprite Protection**: Click **Open Sprites Folder** in the panel to open `<gameDir>/dl_companion/sprites/` and drop in your transparent PNGs (`companion.png` plus `expressions/{normal,focus,happy,celebrate,sad,shock}.png`; see [`docs/CUSTOM_SPRITES.md`](./docs/CUSTOM_SPRITES.md)). An included `AGENT_SPRITE_WORKFLOW.md` guides batch generation of all 6 expressions from one portrait. Mod updates and uninstalls **never overwrite or delete custom PNGs** unless you explicitly click **Restore Default Sprites**. For the provenance, rights ownership, and non-commercial terms of the bundled default sprites, see [License Scope & Default Sprite Attribution](#-license-scope--default-sprite-attribution) below and [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md).
- **Built-In Presets & AI Generation**: Ships with 6 protected system presets (`companion_neutral`, `companion_en`, `coach`, `chill`, `minimal`, `silent`). Edit multi-line random pools per mode or per level, save custom presets, or click **Ask AI to Generate Lines** to push a generation request to Coo and hot-sync the new pack straight into the game.

---

## 🛡️ Privacy, Reversible Injection & Offline Fallback

- **Local Loopback Only**: The WebSocket bridge binds strictly to `127.0.0.1` on an ephemeral port with a fresh per-session random token written to `%LOCALAPPDATA%\Coopanion\dancingline-bridge.json`. Nothing is exposed to LAN or the internet, and no game saves are uploaded.
- **Bidirectional Heartbeat & Host PID Watchdog**: The server maintains a 4s keepalive and sends a `bye` frame on shutdown; the C++ Mod sends `ping` every 3s and monitors the host PID. On any disconnect, input locks release and the Mod reverts to Companion Mode within 10 seconds.
- **Reversible Disk Footprint & Cleanup**: Injection tracks all managed files, backs up third-party `hid.dll` as `hid.dll.pre_cortico.bak`, and restores cleanly on uninstall. All persistent World data lives inside Cortico's `dataDir` across 4 registered `webUi().storage` buckets (cue lines, history, catalog cache, playbooks) that can be inspected and cleared directly from the WebUI.

---

## 🧩 Cortico Contract, Tags & Philosophy

- **Contract & Four-Layer Isolation**: Implements `cortico.kind = "world"`, `cortico.api = 6`, and an auto-generated `describe.json`. Operates strictly within its own `dataDir`, never reads `ctx.botDir`, never touches sibling World configs or Bot Memory, and keeps persona tone out of events and environment rules.
- **Tag Justification**:
  - `game`: Integrates directly with Steam Dancing Line telemetry and in-game overlay;
  - `external-setup`: Requires local Steam Dancing Line installation and one-click Mod injection;
  - `companion`: Centered on live corner cues, expression overlays, and clear/exit recaps;
  - `experimental`: Includes Beta Guide-Path Autopilot and Playbook patching.
- **Philosophy in Practice**:
  - **Design for the Future**: Exposes lean atomic tools (`dl_read_intel`, `dl_patch_playbook`, `dl_set_lines`) and compact telemetry instead of hardcoded rigid scripts;
  - **Minimal Prior Intervention**: Enforces only real hard boundaries (block file edits while game runs, lock play mode mid-run, require risk consent, enforce one-life and clear-stop gates);
  - **Honest Epistemology**: Reports only measured progress, diamonds, net crowns, drift root steps, and spatial anomalies—never guessing causes or fabricating emotional directives, and openly stating Guide-Path limitations.

> <img src="https://img.sqnori.com/stickers/Nori_idea.webp" width="58" align="left" alt="Nori lightbulb idea" />
> <strong>Why Stay Quiet on Mid-Run Crashes?</strong>: Rhythm runs last seconds and quick retries feel best without interruptions. High-frequency cues run natively in the zero-latency C++ overlay, while Coo receives one concise, verified summary on clear or menu exit—saving tokens and keeping chat uncluttered.<br clear="left" />

---

## ⚙️ Configuration

All settings hot-reload from Coopanion's WebUI Config tab and sync directly into the game:

| Config Key | Default | Description |
| :--- | :--- | :--- |
| `worlds.dancingline.gameDir` | Auto-detect | Steam Dancing Line folder; auto-locates AppID `4395300` if empty |
| `worlds.dancingline.linePreset` | `companion_neutral` | Active built-in or custom cue preset ID synced to disk |
| `worlds.dancingline.avatarHeightPx` | `220` | Base corner sprite height (`90–520px`); scroll-wheel resize syncs back |
| `worlds.dancingline.lookaheadSec` | `2.6` | Lead time in seconds before burst/straight cues (`1.0–6.0s`) |
| `worlds.dancingline.warningCooldownSec` | `3.8` | Minimum interval between local cue bubbles (`1.5–15.0s`) |
| `worlds.dancingline.localGameplayCues` | `true` | Enable local bubbles for bursts, straights, diamonds, and crowns |
| `worlds.dancingline.localReactionBubbles` | `true` | Enable local bubbles on attempt #1 and crashes |
| `worlds.dancingline.playMode` | `companion` | `companion` (manual) or `autopilot` (experimental Guide-Path) |
| `worlds.dancingline.autopilotRiskAccepted` | `false` | High-risk consent confirming Autopilot modifies local & Steam saves |
| `worlds.dancingline.autopilotFollowHead` | `true` | Move sprite alongside the line head during Autopilot (`F7` in-game) |
| `worlds.dancingline.autopilotDynamicFx` | `true` | Sync sprite lighting, dark-scene spot light response, fog, and 3D tilt |
| `worlds.dancingline.autopilotAutoStart` | `false` | Auto-launch once Playbook loads; off waits for manual start |
| `worlds.dancingline.autopilotMaxRetries` | `5` | Consecutive crash cap before pausing auto-retries (`0–15`) |
| `worlds.dancingline.allowContinuousAutopilot` | `false` | High-risk toggle allowing continuous runs after a clear (off by default) |

---

## 📜 License Scope & Default Sprite Attribution

This repository separates **source code licensing** from **visual asset rights** (full breakdown in [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md)):

- **Source Code & Technical Docs (MIT)**: The repository's [`LICENSE`](./LICENSE) (**MIT License**) applies **only to source code and technical documentation** — it does **not** cover the bundled default character sprites, commissioned stickers, or other third-party/derivative artwork.
- **Bundled Default In-Game Sprites (`mod/dl_companion/sprites/companion.png` and `mod/dl_companion/sprites/expressions/{normal,focus,happy,celebrate,sad,shock}.png`)**:
  - **Source & Creation Method**: These 7 bundled PNGs depict the community fan-art character **DeepSeek Whale-chan（DeepSeek 女仆鲸鱼娘）**, created by the extension author as **AI-assisted derivative expression edits** based on the **chibi (Q-version) character reference** cataloged in [`Neko3000/deepseek-whalechan`](https://github.com/Neko3000/deepseek-whalechan). They are not original character designs by the extension author.
  - **Rights Ownership**: DeepSeek Whale-chan originated from collective community co-creation. Known original creators credited by `Neko3000/deepseek-whalechan` (retaining full original copyright) are Bilibili **[ZipZipPipe](https://space.bilibili.com/4168597)** and Bilibili **[上善无形](https://space.bilibili.com/4456176)**. DeepSeek names and branding remain with their respective rights holders; this extension is an unofficial community project with no DeepSeek endorsement.
  - **Applicable License & Non-Commercial Boundaries**: Upstream `Neko3000/deepseek-whalechan` uses tiered licensing — MIT for its toolchain scripts, [**CC BY-NC-SA 4.0**](https://creativecommons.org/licenses/by-nc-sa/4.0/) for specification docs/templates, and explicit non-blanket third-party copyright preservation for reference images ([`THIRD-PARTY-NOTICES.md`](https://github.com/Neko3000/deepseek-whalechan/blob/main/THIRD-PARTY-NOTICES.md)). Accordingly, these 7 bundled derivative PNGs are **excluded from this repository's MIT license** and included solely as **non-commercial out-of-the-box placeholders**. The extension author claims no exclusive copyright over them and cannot grant commercial or sublicensing rights; commercial use, publishing, or merchandise requires separate authorization from the relevant copyright and brand rights holders.
  - **Replacement & Rights-Holder Contact**: You may freely replace these defaults with your own transparent PNGs in `<gameDir>/dl_companion/sprites/` (see [`docs/CUSTOM_SPRITES.md`](./docs/CUSTOM_SPRITES.md)). Rights holders requesting removal or replacement may contact `@Unnori` anytime via [GitHub Issues](https://github.com/Unnori/cortico-world-dancingline/issues).
- **Note on `assets/icon.png` & WebUI Icons**: Versions `0.4.0`–`0.4.1` shipped a Whale-chan icon; since **`v0.4.2`**, `assets/icon.png` has been replaced with a 512×512 AI-assisted workshop catgirl + track icon (no longer depicting Whale-chan). The 17 local WebUI SVG icons come from [Phosphor Icons](https://phosphoricons.com/) (`@phosphor-icons/core@2.1.1`, **MIT License**, bundled at [`assets/icons/phosphor/LICENSE.txt`](./assets/icons/phosphor/LICENSE.txt)); see [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md).

---

## 🧰 Tools, Events & Local Verification

<details>
<summary>📋 View All 9 Tools, 6 Event Types & Verification Commands</summary>

### Tools Exposed to Coo (9)

| Tool | Access | Purpose |
| :--- | :---: | :--- |
| `dl_status` | Read | Check Mod install, WebSocket link, live run state, Autopilot status, and recent history |
| `dl_say` | Action | Display a short in-game speech bubble (< 36 chars) with optional mood portrait |
| `dl_set_lines` | Action | Switch preset, patch cue lines, or save/update a custom preset to disk and live game |
| `dl_catalog` | Read | List synced levels with unlock, clear, perfect, best %, diamonds, and crowns |
| `dl_set_mode` | Action | Switch Companion/Autopilot before run start (`risk_acknowledged=true` required for Autopilot) |
| `dl_read_intel` | Read | Inspect local time-window guide steps and breaks (`v1` auto-drafts on enter) |
| `dl_write_playbook` | Action | Manually rebuild or override the active level's Playbook |
| `dl_patch_playbook` | Action | Shift, insert, or remove Playbook steps; works post-exit when `level` is passed |
| `dl_exec_control` | Action | Send one-life Autopilot controls (`revive` blocked; honors retry cap and clear-stop gate) |

### Events Pushed to Coo (6)

| Event Type | Trigger | Purpose |
| :--- | :---: | :--- |
| `dancingline.level.cleared` | `flush` | Emitted on `100%` clear with diamonds, net crowns, and missed-diamond divergence/off-guide notes |
| `dancingline.session.summary` | `flush` | Emitted on unfinished menu exit summarizing attempts, revives, best %, crashes, and missed diamonds |
| `dancingline.autopilot.briefing` | `flush` | Compact one-line notice after auto-drafting or loading a Playbook on level entry |
| `dancingline.autopilot.crashed` | `flush` | Emitted on Autopilot crash with cause, drift root step, spatial break flags, and local step window |
| `dancingline.autopilot.status` | `piggyback` | Reserved Autopilot status channel kept quiet during runs to minimize token usage |
| `dancingline.lines.request` | `flush` | Emitted when the user clicks AI Generate Cue Lines in the WebUI |

### Local Verification Commands

```bash
pnpm install
pnpm run verify
```

To rebuild the Windows x64 `hid.dll` overlay Mod (requires Visual Studio C++ x64 Build Tools):

```cmd
native-mod\build.bat
```

</details>

<!-- 1. Adaptive four-pointed star divider -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/divider?mode=dark" />
    <img src="https://readme.sqnori.com/svg/divider?mode=light" alt="divider" width="100%" />
  </picture>
</p>

<!-- 2. Unnori Suite (synced automatically by `pnpm run sync:suite`) -->
<details>
<summary>✨ Unnori's Cortico Extension Suite</summary>

<!-- UNNORI-SUITE-EN:START -->
<p align="center">
  <a href="https://readme.sqnori.com/suite?lang=en&amp;from=cortico-world-dancingline">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/suite?current=cortico-world-dancingline&amp;mode=dark&amp;lang=en" />
      <img src="https://readme.sqnori.com/svg/suite?current=cortico-world-dancingline&amp;mode=light&amp;lang=en" alt="Unnori's Cortico Extension Suite (Live Directory)" width="100%" />
    </picture>
  </a>
</p>
<p align="center"><sub>Live cloud directory — click the card above to open clickable GitHub &amp; npm links at <a href="https://readme.sqnori.com/suite?lang=en&amp;from=cortico-world-dancingline">readme.sqnori.com/suite</a>.</sub></p>
<!-- UNNORI-SUITE-EN:END -->

</details>

<!-- 3. Random English studio note card -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/note/@dancingline?mode=dark&amp;lang=en" />
    <img src="https://readme.sqnori.com/note/@dancingline?mode=light&amp;lang=en" alt="Studio Note" />
  </picture>
</p>

<!-- 4. Custom OC visit counter -->
<p align="center">
  <img src="https://counter.sqnori.com/@Unnori.cortico-world-dancingline?length=5&amp;height=112&amp;gap=2&amp;hd=1" alt="Visits" />
</p>

<!-- 5. Collapsible tip jar -->
<!-- UNNORI-TIP-EN:START -->
<details>
<summary>☕ Buy the Cats a Milk Tea (Afdian, WeChat Tip &amp; Credits)</summary>

<p align="center">
  <em>"Support with a tip if you can, or just stop by and say hi—no pressure at all, wishing you good health!"</em><br/>
  <strong>Recommended for international users — Afdian:</strong> <a href="https://ifdian.net/a/nori-studio">ifdian.net/a/nori-studio</a> (supports custom amounts &amp; messages; ~6% platform fee, whereas WeChat Pay below has <strong>0% fee</strong>).
</p>

<p align="center">
  <img src="https://img.sqnori.com/2026/11/d2f19471e015c047bdeaf020ac6a3ea8.jpg" width="210" alt="WeChat Tip QR Code" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="https://img.sqnori.com/stickers/Nori_love.webp" width="196" alt="Nori Love Sticker (Artist: MihuaShi @十一飒)" />
</p>

<p align="center">
  <strong>WeChat Pay (0% platform fee, straight to personal wallet):</strong> supports custom amounts, <strong>anonymous tips</strong>, and optional messages.<br/>
  Want to be in the credits? Leave your preferred display name in the message — otherwise I'll keep you anonymous to respect your privacy.
</p>

<p align="center">
  <a href="https://readme.sqnori.com/sponsor?lang=en&amp;from=cortico-world-dancingline">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/credits?mode=dark&amp;lang=en" />
      <img src="https://readme.sqnori.com/svg/credits?mode=light&amp;lang=en" alt="Supporters &amp; Credits (Latest Only)" />
    </picture>
  </a>
</p>
<p align="center"><sub>Standalone sponsor &amp; full credits page: <a href="https://readme.sqnori.com/sponsor?lang=en&amp;from=cortico-world-dancingline">readme.sqnori.com/sponsor</a></sub></p>

<p align="center">
  <sub>
    Sticker artist: MihuaShi <a href="https://www.mihuashi.com/profiles/368212">@十一飒</a> | Commissioner: @云纪 (Nori)<br/>
    Free for personal chat stickers; <strong>no AI training/generation, no claiming as your own OC, and no commercial use</strong>. See <a href="https://img.sqnori.com/stickers/LICENSE">stickers/LICENSE</a> &amp; <a href="./ASSETS_LICENSE.md">ASSETS_LICENSE.md</a>.
  </sub>
</p>

</details>
<!-- UNNORI-TIP-EN:END -->

<!-- 6. Thank-you line + English Studio Crest -->
<p align="center">
  <img src="https://img.sqnori.com/stickers/Nori_sparkle.webp" width="56" align="middle" alt="Nori Sparkle" />
  &nbsp;If this extension helped you out, a Star or a quick note makes all three of us super happy!
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://readme.sqnori.com/svg/crest?mode=dark&amp;lang=en" />
    <img src="https://readme.sqnori.com/svg/crest?mode=light&amp;lang=en" alt="Made with love by Nori, Yuni &amp; Gemini" />
  </picture>
</p>

<p align="center">
  <sub>
    Code is MIT (<a href="./LICENSE">LICENSE</a>); commissioned Nori stickers (<code>Nori_*.webp</code>) by MihuaShi <a href="https://www.mihuashi.com/profiles/368212">@十一飒</a> (commissioned by @云纪, see <a href="https://img.sqnori.com/stickers/LICENSE">stickers/LICENSE</a>); bundled default in-game sprites are non-commercial AI derivatives based on DeepSeek Whale-chan from <a href="https://github.com/Neko3000/deepseek-whalechan">Neko3000/deepseek-whalechan</a> (excluded from MIT); other decorative visuals &amp; the v0.4.2+ icon are AI-generated—see <a href="./ASSETS_LICENSE.md">ASSETS_LICENSE.md</a>.
  </sub>
</p>
