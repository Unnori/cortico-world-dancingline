import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { InstallStatus, LineBank, ModConfigPatch } from './protocol.ts';

const execFileAsync = promisify(execFile);

export const DANCING_LINE_APP_ID = '4395300';
export const DANCING_LINE_EXE = 'Dancing Line.exe';
export const BUNDLED_MOD_VERSION = '0.5.0';
export const BUNDLED_MOD_AUTHOR = '云纪';

const MANIFEST_NAME = '.managed_by_cortico.json';
const BACKUP_HID_NAME = 'hid.dll.pre_cortico.bak';
const SPRITE_SLOTS = [
  'dl_companion/sprites/companion.png',
  'dl_companion/sprites/expressions/normal.png',
  'dl_companion/sprites/expressions/focus.png',
  'dl_companion/sprites/expressions/happy.png',
  'dl_companion/sprites/expressions/celebrate.png',
  'dl_companion/sprites/expressions/sad.png',
  'dl_companion/sprites/expressions/shock.png',
] as const;

const LEGACY_SPRITE_DEFAULT = 'dl_companion\\companion.png';
const LEGACY_EXPR_DEFAULT = 'dl_companion\\expressions';
const SPRITE_DEFAULT = 'dl_companion\\sprites\\companion.png';
const EXPR_DEFAULT = 'dl_companion\\sprites\\expressions';

interface ManagedManifest {
  managedBy: string;
  author?: string;
  version: string;
  hidSha256: string;
  installedAt: string;
  backedUpForeignHid: boolean;
  managedFiles: string[];
  spriteHashes?: Record<string, string>;
}

export interface SteamDetectDeps {
  readRegSteamPath?: () => Promise<string | null>;
  isGameRunning?: () => Promise<boolean>;
  openFolder?: (dir: string) => Promise<void>;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
}

function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function readTextSafe(p: string): Promise<string | null> {
  try {
    return await readFile(p, 'utf8');
  } catch {
    return null;
  }
}

async function readJsonSafe<T>(p: string): Promise<T | null> {
  const txt = await readTextSafe(p);
  if (!txt) return null;
  try {
    return JSON.parse(txt) as T;
  } catch {
    return null;
  }
}

export async function queryWindowsSteamPath(): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  const regKeys = [
    'HKCU\\Software\\Valve\\Steam',
    'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam',
    'HKLM\\SOFTWARE\\Valve\\Steam',
  ];
  for (const key of regKeys) {
    try {
      const { stdout } = await execFileAsync('reg', ['query', key, '/v', 'SteamPath'], {
        windowsHide: true,
        timeout: 2500,
      });
      const m = stdout.match(/SteamPath\s+REG_\w+\s+(.+)/i);
      if (m?.[1]) {
        const cleaned = m[1].trim().replace(/\//g, '\\');
        if (cleaned) return cleaned;
      }
    } catch {
      // Try next key
    }
  }
  return null;
}

export async function isDancingLineRunning(): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  try {
    const { stdout } = await execFileAsync(
      'tasklist',
      ['/FI', `IMAGENAME eq ${DANCING_LINE_EXE}`, '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 2500 },
    );
    return stdout.toLowerCase().includes(DANCING_LINE_EXE.toLowerCase());
  } catch {
    return false;
  }
}

export function parseLibraryFoldersVdf(text: string): string[] {
  const paths: string[] = [];
  const seen = new Set<string>();
  const re = /"path"\s+"([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[1]?.replace(/\\\\/g, '\\').trim();
    if (raw && !seen.has(raw.toLowerCase())) {
      seen.add(raw.toLowerCase());
      paths.push(raw);
    }
  }
  return paths;
}

export function parseAppManifestInstallDir(acfText: string): string | null {
  const m = acfText.match(/"installdir"\s+"([^"]+)"/i);
  return m?.[1]?.trim() || null;
}

export function isValidDancingLineDir(dir: string | null | undefined): boolean {
  if (!dir) return false;
  return existsSync(join(dir, DANCING_LINE_EXE));
}

export async function detectSteamDancingLineDir(
  configuredDir?: string,
  deps: SteamDetectDeps = {},
): Promise<{ gameDir: string | null; source: InstallStatus['detectedSource'] }> {
  const trimmed = configuredDir?.trim() ?? '';
  if (trimmed) {
    return {
      gameDir: resolve(trimmed),
      source: 'configured',
    };
  }

  const readReg = deps.readRegSteamPath ?? queryWindowsSteamPath;
  const steamPath = await readReg();
  const candidateLibraries: string[] = [];
  const pushLib = (p: string | null | undefined) => {
    if (!p) return;
    const norm = resolve(p);
    if (!candidateLibraries.some((item) => item.toLowerCase() === norm.toLowerCase())) {
      candidateLibraries.push(norm);
    }
  };

  if (steamPath) {
    pushLib(steamPath);
    const vdfText = await readTextSafe(join(steamPath, 'steamapps', 'libraryfolders.vdf'));
    if (vdfText) {
      for (const lib of parseLibraryFoldersVdf(vdfText)) {
        pushLib(lib);
      }
    }
  }

  // Fallback common Windows Steam roots if registry wasn't set or accessible
  if (candidateLibraries.length === 0 && (deps.platform ?? process.platform) === 'win32') {
    const env = deps.env ?? process.env;
    const pf86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    for (const guess of [
      join(pf86, 'Steam'),
      'C:\\Steam',
      'D:\\Steam',
      'E:\\Steam',
      'D:\\SteamLibrary',
      'E:\\SteamLibrary',
    ]) {
      if (existsSync(guess)) pushLib(guess);
    }
  }

  for (let i = 0; i < candidateLibraries.length; i++) {
    const lib = candidateLibraries[i]!;
    const acfPath = join(lib, 'steamapps', `appmanifest_${DANCING_LINE_APP_ID}.acf`);
    const acfText = await readTextSafe(acfPath);
    if (acfText) {
      const installDir = parseAppManifestInstallDir(acfText) ?? 'Dancing Line';
      const candidate = join(lib, 'steamapps', 'common', installDir);
      if (isValidDancingLineDir(candidate)) {
        return {
          gameDir: candidate,
          source: i === 0 && steamPath ? 'steam_registry' : 'steam_library',
        };
      }
    }
    const directCommon = join(lib, 'steamapps', 'common', 'Dancing Line');
    if (isValidDancingLineDir(directCommon)) {
      return {
        gameDir: directCommon,
        source: i === 0 && steamPath ? 'steam_registry' : 'steam_library',
      };
    }
  }

  return { gameDir: null, source: 'none' };
}

export function bundledModPaths(packageDir: string) {
  const modDir = resolve(packageDir, 'mod');
  const dlDir = join(modDir, 'dl_companion');
  const spritesDir = join(dlDir, 'sprites');
  const useNewRoot =
    existsSync(join(spritesDir, 'companion.png')) ||
    existsSync(join(spritesDir, 'expressions')) ||
    existsSync(join(spritesDir, 'AGENT_SPRITE_WORKFLOW.md'));
  const activeSpritesRoot = useNewRoot ? spritesDir : dlDir;
  return {
    modDir,
    hidDll: join(modDir, 'hid.dll'),
    companionDir: dlDir,
    spritesDir,
    companionPng: join(activeSpritesRoot, 'companion.png'),
    spriteGuideMd: existsSync(join(spritesDir, 'AGENT_SPRITE_WORKFLOW.md'))
      ? join(spritesDir, 'AGENT_SPRITE_WORKFLOW.md')
      : join(dlDir, 'SPRITE_GUIDE.md'),
    configJson: join(dlDir, 'config.json'),
    linesJson: join(dlDir, 'lines.json'),
    expressionsDir: join(activeSpritesRoot, 'expressions'),
  };
}

function bundledPathForSlot(bundled: ReturnType<typeof bundledModPaths>, rel: string): string {
  if (rel === 'dl_companion/sprites/companion.png') return bundled.companionPng;
  return join(bundled.expressionsDir, rel.replace('dl_companion/sprites/expressions/', ''));
}

async function computeSpriteSlotStatuses(
  packageDir: string,
  gameDir: string,
  manifest: ManagedManifest | null,
): Promise<{
  spriteFilesStatus: Array<{ name: string; status: 'bundled' | 'custom' | 'missing' }>;
  customSpritesProtected: boolean;
}> {
  const bundled = bundledModPaths(packageDir);
  const statuses: Array<{ name: string; status: 'bundled' | 'custom' | 'missing' }> = [];
  let hasCustom = false;

  for (const rel of SPRITE_SLOTS) {
    const fileName = rel.replace(/^dl_companion\/sprites\//, '');
    const legacyRel = rel.replace('dl_companion/sprites/', 'dl_companion/');
    const primaryPath = join(gameDir, rel);
    const legacyPath = join(gameDir, legacyRel);
    const destPath = (await fileExists(primaryPath)) ? primaryPath : (await fileExists(legacyPath)) ? legacyPath : primaryPath;

    if (!(await fileExists(destPath))) {
      statuses.push({ name: fileName, status: 'missing' });
      continue;
    }
    const destHash = sha256Buffer(await readFile(destPath));
    const bundledPath = bundledPathForSlot(bundled, rel);
    const bundledHash = (await fileExists(bundledPath)) ? sha256Buffer(await readFile(bundledPath)) : '';
    const knownBundledHash = manifest?.spriteHashes?.[rel] ?? manifest?.spriteHashes?.[legacyRel] ?? '';

    const isBundled = (bundledHash && destHash === bundledHash) || (knownBundledHash && destHash === knownBundledHash);
    if (isBundled) {
      statuses.push({ name: fileName, status: 'bundled' });
    } else {
      hasCustom = true;
      statuses.push({ name: fileName, status: 'custom' });
    }
  }

  return { spriteFilesStatus: statuses, customSpritesProtected: hasCustom };
}

export async function inspectInstallStatus(
  packageDir: string,
  configuredDir?: string,
  deps: SteamDetectDeps = {},
  lang: 'zh' | 'en' = 'zh',
): Promise<InstallStatus> {
  const isEn = lang === 'en';
  const bundled = bundledModPaths(packageDir);
  const bundledHidBuf = existsSync(bundled.hidDll) ? readFileSync(bundled.hidDll) : Buffer.alloc(0);
  const bundledHash = bundledHidBuf.length > 0 ? sha256Buffer(bundledHidBuf) : '';
  const detected = await detectSteamDancingLineDir(configuredDir, deps);
  const gameRunning = await (deps.isGameRunning ?? isDancingLineRunning)();

  if (!detected.gameDir) {
    return {
      status: 'no_game_dir',
      gameDir: null,
      detectedSource: 'none',
      gameRunning,
      hasForeignHid: false,
      hasForeignBackup: false,
      installedVersion: null,
      bundledVersion: BUNDLED_MOD_VERSION,
      managedFiles: [],
      note: isEn
        ? 'Steam Dancing Line (AppID 4395300) was not auto-detected. Select the folder containing Dancing Line.exe manually.'
        : '未自动发现 Steam 版《跳舞的线》（AppID 4395300），请手动选择含 Dancing Line.exe 的目录。',
    };
  }

  if (!isValidDancingLineDir(detected.gameDir)) {
    return {
      status: 'invalid_game_dir',
      gameDir: detected.gameDir,
      detectedSource: detected.source,
      gameRunning,
      hasForeignHid: false,
      hasForeignBackup: false,
      installedVersion: null,
      bundledVersion: BUNDLED_MOD_VERSION,
      managedFiles: [],
      note: isEn
        ? `${DANCING_LINE_EXE} not found in: ${detected.gameDir}`
        : `目录中未找到 ${DANCING_LINE_EXE}：${detected.gameDir}`,
    };
  }

  const gameHidPath = join(detected.gameDir, 'hid.dll');
  const companionDir = join(detected.gameDir, 'dl_companion');
  const manifestPath = join(companionDir, MANIFEST_NAME);
  const backupPath = join(detected.gameDir, BACKUP_HID_NAME);

  const hasHid = await fileExists(gameHidPath);
  const hasForeignBackup = await fileExists(backupPath);
  const manifest = await readJsonSafe<ManagedManifest>(manifestPath);

  if (!hasHid && !manifest) {
    return {
      status: 'not_installed',
      gameDir: detected.gameDir,
      detectedSource: detected.source,
      gameRunning,
      hasForeignHid: false,
      hasForeignBackup,
      installedVersion: null,
      bundledVersion: BUNDLED_MOD_VERSION,
      managedFiles: [],
      note: isEn
        ? 'Steam game directory found. Companion hid.dll is not installed yet.'
        : '已定位 Steam 游戏目录，尚未注入 companion hid.dll。',
    };
  }

  if (hasHid && !manifest) {
    const existingBuf = await readFile(gameHidPath);
    const existingHash = sha256Buffer(existingBuf);
    if (bundledHash && existingHash === bundledHash) {
      return {
        status: 'installed',
        gameDir: detected.gameDir,
        detectedSource: detected.source,
        gameRunning,
        hasForeignHid: false,
        hasForeignBackup,
        installedVersion: BUNDLED_MOD_VERSION,
        bundledVersion: BUNDLED_MOD_VERSION,
        managedFiles: [],
        note: isEn
          ? 'Matching companion hid.dll found without Cortico manifest; click Install/Update once to record managed cleanup list.'
          : '检测到与当前版本一致的伴侣注入文件（尚未写入 Cortico 清单，可点一次“更新/校验注入”接管清理清单）。',
      };
    }
    return {
      status: 'foreign_hid',
      gameDir: detected.gameDir,
      detectedSource: detected.source,
      gameRunning,
      hasForeignHid: true,
      hasForeignBackup,
      installedVersion: null,
      bundledVersion: BUNDLED_MOD_VERSION,
      managedFiles: [],
      note: isEn
        ? 'A non-Cortico hid.dll already exists. Installing will back it up as hid.dll.pre_cortico.bak and restore it on uninstall.'
        : '目录下已存在非 Cortico 管理的 hid.dll；点击注入时会自动备份为 hid.dll.pre_cortico.bak，并在清空注入时还原。',
    };
  }

  if (!hasHid && manifest) {
    return {
      status: 'outdated',
      gameDir: detected.gameDir,
      detectedSource: detected.source,
      gameRunning,
      hasForeignHid: false,
      hasForeignBackup,
      installedVersion: manifest.version ?? null,
      bundledVersion: BUNDLED_MOD_VERSION,
      managedFiles: manifest.managedFiles ?? [],
      note: isEn
        ? 'hid.dll is missing. Click Update Mod to repair injection.'
        : '缺少 hid.dll，建议重新执行一键注入修复。',
    };
  }

  const existingBuf = await readFile(gameHidPath);
  const existingHash = sha256Buffer(existingBuf);
  const upToDate = Boolean(bundledHash) && existingHash === bundledHash && manifest?.version === BUNDLED_MOD_VERSION;
  const spriteInfo = await computeSpriteSlotStatuses(packageDir, detected.gameDir, manifest);

  return {
    status: upToDate ? 'installed' : 'outdated',
    gameDir: detected.gameDir,
    detectedSource: detected.source,
    gameRunning,
    hasForeignHid: false,
    hasForeignBackup,
    installedVersion: manifest?.version ?? null,
    bundledVersion: BUNDLED_MOD_VERSION,
    managedFiles: manifest?.managedFiles ?? [],
    customSpritesProtected: spriteInfo.customSpritesProtected,
    spriteFilesStatus: spriteInfo.spriteFilesStatus,
    note: upToDate
      ? (isEn
          ? `Companion Mod v${BUNDLED_MOD_VERSION} (by ${BUNDLED_MOD_AUTHOR}) is ready${spriteInfo.customSpritesProtected ? ' (custom sprites protected)' : ''}.`
          : `伴侣 Mod v${BUNDLED_MOD_VERSION}（作者：${BUNDLED_MOD_AUTHOR}）已就绪${spriteInfo.customSpritesProtected ? '（检测到自制立绘，已受保护）' : ''}，可随时在面板中更新或清空注入。`)
      : (isEn
          ? `Installed v${manifest?.version ?? '?'}, bundled v${BUNDLED_MOD_VERSION} available. Update when game is closed (custom sprites preserved).`
          : `当前已安装 v${manifest?.version ?? '未知'}，内置包为 v${BUNDLED_MOD_VERSION}，可一键更新注入（自制立绘会自动保留）。`),
  };
}

export interface InstallActionResult {
  ok: boolean;
  message: string;
  install: InstallStatus;
}

export async function installMod(opts: {
  packageDir: string;
  configuredDir?: string;
  modConfig: ModConfigPatch;
  lineBank?: LineBank;
  deps?: SteamDetectDeps;
  lang?: 'zh' | 'en';
}): Promise<InstallActionResult> {
  const isEn = opts.lang === 'en';
  const langTag: 'zh' | 'en' = isEn ? 'en' : 'zh';
  const status = await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag);
  if (!status.gameDir || !isValidDancingLineDir(status.gameDir)) {
    return { ok: false, message: status.note, install: status };
  }

  const bundled = bundledModPaths(opts.packageDir);
  if (!existsSync(bundled.hidDll)) {
    return {
      ok: false,
      message: isEn ? `Missing bundled Mod binary: ${bundled.hidDll}` : `缺少打包 Mod 文件：${bundled.hidDll}`,
      install: status,
    };
  }

  const bundledHidBuf = await readFile(bundled.hidDll);
  const bundledHash = sha256Buffer(bundledHidBuf);
  const destHid = join(status.gameDir, 'hid.dll');
  const destBackup = join(status.gameDir, BACKUP_HID_NAME);

  let needsHidWrite = true;
  if (await fileExists(destHid)) {
    const curHash = sha256Buffer(await readFile(destHid));
    if (curHash === bundledHash) {
      needsHidWrite = false;
    }
  }

  if (needsHidWrite && status.gameRunning) {
    return {
      ok: false,
      message: isEn
        ? `${DANCING_LINE_EXE} is currently running and locks hid.dll. Close the game before installing or updating.`
        : `检测到 ${DANCING_LINE_EXE} 正在运行且占用 hid.dll；请先退出游戏后再点击注入/更新。`,
      install: status,
    };
  }

  const destCompanionDir = join(status.gameDir, 'dl_companion');
  const destSpritesDir = join(destCompanionDir, 'sprites');
  const destExprDir = join(destSpritesDir, 'expressions');
  const manifestPath = join(destCompanionDir, MANIFEST_NAME);
  const existingManifest = await readJsonSafe<ManagedManifest>(manifestPath);
  let backedUpForeignHid = existingManifest?.backedUpForeignHid ?? false;

  if (needsHidWrite) {
    if ((await fileExists(destHid)) && !existingManifest) {
      const curHash = sha256Buffer(await readFile(destHid));
      if (curHash !== bundledHash) {
        if (!(await fileExists(destBackup))) {
          await copyFile(destHid, destBackup);
        }
        backedUpForeignHid = true;
      }
    }
    try {
      await copyFile(bundled.hidDll, destHid);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        message: isEn
          ? `Failed to write hid.dll (ensure the game is closed and folder is writable): ${msg}`
          : `写入 hid.dll 失败（请确认游戏已关闭且目录可写）：${msg}`,
        install: await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag),
      };
    }
  }

  await mkdir(destExprDir, { recursive: true });
  const managedFiles: string[] = ['hid.dll'];
  const spriteHashes: Record<string, string> = { ...(existingManifest?.spriteHashes ?? {}) };
  let preservedCustomCount = 0;

  const installAssetWithProtection = async (
    srcFile: string,
    destFile: string,
    relKey: string,
    isSprite: boolean,
    legacySrcToMigrate?: string,
  ) => {
    const srcBuf = await readFile(srcFile);
    const srcHash = sha256Buffer(srcBuf);
    const legacyRelKey = relKey.replace('dl_companion/sprites/', 'dl_companion/');
    const knownBundledHash =
      existingManifest?.spriteHashes?.[relKey] ?? existingManifest?.spriteHashes?.[legacyRelKey];

    // Migrate custom artwork placed in legacy dl_companion/{companion.png,expressions/*.png} into dl_companion/sprites/
    if (isSprite && legacySrcToMigrate && (await fileExists(legacySrcToMigrate)) && !(await fileExists(destFile))) {
      const legacyBuf = await readFile(legacySrcToMigrate);
      const legacyHash = sha256Buffer(legacyBuf);
      const isLegacyUserCustom = legacyHash !== srcHash && (!knownBundledHash || legacyHash !== knownBundledHash);
      if (isLegacyUserCustom) {
        await copyFile(legacySrcToMigrate, destFile);
        await rm(legacySrcToMigrate, { force: true });
        preservedCustomCount += 1;
        return;
      }
      await rm(legacySrcToMigrate, { force: true });
    }

    if (isSprite && (await fileExists(destFile))) {
      const destHash = sha256Buffer(await readFile(destFile));
      const isUserCustom = destHash !== srcHash && (!knownBundledHash || destHash !== knownBundledHash);
      if (isUserCustom) {
        preservedCustomCount += 1;
        return;
      }
    }
    await copyFile(srcFile, destFile);
    managedFiles.push(relKey);
    if (isSprite) {
      spriteHashes[relKey] = srcHash;
    }
  };

  if (await fileExists(bundled.companionPng)) {
    await installAssetWithProtection(
      bundled.companionPng,
      join(destSpritesDir, 'companion.png'),
      'dl_companion/sprites/companion.png',
      true,
      join(destCompanionDir, 'companion.png'),
    );
  }
  if (await fileExists(bundled.spriteGuideMd)) {
    await installAssetWithProtection(
      bundled.spriteGuideMd,
      join(destSpritesDir, 'AGENT_SPRITE_WORKFLOW.md'),
      'dl_companion/sprites/AGENT_SPRITE_WORKFLOW.md',
      false,
    );
  }
  // Write/sync Mod author metadata file (mod.json)
  const bundledModMeta = join(bundled.companionDir, 'mod.json');
  const destModMeta = join(destCompanionDir, 'mod.json');
  if (await fileExists(bundledModMeta)) {
    await copyFile(bundledModMeta, destModMeta);
  } else {
    await writeFile(
      destModMeta,
      `${JSON.stringify(
        {
          name: 'Dancing Line Companion',
          id: 'dancingline-companion-mod',
          version: BUNDLED_MOD_VERSION,
          author: BUNDLED_MOD_AUTHOR,
          languages: ['zh', 'en'],
          repository: 'https://github.com/Unnori/cortico-world-dancingline',
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
  }
  managedFiles.push('dl_companion/mod.json');
  // Remove stale legacy guide/empty folder after upgrading
  await rm(join(destCompanionDir, 'SPRITE_GUIDE.md'), { force: true });

  if (existsSync(bundled.expressionsDir)) {
    const exprEntries = await readdir(bundled.expressionsDir);
    for (const entry of exprEntries) {
      const srcFile = join(bundled.expressionsDir, entry);
      const st = await stat(srcFile);
      if (st.isFile()) {
        const isPng = entry.toLowerCase().endsWith('.png');
        await installAssetWithProtection(
          srcFile,
          join(destExprDir, entry),
          `dl_companion/sprites/expressions/${entry}`,
          isPng,
          isPng ? join(destCompanionDir, 'expressions', entry) : undefined,
        );
      }
    }
  }
  // Clean non-custom legacy expressions dir if now empty or only bundled README left
  const legacyExprDir = join(destCompanionDir, 'expressions');
  if (await fileExists(legacyExprDir)) {
    await rm(join(legacyExprDir, 'README.txt'), { force: true });
    const leftLegacyExpr = await readdir(legacyExprDir).catch(() => []);
    if (leftLegacyExpr.length === 0) {
      await rm(legacyExprDir, { recursive: true, force: true });
    }
  }

  // Merge live config into dl_companion/config.json while preserving user's dragged position
  const destConfigPath = join(destCompanionDir, 'config.json');
  const baseCfg = (await readJsonSafe<Record<string, unknown>>(destConfigPath))
    ?? (await readJsonSafe<Record<string, unknown>>(bundled.configJson))
    ?? {};
  const existingSpritePath = typeof baseCfg.companion_sprite === 'string' ? baseCfg.companion_sprite : '';
  const existingExprPath = typeof baseCfg.expressions_dir === 'string' ? baseCfg.expressions_dir : '';
  const mergedCfg: Record<string, unknown> = {
    enabled: true,
    display_mode: 'corner',
    idle_x_norm: 0.905,
    idle_y_norm: 0.24,
    click_bounce_px: 16,
    offset_behind_px: 92,
    offset_side_px: 68,
    burst_min_clicks: 3,
    burst_window_sec: 1.15,
    straight_min_sec: 5.2,
    bubble_duration_sec: 3.2,
    ws_bridge_enabled: true,
    bridge_discovery_name: 'dancingline-bridge.json',
    ...baseCfg,
    author: BUNDLED_MOD_AUTHOR,
    language: opts.modConfig.language ?? (typeof baseCfg.language === 'string' ? baseCfg.language : 'auto'),
    companion_sprite: !existingSpritePath || existingSpritePath === LEGACY_SPRITE_DEFAULT ? SPRITE_DEFAULT : existingSpritePath,
    expressions_dir: !existingExprPath || existingExprPath === LEGACY_EXPR_DEFAULT ? EXPR_DEFAULT : existingExprPath,
    avatar_height_px: opts.modConfig.avatar_height_px,
    lookahead_sec: opts.modConfig.lookahead_sec,
    warning_cooldown_sec: opts.modConfig.warning_cooldown_sec,
    local_gameplay_cues: opts.modConfig.local_gameplay_cues,
    local_reaction_bubbles: opts.modConfig.local_reaction_bubbles,
    play_mode: opts.modConfig.play_mode,
    autopilot_risk_accepted: opts.modConfig.autopilot_risk_accepted,
    autopilot_dynamic_fx: opts.modConfig.autopilot_dynamic_fx,
    autopilot_follow_head: opts.modConfig.autopilot_follow_head,
    autopilot_auto_start: opts.modConfig.autopilot_auto_start,
  };
  await writeFile(destConfigPath, `${JSON.stringify(mergedCfg, null, 2)}\n`, 'utf8');
  managedFiles.push('dl_companion/config.json');

  const destLinesPath = join(destCompanionDir, 'lines.json');
  if (opts.lineBank) {
    await writeFile(destLinesPath, `${JSON.stringify(opts.lineBank, null, 2)}\n`, 'utf8');
  } else if (await fileExists(bundled.linesJson)) {
    await copyFile(bundled.linesJson, destLinesPath);
  }
  managedFiles.push('dl_companion/lines.json');

  const manifest: ManagedManifest = {
    managedBy: 'cortico-world-dancingline',
    author: BUNDLED_MOD_AUTHOR,
    version: BUNDLED_MOD_VERSION,
    hidSha256: bundledHash,
    installedAt: new Date().toISOString(),
    backedUpForeignHid,
    managedFiles,
    spriteHashes,
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const after = await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag);
  return {
    ok: true,
    message: isEn
      ? `Installed Dancing Line Companion Mod v${BUNDLED_MOD_VERSION} (by ${BUNDLED_MOD_AUTHOR}) into ${status.gameDir}${
          preservedCustomCount > 0 ? ` (${preservedCustomCount} custom sprite file(s) preserved)` : ''
        }`
      : `已完成《跳舞的线》伴侣 Mod v${BUNDLED_MOD_VERSION}（作者：${BUNDLED_MOD_AUTHOR}）注入：${status.gameDir}${
          preservedCustomCount > 0 ? `（已自动保留 ${preservedCustomCount} 张自制立绘文件，未被覆盖）` : ''
        }`,
    install: after,
  };
}

export async function restoreBundledSprites(opts: {
  packageDir: string;
  configuredDir?: string;
  deps?: SteamDetectDeps;
  lang?: 'zh' | 'en';
}): Promise<InstallActionResult> {
  const isEn = opts.lang === 'en';
  const langTag: 'zh' | 'en' = isEn ? 'en' : 'zh';
  const status = await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag);
  if (!status.gameDir || !isValidDancingLineDir(status.gameDir)) {
    return { ok: false, message: status.note, install: status };
  }
  const bundled = bundledModPaths(opts.packageDir);
  const destCompanionDir = join(status.gameDir, 'dl_companion');
  const destSpritesDir = join(destCompanionDir, 'sprites');
  const destExprDir = join(destSpritesDir, 'expressions');
  await mkdir(destExprDir, { recursive: true });
  const manifestPath = join(destCompanionDir, MANIFEST_NAME);
  const manifest = await readJsonSafe<ManagedManifest>(manifestPath);
  const spriteHashes: Record<string, string> = { ...(manifest?.spriteHashes ?? {}) };
  let restored = 0;

  if (await fileExists(bundled.companionPng)) {
    const dest = join(destSpritesDir, 'companion.png');
    await copyFile(bundled.companionPng, dest);
    spriteHashes['dl_companion/sprites/companion.png'] = sha256Buffer(await readFile(bundled.companionPng));
    restored += 1;
  }
  if (existsSync(bundled.expressionsDir)) {
    for (const entry of await readdir(bundled.expressionsDir)) {
      if (!entry.toLowerCase().endsWith('.png')) continue;
      const src = join(bundled.expressionsDir, entry);
      const st = await stat(src);
      if (!st.isFile()) continue;
      await copyFile(src, join(destExprDir, entry));
      spriteHashes[`dl_companion/sprites/expressions/${entry}`] = sha256Buffer(await readFile(src));
      restored += 1;
    }
  }
  if (manifest) {
    await writeFile(manifestPath, `${JSON.stringify({ ...manifest, spriteHashes }, null, 2)}\n`, 'utf8');
  }
  const after = await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag);
  return {
    ok: true,
    message: isEn
      ? `Restored ${restored} bundled default sprite files (hot-reloads automatically in-game).`
      : `已恢复 ${restored} 份内置默认立绘与差分资源（下次热加载即生效）。`,
    install: after,
  };
}

export async function uninstallMod(opts: {
  packageDir: string;
  configuredDir?: string;
  deps?: SteamDetectDeps;
  lang?: 'zh' | 'en';
}): Promise<InstallActionResult> {
  const isEn = opts.lang === 'en';
  const langTag: 'zh' | 'en' = isEn ? 'en' : 'zh';
  const status = await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag);
  if (!status.gameDir || !isValidDancingLineDir(status.gameDir)) {
    return { ok: false, message: status.note, install: status };
  }

  const destHid = join(status.gameDir, 'hid.dll');
  const destBackup = join(status.gameDir, BACKUP_HID_NAME);
  const destCompanionDir = join(status.gameDir, 'dl_companion');
  const manifestPath = join(destCompanionDir, MANIFEST_NAME);
  const manifest = await readJsonSafe<ManagedManifest>(manifestPath);

  const bundled = bundledModPaths(opts.packageDir);
  const bundledHash = existsSync(bundled.hidDll)
    ? sha256Buffer(await readFile(bundled.hidDll))
    : '';

  const hidExists = await fileExists(destHid);
  const curHidHash = hidExists ? sha256Buffer(await readFile(destHid)) : '';
  const ownsHid = Boolean(manifest) || (hidExists && Boolean(bundledHash) && curHidHash === bundledHash);

  if (hidExists && ownsHid && status.gameRunning) {
    return {
      ok: false,
      message: isEn
        ? `${DANCING_LINE_EXE} is running and locks hid.dll. Close the game before uninstalling.`
        : `检测到 ${DANCING_LINE_EXE} 正在运行并锁定了 hid.dll；请先关闭游戏再执行清空注入。`,
      install: status,
    };
  }

  if (hidExists && ownsHid) {
    try {
      await rm(destHid, { force: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        message: isEn
          ? `Failed to delete hid.dll (confirm game is closed): ${msg}`
          : `删除 hid.dll 失败（请确认游戏已退出）：${msg}`,
        install: await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag),
      };
    }
  }

  if ((manifest?.backedUpForeignHid || status.hasForeignBackup) && (await fileExists(destBackup))) {
    await copyFile(destBackup, destHid);
    await rm(destBackup, { force: true });
  }

  // Clean managed files and logs in dl_companion while preserving user-created custom PNG sprites
  let keptCustomSprites = 0;
  if (await fileExists(destCompanionDir)) {
    const filesToRemove = new Set<string>([
      'config.json',
      'lines.json',
      'mod.json',
      'companion.log',
      'events.jsonl',
      'SPRITE_GUIDE.md',
      MANIFEST_NAME,
    ]);
    if (manifest?.managedFiles) {
      for (const f of manifest.managedFiles) {
        if (f.startsWith('dl_companion/') && !f.toLowerCase().endsWith('.png')) {
          filesToRemove.add(f.slice('dl_companion/'.length));
        }
      }
    }

    const shouldRemoveSprite = async (destPath: string, bundledPath: string, relKey: string, altRelKey?: string): Promise<boolean> => {
      if (!(await fileExists(destPath))) return false;
      const destHash = sha256Buffer(await readFile(destPath));
      const bHash = (await fileExists(bundledPath)) ? sha256Buffer(await readFile(bundledPath)) : '';
      const recordedHash = manifest?.spriteHashes?.[relKey] ?? (altRelKey ? manifest?.spriteHashes?.[altRelKey] : undefined);
      const matchesManaged = (bHash && destHash === bHash) || (recordedHash && destHash === recordedHash);
      if (matchesManaged || (!manifest?.spriteHashes && !bHash)) {
        return true;
      }
      keptCustomSprites += 1;
      return false;
    };

    const cleanSpriteRoot = async (spriteRootDir: string, relPrefix: string, altPrefix?: string) => {
      if (!(await fileExists(spriteRootDir))) return;
      await rm(join(spriteRootDir, 'AGENT_SPRITE_WORKFLOW.md'), { force: true });
      const destCompPng = join(spriteRootDir, 'companion.png');
      if (await shouldRemoveSprite(destCompPng, bundled.companionPng, `${relPrefix}/companion.png`, altPrefix ? `${altPrefix}/companion.png` : undefined)) {
        await rm(destCompPng, { force: true });
      }
      const exprDir = join(spriteRootDir, 'expressions');
      if (await fileExists(exprDir)) {
        const exprEntries = await readdir(exprDir).catch(() => []);
        for (const entry of exprEntries) {
          const destF = join(exprDir, entry);
          if (!entry.toLowerCase().endsWith('.png')) {
            await rm(destF, { recursive: true, force: true });
            continue;
          }
          const relKey = `${relPrefix}/expressions/${entry}`;
          const altRelKey = altPrefix ? `${altPrefix}/expressions/${entry}` : undefined;
          const bundledF = join(bundled.expressionsDir, entry);
          if (await shouldRemoveSprite(destF, bundledF, relKey, altRelKey)) {
            await rm(destF, { force: true });
          }
        }
        const leftExpr = await readdir(exprDir).catch(() => []);
        if (leftExpr.length === 0) {
          await rm(exprDir, { recursive: true, force: true });
        }
      }
    };

    await cleanSpriteRoot(join(destCompanionDir, 'sprites'), 'dl_companion/sprites', 'dl_companion');
    try {
      const spritesDir = join(destCompanionDir, 'sprites');
      if ((await fileExists(spritesDir)) && (await readdir(spritesDir)).length === 0) {
        await rm(spritesDir, { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
    await cleanSpriteRoot(destCompanionDir, 'dl_companion', 'dl_companion/sprites');

    for (const rel of filesToRemove) {
      await rm(join(destCompanionDir, rel), { recursive: true, force: true });
    }
    try {
      const remaining = await readdir(destCompanionDir);
      if (remaining.length === 0) {
        await rm(destCompanionDir, { recursive: true, force: true });
      }
    } catch {
      // ignore if already removed
    }
  }

  const after = await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag);
  return {
    ok: true,
    message: isEn
      ? (keptCustomSprites > 0
          ? `Removed hid.dll & managed files; preserved ${keptCustomSprites} custom sprite PNG(s).`
          : 'Uninstalled Dancing Line companion Mod and restored clean game state.')
      : (keptCustomSprites > 0
          ? `已卸载 hid.dll 与管理文件，并为你安全保留了 ${keptCustomSprites} 张自制立绘文件。`
          : '已清空《跳舞的线》注入文件与立绘目录，游戏已恢复纯净状态。'),
    install: after,
  };
}

export async function syncGameDiskConfig(
  gameDir: string | null,
  modConfig: ModConfigPatch,
): Promise<boolean> {
  if (!gameDir || !isValidDancingLineDir(gameDir)) return false;
  const cfgPath = join(gameDir, 'dl_companion', 'config.json');
  if (!(await fileExists(cfgPath))) return false;
  const cur = await readJsonSafe<Record<string, unknown>>(cfgPath);
  if (!cur) return false;
  const next = {
    ...cur,
    author: BUNDLED_MOD_AUTHOR,
    ...(modConfig.language ? { language: modConfig.language } : {}),
    avatar_height_px: modConfig.avatar_height_px,
    lookahead_sec: modConfig.lookahead_sec,
    warning_cooldown_sec: modConfig.warning_cooldown_sec,
    local_gameplay_cues: modConfig.local_gameplay_cues,
    local_reaction_bubbles: modConfig.local_reaction_bubbles,
    play_mode: modConfig.play_mode,
    autopilot_risk_accepted: modConfig.autopilot_risk_accepted,
    autopilot_dynamic_fx: modConfig.autopilot_dynamic_fx,
    autopilot_follow_head: modConfig.autopilot_follow_head,
    autopilot_auto_start: modConfig.autopilot_auto_start,
  };
  await writeFile(cfgPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return true;
}

export async function syncGameDiskLines(
  gameDir: string | null,
  lineBank: LineBank,
): Promise<boolean> {
  if (!gameDir || !isValidDancingLineDir(gameDir)) return false;
  const dlDir = join(gameDir, 'dl_companion');
  if (!(await fileExists(dlDir))) return false;
  await writeFile(join(dlDir, 'lines.json'), `${JSON.stringify(lineBank, null, 2)}\n`, 'utf8');
  return true;
}

export async function resolveAndOpenSpritesDir(opts: {
  packageDir: string;
  configuredDir?: string;
  deps?: SteamDetectDeps;
  lang?: 'zh' | 'en';
}): Promise<{ ok: boolean; dir: string; message: string }> {
  const isEn = opts.lang === 'en';
  const langTag: 'zh' | 'en' = isEn ? 'en' : 'zh';
  const status = await inspectInstallStatus(opts.packageDir, opts.configuredDir, opts.deps, langTag);
  let targetDir: string;
  if (status.gameDir && isValidDancingLineDir(status.gameDir)) {
    const dlDir = join(status.gameDir, 'dl_companion');
    const spritesDir = join(dlDir, 'sprites');
    if (existsSync(dlDir)) {
      await mkdir(join(spritesDir, 'expressions'), { recursive: true });
      targetDir = spritesDir;
    } else {
      targetDir = status.gameDir;
    }
  } else {
    targetDir = bundledModPaths(opts.packageDir).spritesDir;
  }

  const openFn =
    opts.deps?.openFolder ??
    (async (dir: string) => {
      if (process.platform === 'win32') {
        await execFileAsync('explorer.exe', [dir], { windowsHide: false });
      } else if (process.platform === 'darwin') {
        await execFileAsync('open', [dir]);
      } else {
        await execFileAsync('xdg-open', [dir]);
      }
    });

  try {
    await openFn(targetDir);
    return {
      ok: true,
      dir: targetDir,
      message: isEn ? `Opened sprites folder: ${targetDir}` : `已打开立绘目录：${targetDir}`,
    };
  } catch (err) {
    // explorer.exe often exits with code 1 even after opening the Explorer window successfully
    const code = (err as { code?: unknown })?.code;
    if (process.platform === 'win32' && code === 1) {
      return {
        ok: true,
        dir: targetDir,
        message: isEn ? `Opened sprites folder: ${targetDir}` : `已打开立绘目录：${targetDir}`,
      };
    }
    return {
      ok: false,
      dir: targetDir,
      message: isEn
        ? `Failed to open folder: ${err instanceof Error ? err.message : String(err)}`
        : `打开目录失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
