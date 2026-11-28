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
