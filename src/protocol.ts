export type CompanionMood = 'normal' | 'focus' | 'happy' | 'celebrate' | 'sad' | 'shock';

export type PlayMode = 'companion' | 'autopilot';

export type RunPhase = 'menu' | 'ready' | 'playing' | 'post_crash' | 'post_clear';

export type BuiltinLinePresetId = 'companion_neutral' | 'companion_en' | 'coach' | 'chill' | 'minimal' | 'silent';

export type LinePresetId = BuiltinLinePresetId | (string & {});

export interface LinePresetEntry {
  id: string;
  name: string;
  desc: string;
  nameEn?: string;
  descEn?: string;
  builtin: boolean;
}

export interface CustomLinePreset extends LinePresetEntry {
  builtin: false;
  lines: LineBank;
}

export type PlaybookAction = 'tap' | 'pause';

export type ExecControlAction = 'start' | 'pause' | 'resume' | 'revive' | 'retry' | 'exit_to_menu';

export interface PlaybookStep {
  id: number;
  time: number;
  action: PlaybookAction;
  note?: string;
  prevTime?: number;
  editedNote?: string;
}

export interface DriftHotspot {
  step: number;
  pb_idx?: number;
  time: number;
  guide_time?: number;
  dt_ms?: number;
  offset: number;
}

export interface DriftMissedDiamond {
  idx: number;
  time: number;
  min_dist: number;
}

export interface DriftSpatialFallback {
  step: number;
  pb_idx: number;
  time: number;
  reason: 'coord_break' | 'no_guide' | 'spatial_clamp' | string;
  dy: number;
  dist_xz: number;
}

export interface DriftJumpBreak {
  gp_idx: number;
  time: number;
  dy: number;
  dist: number;
}

export interface DriftAnalysisReport {
  has_guide: boolean;
  guide_points?: number;
  level_speed?: number;
  trace_turns?: number;
  matched_turns?: number;
  first_drift_step?: number;
  first_drift_pb_idx?: number;
  first_drift_time?: number;
  first_drift_guide_time?: number;
  first_drift_dt_ms?: number;
  first_drift_offset?: number;
  max_drift_step?: number;
  max_drift_pb_idx?: number;
  max_drift_time?: number;
  max_drift_offset?: number;
  hotspots?: DriftHotspot[];
  missed_diamonds?: DriftMissedDiamond[];
  fallback_count?: number;
  spatial_fallbacks?: DriftSpatialFallback[];
  unscripted_count?: number;
  unscripted_turns?: number[];
  guide_break_count?: number;
  jump_breaks?: DriftJumpBreak[];
}

export interface PlaybookMistakeRecord {
  attempt: number;
  revision: number;
  time: number;
  percent: number;
  reason: string;
  killSound?: string;
  failedStepId?: number;
  failedStepTime?: number;
  rootCauseStepId?: number;
  rootCauseTime?: number;
  rootCauseOffset?: number;
  rootCauseDtMs?: number;
  note?: string;
  fixedByRevision?: number;
  ts: number;
}

export interface PlaybookRevision {
  revision: number;
  createdAt: number;
  author: 'pet' | 'auto_draft' | 'patch';
  summary: string;
  steps: PlaybookStep[];
  mistakes: PlaybookMistakeRecord[];
  obsolete?: boolean;
}

export interface PlaybookRecord {
  level: string;
  levelTitle: string;
  durationSec: number;
  totalDiamonds: number;
  checkpoints: number[];
  currentRevision: number;
  revisions: PlaybookRevision[];
  mistakes: PlaybookMistakeRecord[];
  clearedWithRevision?: number;
  updatedAt: number;
}

export interface PlaybookSummary {
  level: string;
  levelTitle: string;
  currentRevision: number;
  stepCount: number;
  mistakeCount: number;
  cleared: boolean;
  updatedAt: number;
  filePath?: string;
}

export interface LevelIntelSnapshot {
  level: string;
  levelTitle: string;
  remixTitle?: string;
  isRemix?: boolean;
  clicks: number;
  bursts: number;
  straights: number;
  durationSec: number;
  totalDiamonds: number;
  levelSpeed?: number;
  guidePoints?: number;
  guideBreakCount?: number;
  guideBreaks?: Array<{ idx: number; time: number; dy: number; dist: number }>;
  clickTimes: number[];
  diamondTimes: number[];
  checkpoints: number[];
  burstRanges: Array<{ start: number; end: number; count: number }>;
  straightRanges: Array<{ start: number; end: number }>;
  capturedAt: number;
}

export interface GameStateSnapshot {
  in_level: boolean;
  phase: RunPhase;
  level: string;
  level_title: string;
  percent: number;
  time: number;
  diamonds: number;
  total_diamonds: number;
  crowns: number;
  clicks: number;
  bursts: number;
  attempts: number;
  revives?: number;
  play_mode?: PlayMode;
  mode_locked?: boolean;
  paused?: boolean;
  can_start?: boolean;
  script_ready?: boolean;
  script_revision?: number;
  waiting_script?: boolean;
  env_brightness?: number;
}

export interface CompanionReadyEvent {
  ts: number;
  seq: number;
  type: 'companion.ready';
  version: string;
  stage: string;
}

export interface LevelEnterEvent {
  ts: number;
  seq: number;
  type: 'level.enter';
  level: string;
  level_title: string;
  remix_title?: string;
  is_remix?: boolean;
  clicks: number;
  bursts: number;
  straights: number;
  duration_sec?: number;
  level_speed?: number;
  guide_points?: number;
  guide_break_count?: number;
  guide_breaks?: Array<{ idx: number; time: number; dy: number; dist: number }>;
  total_diamonds?: number;
  burst_times?: number[];
  burst_ranges?: Array<{ start: number; end: number; count: number }>;
  straight_ranges?: Array<{ start: number; end: number }>;
  click_times?: number[];
  diamond_times?: number[];
  checkpoints?: number[];
  play_mode?: PlayMode;
}

export interface LevelStartEvent {
  ts: number;
  seq: number;
  type: 'level.start';
  level: string;
  level_title: string;
  attempt: number;
  play_mode?: PlayMode;
}

export interface DiamondCollectedEvent {
  ts: number;
  seq: number;
  type: 'diamond.collected';
  level: string;
  percent: number;
  time: number;
  diamonds: number;
}

export interface DiamondMissedEvent {
  ts: number;
  seq: number;
  type: 'diamond.missed';
  level: string;
  percent: number;
  time: number;
  diamond_idx: number;
  diamonds: number;
  min_dist?: number;
  drift?: DriftAnalysisReport;
}

export interface CrownCollectedEvent {
  ts: number;
  seq: number;
  type: 'crown.collected';
  level: string;
  percent: number;
  time: number;
  crowns: number;
  star_id: number;
}

export interface PlayerCrashEvent {
  ts: number;
  seq: number;
  type: 'player.crash';
  level: string;
  level_title: string;
  percent: number;
  time: number;
  diamonds: number;
  total_diamonds?: number;
  crowns?: number;
  attempt?: number;
  revives?: number;
  reason: string;
  kill_sound?: string | boolean;
  play_mode?: PlayMode;
  drift?: DriftAnalysisReport;
}

export interface LevelReviveEvent {
  ts: number;
  seq: number;
  type: 'level.revive';
  level: string;
  level_title: string;
  percent: number;
  time: number;
  diamonds: number;
  crowns: number;
  attempt?: number;
  revives: number;
}

export interface LevelCompleteEvent {
  ts: number;
  seq: number;
  type: 'level.complete';
  level: string;
  level_title: string;
  percent: number;
  time: number;
  diamonds: number;
  total_diamonds: number;
  crowns: number;
  attempt: number;
  revives?: number;
  play_mode?: PlayMode;
  drift?: DriftAnalysisReport;
}

export interface LevelExitEvent {
  ts: number;
  seq: number;
  type: 'level.exit';
  level: string;
  percent: number;
  play_mode?: PlayMode;
}

export interface LevelCatalogEntry {
  level: string;
  title: string;
  unlocked: boolean;
  completed: boolean;
  perfect: boolean;
  best_percent: number;
  best_diamonds: number;
  total_diamonds: number;
  best_crowns: number;
  clicks: number;
  duration_sec: number;
}

export type ModEventMessage =
  | CompanionReadyEvent
  | LevelEnterEvent
  | LevelStartEvent
  | LevelReviveEvent
  | DiamondCollectedEvent
  | DiamondMissedEvent
  | CrownCollectedEvent
  | PlayerCrashEvent
  | LevelCompleteEvent
  | LevelExitEvent;

export type ModInboundMessage =
  | { type: 'hello'; game: string; version: string; author?: string; language?: 'zh' | 'en' }
  | { type: 'ping'; ts?: number }
  | ({ type: 'state' } & GameStateSnapshot)
  | { type: 'level.catalog'; levels: LevelCatalogEntry[] }
  | ModEventMessage;

export interface ModConfigPatch {
  language?: 'auto' | 'zh' | 'en';
  avatar_height_px: number;
  lookahead_sec: number;
  warning_cooldown_sec: number;
  local_gameplay_cues: boolean;
  local_reaction_bubbles: boolean;
  play_mode: PlayMode;
  autopilot_risk_accepted: boolean;
  autopilot_dynamic_fx: boolean;
  autopilot_follow_head: boolean;
  autopilot_auto_start: boolean;
}

export const LINE_FIELD_KEYS = [
  'greeting',
  'level_start',
  'upcoming_burst',
  'long_straight',
  'diamond_collected',
  'diamond_missed',
  'crown_collected',
  'crash',
] as const;

export type LineFieldKey = (typeof LINE_FIELD_KEYS)[number];

export interface PercentCue {
  percent: number;
  text: string;
}

export interface LevelLineSet {
  level_start?: string[];
  upcoming_burst?: string[];
  long_straight?: string[];
  diamond_collected?: string[];
  diamond_missed?: string[];
  crown_collected?: string[];
  crash?: string[];
  percents?: PercentCue[];
}

export interface DefaultLineSet extends LevelLineSet {
  greeting?: string[];
}

export interface LineBank {
  default: DefaultLineSet;
  autopilot?: LevelLineSet;
  levels: Record<string, LevelLineSet>;
}

export type OutboundCommand =
  | { type: 'say'; text: string; duration_sec: number; mood?: CompanionMood }
  | { type: 'set_lines'; lines: LineBank }
  | { type: 'set_config'; config: Partial<ModConfigPatch> }
  | {
      type: 'set_script';
      level: string;
      revision: number;
      script_ready: boolean;
      on_crash?: 'stop' | 'revive' | 'retry';
      max_revives?: number;
      steps: Array<{ time: number; action: PlaybookAction; note?: string }>;
    }
  | { type: 'exec_control'; action: ExecControlAction; reason?: string }
  | { type: 'request_state' }
  | { type: 'pong'; ts?: number }
  | { type: 'bye'; reason?: string };

export interface CrashRecord {
  attempt: number;
  percent: number;
  time: number;
  reason: string;
  kill_sound?: string;
  diamonds: number;
}

export interface MissedDiamondRecord {
  attempt: number;
  diamond_idx: number;
  percent: number;
  time: number;
}

export interface SessionTrackerState {
  level: string;
  levelTitle: string;
  playMode?: PlayMode;
  enteredAt: number;
  attempts: number;
  revives: number;
  cleared: boolean;
  bestPercent: number;
  bestTime: number;
  diamondsCollectedMax: number;
  totalDiamonds: number;
  crownsMax: number;
  crashes: CrashRecord[];
  missedDiamonds: MissedDiamondRecord[];
}

export interface LevelHistoryStats {
  level: string;
  levelTitle: string;
  playMode?: PlayMode;
  plays: number;
  clears: number;
  bestPercent: number;
  bestDiamonds: number;
  totalDiamonds: number;
  bestCrowns: number;
  totalCrashes: number;
  lastCrashPercents: number[];
  lastPlayedAt: number;
}

export type InstallStatusKind =
  | 'no_game_dir'
  | 'invalid_game_dir'
  | 'not_installed'
  | 'installed'
  | 'outdated'
  | 'foreign_hid';

export interface InstallStatus {
  status: InstallStatusKind;
  gameDir: string | null;
  detectedSource: 'configured' | 'steam_registry' | 'steam_library' | 'none';
  gameRunning: boolean;
  hasForeignHid: boolean;
  hasForeignBackup: boolean;
  installedVersion: string | null;
  bundledVersion: string;
  managedFiles: string[];
  note: string;
  customSpritesProtected?: boolean;
  spriteFilesStatus?: Array<{ name: string; status: 'bundled' | 'custom' | 'missing' }>;
}

export interface AutopilotPanelStatus {
  playMode: PlayMode;
  effectiveMode: PlayMode;
  riskAccepted: boolean;
  modeLocked: boolean;
  lockReason: string | null;
  dynamicFx: boolean;
  followHead: boolean;
  autoStart: boolean;
  maxRetries: number;
  allowContinuous: boolean;
  canStart: boolean;
  scriptReady: boolean;
  scriptRevision: number;
  waitingScript: boolean;
  consecutiveAutoRetries: number;
  continuousClearsInSession: number;
}

export interface PanelSnapshot {
  connected: boolean;
  modVersion: string | null;
  discoveryFile: string;
  install: InstallStatus;
  config: {
    gameDir: string;
    linePreset: LinePresetId;
    avatarHeightPx: number;
    lookaheadSec: number;
    warningCooldownSec: number;
    localGameplayCues: boolean;
    localReactionBubbles: boolean;
    playMode?: PlayMode;
    autopilotRiskAccepted?: boolean;
    autopilotDynamicFx?: boolean;
    autopilotFollowHead?: boolean;
    autopilotAutoStart?: boolean;
    autopilotMaxRetries?: number;
    allowContinuousAutopilot?: boolean;
  };
  autopilot?: AutopilotPanelStatus;
  game: GameStateSnapshot | null;
  session: SessionTrackerState | null;
  activeIntel?: LevelIntelSnapshot | null;
  activePlaybook?: PlaybookRecord | null;
  playbooks?: PlaybookSummary[];
  lines: LineBank;
  presets?: LinePresetEntry[];
  history: LevelHistoryStats[];
  catalog: LevelCatalogEntry[];
  recentEvents: Array<{ ts: number; kind: string; text: string }>;
  canGenerateAiLines: boolean;
}
