# Custom Companion Sprites Guide (Dancing Line World)

Any 32-bit transparent PNG sprite sheet set works out of the box and is automatically protected against overwrites when upgrading the Mod. You can also drop a single base PNG and follow `<GameDir>/dl_companion/sprites/AGENT_SPRITE_WORKFLOW.md` to generate all expression variants with an Agent.

## Folder Layout (`<GameDir>/dl_companion/sprites/`)

- `companion.png`: Base transparent PNG sprite (fallback for every missing expression).
- `expressions/normal.png`: Idle / calm rhythm.
- `expressions/focus.png`: Cue lookahead / writing playbook (`fallback -> happy.png -> companion.png`).
- `expressions/happy.png`: High-tempo bursts / script ready (`fallback -> normal.png -> companion.png`).
- `expressions/celebrate.png`: Diamonds / crowns / victory screen (`fallback -> happy.png -> companion.png`).
- `expressions/sad.png`: Missed diamond (`fallback -> normal.png -> companion.png`).
- `expressions/shock.png`: Crash (`WATER` / `HIT` / `FALL` / `NONE`, `fallback -> sad.png -> companion.png`).

## Art & Alignment Tips

- Recommended resolution: square `1:1` transparent RGBA PNG (or matched `companion.png` aspect ratio) with crisp alpha silhouette.
- Keep **identical canvas size and anchor position** across `companion.png` and all `expressions/*.png` so mood swaps stay rock-steady while bouncing to the beat.
- Switch Line Preset to **`companion_neutral`** in the WebUI panel for character-agnostic dialogue (or use **"AI Generate Cue Pack"** in WebUI to ask your companion to write custom multi-line pools).
- Press **F10** inside Dancing Line to cycle and preview every expression slot live, or click **"Open Sprites Folder"** in WebUI.

## Automatic Overwrite Protection

`installer.ts` tracks SHA-256 hashes of bundled sprite assets in `.managed_by_cortico.json`. Whenever you replace `sprites/companion.png` or any `sprites/expressions/*.png` with your own artwork:
- `installMod` (updating the Mod) **skips overwriting** modified sprite files;
- `uninstallMod` **preserves** user-created PNGs;
- Use WebUI's **"Restore Bundled Sprites"** action only when you explicitly want to reset back to the default art.

## Bundled Default Sprites Attribution & License

> **License Scope**: The repository's [`LICENSE`](../LICENSE) (**MIT**) covers **source code and technical documentation only** — it does **not** apply to the bundled default character sprites below. Full tiered asset notices are maintained in [`ASSETS_LICENSE.md`](../ASSETS_LICENSE.md).

- **Covered Files**:
  - `mod/dl_companion/sprites/companion.png`
  - `mod/dl_companion/sprites/expressions/{normal,focus,happy,celebrate,sad,shock}.png`
  - *(Note: `assets/icon.png` depicted Whale-chan in `0.4.0`–`0.4.1`, and was replaced in `v0.4.2` with a separate AI-assisted workshop icon; see [`ASSETS_LICENSE.md`](../ASSETS_LICENSE.md).)*
- **Source & Creation Method**: AI-assisted derivative expression edits created by the extension author based on the **chibi (Q-version) character reference** of **DeepSeek Whale-chan（DeepSeek 女仆鲸鱼娘）** from the open-source community repository [`Neko3000/deepseek-whalechan`](https://github.com/Neko3000/deepseek-whalechan).
- **Rights Ownership**:
  - The Whale-chan character design originated from collective community co-creation.
  - Known original creators credited by `Neko3000/deepseek-whalechan` (whose original copyrights remain fully with the respective authors):
    - Bilibili **ZipZipPipe**: [`https://space.bilibili.com/4168597`](https://space.bilibili.com/4168597)
    - Bilibili **上善无形**: [`https://space.bilibili.com/4456176`](https://space.bilibili.com/4456176)
  - DeepSeek names, whale motifs, and branding remain subject to their respective trademark/brand rights holders; this project is an unofficial community extension and does not imply DeepSeek endorsement.
- **Applicable License & Non-Commercial Boundaries**:
  - Upstream `Neko3000/deepseek-whalechan` uses tiered licensing: MIT for its toolchain scripts, **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)** for specification docs/templates, and explicit **non-blanket third-party copyright preservation** for reference artwork ([`THIRD-PARTY-NOTICES.md`](https://github.com/Neko3000/deepseek-whalechan/blob/main/THIRD-PARTY-NOTICES.md)).
  - These 7 bundled derivative PNGs are included strictly as **non-commercial, out-of-the-box placeholders** for this open-source extension. They are **not licensed under MIT**; the extension author claims no exclusive copyright over them and cannot grant commercial or sublicensing rights.
  - Commercial use, commercial publishing, or paid merchandise requires separate authorization from the relevant copyright and brand rights holders. Rights holders may request removal or replacement anytime via [GitHub Issues](https://github.com/Unnori/cortico-world-dancingline/issues).
