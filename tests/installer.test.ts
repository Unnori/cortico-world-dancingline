import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUNDLED_MOD_VERSION,
  detectSteamDancingLineDir,
  inspectInstallStatus,
  installMod,
  parseAppManifestInstallDir,
  parseLibraryFoldersVdf,
  restoreBundledSprites,
  uninstallMod,
} from '../src/installer.ts';
import { modConfigPatchFrom, dancingLineDefaults } from '../src/config.ts';
import { getPresetLines } from '../src/lines.ts';

const tempRoots: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

function createFakeBundle(pkgDir: string, hidContent = 'FAKE_HID_V030') {
  const modDl = join(pkgDir, 'mod', 'dl_companion');
  const spritesDir = join(modDl, 'sprites');
  const expr = join(spritesDir, 'expressions');
  mkdirSync(expr, { recursive: true });
  writeFileSync(join(pkgDir, 'mod', 'hid.dll'), hidContent);
  writeFileSync(join(spritesDir, 'companion.png'), 'PNG_COMPANION');
  writeFileSync(join(spritesDir, 'AGENT_SPRITE_WORKFLOW.md'), '# Workflow');
  writeFileSync(
    join(modDl, 'config.json'),
    JSON.stringify({ enabled: true, idle_x_norm: 0.905, idle_y_norm: 0.24, avatar_height_px: 220 }),
  );
  writeFileSync(join(modDl, 'lines.json'), JSON.stringify({ default: { greeting: ['hi'] }, levels: {} }));
  writeFileSync(join(expr, 'normal.png'), 'PNG_NORMAL');
  writeFileSync(join(expr, 'happy.png'), 'PNG_HAPPY');
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Steam detection & VDF parsing', () => {
  it('parses multi-library libraryfolders.vdf and appmanifest_4395300.acf', async () => {
    const root = makeTempDir('dl-steam-');
    const mainSteam = join(root, 'ProgramFiles', 'Steam');
    const secLib = join(root, 'SteamLibE');
    const gameDir = join(secLib, 'steamapps', 'common', 'Dancing Line');

    mkdirSync(join(mainSteam, 'steamapps'), { recursive: true });
    mkdirSync(gameDir, { recursive: true });
    writeFileSync(join(gameDir, 'Dancing Line.exe'), 'EXE');

    const escapedSec = secLib.replace(/\\/g, '\\\\');
    const vdf = `"libraryfolders"\n{\n  "0" { "path" "${mainSteam.replace(/\\/g, '\\\\')}" }\n  "1" { "path" "${escapedSec}" }\n}`;
    writeFileSync(join(mainSteam, 'steamapps', 'libraryfolders.vdf'), vdf);

    const acf = `"AppState"\n{\n  "appid" "4395300"\n  "installdir" "Dancing Line"\n}`;
    writeFileSync(join(secLib, 'steamapps', 'appmanifest_4395300.acf'), acf);

    expect(parseLibraryFoldersVdf(vdf)).toHaveLength(2);
    expect(parseAppManifestInstallDir(acf)).toBe('Dancing Line');

    const detected = await detectSteamDancingLineDir('', {
      readRegSteamPath: async () => mainSteam,
      isGameRunning: async () => false,
    });
    expect(detected.gameDir).toBe(gameDir);
    expect(detected.source).toBe('steam_library');
  });
});

describe('Reversible mod install & uninstall', () => {
  it('installs cleanly, preserves dragged position, and uninstalls without residue', async () => {
    const root = makeTempDir('dl-inst-');
    const pkgDir = join(root, 'pkg');
    const gameDir = join(root, 'game');
    createFakeBundle(pkgDir);
    mkdirSync(gameDir, { recursive: true });
    writeFileSync(join(gameDir, 'Dancing Line.exe'), 'EXE');
    // Simulate existing customized corner position
    mkdirSync(join(gameDir, 'dl_companion'), { recursive: true });
    writeFileSync(
      join(gameDir, 'dl_companion', 'config.json'),
      JSON.stringify({ idle_x_norm: 0.77, idle_y_norm: 0.35, avatar_height_px: 200 }),
    );

    const deps = {
      readRegSteamPath: async () => null,
      isGameRunning: async () => false,
    };

    const cfg = { ...dancingLineDefaults(), avatarHeightPx: 260, localReactionBubbles: false };
    const res = await installMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      modConfig: modConfigPatchFrom(cfg),
      lineBank: getPresetLines('coach'),
      deps,
    });

    expect(res.ok).toBe(true);
    expect(res.install.status).toBe('installed');
    expect(res.install.installedVersion).toBe(BUNDLED_MOD_VERSION);
    expect(existsSync(join(gameDir, 'hid.dll'))).toBe(true);
    expect(existsSync(join(gameDir, 'dl_companion', 'sprites', 'expressions', 'happy.png'))).toBe(true);
    expect(existsSync(join(gameDir, 'dl_companion', 'sprites', 'AGENT_SPRITE_WORKFLOW.md'))).toBe(true);

    const savedCfg = JSON.parse(readFileSync(join(gameDir, 'dl_companion', 'config.json'), 'utf8')) as Record<string, unknown>;
    expect(savedCfg.idle_x_norm).toBe(0.77);
    expect(savedCfg.avatar_height_px).toBe(260);
    expect(savedCfg.local_reaction_bubbles).toBe(false);
    expect(savedCfg.companion_sprite).toBe('dl_companion\\sprites\\companion.png');
    expect(savedCfg.expressions_dir).toBe('dl_companion\\sprites\\expressions');

    const savedLines = JSON.parse(readFileSync(join(gameDir, 'dl_companion', 'lines.json'), 'utf8')) as {
      default?: { upcoming_burst?: string[] };
    };
    expect(savedLines.default?.upcoming_burst?.[0]).toContain('高频连点');

    const uninst = await uninstallMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      deps,
    });
    expect(uninst.ok).toBe(true);
    expect(uninst.install.status).toBe('not_installed');
    expect(existsSync(join(gameDir, 'hid.dll'))).toBe(false);
    expect(existsSync(join(gameDir, 'dl_companion'))).toBe(false);
    expect(existsSync(join(gameDir, 'Dancing Line.exe'))).toBe(true);
  });

  it('backs up and restores foreign hid.dll and blocks changes while game runs', async () => {
    const root = makeTempDir('dl-foreign-');
    const pkgDir = join(root, 'pkg');
    const gameDir = join(root, 'game');
    createFakeBundle(pkgDir, 'CORTICO_HID_BYTES');
    mkdirSync(gameDir, { recursive: true });
    writeFileSync(join(gameDir, 'Dancing Line.exe'), 'EXE');
    writeFileSync(join(gameDir, 'hid.dll'), 'THIRD_PARTY_MOD');

    const idleDeps = { readRegSteamPath: async () => null, isGameRunning: async () => false };
    const runningDeps = { readRegSteamPath: async () => null, isGameRunning: async () => true };

    const inspectForeign = await inspectInstallStatus(pkgDir, gameDir, idleDeps);
    expect(inspectForeign.status).toBe('foreign_hid');

    // Blocked while game running
    const blocked = await installMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      modConfig: modConfigPatchFrom(dancingLineDefaults()),
      deps: runningDeps,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toContain('正在运行');

    // Install backs up foreign hid.dll
    const installed = await installMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      modConfig: modConfigPatchFrom(dancingLineDefaults()),
      deps: idleDeps,
    });
    expect(installed.ok).toBe(true);
    expect(readFileSync(join(gameDir, 'hid.dll'), 'utf8')).toBe('CORTICO_HID_BYTES');
    expect(readFileSync(join(gameDir, 'hid.dll.pre_cortico.bak'), 'utf8')).toBe('THIRD_PARTY_MOD');

    // Uninstall blocked while running
    const uninstBlocked = await uninstallMod({ packageDir: pkgDir, configuredDir: gameDir, deps: runningDeps });
    expect(uninstBlocked.ok).toBe(false);

    // Uninstall restores original foreign hid.dll cleanly
    const uninst = await uninstallMod({ packageDir: pkgDir, configuredDir: gameDir, deps: idleDeps });
    expect(uninst.ok).toBe(true);
    expect(readFileSync(join(gameDir, 'hid.dll'), 'utf8')).toBe('THIRD_PARTY_MOD');
    expect(existsSync(join(gameDir, 'hid.dll.pre_cortico.bak'))).toBe(false);
  });

  it('protects user custom companion sprites across updates and uninstalls, and restores defaults on explicit request', async () => {
    const root = makeTempDir('dl-sprite-protect-');
    const pkgDir = join(root, 'pkg');
    const gameDir = join(root, 'game');
    createFakeBundle(pkgDir, 'MOD_V1');
    mkdirSync(gameDir, { recursive: true });
    writeFileSync(join(gameDir, 'Dancing Line.exe'), 'EXE');
    const deps = { readRegSteamPath: async () => null, isGameRunning: async () => false };

    await installMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      modConfig: modConfigPatchFrom(dancingLineDefaults()),
      deps,
    });

    // Replace companion.png and shock.png with user custom artwork in new dl_companion/sprites/ root
    writeFileSync(join(gameDir, 'dl_companion', 'sprites', 'companion.png'), 'USER_CUSTOM_MAIN_SPRITE');
    writeFileSync(join(gameDir, 'dl_companion', 'sprites', 'expressions', 'shock.png'), 'USER_CUSTOM_SHOCK_SPRITE');

    // Simulate mod upgrade changing bundled companion.png
    writeFileSync(join(pkgDir, 'mod', 'hid.dll'), 'MOD_V2');
    writeFileSync(join(pkgDir, 'mod', 'dl_companion', 'sprites', 'companion.png'), 'BUNDLED_NEW_SPRITE');

    const upgraded = await installMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      modConfig: modConfigPatchFrom(dancingLineDefaults()),
      deps,
    });
    expect(upgraded.ok).toBe(true);
    expect(upgraded.install.customSpritesProtected).toBe(true);
    expect(readFileSync(join(gameDir, 'dl_companion', 'sprites', 'companion.png'), 'utf8')).toBe('USER_CUSTOM_MAIN_SPRITE');
    expect(readFileSync(join(gameDir, 'dl_companion', 'sprites', 'expressions', 'shock.png'), 'utf8')).toBe('USER_CUSTOM_SHOCK_SPRITE');
    expect(readFileSync(join(gameDir, 'hid.dll'), 'utf8')).toBe('MOD_V2');

    // Uninstalling preserves user custom PNGs while cleaning hid.dll & managed files
    const uninst = await uninstallMod({ packageDir: pkgDir, configuredDir: gameDir, deps });
    expect(uninst.ok).toBe(true);
    expect(existsSync(join(gameDir, 'hid.dll'))).toBe(false);
    expect(readFileSync(join(gameDir, 'dl_companion', 'sprites', 'companion.png'), 'utf8')).toBe('USER_CUSTOM_MAIN_SPRITE');
    expect(readFileSync(join(gameDir, 'dl_companion', 'sprites', 'expressions', 'shock.png'), 'utf8')).toBe('USER_CUSTOM_SHOCK_SPRITE');

    // Re-install then explicit restoreBundledSprites resets bundled default sprites
    await installMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      modConfig: modConfigPatchFrom(dancingLineDefaults()),
      deps,
    });
    const restored = await restoreBundledSprites({ packageDir: pkgDir, configuredDir: gameDir, deps });
    expect(restored.ok).toBe(true);
    expect(readFileSync(join(gameDir, 'dl_companion', 'sprites', 'companion.png'), 'utf8')).toBe('BUNDLED_NEW_SPRITE');
  });

  it('resolves and opens the sprites root directory via openSpritesFolder', async () => {
    const { resolveAndOpenSpritesDir } = await import('../src/installer.ts');
    const root = makeTempDir('dl-open-sprites-');
    const pkgDir = join(root, 'pkg');
    const gameDir = join(root, 'game');
    createFakeBundle(pkgDir);
    mkdirSync(join(gameDir, 'dl_companion', 'sprites', 'expressions'), { recursive: true });
    writeFileSync(join(gameDir, 'Dancing Line.exe'), 'EXE');

    let openedPath = '';
    const res = await resolveAndOpenSpritesDir({
      packageDir: pkgDir,
      configuredDir: gameDir,
      deps: {
        readRegSteamPath: async () => null,
        isGameRunning: async () => false,
        openFolder: async (dir) => {
          openedPath = dir;
        },
      },
    });
    expect(res.ok).toBe(true);
    expect(openedPath).toBe(join(gameDir, 'dl_companion', 'sprites'));
  });

  it('writes author 云纪, mod.json, and bilingual config/status when installing with lang=en', async () => {
    const pkgDir = makeTempDir('dl-pkg-en-');
    const gameDir = makeTempDir('dl-game-en-');
    createFakeBundle(pkgDir, 'FAKE_HID_V050');
    writeFileSync(
      join(pkgDir, 'mod', 'dl_companion', 'mod.json'),
      JSON.stringify({ id: 'dl-companion', name: 'Dancing Line Companion', version: BUNDLED_MOD_VERSION, author: '云纪' }),
    );
    writeFileSync(join(gameDir, 'Dancing Line.exe'), 'EXE');

    expect(modConfigPatchFrom(dancingLineDefaults()).language).toBe('auto');

    const cfgPatch = modConfigPatchFrom(dancingLineDefaults(), 'en');
    const installed = await installMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      modConfig: cfgPatch,
      lineBank: getPresetLines('companion_en'),
      lang: 'en',
      deps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    expect(installed.ok).toBe(true);
    expect(installed.message).toContain('Installed Dancing Line Companion Mod');
    expect(installed.message).not.toContain('by 云纪');

    const writtenCfg = JSON.parse(readFileSync(join(gameDir, 'dl_companion', 'config.json'), 'utf8')) as {
      author?: string;
      language?: string;
    };
    expect(writtenCfg.author).toBe('云纪');
    expect(writtenCfg.language).toBe('en');
    expect(existsSync(join(gameDir, 'dl_companion', 'mod.json'))).toBe(true);

    const statusEn = await inspectInstallStatus(
      pkgDir,
      gameDir,
      { readRegSteamPath: async () => null, isGameRunning: async () => false },
      'en',
    );
    expect(statusEn.status).toBe('installed');
    expect(statusEn.note).toContain('is ready');

    const cleaned = await uninstallMod({
      packageDir: pkgDir,
      configuredDir: gameDir,
      lang: 'en',
      deps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    expect(cleaned.ok).toBe(true);
    expect(existsSync(join(gameDir, 'dl_companion', 'mod.json'))).toBe(false);
  });
});
