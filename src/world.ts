import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Language } from 'cortico/core/language.ts';
import type {
  DescribeText,
  EventDescribe,
  ToolDef,
  ToolSpec,
  World,
  WorldHost,
  WorldStreamSocket,
  WorldWebUiDecl,
} from 'cortico/core/types.ts';
import { nowIso } from 'cortico/core/util.ts';
import { describeTools, type WorldContext } from 'cortico/world.ts';
import { DancingLineBridgeServer } from './bridge.ts';
import { getDancingLineConfigGroup, modConfigPatchFrom, type DancingLineConfig } from './config.ts';
import {
  BUNDLED_MOD_AUTHOR,
  BUNDLED_MOD_VERSION,
  inspectInstallStatus,
  installMod,
  resolveAndOpenSpritesDir,
  restoreBundledSprites,
  syncGameDiskConfig,
  syncGameDiskLines,
  uninstallMod,
  type SteamDetectDeps,
} from './installer.ts';
import {
  buildAiLinesBrief,
  createCustomPresetId,
  extractLineBankFromModelOutput,
  getPresetLines,
  isBuiltinPreset,
  listAllPresets,
  loadPersistedLines,
  normalizeLineBank,
  normalizePresetId,
  savePersistedLines,
} from './lines.ts';
import {
  PlaybookStore,
  annotateCrashOnPlaybook,
  createPlaybookRevisionRecord,
  findNearestStepForCrash,
  formatIntelText,
  formatStepWindow,
  getActiveSteps,
  patchPlaybookRevision,
  playbookMarkdownPath,
  type StepOverrideInput,
} from './playbook.ts';
import type {
  AutopilotPanelStatus,
  CompanionMood,
  CustomLinePreset,
  DriftAnalysisReport,
  ExecControlAction,
  GameStateSnapshot,
  InstallStatus,
  LevelCatalogEntry,
  LevelHistoryStats,
  LevelIntelSnapshot,
  LineBank,
  LinePresetId,
  ModEventMessage,
  PanelSnapshot,
  PlayMode,
  PlaybookAction,
  PlaybookRecord,
  SessionTrackerState,
} from './protocol.ts';

const MAX_RECENT_EVENTS = 25;
const HISTORY_LIMIT = 40;
const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const EXTENSION_ROOT = resolve(SRC_DIR, '..');
const ENV_PROMPT_FILE = join(SRC_DIR, 'ENV_PROMPT.md');

export const DL_TOOL_SPECS: readonly ToolSpec[] = [
  {
    name: 'dl_status',
    description: 'Inspect mod install, WS link, current run state, autopilot status, and recent level history.',
    parameters: { type: 'object', additionalProperties: false, properties: {}, required: [] },
    tags: ['read'],
  },
  {
    name: 'dl_say',
    description: 'Show a short speech bubble (<36 chars) and optional mood portrait in-game.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: { type: 'string', description: 'Short bubble text.' },
        duration_sec: { type: 'number', minimum: 1, maximum: 10, description: 'Seconds visible (default 4.2).' },
        mood: { type: 'string', enum: ['normal', 'focus', 'happy', 'celebrate', 'sad', 'shock'] },
      },
      required: ['text'],
    },
    tags: ['act'],
  },
  {
    name: 'dl_set_lines',
    description: 'Switch line preset, patch cue lines, or save/update as a custom preset.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        preset: { type: 'string', description: 'Built-in (companion_neutral/companion_en/coach/chill/minimal/silent) or custom preset ID.' },
        custom_preset_name: { type: 'string', description: 'Optional name to save/update the resulting cue lines as a player custom preset.' },
        default_lines: { type: 'object', description: 'Partial companion-mode lines override.' },
        autopilot_lines: { type: 'object', description: 'Partial autopilot-mode lines override.' },
        level_key: { type: 'string', description: 'Level key for per-level override.' },
        level_lines: { type: 'object', description: 'Per-level lines/percents override.' },
      },
      required: [],
    },
    tags: ['act'],
  },
  {
    name: 'dl_catalog',
    description: 'List discovered Dancing Line levels with unlock, clear, perfect, best %, diamonds, crowns, duration.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        filter: { type: 'string', enum: ['all', 'unlocked', 'uncompleted', 'imperfect', 'played'], description: 'Default: unlocked.' },
      },
      required: [],
    },
    tags: ['read'],
  },
  {
    name: 'dl_set_mode',
    description: 'Switch companion/autopilot BEFORE run start. Autopilot requires user confirmation (risk_acknowledged=true).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: { type: 'string', enum: ['companion', 'autopilot'] },
        risk_acknowledged: { type: 'boolean', description: 'True ONLY after user confirmed save-write & cheat risks.' },
      },
      required: ['mode'],
    },
    tags: ['act'],
  },
  {
    name: 'dl_read_intel',
    description: 'Inspect compact level intel or a local time window around crashes/missed diamonds (v1 auto-generates on enter; avoid scanning the full chart).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        level: { type: 'string', description: 'Optional level key (works even after exiting to menu).' },
        center_time: { type: 'number', description: 'Recommended: inspect +/-window_sec around a crash or missed-diamond time.' },
        window_sec: { type: 'number', minimum: 1, maximum: 15, description: 'Half-window seconds when center_time is set (default 5).' },
        start_step: { type: 'integer', minimum: 1, description: '1-based click index (default 1).' },
        limit: { type: 'integer', minimum: 10, maximum: 80, description: 'Page size (default 30, max 80).' },
      },
      required: [],
    },
    tags: ['read'],
  },
  {
    name: 'dl_write_playbook',
    description: 'Rebuild/override Playbook manually for active level (v1 auto-drafts from HintTapField on first enter).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        summary: { type: 'string', description: 'Short revision note.' },
        use_reference_draft: { type: 'boolean', description: 'Rebuild [time]->Tap draft from HintTapField guide timeline.' },
        overrides: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              step_id: { type: 'integer' },
              target_time: { type: 'number' },
              new_time: { type: 'number' },
              delta_sec: { type: 'number' },
              action: { type: 'string', enum: ['tap', 'pause'] },
              note: { type: 'string' },
            },
          },
        },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              time: { type: 'number' },
              action: { type: 'string', enum: ['tap', 'pause'] },
              note: { type: 'string' },
            },
            required: ['time'],
          },
        },
      },
      required: ['summary'],
    },
    tags: ['act'],
  },
  {
    name: 'dl_patch_playbook',
    description: 'Patch Playbook steps (shift time, insert_steps for missing turns, remove_step_ids for extra/fake turns); works even after exiting if level is passed.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        level: { type: 'string', description: 'Optional level key when patching after exiting to menu.' },
        summary: { type: 'string', description: 'Fix note.' },
        reason: { type: 'string', description: 'Optional cause detail.' },
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              step_id: { type: 'integer' },
              target_time: { type: 'number' },
              new_time: { type: 'number' },
              delta_sec: { type: 'number' },
              action: { type: 'string', enum: ['tap', 'pause'] },
              note: { type: 'string' },
            },
          },
        },
        insert_steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              time: { type: 'number' },
              action: { type: 'string', enum: ['tap', 'pause'] },
              note: { type: 'string' },
            },
            required: ['time'],
          },
        },
        remove_step_ids: { type: 'array', items: { type: 'integer' } },
      },
      required: ['summary'],
    },
    tags: ['act'],
  },
  {
    name: 'dl_exec_control',
    description: 'Send start/pause/resume/retry/exit_to_menu under Autopilot one-life policy (revive disabled), retry cap, and clear-stop gate.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['start', 'pause', 'resume', 'revive', 'retry', 'exit_to_menu'] },
        reason: { type: 'string' },
        player_confirmed: { type: 'boolean', description: 'True on start when autoStart is off and user ordered launch.' },
      },
      required: ['action'],
    },
    tags: ['act'],
  },
];

export const DL_TOOL_SUMMARIES: Record<string, DescribeText> = {
  dl_status: { zh: '查看 Mod 状态、进度与战绩。', en: 'Check Mod install, link, state, and history.' },
  dl_say: { zh: '发送游戏内短气泡与表情。', en: 'Show an in-game bubble and mood.' },
  dl_set_lines: { zh: '切换台词预设或写自定义台词。', en: 'Switch preset or save custom cue lines.' },
  dl_catalog: { zh: '读取歌单解锁与通关进度。', en: 'List catalog levels and progress.' },
  dl_set_mode: { zh: '开跑前切换手操/实验性代玩模式。', en: 'Switch manual/experimental autopilot mode.' },
  dl_read_intel: { zh: '仅按时间窗查看局部引导拍点与断裂。', en: 'Inspect local guide window and breaks.' },
  dl_write_playbook: { zh: '重建/覆盖秘籍（进关默认自动生成v1）。', en: 'Rebuild Playbook (v1 auto-drafts on enter).' },
  dl_patch_playbook: { zh: '微调、插入或删减局部秘籍拍点。', en: 'Shift, insert, or remove Playbook steps.' },
  dl_exec_control: { zh: '一命代玩控制（禁revive，守上限与通关即停）。', en: 'Send one-life run control under guardrails.' },
};

export const DL_DESCRIBE_EVENTS: readonly EventDescribe[] = [
  { type: 'dancingline.level.cleared', description: 'Flushed on level clear with % / diamonds / crowns; includes missed-diamond divergence windows if not full-diamond.', trigger: 'flush' },
  { type: 'dancingline.session.summary', description: 'Flushed on unfinished exit summarizing attempts, revives, best %, crashes, missed diamonds.', trigger: 'flush' },
  { type: 'dancingline.autopilot.briefing', description: 'Compact 1-line Autopilot enter notice after auto-drafting/loading Playbook.', trigger: 'flush' },
  { type: 'dancingline.autopilot.crashed', description: 'Flushed on Autopilot crash with reason, drift root-cause, spatial break/unscripted flags, and local step window.', trigger: 'flush' },
  { type: 'dancingline.autopilot.status', description: 'Reserved Autopilot status channel (kept quiet during runs to minimize tokens).', trigger: 'piggyback' },
  { type: 'dancingline.lines.request', description: 'Flushed when user clicks AI Generate Cue Lines in WebUI; companion creates multi-line cue pack via dl_set_lines.', trigger: 'flush' },
];

function formatDeathReason(reason?: string, killSound?: unknown): string {
  const r = (reason ?? '').toLowerCase();
  const ks = typeof killSound === 'string' ? killSound.toUpperCase() : '';
  if (r === 'water' || ks === 'WATER') return '落水（WATER）';
  if (r === 'hit_obstacle' || ks === 'HIT') return '撞击障碍/墙体（HIT）';
  if (r === 'fall') return '跌落悬崖/掉出赛道（FALL）';
  if (r === 'hazard' || ks === 'NONE') return '触发判定区/机关失误（NONE）';
  return ks && ks !== 'UNKNOWN' ? `路线偏移失误（${ks}）` : '路线偏移失误（UNKNOWN）';
}

interface ResolvedDriftDiagnosis {
  rootCauseStepId?: number;
  rootCauseTime?: number;
  rootCauseOffset?: number;
  rootCauseDtMs?: number;
  maxDriftOffset?: number;
  maxDriftTime?: number;
  hasCoordinateBreak: boolean;
  spatialAnomalyNote: string;
  driftNote: string;
}

function resolveDriftDiagnosis(drift?: DriftAnalysisReport, playbook?: PlaybookRecord | null): ResolvedDriftDiagnosis {
  if (!drift) return { hasCoordinateBreak: false, spatialAnomalyNote: '', driftNote: '' };
  const steps = playbook ? getActiveSteps(playbook) : [];
  let rootStepId: number | undefined;
  let rootTime: number | undefined;
  if (drift.first_drift_pb_idx !== undefined && drift.first_drift_pb_idx >= 0) {
    rootStepId = drift.first_drift_pb_idx + 1;
    rootTime = steps[drift.first_drift_pb_idx]?.time ?? drift.first_drift_time;
  } else if (drift.first_drift_time !== undefined && steps.length > 0) {
    const nearest = findNearestStepForCrash(steps, drift.first_drift_time);
    if (nearest) {
      rootStepId = nearest.id;
      rootTime = nearest.time;
    }
  } else if (drift.first_drift_step && drift.first_drift_step > 0) {
    rootStepId = drift.first_drift_step;
    rootTime = drift.first_drift_time;
  }

  const parts: string[] = [];
  if (rootStepId !== undefined && drift.first_drift_time !== undefined) {
    const dtMs = drift.first_drift_dt_ms;
    const timingHint =
      dtMs !== undefined && Math.abs(dtMs) >= 12
        ? `（比内置引导${dtMs >= 0 ? '晚' : '早'} ${Math.abs(Math.round(dtMs))}ms`
        : '';
    const offHint =
      drift.first_drift_offset !== undefined
        ? `${timingHint ? '、' : '（'}偏移 ${drift.first_drift_offset.toFixed(2)} 身位`
        : '';
    const closeParen = timingHint || offHint ? '）' : '';
    parts.push(
      `引导线首偏根因：秘籍步骤 #${rootStepId} @ ${(rootTime ?? drift.first_drift_time).toFixed(2)}s${timingHint}${offHint}${closeParen}`,
    );
  }
  if (drift.max_drift_offset !== undefined && drift.max_drift_offset >= 0.35) {
    const maxAt = drift.max_drift_time !== undefined ? ` @ ${drift.max_drift_time.toFixed(2)}s` : '';
    parts.push(`峰值偏移 ${drift.max_drift_offset.toFixed(2)} 身位${maxAt}`);
  }
  if (drift.hotspots && drift.hotspots.length > 0) {
    const topSpots = drift.hotspots
      .slice(0, 3)
      .map((hs) => {
        const sNum = hs.pb_idx !== undefined && hs.pb_idx >= 0 ? hs.pb_idx + 1 : hs.step;
        return `#${sNum}@${hs.time.toFixed(2)}s(${hs.offset.toFixed(2)}u)`;
      })
      .join('、');
    parts.push(`热点 ${topSpots}`);
  }

  const anomalyParts: string[] = [];
  const hasCoordFallback = Boolean(drift.spatial_fallbacks?.some((f) => f.reason === 'coord_break' || f.reason === 'no_guide'));
  const hasJumpBreaks = Boolean(drift.jump_breaks && drift.jump_breaks.length > 0);
  if (drift.spatial_fallbacks && drift.spatial_fallbacks.length > 0) {
    const fbDesc = drift.spatial_fallbacks
      .slice(-3)
      .map((f) => {
        const sid = f.pb_idx >= 0 ? `#${f.pb_idx + 1}` : `#${f.step}`;
        const tag = f.reason === 'coord_break' ? '坐标脱离' : f.reason === 'no_guide' ? '无匹配引导点' : 'clamp兜底';
        const metrics = `${f.dist_xz >= 0 ? `d=${f.dist_xz.toFixed(1)}` : ''}${Math.abs(f.dy) >= 0.3 ? `,dy=${f.dy.toFixed(1)}` : ''}`;
        return `${sid}@${f.time.toFixed(2)}s[${tag}${metrics ? `(${metrics})` : ''}]`;
      })
      .join('、');
    anomalyParts.push(`空间退化${drift.fallback_count ?? drift.spatial_fallbacks.length}次:${fbDesc}`);
  }
  if (drift.jump_breaks && drift.jump_breaks.length > 0) {
    const jbDesc = drift.jump_breaks
      .slice(0, 3)
      .map((b) => `#${b.gp_idx + 1}@${b.time.toFixed(2)}s(dy=${b.dy.toFixed(1)},d=${b.dist.toFixed(1)})`)
      .join('、');
    anomalyParts.push(`引导坐标断裂(${drift.guide_break_count ?? drift.jump_breaks.length}处):${jbDesc}`);
  }
  if (drift.unscripted_turns && drift.unscripted_turns.length > 0) {
    anomalyParts.push(
      `未在秘籍内转向(${drift.unscripted_count ?? drift.unscripted_turns.length}次):${drift.unscripted_turns.map((t) => `${t.toFixed(2)}s`).join(',')}`,
    );
  }
  const spatialAnomalyNote = anomalyParts.length > 0 ? `；⚠️ ${anomalyParts.join('；')}` : '';

  return {
    ...(rootStepId !== undefined ? { rootCauseStepId: rootStepId } : {}),
    ...(rootTime !== undefined || drift.first_drift_time !== undefined
      ? { rootCauseTime: rootTime ?? drift.first_drift_time }
      : {}),
    ...(drift.first_drift_offset !== undefined ? { rootCauseOffset: drift.first_drift_offset } : {}),
    ...(drift.first_drift_dt_ms !== undefined ? { rootCauseDtMs: drift.first_drift_dt_ms } : {}),
    ...(drift.max_drift_offset !== undefined ? { maxDriftOffset: drift.max_drift_offset } : {}),
    ...(drift.max_drift_time !== undefined ? { maxDriftTime: drift.max_drift_time } : {}),
    hasCoordinateBreak: hasCoordFallback || hasJumpBreaks,
    spatialAnomalyNote,
    driftNote: parts.length > 0 ? `；${parts.join('，')}` : '',
  };
}

export const DL_DESCRIBE_TOOLS = describeTools(DL_TOOL_SPECS, DL_TOOL_SUMMARIES);

export interface DancingLineWorldDeps {
  steamDeps?: SteamDetectDeps;
  extensionDir?: string;
}

export class DancingLineWorld implements World {
  readonly id = 'dancingline';

  private readonly ctx: WorldContext<DancingLineConfig>;
  private readonly deps: DancingLineWorldDeps;
  private readonly extensionDir: string;
  private readonly linesFile: string;
  private readonly historyFile: string;
  private readonly catalogFile: string;
  private readonly playbooks: PlaybookStore;

  private host: WorldHost | null = null;
  private bridge: DancingLineBridgeServer | null = null;
  private configWatchTimer: ReturnType<typeof setInterval> | null = null;
  private sockets = new Set<WorldStreamSocket>();

  private modVersion: string | null = null;
  private gameState: GameStateSnapshot | null = null;
  private session: SessionTrackerState | null = null;
  private currentIntel: LevelIntelSnapshot | null = null;
  private lastIntelByLevel = new Map<string, LevelIntelSnapshot>();
  private lastAutopilotLevelKey: string | null = null;
  private activePlaybook: PlaybookRecord | null = null;
  private consecutiveAutoRetries = 0;
  private continuousClearsInSession = 0;
  private repeatedCrashSpotCount = 0;
  private lastCrashBucket: string | null = null;
  private recentEvents: Array<{ ts: number; kind: string; text: string }> = [];
  private history = new Map<string, LevelHistoryStats>();
  private catalog: LevelCatalogEntry[] = [];

  private linesCustomized = false;
  private customPresets: CustomLinePreset[] = [];
  private lineBank: LineBank;
  private lastInstall: InstallStatus | null = null;
  private loadedFromDisk = false;
  private lastConfigSignature = '';
  private lastHotPreset: LinePresetId;
  private lastAcceptedPlayMode: PlayMode = 'companion';
  private lastUiLanguage: 'zh' | 'en' = 'zh';

  constructor(ctx: WorldContext<DancingLineConfig>, deps: DancingLineWorldDeps = {}) {
    this.ctx = ctx;
    this.deps = deps;
    this.extensionDir = deps.extensionDir ?? EXTENSION_ROOT;
    this.linesFile = join(ctx.dataDir, 'dancingline-lines.json');
    this.historyFile = join(ctx.dataDir, 'dancingline-history.json');
    this.catalogFile = join(ctx.dataDir, 'dancingline-catalog.json');
    this.playbooks = new PlaybookStore(ctx.dataDir);
    this.lastHotPreset = normalizePresetId(ctx.cfg.linePreset);
    this.lastAcceptedPlayMode =
      ctx.cfg.playMode === 'autopilot' && ctx.cfg.autopilotRiskAccepted ? 'autopilot' : 'companion';
    this.lineBank = getPresetLines(this.lastHotPreset);
  }

  private uiLang(): 'zh' | 'en' {
    return this.lastUiLanguage;
  }

  private resolvedModLang(): 'zh' | 'en' {
    const ml = this.ctx.cfg.modLanguage;
    return ml === 'zh' || ml === 'en' ? ml : this.lastUiLanguage;
  }

  private effectiveLineBank(): LineBank {
    const presetId = normalizePresetId(this.ctx.cfg.linePreset);
    if (!this.linesCustomized && this.resolvedModLang() === 'en' && presetId === 'companion_neutral') {
      return getPresetLines('companion_en', this.customPresets);
    }
    return this.lineBank;
  }

  private captureConfigSignature(): string {
    const c = this.ctx.cfg;
    return JSON.stringify([
      c.gameDir,
      c.modLanguage ?? 'auto',
      c.linePreset,
      c.avatarHeightPx,
      c.lookaheadSec,
      c.warningCooldownSec,
      c.localGameplayCues,
      c.localReactionBubbles,
      c.playMode,
      c.autopilotRiskAccepted,
      c.autopilotDynamicFx,
      c.autopilotFollowHead,
      c.autopilotAutoStart,
      c.autopilotMaxRetries,
      c.allowContinuousAutopilot,
    ]);
  }

  private getAutopilotStatus(): AutopilotPanelStatus {
    const riskAccepted = Boolean(this.ctx.cfg.autopilotRiskAccepted);
    const configuredMode: PlayMode = this.ctx.cfg.playMode === 'autopilot' && riskAccepted ? 'autopilot' : 'companion';
    const g = this.gameState;
    // Only lock mode switching while an active run is in progress ('playing').
    // In menu, pre-start ready, post-crash modal, or post-clear modal, users can freely switch back to manual!
    const modeLocked = Boolean(
      g
        ? g.in_level && g.phase === 'playing'
        : this.session && this.session.attempts > 0 && !this.session.cleared,
    );
    const effectiveMode: PlayMode = modeLocked ? (g?.play_mode ?? configuredMode) : configuredMode;
    return {
      playMode: configuredMode,
      effectiveMode,
      riskAccepted,
      modeLocked,
      lockReason: modeLocked
        ? (this.lastUiLanguage === 'en'
          ? 'Active run in progress: Play Mode is locked until you exit to menu or finish the run.'
          : '当前关卡正在奔跑中，游玩模式已锁定；退回选关或结束本把后即可自由切换。')
        : null,
      dynamicFx: this.ctx.cfg.autopilotDynamicFx !== false,
      followHead: this.ctx.cfg.autopilotFollowHead !== false,
      autoStart: Boolean(this.ctx.cfg.autopilotAutoStart),
      maxRetries: Math.min(15, Math.max(0, Math.round(this.ctx.cfg.autopilotMaxRetries ?? 5))),
      allowContinuous: Boolean(this.ctx.cfg.allowContinuousAutopilot),
      canStart: Boolean(g?.can_start),
      scriptReady: Boolean(g?.script_ready ?? (this.activePlaybook && getActiveSteps(this.activePlaybook).length > 0)),
      scriptRevision: g?.script_revision ?? this.activePlaybook?.currentRevision ?? 0,
      waitingScript: Boolean(g?.waiting_script),
      consecutiveAutoRetries: this.consecutiveAutoRetries,
      continuousClearsInSession: this.continuousClearsInSession,
    };
  }

  private async syncConfigPatchNow(): Promise<InstallStatus> {
    this.lastConfigSignature = this.captureConfigSignature();
    const patch = modConfigPatchFrom(this.ctx.cfg, this.resolvedModLang());
    const install = await this.refreshInstall();
    await syncGameDiskConfig(install.gameDir, patch);
    this.bridge?.sendConfig(patch);
    return install;
  }

  private async ensureDiskLoaded(): Promise<void> {
    if (this.loadedFromDisk) return;
    this.loadedFromDisk = true;
    await this.playbooks.ensureLoaded();
    const cfgPreset = normalizePresetId(this.ctx.cfg.linePreset);
    if (this.ctx.cfg.linePreset === 'yunhui') {
      this.ctx.persist({ linePreset: cfgPreset });
    }
    const savedLines = await loadPersistedLines(this.linesFile, cfgPreset);
    this.customPresets = savedLines.customPresets;
    this.linesCustomized = savedLines.customized;
    this.lineBank = savedLines.lines;
    this.lastHotPreset = savedLines.preset;

    try {
      const raw = await readFile(this.historyFile, 'utf8');
      const parsed = JSON.parse(raw) as LevelHistoryStats[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.level === 'string') {
            const mode: PlayMode = item.playMode === 'autopilot' ? 'autopilot' : 'companion';
            this.history.set(`${item.level}::${mode}`, { ...item, playMode: mode });
          }
        }
      }
    } catch {
      // Fresh history
    }

    try {
      const rawCat = await readFile(this.catalogFile, 'utf8');
      const parsedCat = JSON.parse(rawCat) as LevelCatalogEntry[];
      if (Array.isArray(parsedCat)) {
        this.catalog = parsedCat.filter((c) => c && typeof c.level === 'string');
      }
    } catch {
      // Fresh catalog
    }
  }

  private async saveCatalog(): Promise<void> {
    await mkdir(dirname(this.catalogFile), { recursive: true });
    await writeFile(this.catalogFile, `${JSON.stringify(this.catalog, null, 2)}\n`, 'utf8');
  }

  private async saveHistory(): Promise<void> {
    const sorted = this.getSortedHistory().slice(0, HISTORY_LIMIT);
    await mkdir(dirname(this.historyFile), { recursive: true });
    await writeFile(this.historyFile, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
  }

  private getSortedHistory(): LevelHistoryStats[] {
    return [...this.history.values()].sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  }

  private recordRecent(kind: string, text: string): void {
    this.recentEvents.push({ ts: Date.now(), kind, text });
    if (this.recentEvents.length > MAX_RECENT_EVENTS) {
      this.recentEvents.splice(0, this.recentEvents.length - MAX_RECENT_EVENTS);
    }
  }

  private pushPlaybookToMod(record: PlaybookRecord): boolean {
    if (!this.bridge?.connected) return false;
    const steps = getActiveSteps(record);
    return this.bridge.sendScript({
      level: record.level,
      revision: record.currentRevision,
      script_ready: steps.length > 0,
      on_crash: 'stop',
      max_revives: 3,
      steps: steps.map((s) => ({
        time: s.time,
        action: s.action,
        ...(s.note ? { note: s.note } : {}),
      })),
    });
  }

  private async emitAutopilotBriefingForIntel(
    intel: LevelIntelSnapshot,
    record: PlaybookRecord | null,
    autoDrafted: boolean,
  ): Promise<void> {
    const autoStart = Boolean(this.ctx.cfg.autopilotAutoStart);
    const cpSummary = intel.checkpoints.length > 0 ? `${intel.checkpoints.length}个` : '无';
    const breakBadge = intel.guideBreakCount ? `·断裂${intel.guideBreakCount}处` : '';
    const steps = getActiveSteps(record);

    let briefingText: string;
    if (record && steps.length > 0) {
      const originLabel = autoDrafted ? '已按内置引导线自动生成并下发' : '已加载本地';
      briefingText =
        `[Autopilot进关]《${intel.levelTitle}》(${intel.level}) ${originLabel}秘籍 v${record.currentRevision}` +
        `(${steps.length}拍/${intel.durationSec.toFixed(1)}s${breakBadge}·${intel.totalDiamonds}钻·存档:${cpSummary}·错${record.mistakes.length}` +
        `${record.clearedWithRevision ? `·曾通v${record.clearedWithRevision}` : ''})。` +
        (autoStart
          ? '状态=autoStart开启（选皮后自动启动）。'
          : '状态=autoStart关闭（已解锁等待启动）。');
    } else {
      briefingText =
        `[Autopilot进关]《${intel.levelTitle}》(${intel.level}) 暂无可用引导拍点。`;
    }

    void this.host?.pushEvent(
      {
        type: 'dancingline.autopilot.briefing',
        ts: nowIso(this.ctx.timezone),
        source: this.id,
        senderKey: `dancingline.${intel.level}`,
        text: briefingText,
        meta: {
          playMode: 'autopilot',
          level: intel.level,
          levelTitle: intel.levelTitle,
          hasExistingPlaybook: Boolean(record),
          autoDrafted,
          revision: record?.currentRevision ?? 0,
          autoStart,
          clicks: intel.clicks,
          guideBreakCount: intel.guideBreakCount ?? 0,
          checkpoints: intel.checkpoints,
          durationSec: intel.durationSec,
        },
      },
      { trigger: 'flush' },
    );
  }

  private async prepareAutopilotPlaybookForIntel(
    intel: LevelIntelSnapshot,
    emitBriefing = true,
  ): Promise<PlaybookRecord | null> {
    let record = await this.playbooks.get(intel.level);
    let autoDrafted = false;
    const intelLastTime = intel.clickTimes.length > 0 ? intel.clickTimes[intel.clickTimes.length - 1] : 0;
    const existingSteps = record ? getActiveSteps(record) : [];
    const existingLastTime = existingSteps.length > 0 ? existingSteps[existingSteps.length - 1].time : 0;
    const isStaleTruncated =
      Boolean(record) &&
      !record!.clearedWithRevision &&
      intel.clickTimes.length >= existingSteps.length + 12 &&
      existingLastTime + 5.0 < intelLastTime;

    if ((!record || isStaleTruncated) && intel.clickTimes.length > 0) {
      const autoV1 = createPlaybookRevisionRecord(isStaleTruncated ? record : null, intel, {
        author: 'auto_draft',
        useReferenceDraft: true,
        summary: isStaleTruncated
          ? `检测到旧秘籍截断(${existingSteps.length}拍@${existingLastTime.toFixed(1)}s)，已按全量引导线自动补全(${intel.clickTimes.length}拍@${intelLastTime.toFixed(1)}s)`
          : `初次进关自动按内置引导线生成 v1（${intel.clickTimes.length} 拍）`,
      });
      record = await this.playbooks.save(autoV1);
      autoDrafted = true;
      this.recordRecent(
        'playbook.written',
        isStaleTruncated
          ? `已自动补全《${intel.levelTitle}》截断秘籍 v${record.currentRevision}（${getActiveSteps(record).length} 拍）`
          : `已自动按引导线生成《${intel.levelTitle}》秘籍 v1（${getActiveSteps(record).length} 拍）`,
      );
    }
    if (this.currentIntel?.level !== intel.level) return record;
    this.activePlaybook = record;
    if (record) {
      this.pushPlaybookToMod(record);
      if (!autoDrafted) {
        this.recordRecent(
          'playbook.loaded',
          `已自动载入《${intel.levelTitle}》本地秘籍 v${record.currentRevision}（${getActiveSteps(record).length} 拍）`,
        );
      }
    }
    this.broadcastPanelSnapshot();
    if (emitBriefing) {
      await this.emitAutopilotBriefingForIntel(intel, record, autoDrafted);
    }
    return record;
  }

  private async syncLevelPlaybookOnEnter(evt: Extract<ModEventMessage, { type: 'level.enter' }>): Promise<void> {
    if (!this.currentIntel || this.currentIntel.level !== evt.level) return;
    const intel = this.currentIntel;
    const runMode = evt.play_mode ?? this.getAutopilotStatus().effectiveMode;
    if (runMode === 'autopilot') {
      await this.prepareAutopilotPlaybookForIntel(intel, true);
      return;
    }
    const record = await this.playbooks.get(intel.level);
    if (this.currentIntel?.level !== intel.level) return;
    this.activePlaybook = record;
    if (record) {
      this.pushPlaybookToMod(record);
      this.recordRecent(
        'playbook.loaded',
        `已自动载入《${intel.levelTitle}》本地秘籍 v${record.currentRevision}（${getActiveSteps(record).length} 拍）`,
      );
    }
    this.broadcastPanelSnapshot();
  }

  private async persistAutopilotCrashOnPlaybook(record: PlaybookRecord): Promise<void> {
    try {
      await this.playbooks.save(record);
      this.broadcastPanelSnapshot();
    } catch {
      // ignore disk race on crash logging
    }
  }

  private async markPlaybookCleared(level: string, revision: number): Promise<void> {
    const cur = (await this.playbooks.get(level)) ?? this.activePlaybook;
    if (!cur || cur.level !== level) return;
    const next: PlaybookRecord = {
      ...cur,
      clearedWithRevision: revision,
      updatedAt: Date.now(),
    };
    this.activePlaybook = await this.playbooks.save(next);
    this.broadcastPanelSnapshot();
  }

  private getOrCreateHistory(level: string, levelTitle: string, playMode: PlayMode = 'companion'): LevelHistoryStats {
    const key = level || levelTitle || 'Unknown';
    const mode: PlayMode = playMode === 'autopilot' ? 'autopilot' : 'companion';
    const mapKey = `${key}::${mode}`;
    let entry = this.history.get(mapKey);
    if (!entry) {
      entry = {
        level: key,
        levelTitle: levelTitle || key,
        playMode: mode,
        plays: 0,
        clears: 0,
        bestPercent: 0,
        bestDiamonds: 0,
        totalDiamonds: 0,
        bestCrowns: 0,
        totalCrashes: 0,
        lastCrashPercents: [],
        lastPlayedAt: Date.now(),
      };
      this.history.set(mapKey, entry);
    } else if (levelTitle) {
      entry.levelTitle = levelTitle;
    }
    return entry;
  }

  private async refreshInstall(): Promise<InstallStatus> {
    this.lastInstall = await inspectInstallStatus(
      this.extensionDir,
      this.ctx.cfg.gameDir,
      this.deps.steamDeps,
      this.uiLang(),
    );
    return this.lastInstall;
  }

  private buildSnapshot(install: InstallStatus): PanelSnapshot {
    return {
      author: BUNDLED_MOD_AUTHOR,
      connected: this.bridge?.connected ?? false,
      modVersion: this.modVersion,
      discoveryFile: this.bridge?.discoveryFile ?? this.ctx.cfg.bridgeFile,
      install,
      config: {
        gameDir: this.ctx.cfg.gameDir,
        modLanguage: this.ctx.cfg.modLanguage ?? 'auto',
        linePreset: normalizePresetId(this.lastHotPreset || this.ctx.cfg.linePreset),
        avatarHeightPx: this.ctx.cfg.avatarHeightPx,
        lookaheadSec: this.ctx.cfg.lookaheadSec,
        warningCooldownSec: this.ctx.cfg.warningCooldownSec,
        localGameplayCues: this.ctx.cfg.localGameplayCues,
        localReactionBubbles: this.ctx.cfg.localReactionBubbles,
        playMode: this.ctx.cfg.playMode ?? 'companion',
        autopilotRiskAccepted: Boolean(this.ctx.cfg.autopilotRiskAccepted),
        autopilotDynamicFx: this.ctx.cfg.autopilotDynamicFx !== false,
        autopilotFollowHead: this.ctx.cfg.autopilotFollowHead !== false,
        autopilotAutoStart: Boolean(this.ctx.cfg.autopilotAutoStart),
        autopilotMaxRetries: Math.min(15, Math.max(0, Math.round(this.ctx.cfg.autopilotMaxRetries ?? 5))),
        allowContinuousAutopilot: Boolean(this.ctx.cfg.allowContinuousAutopilot),
      },
      autopilot: this.getAutopilotStatus(),
      game: this.gameState,
      session: this.session,
      activeIntel: this.currentIntel,
      activePlaybook: this.activePlaybook,
      playbooks: this.playbooks.listSummaries(),
      lines: this.lineBank,
      presets: listAllPresets(this.customPresets, this.uiLang()),
      history: this.getSortedHistory().slice(0, 25),
      catalog: this.catalog,
      recentEvents: [...this.recentEvents].reverse(),
      canGenerateAiLines: Boolean(this.host),
    };
  }

  private broadcastPanelSnapshot(install?: InstallStatus): void {
    if (this.sockets.size === 0) return;
    const resolvedInstall = install ?? this.lastInstall;
    if (!resolvedInstall) {
      void this.refreshInstall().then((st) => this.broadcastPanelSnapshot(st));
      return;
    }
    const payload = JSON.stringify({
      type: 'snapshot',
      snapshot: this.buildSnapshot(resolvedInstall),
    });
    for (const sock of this.sockets) {
      sock.send(payload);
    }
  }

  async start(host: WorldHost): Promise<void> {
    this.host = host;
    await this.ensureDiskLoaded();
    await this.refreshInstall();
    this.lastConfigSignature = this.captureConfigSignature();

    const bridge = new DancingLineBridgeServer(this.ctx.cfg.bridgeFile, {
      log: (line) => host.log.info(`[dancingline] ${line}`),
      onHello: (version) => {
        this.modVersion = version;
        this.recordRecent(
          'bridge.hello',
          this.uiLang() === 'en' ? `Game connected (Companion Mod v${version})` : `游戏已连接（Companion Mod v${version}）`,
        );
        host.log.info(`[dancingline] game connected (mod v${version})`);
        const patch = modConfigPatchFrom(this.ctx.cfg, this.resolvedModLang());
        bridge.sendConfig(patch);
        bridge.sendLines(this.effectiveLineBank());
        if (this.activePlaybook) {
          this.pushPlaybookToMod(this.activePlaybook);
        }
        bridge.requestState();
        this.broadcastPanelSnapshot();
      },
      onState: (state) => {
        this.gameState = state;
        this.broadcastPanelSnapshot();
      },
      onCatalog: (levels) => {
        if (levels.length > 0) {
          this.catalog = levels;
          void this.saveCatalog().catch(() => undefined);
          this.recordRecent('level.catalog', `同步全曲目清单（共 ${levels.length} 关，已解锁 ${levels.filter((l) => l.unlocked).length} 关）`);
          this.broadcastPanelSnapshot();
        }
      },
      onEvent: (event) => {
        this.handleModEvent(event);
      },
      onDisconnect: () => {
        this.modVersion = null;
        this.gameState = null;
        this.recordRecent('bridge.disconnect', '游戏连接已断开');
        void this.finalizeActiveSessionOnDisconnect();
        this.broadcastPanelSnapshot();
      },
    });

    this.bridge = bridge;
    await bridge.start();

    this.configWatchTimer = setInterval(() => {
      void this.checkHotConfigChanges();
    }, 1500);
    this.configWatchTimer.unref();

    this.broadcastPanelSnapshot();
  }

  private async checkHotConfigChanges(): Promise<void> {
    const sig = this.captureConfigSignature();
    if (sig === this.lastConfigSignature) return;

    const ap = this.getAutopilotStatus();
    const wantMode: PlayMode =
      this.ctx.cfg.playMode === 'autopilot' && this.ctx.cfg.autopilotRiskAccepted ? 'autopilot' : 'companion';

    if (this.ctx.cfg.playMode === 'autopilot' && !this.ctx.cfg.autopilotRiskAccepted) {
      this.ctx.persist({ playMode: 'companion' });
      this.recordRecent('mode.blocked', '未确认代玩风险声明，已阻止通过设置启用伴侣代玩模式');
    } else if (wantMode !== this.lastAcceptedPlayMode) {
      if (ap.modeLocked) {
        this.ctx.persist({ playMode: this.lastAcceptedPlayMode });
        this.recordRecent('mode.blocked', '局内模式已锁定，退回选关前不可切换游玩模式');
      } else {
        this.lastAcceptedPlayMode = wantMode;
        if (this.gameState && (!this.gameState.in_level || this.gameState.phase !== 'playing')) {
          this.gameState = {
            ...this.gameState,
            play_mode: wantMode,
            mode_locked: false,
          };
        }
        this.recordRecent(
          'mode.changed',
          wantMode === 'autopilot' ? '设置已切换为【伴侣自己玩（Autopilot）】' : '设置已切回【陪玩模式】',
        );
      }
    }

    this.lastConfigSignature = this.captureConfigSignature();

    const patch = modConfigPatchFrom(this.ctx.cfg, this.resolvedModLang());
    const install = await this.refreshInstall();
    await syncGameDiskConfig(install.gameDir, patch);
    this.bridge?.sendConfig(patch);

    const cfgPreset = normalizePresetId(this.ctx.cfg.linePreset);
    if (cfgPreset !== this.lastHotPreset) {
      this.lastHotPreset = cfgPreset;
      this.linesCustomized = false;
      this.lineBank = getPresetLines(cfgPreset, this.customPresets);
      await savePersistedLines(this.linesFile, {
        customized: false,
        preset: cfgPreset,
        lines: this.lineBank,
        customPresets: this.customPresets,
      });
      await syncGameDiskLines(install.gameDir, this.lineBank);
      this.bridge?.sendLines(this.lineBank);
      this.recordRecent(
        'lines.preset',
        this.uiLang() === 'en' ? `Preset switched via config to ${cfgPreset}` : `配置变更切换台词预设为 ${cfgPreset}`,
      );
    }

    this.broadcastPanelSnapshot(install);
  }

  private async finalizeActiveSessionOnDisconnect(): Promise<void> {
    if (!this.session) return;
    if (!this.session.cleared && (this.session.attempts > 0 || this.session.crashes.length > 0)) {
      this.flushSessionSummary(this.session, '游戏退出关闭');
    }
    this.session = null;
    await this.saveHistory();
  }

  private handleModEvent(evt: ModEventMessage): void {
    switch (evt.type) {
      case 'companion.ready': {
        this.recordRecent('companion.ready', `游戏内伴侣初始化就绪（v${evt.version}）`);
        break;
      }
      case 'level.enter': {
        if (
          this.session &&
          this.session.level !== evt.level &&
          !this.session.cleared &&
          (this.session.attempts > 0 || this.session.revives > 0 || this.session.crashes.length > 0 || this.session.missedDiamonds.length > 0)
        ) {
          this.flushSessionSummary(this.session, '切换新关卡');
        }
        const runMode: PlayMode = evt.play_mode ?? this.getAutopilotStatus().effectiveMode;
        this.consecutiveAutoRetries = 0;
        this.repeatedCrashSpotCount = 0;
        this.lastCrashBucket = null;
        this.lastAutopilotLevelKey = evt.level;
        this.currentIntel = {
          level: evt.level,
          levelTitle: evt.level_title || evt.level,
          ...(evt.remix_title ? { remixTitle: evt.remix_title } : {}),
          ...(evt.is_remix !== undefined ? { isRemix: evt.is_remix } : {}),
          clicks: evt.clicks,
          bursts: evt.bursts,
          straights: evt.straights,
          durationSec: evt.duration_sec ?? 0,
          totalDiamonds: evt.total_diamonds ?? 0,
          ...(evt.level_speed !== undefined ? { levelSpeed: evt.level_speed } : {}),
          ...(evt.guide_points !== undefined ? { guidePoints: evt.guide_points } : {}),
          ...(evt.guide_break_count !== undefined ? { guideBreakCount: evt.guide_break_count } : {}),
          ...(Array.isArray(evt.guide_breaks) ? { guideBreaks: evt.guide_breaks } : {}),
          clickTimes: Array.isArray(evt.click_times) ? evt.click_times : [],
          diamondTimes: Array.isArray(evt.diamond_times) ? evt.diamond_times : [],
          checkpoints: Array.isArray(evt.checkpoints) ? evt.checkpoints : [],
          burstRanges: Array.isArray(evt.burst_ranges) ? evt.burst_ranges : [],
          straightRanges: Array.isArray(evt.straight_ranges) ? evt.straight_ranges : [],
          capturedAt: Date.now(),
        };
        this.lastIntelByLevel.set(evt.level, this.currentIntel);
        if (this.lastIntelByLevel.size > 12) {
          const oldestKey = this.lastIntelByLevel.keys().next().value;
          if (oldestKey) this.lastIntelByLevel.delete(oldestKey);
        }
        this.activePlaybook = null;
        this.session = {
          level: evt.level,
          levelTitle: evt.level_title || evt.level,
          playMode: runMode,
          enteredAt: Date.now(),
          attempts: 0,
          revives: 0,
          cleared: false,
          bestPercent: 0,
          bestTime: 0,
          diamondsCollectedMax: 0,
          totalDiamonds: evt.total_diamonds ?? 0,
          crownsMax: 0,
          crashes: [],
          missedDiamonds: [],
        };
        const h = this.getOrCreateHistory(evt.level, evt.level_title, runMode);
        if (evt.total_diamonds && evt.total_diamonds > h.totalDiamonds) {
          h.totalDiamonds = evt.total_diamonds;
        }
        h.lastPlayedAt = Date.now();
        this.recordRecent(
          'level.enter',
          `进入关卡《${evt.level_title || evt.level}》（${evt.clicks} 拍，${evt.bursts} 处连点，${evt.total_diamonds ?? '?'} 钻）`,
        );
        void this.syncLevelPlaybookOnEnter(evt);
        break;
      }
      case 'level.start': {
        const modeTag = evt.play_mode ?? this.getAutopilotStatus().effectiveMode;
        if (!this.session || this.session.level !== evt.level) {
          this.session = {
            level: evt.level,
            levelTitle: evt.level_title || evt.level,
            playMode: modeTag,
            enteredAt: Date.now(),
            attempts: evt.attempt,
            revives: 0,
            cleared: false,
            bestPercent: 0,
            bestTime: 0,
            diamondsCollectedMax: 0,
            totalDiamonds: 0,
            crownsMax: 0,
            crashes: [],
            missedDiamonds: [],
          };
        } else {
          this.session.attempts = Math.max(this.session.attempts + 1, evt.attempt || 1);
          this.session.playMode = modeTag;
          this.session.cleared = false;
        }
        const h = this.getOrCreateHistory(evt.level, evt.level_title, modeTag);
        h.lastPlayedAt = Date.now();
        // Keep mid-run starts quiet from LLM context; record locally for UI/history only
        this.recordRecent(
          'level.start',
          `[${modeTag === 'autopilot' ? '伴侣代玩' : '陪玩'}] 开始《${evt.level_title || evt.level}》第 ${this.session.attempts} 次尝试`,
        );
        break;
      }
      case 'level.revive': {
        if (!this.session || this.session.level !== evt.level) {
          this.session = {
            level: evt.level,
            levelTitle: evt.level_title || evt.level,
            playMode: this.getAutopilotStatus().effectiveMode,
            enteredAt: Date.now(),
            attempts: Math.max(1, evt.attempt || 1),
            revives: evt.revives || 1,
            cleared: false,
            bestPercent: evt.percent,
            bestTime: evt.time,
            diamondsCollectedMax: evt.diamonds,
            totalDiamonds: 0,
            crownsMax: evt.crowns,
            crashes: [],
            missedDiamonds: [],
          };
        } else {
          this.session.revives = Math.max(this.session.revives + 1, evt.revives || 1);
          this.session.cleared = false;
        }
        this.recordRecent(
          'level.revive',
          `存档点复活 #${this.session.revives}（${evt.percent}%，保留 ${evt.diamonds} 钻 ${evt.crowns}/3 皇冠）`,
        );
        break;
      }
      case 'diamond.collected': {
        if (this.session) {
          this.session.diamondsCollectedMax = Math.max(this.session.diamondsCollectedMax, evt.diamonds);
          this.session.bestPercent = Math.max(this.session.bestPercent, evt.percent);
        }
        const diaMode: PlayMode = this.session?.playMode ?? this.getAutopilotStatus().effectiveMode;
        const h = this.getOrCreateHistory(evt.level, evt.level, diaMode);
        h.bestDiamonds = Math.max(h.bestDiamonds, evt.diamonds);
        this.recordRecent('diamond.collected', `拿到钻石第 ${evt.diamonds} 颗（${evt.percent}%）`);
        break;
      }
      case 'diamond.missed': {
        if (this.session) {
          const segmentKey = Math.max(1, this.session.attempts) * 1000 + this.session.revives;
          const dup = this.session.missedDiamonds.some(
            (d) => d.attempt === segmentKey && d.diamond_idx === evt.diamond_idx,
          );
          if (!dup) {
            this.session.missedDiamonds.push({
              attempt: segmentKey,
              diamond_idx: evt.diamond_idx,
              percent: evt.percent,
              time: evt.time,
            });
          }
        }
        const missDistNote = evt.min_dist !== undefined && evt.min_dist >= 0 ? `（最近距 ${evt.min_dist.toFixed(2)}u）` : '';
        this.recordRecent('diamond.missed', `在 ${evt.percent}% 漏掉第 ${evt.diamond_idx + 1} 颗钻石${missDistNote}`);
        break;
      }
      case 'crown.collected': {
        if (this.session) {
          this.session.crownsMax = Math.max(this.session.crownsMax, evt.crowns);
          this.session.bestPercent = Math.max(this.session.bestPercent, evt.percent);
        }
        this.recordRecent('crown.collected', `本轮拿到皇冠 ${evt.crowns}/3（${evt.percent}%）`);
        break;
      }
      case 'player.crash': {
        const runMode: PlayMode = evt.play_mode ?? this.session?.playMode ?? this.getAutopilotStatus().effectiveMode;
        const s = this.session ?? {
          level: evt.level,
          levelTitle: evt.level_title || evt.level,
          playMode: runMode,
          enteredAt: Date.now(),
          attempts: 1,
          revives: evt.revives ?? 0,
          cleared: false,
          bestPercent: 0,
          bestTime: 0,
          diamondsCollectedMax: 0,
          totalDiamonds: evt.total_diamonds ?? 0,
          crownsMax: evt.crowns ?? 0,
          crashes: [],
          missedDiamonds: [],
        };
        this.session = s;
        s.playMode = runMode;
        s.attempts = Math.max(1, evt.attempt ?? s.attempts);
        if (evt.revives !== undefined) s.revives = Math.max(s.revives, evt.revives);
        if (evt.total_diamonds && evt.total_diamonds > s.totalDiamonds) s.totalDiamonds = evt.total_diamonds;
        s.bestPercent = Math.max(s.bestPercent, evt.percent);
        s.bestTime = Math.max(s.bestTime, evt.time);
        s.diamondsCollectedMax = Math.max(s.diamondsCollectedMax, evt.diamonds);
        if (typeof evt.crowns === 'number') s.crownsMax = Math.max(s.crownsMax, evt.crowns);
        const killSoundStr = typeof evt.kill_sound === 'string' ? evt.kill_sound : undefined;
        s.crashes.push({
          attempt: s.attempts,
          percent: evt.percent,
          time: evt.time,
          reason: evt.reason || 'mistake',
          ...(killSoundStr ? { kill_sound: killSoundStr } : {}),
          diamonds: evt.diamonds,
        });

        const h = this.getOrCreateHistory(evt.level, evt.level_title, runMode);
        h.totalCrashes += 1;
        h.bestPercent = Math.max(h.bestPercent, evt.percent);
        h.bestDiamonds = Math.max(h.bestDiamonds, evt.diamonds);
        h.lastCrashPercents = [evt.percent, ...h.lastCrashPercents].slice(0, 6);
        h.lastPlayedAt = Date.now();
        void this.saveHistory();

        const reasonLabel = formatDeathReason(evt.reason, evt.kill_sound);
        if (runMode === 'autopilot') {
          this.consecutiveAutoRetries += 1;
          this.lastAutopilotLevelKey = evt.level;
          const spotBucket = `${evt.level}:${Math.round(evt.percent / 2) * 2}`;
          this.repeatedCrashSpotCount = spotBucket === this.lastCrashBucket ? this.repeatedCrashSpotCount + 1 : 1;
          this.lastCrashBucket = spotBucket;

          const maxRetries = Math.min(15, Math.max(0, Math.round(this.ctx.cfg.autopilotMaxRetries ?? 5)));
          const overLimit = this.consecutiveAutoRetries > maxRetries;
          const diag = resolveDriftDiagnosis(evt.drift, this.activePlaybook);
          const curSteps = this.activePlaybook && this.activePlaybook.level === evt.level
            ? getActiveSteps(this.activePlaybook)
            : [];
          let failedStepNote = '';
          let failedStepId: number | undefined;
          let failedStepTime: number | undefined;
          if (curSteps.length > 0 && this.activePlaybook) {
            const nearest = findNearestStepForCrash(curSteps, evt.time);
            if (nearest) {
              failedStepId = nearest.id;
              failedStepTime = nearest.time;
              failedStepNote = `；近点#${nearest.id}@${nearest.time.toFixed(2)}s`;
            }
            this.activePlaybook = annotateCrashOnPlaybook(this.activePlaybook, {
              attempt: s.attempts,
              time: evt.time,
              percent: evt.percent,
              reason: reasonLabel,
              ...(killSoundStr ? { killSound: killSoundStr } : {}),
              ...(diag.rootCauseStepId !== undefined ? { rootCauseStepId: diag.rootCauseStepId } : {}),
              ...(diag.rootCauseTime !== undefined ? { rootCauseTime: diag.rootCauseTime } : {}),
              ...(diag.rootCauseOffset !== undefined ? { rootCauseOffset: diag.rootCauseOffset } : {}),
              ...(diag.rootCauseDtMs !== undefined ? { rootCauseDtMs: diag.rootCauseDtMs } : {}),
            });
            void this.persistAutopilotCrashOnPlaybook(this.activePlaybook);
          }

          const crashWin = formatStepWindow(curSteps, evt.time, 3.5, 1.2, 10);
          const rootWin =
            diag.rootCauseTime !== undefined && Math.abs(diag.rootCauseTime - evt.time) > 4.0
              ? formatStepWindow(curSteps, diag.rootCauseTime, 2.5, 1.5, 8)
              : '';
          const localWinText = [crashWin, rootWin].filter(Boolean).join(' | ');
          const needExtraHelp =
            diag.hasCoordinateBreak || (evt.drift?.unscripted_count ?? 0) > 0 || this.repeatedCrashSpotCount >= 2;
          const allOpeningMismatch =
            diag.hasCoordinateBreak &&
            (evt.drift?.matched_turns ?? 0) === 0 &&
            (evt.drift?.fallback_count ?? 0) >= 2;

          const patchFocusText =
            diag.rootCauseStepId !== undefined
              ? `先核查首偏#${diag.rootCauseStepId}(${(diag.rootCauseTime ?? evt.time).toFixed(2)}s)与${evt.time.toFixed(2)}s附近是否多拍/少拍/偏移`
              : `核查${evt.time.toFixed(2)}s附近拍点`;

          const guideMismatchNotice = allOpeningMismatch
            ? `（matched_turns=0 且连续 coord_break=${evt.drift?.fallback_count ?? 0}次，内置引导线与实景轨迹未发生匹配）`
            : '';

          const statusTag = overLimit
            ? ` [连败上限已触发：${this.consecutiveAutoRetries}/${maxRetries}，自动重跑停用]`
            : needExtraHelp
              ? ` [连败 ${this.consecutiveAutoRetries}/${maxRetries}${this.repeatedCrashSpotCount >= 2 ? ` · 同点连撞${this.repeatedCrashSpotCount}次` : ''} · 存在空间异常/未脚本转向]${guideMismatchNotice}`
              : ` [连败 ${this.consecutiveAutoRetries}/${maxRetries} · autoStart=${this.ctx.cfg.autopilotAutoStart ? '开' : '关'} · 核查 ${patchFocusText}]`;

          const title = evt.level_title || s.levelTitle || evt.level;
          const totalD = s.totalDiamonds || evt.total_diamonds || 0;
          const dStr = totalD > 0 ? `${evt.diamonds}/${totalD}` : `${evt.diamonds}`;
          const cStr = typeof evt.crowns === 'number' ? `${evt.crowns}/3` : `${s.crownsMax}/3`;
          const missNote =
            s.missedDiamonds.length > 0
              ? `，漏钻${s.missedDiamonds.length}(${s.missedDiamonds.slice(-3).map((m) => `#${m.diamond_idx + 1}@${m.percent}%`).join(',')})`
              : '';
          this.recordRecent(
            'player.crash',
            `[代玩失败] 《${title}》${evt.percent}%（${evt.time.toFixed(1)}s）· ${reasonLabel}${diag.rootCauseStepId ? ` · 根因#${diag.rootCauseStepId}` : ''}${diag.hasCoordinateBreak ? ' · 坐标断裂' : ''} · ${dStr} 钻 · ${cStr} 冠`,
          );
          void this.host?.pushEvent(
            {
              type: 'dancingline.autopilot.crashed',
              ts: nowIso(this.ctx.timezone),
              source: this.id,
              senderKey: `dancingline.${evt.level}`,
              text:
                `[Autopilot失败]《${title}》一命第${s.attempts}次 @ ${evt.percent}% (${evt.time.toFixed(1)}s) | ${reasonLabel}` +
                ` | 钻${dStr} 冠${cStr}${missNote}${failedStepNote}${diag.driftNote}${diag.spatialAnomalyNote}` +
                `${localWinText ? ` | ${localWinText}` : ''}。${statusTag}`,
              meta: {
                level: evt.level,
                levelTitle: title,
                playMode: 'autopilot',
                attempt: s.attempts,
                revives: s.revives,
                percent: evt.percent,
                time: evt.time,
                reason: evt.reason || 'mistake',
                killSound: killSoundStr ?? 'unknown',
                reasonLabel,
                diamonds: evt.diamonds,
                totalDiamonds: totalD,
                crowns: typeof evt.crowns === 'number' ? evt.crowns : s.crownsMax,
                missedDiamonds: s.missedDiamonds.length,
                ...(failedStepId !== undefined ? { failedStepId, failedStepTime } : {}),
                ...(diag.rootCauseStepId !== undefined
                  ? {
                      rootCauseStepId: diag.rootCauseStepId,
                      rootCauseTime: diag.rootCauseTime,
                      rootCauseOffset: diag.rootCauseOffset,
                    }
                  : {}),
                ...(evt.drift ? { driftAnalysis: evt.drift } : {}),
                consecutiveAutoRetries: this.consecutiveAutoRetries,
                maxRetries,
                overRetryLimit: overLimit,
              },
            },
            { trigger: 'flush' },
          );
        } else {
          // Companion mode: stay quiet on crash/retry ("失败后玩家选择重开的话，桌宠不说话")
          this.recordRecent(
            'player.crash',
            `在 ${evt.percent}%（${evt.time.toFixed(1)}s）${reasonLabel}（${evt.diamonds} 钻，静默记录）`,
          );
        }
        break;
      }
      case 'level.complete': {
        if (this.session && this.session.level === evt.level && this.session.cleared) {
          return;
        }
        const s = this.session;
        const attempts = Math.max(s?.attempts ?? 0, evt.attempt || 1);
        const revives = Math.max(s?.revives ?? 0, evt.revives ?? 0);
        const totalDiamonds = Math.max(s?.totalDiamonds ?? 0, evt.total_diamonds ?? 0);
        const diamonds = evt.diamonds;
        const crowns = Math.min(3, Math.max(0, evt.crowns));
        const crashesBeforeClear = s?.crashes ?? [];
        const rawSessionMisses = s?.missedDiamonds ?? [];
        const driftMisses = evt.drift?.missed_diamonds ?? [];
        const mergedMisses: Array<{ idx: number; percent?: number; time: number; minDist?: number }> = rawSessionMisses.map((m) => ({
          idx: m.diamond_idx,
          percent: m.percent,
          time: m.time,
        }));
        for (const dm of driftMisses) {
          if (!mergedMisses.some((x) => x.idx === dm.idx && Math.abs(x.time - dm.time) <= 1.2)) {
            mergedMisses.push({ idx: dm.idx, time: dm.time, minDist: dm.min_dist });
          }
        }
        mergedMisses.sort((a, b) => a.time - b.time);
        const missedCount = mergedMisses.length;
        const missedAny = missedCount > 0 || (totalDiamonds > 0 && diamonds < totalDiamonds);

        if (s && s.level === evt.level) {
          s.cleared = true;
          s.attempts = attempts;
          s.revives = revives;
          s.bestPercent = Math.max(s.bestPercent, evt.percent, 100);
          s.bestTime = Math.max(s.bestTime, evt.time);
          s.diamondsCollectedMax = Math.max(s.diamondsCollectedMax, diamonds);
          s.totalDiamonds = totalDiamonds;
          s.crownsMax = Math.max(s.crownsMax, crowns);
        }

        const runMode: PlayMode = evt.play_mode ?? s?.playMode ?? this.getAutopilotStatus().effectiveMode;
        const h = this.getOrCreateHistory(evt.level, evt.level_title, runMode);
        h.clears += 1;
        h.bestPercent = 100;
        h.bestDiamonds = Math.max(h.bestDiamonds, diamonds);
        if (totalDiamonds > h.totalDiamonds) h.totalDiamonds = totalDiamonds;
        h.bestCrowns = Math.max(h.bestCrowns, crowns);
        h.lastPlayedAt = Date.now();
        void this.saveHistory();

        const title = evt.level_title || evt.level;
        const diamondStr = totalDiamonds > 0 ? `${diamonds}/${totalDiamonds}` : `${diamonds}`;
        const perfectNote = totalDiamonds > 0 && diamonds >= totalDiamonds && crowns >= 3 && crashesBeforeClear.length === 0 && revives === 0
          ? '满钻满皇冠零失误完美通关'
          : totalDiamonds > 0 && diamonds >= totalDiamonds && crowns >= 3
            ? '全钻石+全皇冠收集通关'
            : '通关';

        const crashSummary = crashesBeforeClear.length > 0
          ? `；累计失误 ${crashesBeforeClear.length} 次（卡点：${crashesBeforeClear.map((c) => `${c.percent}%/${formatDeathReason(c.reason, c.kill_sound)}`).join('、')}）`
          : '';
        const reviveSummary = revives > 0 ? `，途中存档点复活 ${revives} 次` : '';
        const missSummary = missedCount > 0
          ? `；漏钻 ${missedCount} 颗（${mergedMisses
              .slice(0, 6)
              .map((m) => `#${m.idx + 1}@${m.percent !== undefined ? `${m.percent}%/` : ''}${m.time.toFixed(1)}s${m.minDist !== undefined && m.minDist >= 0 ? `(距${m.minDist.toFixed(1)}u)` : ''}`)
              .join('、')}）`
          : missedAny
            ? `；最终收钻 ${diamondStr}（有漏钻，请按未收钻石时间段排查）`
            : '';

        const curSteps = this.activePlaybook && this.activePlaybook.level === evt.level
          ? getActiveSteps(this.activePlaybook)
          : [];
        const clearDiag = resolveDriftDiagnosis(evt.drift, this.activePlaybook);
        const driftedDuringRun =
          (evt.drift?.first_drift_offset ?? 0) >= 0.45 ||
          (evt.drift?.max_drift_offset ?? 0) >= 0.65 ||
          (evt.drift?.fallback_count ?? 0) > 0;
        const offGuideMisses = mergedMisses.filter((m) => m.minDist !== undefined && m.minDist >= 3.0);
        const onGuideMisses = mergedMisses.filter((m) => m.minDist === undefined || m.minDist < 3.0);
        const allMissesOffGuide =
          mergedMisses.length > 0 && offGuideMisses.length === mergedMisses.length && !driftedDuringRun;

        let missWindowNote = '';
        if (runMode === 'autopilot' && missedAny) {
          if (allMissesOffGuide) {
            missWindowNote =
              ` | 【引导线范围限制】本局无明显偏移且全部漏钻点距官方引导线 >= 3.0u（如《田野》离线钻石），循内置引导线无法顺路拾取（同理多结局分支如《战殇》亦不在引导线内）。`;
          } else if (curSteps.length > 0) {
            const winTargets = onGuideMisses.length > 0 ? onGuideMisses : mergedMisses;
            const missTimes = winTargets
              .filter((m) => m.time > 0)
              .slice(0, 2)
              .map((m) => m.time);
            const wins = missTimes.map((t) => formatStepWindow(curSteps, t, 3.0, 1.5, 8)).filter(Boolean);
            if (wins.length > 0) {
              missWindowNote = ` | 漏钻前局部拍点(${wins.join(' ; ')})`;
            }
            if (offGuideMisses.length > 0) {
              missWindowNote += `；${offGuideMisses.map((m) => `#${m.idx + 1}(距引导线${m.minDist!.toFixed(1)}u)`).join('、')} >= 3.0u（引导线外）`;
            }
            if (onGuideMisses.length > 0 || driftedDuringRun) {
              missWindowNote += `；贴线区存在漏钻/偏航（支持 level="${evt.level}" 局部修谱）`;
            }
          }
        }

        this.consecutiveAutoRetries = 0;
        this.repeatedCrashSpotCount = 0;
        this.lastCrashBucket = null;
        if (runMode === 'autopilot') {
          this.continuousClearsInSession += 1;
        }
        if (this.activePlaybook && this.activePlaybook.level === evt.level) {
          void this.markPlaybookCleared(evt.level, this.activePlaybook.currentRevision);
        }
        const allowContinuous = Boolean(this.ctx.cfg.allowContinuousAutopilot);
        const modeDesc =
          runMode === 'autopilot'
            ? ` | 模式=Autopilot(${allowContinuous ? '允许连续推关' : '通关即停手保护'})`
            : ' | 模式=陪玩手操';

        const eventText =
          `${runMode === 'autopilot' ? '[Autopilot通关]' : '[通关]'}《${title}》(${perfectNote})：` +
          `${evt.percent}% · ${evt.time.toFixed(1)}s · 钻${diamondStr} · 净皇冠${crowns}/3 · 尝试${attempts}次${reviveSummary}${crashSummary}${missSummary}${clearDiag.driftNote}${clearDiag.spatialAnomalyNote}${missWindowNote}${modeDesc}。`;

        this.recordRecent(
          'level.complete',
          `[${runMode === 'autopilot' ? '伴侣代玩' : '手操'}] 通关《${title}》${diamondStr} 钻 ${crowns}/3 皇冠（复活 ${revives} 次）`,
        );
        void this.host?.pushEvent(
          {
            type: 'dancingline.level.cleared',
            ts: nowIso(this.ctx.timezone),
            source: this.id,
            senderKey: `dancingline.${evt.level}`,
            text: eventText,
            meta: {
              level: evt.level,
              levelTitle: title,
              playMode: runMode,
              percent: evt.percent,
              time: evt.time,
              diamonds,
              totalDiamonds,
              crowns,
              attempts,
              revives,
              crashes: crashesBeforeClear.length,
              missedDiamonds: missedAny ? Math.max(missedCount, Math.max(0, totalDiamonds - diamonds)) : 0,
              missedPoints: mergedMisses,
              ...(evt.drift ? { driftAnalysis: evt.drift } : {}),
            },
          },
          { trigger: 'flush' },
        );
        break;
      }
      case 'level.exit': {
        const s = this.session;
        this.session = null;
        this.currentIntel = null;
        this.activePlaybook = null;
        this.lastAutopilotLevelKey = evt.level || this.lastAutopilotLevelKey;
        this.consecutiveAutoRetries = 0;
        this.repeatedCrashSpotCount = 0;
        this.lastCrashBucket = null;
        if (!s) {
          this.recordRecent('level.exit', `退回选关（${evt.level}）`);
          break;
        }
        if (s.cleared) {
          this.recordRecent('level.exit', `通关《${s.levelTitle}》后返回选关`);
          break;
        }
        if (s.attempts > 0 || s.revives > 0 || s.crashes.length > 0 || s.missedDiamonds.length > 0) {
          this.flushSessionSummary(s, '主动退回关卡选择页');
          void this.saveHistory();
        } else {
          this.recordRecent('level.exit', `退出预览《${s.levelTitle}》（未实际开跑）`);
        }
        break;
      }
    }

    this.broadcastPanelSnapshot();
  }

  private flushSessionSummary(s: SessionTrackerState, exitReason: string): void {
    const restarts = Math.max(0, s.attempts - 1);
    const crashPoints =
      s.crashes.length > 0
        ? s.crashes
            .slice(-10)
            .map((c) => `${c.percent}% (${c.time.toFixed(1)}s, ${formatDeathReason(c.reason, c.kill_sound)})`)
            .join('、')
        : '无失误记录';
    const missPoints =
      s.missedDiamonds.length > 0
        ? `漏吃钻石 ${s.missedDiamonds.length} 次（位于 ${s.missedDiamonds
            .slice(-8)
            .map((d) => `#${d.diamond_idx + 1}@${d.percent}%`)
            .join('、')}）`
        : '无漏钻记录';
    const diamondStr = s.totalDiamonds > 0 ? `${s.diamondsCollectedMax}/${s.totalDiamonds}` : `${s.diamondsCollectedMax}`;

    const runMode: PlayMode = s.playMode ?? this.getAutopilotStatus().effectiveMode;
    const summaryText =
      `${runMode === 'autopilot' ? '[Autopilot退出未通]' : '[结算未通]'}《${s.levelTitle}》(${exitReason})：` +
      `尝试${s.attempts}次(中途重开 ${restarts} 次)、复活${s.revives}次、最高${s.bestPercent}% (${s.bestTime.toFixed(1)}s)、` +
      `最高${diamondStr}钻、皇冠${s.crownsMax}/3、失误${s.crashes.length}次(${crashPoints})、${missPoints}。`;

    this.recordRecent(
      'session.summary',
      `结算《${s.levelTitle}》[${runMode === 'autopilot' ? '代玩' : '陪玩'}]：尝试 ${s.attempts} 次、复活 ${s.revives} 次，最高 ${s.bestPercent}%`,
    );

    void this.host?.pushEvent(
      {
        type: 'dancingline.session.summary',
        ts: nowIso(this.ctx.timezone),
        source: this.id,
        senderKey: `dancingline.${s.level}`,
        text: summaryText,
        meta: {
          level: s.level,
          levelTitle: s.levelTitle,
          playMode: runMode,
          attempts: s.attempts,
          restarts,
          revives: s.revives,
          bestPercent: s.bestPercent,
          bestTime: s.bestTime,
          diamondsCollectedMax: s.diamondsCollectedMax,
          totalDiamonds: s.totalDiamonds,
          crownsMax: s.crownsMax,
          crashes: s.crashes,
          missedDiamonds: s.missedDiamonds,
        },
      },
      { trigger: 'flush' },
    );
  }

  async stop(): Promise<void> {
    if (this.configWatchTimer) {
      clearInterval(this.configWatchTimer);
      this.configWatchTimer = null;
    }
    for (const sock of this.sockets) {
      sock.close('world stopped');
    }
    this.sockets.clear();

    if (this.bridge) {
      await this.bridge.stop();
      this.bridge = null;
    }
    await this.saveHistory().catch(() => undefined);
    this.host = null;
    this.gameState = null;
    this.modVersion = null;
  }

  envPromptVars(): Record<string, string> | null {
    const installNote = this.lastInstall
      ? `Mod=${this.lastInstall.status}`
      : 'Mod=unknown';

    const ap = this.getAutopilotStatus();
    const apExtra = ap.effectiveMode === 'autopilot'
      ? `(自发=${ap.autoStart ? '开' : '关'},连败=${ap.consecutiveAutoRetries}/${ap.maxRetries},秘籍=${ap.scriptReady ? `v${ap.scriptRevision}` : '无'},连推=${ap.allowContinuous ? '开' : '停'})`
      : '';
    const modeTag = `模式=${ap.effectiveMode}${ap.modeLocked ? '[锁]' : ''}${apExtra}`;

    let stateBlock: string;
    if (!this.bridge?.connected) {
      stateBlock = `[DL状态] ${installNote} | ${modeTag} | 离线`;
    } else if (!this.gameState || !this.gameState.in_level) {
      stateBlock = `[DL状态] 在线v${this.modVersion ?? BUNDLED_MOD_VERSION} | ${modeTag} | 选关菜单`;
    } else {
      const g = this.gameState;
      const revives = this.session?.revives ?? g.revives ?? 0;
      const crashes = this.session?.crashes.length ? ` 失误${this.session.crashes.length}[${this.session.crashes.slice(-4).map((c) => `${c.percent}%`).join(',')}]` : '';
      const misses = this.session?.missedDiamonds.length ? ` 漏钻${this.session.missedDiamonds.length}[${this.session.missedDiamonds.slice(-4).map((d) => `${d.percent}%`).join(',')}]` : '';
      stateBlock = `[DL状态] 在线v${this.modVersion ?? BUNDLED_MOD_VERSION} | ${modeTag} | 《${g.level_title || g.level}》 ${g.phase} ${g.percent}%(${g.time.toFixed(1)}s) 钻${g.diamonds}/${g.total_diamonds || '?'} 冠${g.crowns}/3 试${g.attempts} 复${revives}${crashes}${misses}`;
    }

    const catalogNote = this.catalog.length > 0
      ? `\n[歌单] 共${this.catalog.length}关/解锁${this.catalog.filter((c) => c.unlocked).length}/通${this.catalog.filter((c) => c.completed).length}/完美${this.catalog.filter((c) => c.perfect).length}(明细调dl_catalog)`
      : '';

    const recentHistory = this.getSortedHistory().slice(0, 5);
    const historyBlock = (recentHistory.length > 0
      ? '[战绩]\n' +
        recentHistory
          .map((h) => {
            const d = h.totalDiamonds > 0 ? `${h.bestDiamonds}/${h.totalDiamonds}` : `${h.bestDiamonds}`;
            const crashes = h.lastCrashPercents.length > 0 ? ` 错[${h.lastCrashPercents.slice(0, 4).join(',')}%]` : '';
            const modeTagStr = h.playMode === 'autopilot' ? '代玩' : '手操';
            return `- [${modeTagStr}]《${h.levelTitle}》(${h.level}) ${h.plays}局/${h.clears}通 ${h.bestPercent}% ${d}钻 ${h.bestCrowns}/3冠${crashes}`;
          })
          .join('\n')
      : '[战绩] 暂无记录') + catalogNote;

    return {
      'dancingline.state': stateBlock,
      'dancingline.history': historyBlock,
    };
  }

  tools(): ToolDef[] {
    return [
      this.makeStatusTool(),
      this.makeSayTool(),
      this.makeSetLinesTool(),
      this.makeCatalogTool(),
      this.makeSetModeTool(),
      this.makeReadIntelTool(),
      this.makeWritePlaybookTool(),
      this.makePatchPlaybookTool(),
      this.makeExecControlTool(),
    ];
  }

  private makeStatusTool(): ToolDef {
    const spec = DL_TOOL_SPECS[0]!;
    return {
      ...spec,
      handler: async () => {
        await this.ensureDiskLoaded();
        const install = await this.refreshInstall();
        return JSON.stringify({
          connected: this.bridge?.connected ?? false,
          modVersion: this.modVersion,
          install: {
            status: install.status,
            gameDir: install.gameDir,
            gameRunning: install.gameRunning,
            note: install.note,
          },
          game: this.gameState,
          session: this.session,
          catalogSummary: {
            total: this.catalog.length,
            unlocked: this.catalog.filter((c) => c.unlocked).length,
            completed: this.catalog.filter((c) => c.completed).length,
            perfect: this.catalog.filter((c) => c.perfect).length,
          },
          autopilot: this.getAutopilotStatus(),
          history: this.getSortedHistory().slice(0, 8),
        });
      },
    };
  }

  private async applyPlayModeChange(mode: PlayMode, acceptRisk = false): Promise<{ ok: boolean; message: string }> {
    const isEn = this.lastUiLanguage === 'en';
    const status = this.getAutopilotStatus();
    if (status.modeLocked) {
      return {
        ok: false,
        message:
          status.lockReason ??
          (isEn
            ? 'Active run in progress: Play Mode is locked. Pause and exit to menu first.'
            : '当前关卡已开始，游玩模式已锁定；须先暂停并退回选关界面后再变更。'),
      };
    }

    if (mode === 'autopilot') {
      const consented = Boolean(this.ctx.cfg.autopilotRiskAccepted || acceptRisk);
      if (!consented) {
        return {
          ok: false,
          message: isEn
            ? 'Save & cheat risk unconfirmed: Autopilot directly modifies local & Steam saves. Confirm risk first.'
            : '未确认存档污染与作弊风险：开启【伴侣自己玩（Autopilot）】会直接写入并污染本地/Steam存档，且在一定程度上视为作弊行为。请确认风险后再开启。',
        };
      }
      this.ctx.persist({ playMode: 'autopilot', autopilotRiskAccepted: true });
      this.lastAcceptedPlayMode = 'autopilot';
      this.recordRecent(
        'mode.changed',
        isEn
          ? 'Enabled Companion Autopilot [Beta] (saves count; locked during runs)'
          : '已启用【伴侣自己玩（Autopilot）】（会正常写入存档，开跑后不可更改）',
      );
    } else {
      this.ctx.persist({ playMode: 'companion' });
      this.lastAcceptedPlayMode = 'companion';
      this.recordRecent('mode.changed', isEn ? 'Switched back to Companion (Manual) mode' : '已切回【陪玩模式（Companion）】');
    }

    if (this.gameState && (!this.gameState.in_level || this.gameState.phase !== 'playing')) {
      this.gameState = {
        ...this.gameState,
        play_mode: mode,
        mode_locked: false,
      };
    }

    const install = await this.syncConfigPatchNow();
    if (mode === 'autopilot' && this.currentIntel) {
      await this.prepareAutopilotPlaybookForIntel(this.currentIntel, true);
    }
    this.broadcastPanelSnapshot(install);
    return {
      ok: true,
      message:
        mode === 'autopilot'
          ? (isEn
            ? 'Autopilot enabled! Entering and starting a level locks manual turns and follows built-in Guide Path; progress writes to saves.'
            : '已开启【伴侣自己玩 / Autopilot】！进入关卡并开跑后将锁定操作、跟随线头并随场景实时变化渲染；请注意本模式会正常保存存档且中途只允许退出。')
          : (isEn
            ? 'Switched to Companion Mode (Manual). Enjoy the beat!'
            : '已切换为【角落陪玩模式（Companion）】，请手操享受节奏～'),
    };
  }

  private makeSetModeTool(): ToolDef {
    const spec = DL_TOOL_SPECS[4]!;
    return {
      ...spec,
      handler: async (args) => {
        await this.ensureDiskLoaded();
        const modeRaw = typeof args.mode === 'string' ? args.mode : '';
        if (modeRaw !== 'companion' && modeRaw !== 'autopilot') {
          return { text: '无效的模式参数 mode，应为 companion 或 autopilot。', failed: true };
        }
        const riskAck = args.risk_acknowledged === true;
        if (modeRaw === 'autopilot' && !this.ctx.cfg.autopilotRiskAccepted && !riskAck) {
          return JSON.stringify({
            ok: false,
            requiresRiskConfirmation: true,
            message: '未确认风险：开启伴侣代玩会写入并污染存档且视作一定程度作弊，且局内锁定仅可退出。请确认玩家同意后再传 risk_acknowledged:true。',
          });
        }

        const res = await this.applyPlayModeChange(modeRaw, riskAck);
        return JSON.stringify({
          ok: res.ok,
          message: res.message,
          autopilot: this.getAutopilotStatus(),
        });
      },
    };
  }

  private makeCatalogTool(): ToolDef {
    const spec = DL_TOOL_SPECS[3]!;
    return {
      ...spec,
      handler: async (args) => {
        await this.ensureDiskLoaded();
        if (this.catalog.length === 0) {
          return JSON.stringify({
            available: false,
            message: '暂未获取到游戏曲目全表。请先启动并连接一次《跳舞的线》，Mod 会自动同步全歌单与存档进度。',
            levels: [],
          });
        }
        const filterRaw = typeof args.filter === 'string' ? args.filter : 'unlocked';
        const filter = ['all', 'unlocked', 'uncompleted', 'imperfect', 'played'].includes(filterRaw)
          ? filterRaw
          : 'unlocked';

        const filtered = this.catalog.filter((item) => {
          if (filter === 'unlocked') return item.unlocked;
          if (filter === 'uncompleted') return item.unlocked && !item.completed;
          if (filter === 'imperfect') return item.unlocked && !item.perfect;
          if (filter === 'played') return item.best_percent > 0 || item.completed;
          return true;
        });

        return JSON.stringify({
          available: true,
          filter,
          totalInGame: this.catalog.length,
          matched: filtered.length,
          levels: filtered,
        });
      },
    };
  }

  private makeSayTool(): ToolDef {
    const spec = DL_TOOL_SPECS[1]!;
    return {
      ...spec,
      streamsOutput: true,
      handler: async (args) => {
        const text = typeof args.text === 'string' ? args.text.trim() : '';
        if (!text) {
          return { text: '缺少文本参数 text。', failed: true };
        }
        const durationSec = typeof args.duration_sec === 'number' && Number.isFinite(args.duration_sec)
          ? Math.min(10, Math.max(1, args.duration_sec))
          : 4.2;
        const moodRaw = typeof args.mood === 'string' ? args.mood : undefined;
        const validMoods = ['normal', 'focus', 'happy', 'celebrate', 'sad', 'shock'];
        const mood = moodRaw && validMoods.includes(moodRaw) ? (moodRaw as CompanionMood) : undefined;

        if (!this.bridge?.connected) {
          return { text: '当前《跳舞的线》未连接到桥接服务，气泡未发送。', failed: true };
        }
        const sent = this.bridge.sendSay(text, { durationSec, mood });
        if (!sent) {
          return { text: '发送 WebSocket 气泡指令失败，连接已断开。', failed: true };
        }
        this.recordRecent('tool.say', `发送气泡：「${text}」${mood ? `（${mood}）` : ''}`);
        this.broadcastPanelSnapshot();
        return `已向游戏内小伴侣发送气泡：「${text}」${mood ? `（表情：${mood}）` : ''}。`;
      },
    };
  }

  private makeSetLinesTool(): ToolDef {
    const spec = DL_TOOL_SPECS[2]!;
    return {
      ...spec,
      handler: async (args) => {
        await this.ensureDiskLoaded();
        let next = structuredClone(this.lineBank);
        let nextPreset: LinePresetId = normalizePresetId(this.ctx.cfg.linePreset);
        let customized = this.linesCustomized;

        const rawPreset = typeof args.preset === 'string' ? args.preset.trim() : '';
        if (rawPreset) {
          const resolvedId = normalizePresetId(rawPreset);
          if (isBuiltinPreset(resolvedId) || this.customPresets.some((p) => p.id === resolvedId)) {
            nextPreset = resolvedId;
            next = getPresetLines(nextPreset, this.customPresets);
            customized = false;
            this.ctx.persist({ linePreset: nextPreset });
            this.lastHotPreset = nextPreset;
          }
        }

        if (args.default_lines && typeof args.default_lines === 'object') {
          next = normalizeLineBank({ default: args.default_lines, levels: next.levels }, next);
          customized = true;
        }

        if (args.autopilot_lines && typeof args.autopilot_lines === 'object') {
          next = normalizeLineBank({ autopilot: args.autopilot_lines, levels: next.levels }, next);
          customized = true;
        }

        if (typeof args.level_key === 'string' && args.level_key.trim() && args.level_lines && typeof args.level_lines === 'object') {
          const key = args.level_key.trim();
          next = normalizeLineBank({ levels: { ...next.levels, [key]: args.level_lines } }, next);
          customized = true;
        }

        const customName = typeof args.custom_preset_name === 'string' ? args.custom_preset_name.trim().slice(0, 32) : '';
        if (customName) {
          const existing = this.customPresets.find((p) => p.name === customName);
          if (existing) {
            existing.lines = next;
            nextPreset = existing.id;
          } else {
            const newId = createCustomPresetId(
              customName,
              this.customPresets.map((p) => p.id),
            );
            this.customPresets.push({
              id: newId,
              name: customName,
              desc: 'AI / 玩家生成台词预设',
              builtin: false,
              lines: next,
            });
            nextPreset = newId;
          }
          customized = false;
          this.ctx.persist({ linePreset: nextPreset });
          this.lastHotPreset = nextPreset;
        }

        await this.commitLineBank(next, nextPreset, customized);
        return `台词库已更新并${this.bridge?.connected ? '实时热推送到游戏' : '保存到配置'}（预设=${customName || nextPreset}，自定义覆盖=${customized}）。`;
      },
    };
  }

  private makeReadIntelTool(): ToolDef {
    const spec = DL_TOOL_SPECS[5]!;
    return {
      ...spec,
      handler: async (args) => {
        await this.ensureDiskLoaded();
        const reqLevel = typeof args.level === 'string' && args.level.trim() ? args.level.trim() : '';
        const intel = reqLevel
          ? (this.currentIntel?.level === reqLevel ? this.currentIntel : this.lastIntelByLevel.get(reqLevel) ?? null)
          : (this.currentIntel ?? (this.lastAutopilotLevelKey ? this.lastIntelByLevel.get(this.lastAutopilotLevelKey) ?? null : null));
        if (!intel) {
          return JSON.stringify({ ok: false, message: '暂无可用关卡情报，请先点进曲目加载完成后读取。' });
        }
        const startStep = typeof args.start_step === 'number' && Number.isFinite(args.start_step) ? Math.max(1, Math.round(args.start_step)) : 1;
        const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.min(80, Math.max(10, Math.round(args.limit))) : 30;
        const centerTime = typeof args.center_time === 'number' && Number.isFinite(args.center_time) ? args.center_time : undefined;
        const windowSec = typeof args.window_sec === 'number' && Number.isFinite(args.window_sec) ? Math.min(15, Math.max(1, args.window_sec)) : 5;
        const existing = await this.playbooks.get(intel.level);
        return formatIntelText(intel, existing, startStep, limit, centerTime, windowSec);
      },
    };
  }

  private makeWritePlaybookTool(): ToolDef {
    const spec = DL_TOOL_SPECS[6]!;
    return {
      ...spec,
      handler: async (args) => {
        await this.ensureDiskLoaded();
        if (!this.currentIntel) {
          return JSON.stringify({ ok: false, message: '未检测到关卡情报，请先进入关卡。' });
        }
        const summary = typeof args.summary === 'string' && args.summary.trim()
          ? args.summary.trim()
          : `初版《${this.currentIntel.levelTitle}》秘籍`;
        const useRef = args.use_reference_draft === true || (!Array.isArray(args.steps) || args.steps.length === 0);
        const overrides = Array.isArray(args.overrides) ? (args.overrides as StepOverrideInput[]) : undefined;
        const rawSteps = Array.isArray(args.steps)
          ? (args.steps as Array<{ time: number; action?: PlaybookAction; note?: string }>)
          : undefined;

        const existing = await this.playbooks.get(this.currentIntel.level);
        const nextRecord = createPlaybookRevisionRecord(existing, this.currentIntel, {
          author: useRef && !rawSteps ? 'auto_draft' : 'pet',
          summary,
          useReferenceDraft: useRef,
          overrides,
          steps: rawSteps,
        });

        this.lastAutopilotLevelKey = nextRecord.level;
        this.activePlaybook = await this.playbooks.save(nextRecord);
        const pushed = this.pushPlaybookToMod(this.activePlaybook);
        const steps = getActiveSteps(this.activePlaybook);
        this.recordRecent(
          'playbook.written',
          `保存《${this.currentIntel.levelTitle}》秘籍 v${this.activePlaybook.currentRevision}（${steps.length} 拍，${pushed ? '已下发执行器' : '本地保存'}）`,
        );
        this.broadcastPanelSnapshot();

        return JSON.stringify({
          ok: true,
          level: this.activePlaybook.level,
          levelTitle: this.activePlaybook.levelTitle,
          revision: this.activePlaybook.currentRevision,
          stepCount: steps.length,
          pushedToMod: pushed,
          autoStartEnabled: Boolean(this.ctx.cfg.autopilotAutoStart),
          markdownFile: playbookMarkdownPath(this.playbooks.directory, this.activePlaybook.level),
          nextStep: this.ctx.cfg.autopilotAutoStart ? 'autoStart=开：选皮后自动跑。' : 'autoStart=关：请玩家点击开跑或确认后发车。',
        });
      },
    };
  }

  private makePatchPlaybookTool(): ToolDef {
    const spec = DL_TOOL_SPECS[7]!;
    return {
      ...spec,
      handler: async (args) => {
        await this.ensureDiskLoaded();
        const reqLevel = typeof args.level === 'string' && args.level.trim() ? args.level.trim() : '';
        const levelKey =
          reqLevel ||
          this.activePlaybook?.level ||
          this.currentIntel?.level ||
          this.lastAutopilotLevelKey ||
          '';
        const existing = levelKey ? await this.playbooks.get(levelKey) : null;
        if (!existing) {
          return JSON.stringify({ ok: false, message: '尚无秘籍可修补，请先进入关卡或指定 level。' });
        }
        const summary = typeof args.summary === 'string' && args.summary.trim()
          ? args.summary.trim()
          : '根据最近失误/漏钻微调拍点';
        const reason = typeof args.reason === 'string' ? args.reason.trim() : undefined;
        const edits = Array.isArray(args.edits) ? (args.edits as StepOverrideInput[]) : [];
        const insertSteps = Array.isArray(args.insert_steps)
          ? (args.insert_steps as Array<{ time: number; action?: PlaybookAction; note?: string }>)
          : undefined;
        const removeStepIds = Array.isArray(args.remove_step_ids)
          ? (args.remove_step_ids as number[]).filter((n) => typeof n === 'number' && Number.isFinite(n))
          : undefined;

        const patched = patchPlaybookRevision(existing, {
          summary,
          reason,
          edits,
          insertSteps,
          removeStepIds,
        });
        this.lastAutopilotLevelKey = levelKey;
        const saved = await this.playbooks.save(patched.record);
        const isCurrentLevel =
          this.currentIntel?.level === levelKey ||
          (this.gameState?.in_level && this.gameState.level === levelKey);
        if (isCurrentLevel || this.activePlaybook?.level === levelKey) {
          this.activePlaybook = saved;
        }
        const pushed = isCurrentLevel ? this.pushPlaybookToMod(saved) : false;
        this.recordRecent(
          'playbook.patched',
          `修订《${saved.levelTitle}》秘籍 → v${saved.currentRevision}（改动 ${patched.changedCount} 处）`,
        );
        this.broadcastPanelSnapshot();

        return JSON.stringify({
          ok: true,
          level: saved.level,
          revision: saved.currentRevision,
          changedCount: patched.changedCount,
          changes: patched.descriptions,
          pushedToMod: pushed,
          note: pushed ? '已热推送到执行器' : '已存盘，下次进入该关自动载入',
          markdownFile: playbookMarkdownPath(this.playbooks.directory, saved.level),
        });
      },
    };
  }

  private makeExecControlTool(): ToolDef {
    const spec = DL_TOOL_SPECS[8]!;
    return {
      ...spec,
      handler: async (args) => {
        await this.ensureDiskLoaded();
        const actionRaw = typeof args.action === 'string' ? args.action : '';
        const valid: ExecControlAction[] = ['start', 'pause', 'resume', 'revive', 'retry', 'exit_to_menu'];
        if (!valid.includes(actionRaw as ExecControlAction)) {
          return JSON.stringify({ ok: false, message: `未知动作: ${actionRaw}` });
        }
        const action = actionRaw as ExecControlAction;
        const ap = this.getAutopilotStatus();
        if (ap.effectiveMode !== 'autopilot') {
          return JSON.stringify({ ok: false, message: '当前处于陪玩模式（Companion），不允许伴侣远程控制关卡流程。' });
        }

        if (action === 'revive') {
          return JSON.stringify({
            ok: false,
            blockedByOneLifeMode: true,
            message:
              '伴侣自玩已启用「一命零失误」模式（第五代），禁止半路复活。请依据引导线首偏根因用 dl_patch_playbook 修正秘籍后调用 retry 从头再试！',
          });
        }

        const allowContinuous = Boolean(this.ctx.cfg.allowContinuousAutopilot);
        const maxRetries = Math.min(15, Math.max(0, Math.round(this.ctx.cfg.autopilotMaxRetries ?? 5)));

        if (this.session?.cleared && !allowContinuous && (action === 'start' || action === 'retry')) {
          return JSON.stringify({
            ok: false,
            blockedByClearStop: true,
            message: '默认安全规则：本关已通关收工（allowContinuousAutopilot=false），禁止通关后自主重开或继续。请先向玩家汇报战绩并等玩家亲自操作。',
          });
        }

        if (action === 'retry' && this.consecutiveAutoRetries > maxRetries) {
          return JSON.stringify({
            ok: false,
            blockedByRetryCap: true,
            message: `已超过单关连续失误自动重跑上限（${this.consecutiveAutoRetries}/${maxRetries}），已停手等待玩家决定或于面板重置计数。`,
          });
        }

        if (action === 'start' && !ap.scriptReady) {
          return JSON.stringify({
            ok: false,
            message: '当前关卡尚无就绪的秘籍时间轴，请先调用 dl_write_playbook 生成秘籍。',
          });
        }

        const playerConfirmed = args.player_confirmed === true;
        if (action === 'start' && !ap.autoStart && !playerConfirmed) {
          return JSON.stringify({
            ok: false,
            requiresPlayerConfirmation: true,
            message: '「自动发车」开关当前为关闭状态：已解锁游戏发车键，请先向玩家请示确认后再开始（或在玩家明确要求发车后传 player_confirmed: true）。',
          });
        }

        if (!this.bridge?.connected) {
          return JSON.stringify({ ok: false, message: '游戏未连接桥接服务，控制指令未发送。' });
        }
        const reason = typeof args.reason === 'string' ? args.reason.trim() : undefined;
        const sent = this.bridge.sendExecControl(action, reason);
        this.recordRecent('exec.control', `[Autopilot] 发送控制：${action}${reason ? `（${reason}）` : ''}`);
        this.broadcastPanelSnapshot();
        return JSON.stringify({
          ok: sent,
          action,
          message: sent ? `已向游戏发送指令：${action}` : '发送失败，连接可能已断开。',
        });
      },
    };
  }

  private async commitLineBank(bank: LineBank, preset: LinePresetId, customized: boolean): Promise<void> {
    const resolvedPreset = normalizePresetId(preset);
    this.lineBank = bank;
    this.linesCustomized = customized;
    this.lastHotPreset = resolvedPreset;
    this.lastConfigSignature = this.captureConfigSignature();

    await savePersistedLines(this.linesFile, {
      customized,
      preset: resolvedPreset,
      lines: bank,
      customPresets: this.customPresets,
    });

    const install = await this.refreshInstall();
    const diskSynced = await syncGameDiskLines(install.gameDir, bank);
    const wsPushed = this.bridge?.sendLines(bank) ?? false;
    this.recordRecent(
      'lines.updated',
      this.uiLang() === 'en'
        ? `Cue lines updated (${wsPushed ? 'live hot-pushed' : diskSynced ? 'written to game folder' : 'saved to workspace'})`
        : `台词库已更新（${wsPushed ? '已热推送' : diskSynced ? '已写入游戏目录' : '已保存到工作区'}）`,
    );
    this.broadcastPanelSnapshot(install);
  }

  webUi(language: Language = 'zh'): WorldWebUiDecl {
    const isEn = language === 'en';
    this.lastUiLanguage = isEn ? 'en' : 'zh';
    const install = this.lastInstall;
    const connected = this.bridge?.connected ?? false;

    const installLampState: 'online' | 'loading' | 'offline' | 'error' = !install
      ? 'loading'
      : install.status === 'installed'
        ? 'online'
        : install.status === 'outdated' || install.status === 'foreign_hid'
          ? 'error'
          : 'offline';

    const ap = this.getAutopilotStatus();
    return {
      label: isEn ? 'Dancing Line' : '跳舞的线',
      lamps: [
        {
          label: isEn ? 'Mod Injection' : 'Steam 注入',
          state: installLampState,
          hint: install?.note,
        },
        {
          label: isEn ? 'Game Bridge' : '游戏连线',
          state: connected ? 'online' : 'offline',
          hint: connected
            ? `Mod v${this.modVersion ?? BUNDLED_MOD_VERSION}`
            : (isEn ? 'Waiting for Dancing Line' : '等待游戏启动连接'),
        },
      ],
      badges: [
        {
          label: isEn ? 'Overlay' : '立绘',
          value: connected
            ? (isEn ? 'Online' : '在线')
            : install?.status === 'installed'
              ? (isEn ? 'Installed' : '已注入')
              : (isEn ? 'Not Installed' : '未注入'),
          tone: connected || install?.status === 'installed' ? 'on' : 'off',
        },
        {
          label: isEn ? 'Play Mode' : '模式',
          value: ap.effectiveMode === 'autopilot' ? (isEn ? 'Autopilot' : '伴侣代玩') : (isEn ? 'Companion' : '陪玩'),
          tone: ap.effectiveMode === 'autopilot' ? 'on' : 'off',
        },
        ...(this.gameState?.in_level
          ? [
              {
                label: this.gameState.level_title || this.gameState.level,
                value: `${this.gameState.percent}%`,
                tone: 'on' as const,
              },
            ]
          : []),
      ],
      panels: [
        {
          id: 'control',
          title: isEn ? 'Companion & Injection Control' : '伴侣注入与实时控制台',
          description: isEn
            ? 'Detect Steam Dancing Line, install/uninstall the reversible overlay mod, edit or AI-generate pre-injected lines, and monitor live runs.'
            : '检测本机 Steam《跳舞的线》、一键可逆注入或清空 Mod、编辑与 AI 生成预置台词、实时查看进度与发送气泡。',
          getMethods: ['state'],
        },
      ],
      config: [getDancingLineConfigGroup(language)],
      promptDocs: [
        {
          key: 'worlds.dancingline.envPrompt',
          title: isEn ? 'Dancing Line · Env Prompt' : '跳舞的线 · 环境提示词',
          description: isEn
            ? 'Injected into the system prefix when Dancing Line World is enabled.'
            : '启用《跳舞的线》World 后拼入 system 前缀的规则与实时上下文模板。',
          path: ENV_PROMPT_FILE,
          role: 'envPrompt',
          vars: [
            {
              name: 'dancingline.state',
              description: isEn
                ? 'Live link status, current track, %, diamonds, crowns, and crash/retry counts.'
                : '当前连接状态、实时曲目、进度、钻石、皇冠与失误计数。',
              multiline: false,
            },
            {
              name: 'dancingline.history',
              description: isEn
                ? 'Recent best %, clear counts, and crash hotspots per level.'
                : '最近游玩的关卡最高进度、通关次数与近期卡点百分比。',
              multiline: true,
            },
          ],
        },
      ],
      storage: [
        {
          key: 'dancingline-lines',
          label: isEn ? 'Cue Lines & Custom Presets' : '台词库与自制预设',
          kind: 'disk',
          location: this.linesFile,
          note: isEn
            ? 'Resets custom lines and custom presets back to the active built-in preset.'
            : '清除后将重置台词覆写并删除所有自制预设，回退至内置默认预设。',
          stat: () =>
            isEn
              ? `${this.customPresets.length} custom preset(s), customized=${this.linesCustomized}`
              : `${this.customPresets.length} 个自制预设，自定义覆盖=${this.linesCustomized ? '是' : '否'}`,
          clear: async () => {
            const presetId: LinePresetId = this.resolvedModLang() === 'en' ? 'companion_en' : 'companion_neutral';
            this.customPresets = [];
            this.linesCustomized = false;
            this.ctx.persist({ linePreset: presetId });
            this.lineBank = getPresetLines(presetId, []);
            this.lastHotPreset = presetId;
            await rm(this.linesFile, { force: true }).catch(() => undefined);
            await syncGameDiskLines(this.lastInstall?.gameDir ?? null, this.lineBank);
            this.bridge?.sendLines(this.lineBank);
            this.broadcastPanelSnapshot();
            return isEn ? `Reset cue lines to ${presetId}.` : `已重置台词库至默认预设 ${presetId}。`;
          },
        },
        {
          key: 'dancingline-history',
          label: isEn ? 'Level History Stats' : '关卡游玩战绩统计',
          kind: 'disk',
          location: this.historyFile,
          danger: true,
          note: isEn
            ? 'Clears stored Manual & Autopilot level stats.'
            : '清除本地缓存的手动与代打关卡战绩统计。',
          stat: () =>
            isEn ? `${this.history.size} record(s)` : `${this.history.size} 条关卡记录`,
          clear: async () => {
            const n = this.history.size;
            this.history.clear();
            await rm(this.historyFile, { force: true }).catch(() => undefined);
            this.broadcastPanelSnapshot();
            return isEn ? `Cleared ${n} level history record(s).` : `已清空 ${n} 条关卡战绩记录。`;
          },
        },
        {
          key: 'dancingline-catalog',
          label: isEn ? 'Synced Song Catalog Cache' : '全歌单进度缓存',
          kind: 'disk',
          location: this.catalogFile,
          note: isEn
            ? 'Clears cached song unlock/progress catalog (re-syncs on next game launch).'
            : '清除本地歌单缓存（下次启动游戏时自动重新同步）。',
          stat: () =>
            isEn ? `${this.catalog.length} level(s)` : `${this.catalog.length} 首曲目缓存`,
          clear: async () => {
            const n = this.catalog.length;
            this.catalog = [];
            await rm(this.catalogFile, { force: true }).catch(() => undefined);
            this.broadcastPanelSnapshot();
            return isEn ? `Cleared ${n} catalog entries.` : `已清空 ${n} 条歌单缓存。`;
          },
        },
        {
          key: 'dancingline-playbooks',
          label: isEn ? 'Autopilot Playbooks' : '伴侣代玩通关秘籍本',
          kind: 'disk',
          location: this.playbooks.directory,
          danger: true,
          note: isEn
            ? 'Deletes all saved Autopilot Playbook JSON/Markdown timelines and mistake trails.'
            : '清除所有关卡的伴侣代玩秘籍（JSON/Markdown）与错题修补留痕。',
          stat: () =>
            isEn
              ? `${this.playbooks.listSummaries().length} playbook(s)`
              : `${this.playbooks.listSummaries().length} 份关卡秘籍`,
          clear: async () => {
            const n = await this.playbooks.clearAll();
            this.activePlaybook = null;
            this.broadcastPanelSnapshot();
            return isEn ? `Deleted ${n} playbook(s).` : `已清空 ${n} 份通关秘籍。`;
          },
        },
      ],
      invoke: (panel, method, args) => this.handlePanelInvoke(panel, method, args),
      stream: (panel, socket) => this.handlePanelStream(panel, socket),
    };
  }

  private async handlePanelInvoke(panel: string, method: string, args: unknown[]): Promise<unknown> {
    if (panel !== 'control') {
      throw new Error(`Unknown panel: ${panel}`);
    }
    await this.ensureDiskLoaded();
    const isEn = this.lastUiLanguage === 'en';
    const lang = this.uiLang();

    switch (method) {
      case 'state': {
        const install = await this.refreshInstall();
        return this.buildSnapshot(install);
      }

      case 'detectSteam': {
        const clearConfigured = Boolean(args[0]);
        if (clearConfigured && this.ctx.cfg.gameDir) {
          this.ctx.persist({ gameDir: '' });
          this.lastConfigSignature = this.captureConfigSignature();
        }
        const install = await this.refreshInstall();
        this.broadcastPanelSnapshot(install);
        return {
          ok: Boolean(install.gameDir),
          message: install.note,
          state: this.buildSnapshot(install),
        };
      }

      case 'setGameDir': {
        const dir = typeof args[0] === 'string' ? args[0].trim() : '';
        this.ctx.persist({ gameDir: dir });
        this.lastConfigSignature = this.captureConfigSignature();
        const install = await this.refreshInstall();
        this.broadcastPanelSnapshot(install);
        return {
          ok: install.status !== 'invalid_game_dir',
          message: install.note,
          state: this.buildSnapshot(install),
        };
      }

      case 'install': {
        const res = await installMod({
          packageDir: this.extensionDir,
          configuredDir: this.ctx.cfg.gameDir,
          modConfig: modConfigPatchFrom(this.ctx.cfg, this.resolvedModLang()),
          lineBank: this.effectiveLineBank(),
          deps: this.deps.steamDeps,
          lang,
        });
        this.lastInstall = res.install;
        this.recordRecent(res.ok ? 'mod.install' : 'mod.install_failed', res.message);
        this.broadcastPanelSnapshot(res.install);
        return {
          ok: res.ok,
          message: res.message,
          state: this.buildSnapshot(res.install),
        };
      }

      case 'uninstall': {
        const res = await uninstallMod({
          packageDir: this.extensionDir,
          configuredDir: this.ctx.cfg.gameDir,
          deps: this.deps.steamDeps,
          lang,
        });
        this.lastInstall = res.install;
        this.recordRecent(res.ok ? 'mod.uninstall' : 'mod.uninstall_failed', res.message);
        this.broadcastPanelSnapshot(res.install);
        return {
          ok: res.ok,
          message: res.message,
          state: this.buildSnapshot(res.install),
        };
      }

      case 'setModLanguage': {
        const rawLang = typeof args[0] === 'string' ? args[0].trim() : 'auto';
        const nextModLang = rawLang === 'zh' || rawLang === 'en' ? rawLang : 'auto';
        this.ctx.persist({ modLanguage: nextModLang });
        const resolved = this.resolvedModLang();
        const curPreset = normalizePresetId(this.ctx.cfg.linePreset);
        if (!this.linesCustomized) {
          if (resolved === 'en' && curPreset === 'companion_neutral') {
            this.ctx.persist({ linePreset: 'companion_en' });
            this.lastHotPreset = 'companion_en';
            this.lineBank = getPresetLines('companion_en', this.customPresets);
            await savePersistedLines(this.linesFile, {
              customized: false,
              preset: 'companion_en',
              lines: this.lineBank,
              customPresets: this.customPresets,
            });
            await syncGameDiskLines(this.lastInstall?.gameDir ?? null, this.lineBank);
            this.bridge?.sendLines(this.lineBank);
          } else if (resolved === 'zh' && curPreset === 'companion_en') {
            this.ctx.persist({ linePreset: 'companion_neutral' });
            this.lastHotPreset = 'companion_neutral';
            this.lineBank = getPresetLines('companion_neutral', this.customPresets);
            await savePersistedLines(this.linesFile, {
              customized: false,
              preset: 'companion_neutral',
              lines: this.lineBank,
              customPresets: this.customPresets,
            });
            await syncGameDiskLines(this.lastInstall?.gameDir ?? null, this.lineBank);
            this.bridge?.sendLines(this.lineBank);
          }
        }
        const install = await this.syncConfigPatchNow();
        this.recordRecent(
          'mod.language',
          isEn ? `Mod language set to ${nextModLang} (resolved: ${resolved})` : `已设置 Mod 语言为 ${nextModLang}（当前生效：${resolved}）`,
        );
        this.broadcastPanelSnapshot(install);
        return {
          ok: true,
          message: isEn
            ? `Mod language updated to ${nextModLang.toUpperCase()} (${resolved.toUpperCase()}).`
            : `Mod 语言已切换为 ${nextModLang === 'auto' ? `自动（${resolved === 'en' ? '英文' : '中文'}）` : resolved === 'en' ? 'English' : '简体中文'} 并同步。`,
          state: this.buildSnapshot(install),
        };
      }

      case 'applyPreset': {
        const raw = typeof args[0] === 'string' ? args[0] : 'companion_neutral';
        const presetId = normalizePresetId(raw);
        const valid = isBuiltinPreset(presetId) || this.customPresets.some((p) => p.id === presetId);
        const resolvedId: LinePresetId = valid ? presetId : 'companion_neutral';
        const presetEntry = listAllPresets(this.customPresets, lang).find((p) => p.id === resolvedId);
        const presetLabel = (isEn ? presetEntry?.nameEn : presetEntry?.name) ?? presetEntry?.name ?? resolvedId;
        this.ctx.persist({ linePreset: resolvedId });
        const bank = getPresetLines(resolvedId, this.customPresets);
        await this.commitLineBank(bank, resolvedId, false);
        return {
          ok: true,
          message: isEn
            ? `Switched to "${presetLabel}" cue preset and synced.`
            : `已切换至「${presetLabel}」台词预设并同步。`,
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      case 'saveLines': {
        const bank = normalizeLineBank(args[0], this.lineBank);
        const preset = normalizePresetId(this.ctx.cfg.linePreset);
        await this.commitLineBank(bank, preset, true);
        return {
          ok: true,
          message: isEn ? 'Cue lines saved and pushed to game.' : '当前台词配置已保存并热推送到游戏。',
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      case 'saveCustomPreset': {
        const raw = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as {
          id?: unknown;
          name?: unknown;
          desc?: unknown;
          lines?: unknown;
        };
        const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 32) : '';
        if (!name) {
          return {
            ok: false,
            message: isEn ? 'Please enter a custom preset name.' : '请填写自定义预设名称。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        const targetId = typeof raw.id === 'string' ? raw.id.trim() : '';
        if (targetId && isBuiltinPreset(targetId)) {
          return {
            ok: false,
            message: isEn
              ? 'System built-in presets cannot be overwritten; save as a new custom preset instead.'
              : '系统内置预设不可直接覆盖修改，请另存为新的自制预设。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        const desc = typeof raw.desc === 'string' && raw.desc.trim()
          ? raw.desc.trim().slice(0, 120)
          : (isEn ? 'Player custom cue preset' : '玩家自制台词预设');
        const lines = normalizeLineBank(raw.lines ?? this.lineBank, this.lineBank);

        let savedId = targetId;
        const existingIdx = targetId ? this.customPresets.findIndex((p) => p.id === targetId) : -1;
        if (existingIdx >= 0) {
          this.customPresets[existingIdx] = {
            id: targetId,
            name,
            desc,
            builtin: false,
            lines,
          };
        } else {
          savedId = createCustomPresetId(
            name,
            this.customPresets.map((p) => p.id),
          );
          this.customPresets.push({
            id: savedId,
            name,
            desc,
            builtin: false,
            lines,
          });
        }
        this.ctx.persist({ linePreset: savedId });
        await this.commitLineBank(lines, savedId, false);
        this.recordRecent(
          'preset.saved',
          isEn ? `${existingIdx >= 0 ? 'Updated' : 'Created'} custom preset "${name}"` : `${existingIdx >= 0 ? '更新' : '新建'}自制台词预设「${name}」`,
        );
        return {
          ok: true,
          presetId: savedId,
          message: isEn
            ? `${existingIdx >= 0 ? 'Updated' : 'Saved'} custom preset "${name}" and activated it.`
            : `已${existingIdx >= 0 ? '更新' : '保存'}自制预设「${name}」并设为当前预设。`,
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      case 'deleteCustomPreset': {
        const rawId = typeof args[0] === 'string' ? args[0].trim() : '';
        if (!rawId) {
          return {
            ok: false,
            message: isEn ? 'No preset ID specified.' : '未指定要删除的预设 ID。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        if (isBuiltinPreset(rawId)) {
          return {
            ok: false,
            message: isEn ? 'System presets cannot be deleted.' : '系统预设不可删除，仅支持删除玩家自制预设。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        const idx = this.customPresets.findIndex((p) => p.id === rawId);
        if (idx < 0) {
          return {
            ok: false,
            message: isEn ? 'Custom preset not found.' : '未找到对应的自制预设。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        const removed = this.customPresets[idx]!;
        this.customPresets.splice(idx, 1);
        const curActive = normalizePresetId(this.ctx.cfg.linePreset);
        if (curActive === rawId) {
          const fallbackId: LinePresetId = this.resolvedModLang() === 'en' ? 'companion_en' : 'companion_neutral';
          this.ctx.persist({ linePreset: fallbackId });
          const fallbackBank = getPresetLines(fallbackId, this.customPresets);
          await this.commitLineBank(fallbackBank, fallbackId, false);
        } else {
          await this.commitLineBank(this.lineBank, this.lastHotPreset, this.linesCustomized);
        }
        this.recordRecent(
          'preset.deleted',
          isEn ? `Deleted custom preset "${removed.name}"` : `已删除自制预设「${removed.name}」`,
        );
        return {
          ok: true,
          message: isEn ? `Deleted custom preset "${removed.name}".` : `已删除自制预设「${removed.name}」。`,
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      case 'generateAiLines': {
        const stylePrompt = typeof args[0] === 'string' ? args[0].trim() : '';
        const saveAsName = typeof args[1] === 'string' ? args[1].trim().slice(0, 32) : '';
        if (!this.host) {
          return {
            ok: false,
            message: isEn ? 'Dancing Line World has not started yet.' : 'World 尚未启动，请先在主界面连接并启动《跳舞的线》World。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }

        const brief = buildAiLinesBrief({
          stylePrompt,
          current: this.lineBank,
          recentLevels: this.getSortedHistory().slice(0, 6),
          language: lang,
        });

        // Fast inline path when cognition subagent API is mounted
        if (this.host.cognition) {
          const reply = await this.host.cognition.request({
            brief,
            tools: [],
            hint: { rounds: 1 },
          });
          if ('error' in reply) {
            return {
              ok: false,
              message: isEn ? `Model failed generating lines: ${reply.error}` : `模型生成台词失败：${reply.error}`,
              state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
            };
          }
          const parsed = extractLineBankFromModelOutput(reply.text, this.lineBank);
          if (!parsed) {
            return {
              ok: false,
              message: isEn ? 'Model reply did not include valid line JSON; please retry.' : '模型输出未包含可解析的台词 JSON，请重试或调整提示词。',
              state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
            };
          }
          const preset = normalizePresetId(this.ctx.cfg.linePreset);
          await this.commitLineBank(parsed, preset, true);
          return {
            ok: true,
            mode: 'inline',
            message: isEn ? 'AI generated custom cue lines and synced to game!' : 'AI 已为你定制全套游戏内提示台词并同步到游戏！',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }

        // Standard pushEvent path: wake the active bot in main chat to author & call dl_set_lines
        const pushText = isEn
          ? (`[Cue Lines Request] Player clicked "Ask Pet AI to Generate Lines" in WebUI. ` +
            `Style: ${stylePrompt || 'Match your own persona'}.` +
            (saveAsName ? ` Save as custom preset "${saveAsName}" (custom_preset_name="${saveAsName}").` : '') +
            `\nVariables available: {percent}/{time}/{diamonds}/{crowns}/{level_title}.\n` +
            brief)
          : (`[台词定制请求] 玩家在 WebUI 点击了「AI 生成整套台词」。` +
            `风格要求：${stylePrompt || '依你自身说话风格与人设'}。` +
            (saveAsName ? `另存自制预设名："${saveAsName}"（dl_set_lines 参数 custom_preset_name）。` : '') +
            `\n可用变量：{percent}/{time}/{diamonds}/{crowns}/{level_title}。\n` +
            brief);

        await this.host.pushEvent(
          {
            type: 'dancingline.lines.request',
            ts: nowIso(this.ctx.timezone),
            source: this.id,
            senderKey: 'dancingline.lines',
            text: pushText,
            meta: {
              stylePrompt,
              language: lang,
              ...(saveAsName ? { customPresetName: saveAsName } : {}),
            },
          },
          { trigger: 'flush' },
        );
        this.recordRecent(
          'lines.ai_requested',
          isEn
            ? `Sent AI cue-line request to pet (style: ${stylePrompt || 'default persona'})`
            : `已向伴侣推送 AI 生成台词请求（风格：${stylePrompt || '默认人设'}）`,
        );
        return {
          ok: true,
          mode: 'event_pushed',
          message: isEn
            ? 'Pushed cue-line generation request to your companion! Check chat—lines will sync directly once generated.'
            : '已主动向桌宠推送台词定制请求！请留意聊天窗口，伴侣生成后会直接调用 dl_set_lines 写入并热同步到游戏。',
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      case 'syncConfig': {
        const patch = modConfigPatchFrom(this.ctx.cfg, this.resolvedModLang());
        const install = await this.refreshInstall();
        const disk = await syncGameDiskConfig(install.gameDir, patch);
        const ws = this.bridge?.sendConfig(patch) ?? false;
        this.broadcastPanelSnapshot(install);
        return {
          ok: disk || ws,
          message: ws
            ? (isEn ? 'Hot-pushed config to running game and saved config.json.' : '已热推送配置到运行中的游戏并写入 config.json。')
            : disk
              ? (isEn ? 'Wrote config.json in game directory.' : '已写入游戏 config.json。')
              : (isEn ? 'Injected config.json not found.' : '未找到已注入的 config.json。'),
          state: this.buildSnapshot(install),
        };
      }

      case 'setPlayMode': {
        const modeRaw = typeof args[0] === 'string' ? args[0] : 'companion';
        const acceptRisk = args[1] === true;
        if (modeRaw !== 'companion' && modeRaw !== 'autopilot') {
          return {
            ok: false,
            message: isEn ? 'Invalid play mode argument.' : '无效的游玩模式参数。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        const res = await this.applyPlayModeChange(modeRaw, acceptRisk);
        return {
          ok: res.ok,
          message: res.message,
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      case 'setAutopilotVisuals': {
        const opts = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as {
          dynamicFx?: unknown;
          followHead?: unknown;
        };
        const patch: Partial<DancingLineConfig> = {};
        if (typeof opts.dynamicFx === 'boolean') patch.autopilotDynamicFx = opts.dynamicFx;
        if (typeof opts.followHead === 'boolean') patch.autopilotFollowHead = opts.followHead;
        if (Object.keys(patch).length > 0) {
          this.ctx.persist(patch);
        }
        const install = await this.syncConfigPatchNow();
        this.broadcastPanelSnapshot(install);
        return {
          ok: true,
          message: isEn ? 'Updated Autopilot visual follow & dynamic scene FX settings.' : '已更新伴侣代玩视觉跟随与场景渲染设置。',
          state: this.buildSnapshot(install),
        };
      }

      case 'setAutopilotSettings': {
        const opts = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as {
          autoStart?: unknown;
          maxRetries?: unknown;
          allowContinuous?: unknown;
          continuousRiskAck?: unknown;
        };
        const patch: Partial<DancingLineConfig> = {};
        if (typeof opts.autoStart === 'boolean') {
          patch.autopilotAutoStart = opts.autoStart;
        }
        if (typeof opts.maxRetries === 'number' && Number.isFinite(opts.maxRetries)) {
          patch.autopilotMaxRetries = Math.min(15, Math.max(0, Math.round(opts.maxRetries)));
        }
        if (typeof opts.allowContinuous === 'boolean') {
          if (opts.allowContinuous && opts.continuousRiskAck !== true && !this.ctx.cfg.allowContinuousAutopilot) {
            return {
              ok: false,
              message: isEn ? 'Continuous post-clear execution requires secondary confirmation.' : '开启连续自主推进须经二次确认。',
              state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
            };
          }
          patch.allowContinuousAutopilot = opts.allowContinuous;
        }
        if (Object.keys(patch).length > 0) {
          this.ctx.persist(patch);
        }
        const install = await this.syncConfigPatchNow();
        this.recordRecent(
          'autopilot.settings',
          isEn
            ? `Updated Autopilot guardrails (autoStart=${Boolean(this.ctx.cfg.autopilotAutoStart)}, maxRetries=${this.ctx.cfg.autopilotMaxRetries ?? 5}, allowContinuous=${Boolean(this.ctx.cfg.allowContinuousAutopilot)})`
            : `更新代玩调度开关（自动发车=${Boolean(this.ctx.cfg.autopilotAutoStart)}，连败上限=${this.ctx.cfg.autopilotMaxRetries ?? 5}，连续推关=${Boolean(this.ctx.cfg.allowContinuousAutopilot)}）`,
        );
        this.broadcastPanelSnapshot(install);
        return {
          ok: true,
          message: isEn ? 'Saved Autopilot launch & safety guardrail settings.' : '已保存伴侣代玩发车与安全限制设置。',
          state: this.buildSnapshot(install),
        };
      }

      case 'resetRetryCounter': {
        this.consecutiveAutoRetries = 0;
        this.recordRecent(
          'autopilot.retry_reset',
          isEn ? 'Player manually reset consecutive retry counter' : '玩家手动重置本关连续失误重跑计数',
        );
        const install = this.lastInstall ?? (await this.refreshInstall());
        this.broadcastPanelSnapshot(install);
        return {
          ok: true,
          message: isEn ? 'Consecutive retry counter reset.' : '已重置本关连败计数，可继续试错。',
          state: this.buildSnapshot(install),
        };
      }

      case 'getPlaybook': {
        const levelKey = typeof args[0] === 'string' && args[0].trim()
          ? args[0].trim()
          : (this.activePlaybook?.level ?? this.currentIntel?.level ?? '');
        const record = levelKey ? await this.playbooks.get(levelKey) : null;
        return {
          ok: Boolean(record),
          playbook: record,
          markdownPath: record ? playbookMarkdownPath(this.playbooks.directory, record.level) : null,
          message: record
            ? (isEn ? `Loaded ${record.levelTitle} Playbook v${record.currentRevision}` : `已载入《${record.levelTitle}》秘籍 v${record.currentRevision}`)
            : (isEn ? 'No Playbook found for that level yet.' : '暂未找到该关卡秘籍。'),
        };
      }

      case 'openSpritesFolder': {
        const res = await resolveAndOpenSpritesDir({
          packageDir: this.extensionDir,
          configuredDir: this.ctx.cfg.gameDir,
          deps: this.deps.steamDeps,
          lang,
        });
        return {
          ok: res.ok,
          dir: res.dir,
          message: res.message,
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      case 'restoreBundledSprites': {
        const res = await restoreBundledSprites({
          packageDir: this.extensionDir,
          configuredDir: this.ctx.cfg.gameDir,
          deps: this.deps.steamDeps,
          lang,
        });
        this.lastInstall = res.install;
        this.recordRecent(res.ok ? 'sprites.restored' : 'sprites.restore_failed', res.message);
        this.broadcastPanelSnapshot(res.install);
        return {
          ok: res.ok,
          message: res.message,
          state: this.buildSnapshot(res.install),
        };
      }

      case 'execControl': {
        const actionRaw = typeof args[0] === 'string' ? args[0] : '';
        const valid: ExecControlAction[] = ['start', 'pause', 'resume', 'revive', 'retry', 'exit_to_menu'];
        if (!valid.includes(actionRaw as ExecControlAction)) {
          return {
            ok: false,
            message: isEn ? 'Invalid control action.' : '无效的控制动作。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        const sent = this.bridge?.connected ? this.bridge.sendExecControl(actionRaw as ExecControlAction, 'webui_manual') : false;
        return {
          ok: sent,
          message: sent
            ? (isEn ? `Sent control command: ${actionRaw}` : `已向游戏发送控制指令：${actionRaw}`)
            : (isEn ? 'Game not connected; command not sent.' : '游戏未连线，指令未送达。'),
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      case 'testSay': {
        const text = typeof args[0] === 'string' ? args[0].trim() : '';
        const moodRaw = typeof args[1] === 'string' ? args[1] : undefined;
        const validMoods = ['normal', 'focus', 'happy', 'celebrate', 'sad', 'shock'];
        const mood = moodRaw && validMoods.includes(moodRaw) ? (moodRaw as CompanionMood) : undefined;
        if (!text) {
          return {
            ok: false,
            message: isEn ? 'Enter a short bubble message first.' : '请输入想发送的气泡文案。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        if (!this.bridge?.connected) {
          return {
            ok: false,
            message: isEn ? 'Game offline. Launch Dancing Line with the Mod injected first.' : '游戏尚未连线，请先启动已注入 Mod 的《跳舞的线》。',
            state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
          };
        }
        const sent = this.bridge.sendSay(text, { durationSec: 4.5, mood });
        if (sent) {
          this.recordRecent(
            'panel.say',
            isEn ? `Bubble: "${text}"${mood ? ` (${mood})` : ''}` : `发送气泡：「${text}」${mood ? `（${mood}）` : ''}`,
          );
          this.broadcastPanelSnapshot();
        }
        return {
          ok: sent,
          message: sent
            ? (isEn ? 'Bubble sent to in-game companion.' : '已推送至游戏内伴侣气泡。')
            : (isEn ? 'Failed sending bubble; connection closed.' : '发送失败，连接可能已断开。'),
          state: this.buildSnapshot(this.lastInstall ?? (await this.refreshInstall())),
        };
      }

      default:
        throw new Error(`Unknown method: ${method}`);
    }
  }

  private handlePanelStream(panel: string, socket: WorldStreamSocket): void {
    if (panel !== 'control') {
      socket.close(`unknown panel ${panel}`);
      return;
    }
    this.sockets.add(socket);
    void this.ensureDiskLoaded()
      .then(() => this.refreshInstall())
      .then((install) => {
        if (!this.sockets.has(socket)) return;
        socket.send(
          JSON.stringify({
            type: 'snapshot',
            snapshot: this.buildSnapshot(install),
          }),
        );
      })
      .catch(() => undefined);

    socket.onClose(() => {
      this.sockets.delete(socket);
    });
  }
}
