import type { ConfigGroup } from 'cortico/core/types.ts';
import { pick, type Language } from 'cortico/core/language.ts';
import type { LinePresetId, ModConfigPatch, PlayMode } from './protocol.ts';

export interface DancingLineConfig {
  enabled: boolean;
  gameDir: string;
  bridgeFile: string;
  linePreset: LinePresetId;
  avatarHeightPx: number;
  lookaheadSec: number;
  warningCooldownSec: number;
  localGameplayCues: boolean;
  localReactionBubbles: boolean;
  playMode: PlayMode;
  autopilotRiskAccepted: boolean;
  autopilotDynamicFx: boolean;
  autopilotFollowHead: boolean;
  autopilotAutoStart: boolean;
  autopilotMaxRetries: number;
  allowContinuousAutopilot: boolean;
}

export function dancingLineDefaults(): DancingLineConfig {
  return {
    enabled: false,
    gameDir: '',
    bridgeFile: '',
    linePreset: 'companion_neutral',
    avatarHeightPx: 220,
    lookaheadSec: 2.6,
    warningCooldownSec: 3.8,
    localGameplayCues: true,
    localReactionBubbles: true,
    playMode: 'companion',
    autopilotRiskAccepted: false,
    autopilotDynamicFx: true,
    autopilotFollowHead: true,
    autopilotAutoStart: false,
    autopilotMaxRetries: 5,
    allowContinuousAutopilot: false,
  };
}

export function modConfigPatchFrom(
  _cfg: DancingLineConfig,
  resolvedLang?: 'auto' | 'zh' | 'en',
): ModConfigPatch {
  const cfg = _cfg;
  const riskAccepted = Boolean(cfg.autopilotRiskAccepted);
  const requestedMode: PlayMode = cfg.playMode === 'autopilot' && riskAccepted ? 'autopilot' : 'companion';
  return {
    language: resolvedLang ?? 'auto',
    avatar_height_px: clampNumber(cfg.avatarHeightPx, 90, 520, 220),
    lookahead_sec: clampNumber(cfg.lookaheadSec, 1.0, 6.0, 2.6),
    warning_cooldown_sec: clampNumber(cfg.warningCooldownSec, 1.5, 15.0, 3.8),
    local_gameplay_cues: Boolean(cfg.localGameplayCues),
    local_reaction_bubbles: Boolean(cfg.localReactionBubbles),
    play_mode: requestedMode,
    autopilot_risk_accepted: riskAccepted,
    autopilot_dynamic_fx: cfg.autopilotDynamicFx !== false,
    autopilot_follow_head: cfg.autopilotFollowHead !== false,
    autopilot_auto_start: Boolean(cfg.autopilotAutoStart),
  };
}

function clampNumber(n: unknown, min: number, max: number, fallback: number): number {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.min(max, Math.max(min, num));
}

export function getDancingLineConfigGroup(language: Language = 'zh'): ConfigGroup {
  const t = (zh: string, en: string): string => pick(language, { zh, en });
  return {
    id: 'world:dancingline',
    owner: 'world:dancingline',
    schema: {
      type: 'object',
      title: t('《跳舞的线》', 'Dancing Line'),
      description: t(
        'Steam 路径、立绘尺寸、局内提示与桌宠行为设置。',
        'Steam path, overlay size, in-game cues, and companion behavior.',
      ),
      properties: {
        'worlds.dancingline.gameDir': {
          type: 'string',
          title: t('游戏目录', 'Game Directory'),
          description: t(
            '留空自动识别 Steam AppID 4395300，或指定含 Dancing Line.exe 的目录。',
            'Auto-detects Steam AppID 4395300 if empty.',
          ),
          'x-path': { kind: 'directory' },
          'x-hot': true,
        },
        'worlds.dancingline.linePreset': {
          type: 'string',
          title: t('台词预设', 'Cue Line Preset'),
          description: t(
            '同步至 dl_companion/lines.json，支持内建与自制预设。',
            'Syncs to dl_companion/lines.json.',
          ),
          'x-hot': true,
        },
        'worlds.dancingline.avatarHeightPx': {
          type: 'integer',
          title: t('立绘高度', 'Sprite Height'),
          description: t(
            '角落立绘基准高度，游戏内滚轮缩放同步写回 config.json。',
            'Base corner height; mouse wheel resize also updates config.json.',
          ),
          minimum: 90,
          maximum: 520,
          'x-suffix': 'px',
          'x-hot': true,
        },
        'worlds.dancingline.lookaheadSec': {
          type: 'number',
          title: t('提前预警窗口', 'Cue Lookahead'),
          description: t(
            '提前弹出连点与长直道提示的秒数。',
            'Seconds before upcoming bursts or straights to show cues.',
          ),
          minimum: 1.0,
          maximum: 6.0,
          multipleOf: 0.1,
          'x-suffix': 's',
          'x-hot': true,
        },
        'worlds.dancingline.warningCooldownSec': {
          type: 'number',
          title: t('提示冷却时间', 'Cue Cooldown'),
          description: t(
            '相邻两条局内气泡的最短间隔。',
            'Minimum interval between local cue bubbles.',
          ),
          minimum: 1.5,
          maximum: 15.0,
          multipleOf: 0.1,
          'x-suffix': 's',
          'x-hot': true,
        },
        'worlds.dancingline.localGameplayCues': {
          type: 'boolean',
          title: t('局内提示气泡', 'In-Game Cue Bubbles'),
          description: t(
            '在连点、直道、吃钻、漏钻和皇冠节点弹出提示。',
            'Show cues for bursts, straights, diamonds, crowns, and milestones.',
          ),
          'x-hot': true,
        },
        'worlds.dancingline.localReactionBubbles': {
          type: 'boolean',
          title: t('开场与失误气泡', 'Start & Crash Bubbles'),
          description: t(
            '首局开场与失误时弹出本地气泡；重开与退关仅在结算后通知桌宠。',
            'Show local bubbles on attempt #1 and crashes.',
          ),
          'x-hot': true,
        },
        'worlds.dancingline.playMode': {
          type: 'string',
          title: t('游玩模式', 'Play Mode'),
          description: t(
            'companion = 手操陪玩；autopilot = 实验性引导线代玩，会写入存档且须先确认风险声明，仅可在开跑前切换。',
            'companion = manual play; autopilot = Guide-Path automation (writes saves; requires risk consent).',
          ),
          enum: ['companion', 'autopilot'],
          'x-hot': true,
        },
        'worlds.dancingline.autopilotRiskAccepted': {
          type: 'boolean',
          title: t('确认代玩风险声明', 'Autopilot Risk Consent'),
          description: t(
            '确认开启引导线代玩会直接写入并影响本地与 Steam 存档。',
            'Confirms Autopilot saves clears, diamonds, and crowns to local and Steam saves.',
          ),
          'x-warning': true,
          'x-hot': true,
        },
        'worlds.dancingline.autopilotFollowHead': {
          type: 'boolean',
          title: t('代玩跟随线头', 'Escort Line Head'),
          description: t(
            '代玩时立绘飞入赛道跟随线头移动。',
            'Sprite moves alongside the line head during Autopilot runs.',
          ),
          'x-hot': true,
        },
        'worlds.dancingline.autopilotDynamicFx': {
          type: 'boolean',
          title: t('场景动态渲染', 'Scene Dynamic FX'),
          description: t(
            '立绘明暗与色彩随场景灯光、镜头视角及雾效实时变化。',
            'Syncs sprite tint and tilt with scene lights and camera perspective.',
          ),
          'x-hot': true,
        },
        'worlds.dancingline.autopilotAutoStart': {
          type: 'boolean',
          title: t('秘籍就绪后自动发车', 'Auto-Start on Playbook Ready'),
          description: t(
            '关闭时解锁并等待手动发车；开启后在秘籍就绪并选好皮肤后自动开始。',
            'Off waits for manual start; on launches automatically after Playbook loads.',
          ),
          'x-hot': true,
        },
        'worlds.dancingline.autopilotMaxRetries': {
          type: 'integer',
          title: t('单关连续失误重跑上限', 'Max Consecutive Auto-Retries'),
          description: t(
            '连续失误达到此次数后停手等待操作。',
            'Stops automatic retries after reaching this consecutive crash limit.',
          ),
          minimum: 0,
          maximum: 15,
          'x-hot': true,
        },
        'worlds.dancingline.allowContinuousAutopilot': {
          type: 'boolean',
          title: t('允许通关后连续推进', 'Continue After Clear'),
          description: t(
            '默认通关即停手汇报；开启后允许自主继续下一关或重试。',
            'Off by default to stop on every clear; enables continuous autonomous runs.',
          ),
          'x-warning': true,
          'x-hot': true,
        },
        'worlds.dancingline.bridgeFile': {
          type: 'string',
          title: t('桥接发现文件路径', 'Bridge Discovery File'),
          description: t(
            '留空使用默认路径 %LOCALAPPDATA%\\Coopanion\\dancingline-bridge.json。',
            'Leave empty for default %LOCALAPPDATA%\\Coopanion\\dancingline-bridge.json.',
          ),
          'x-hot': false,
        },
      },
    },
  };
}

export const DANCINGLINE_CONFIG_GROUP: ConfigGroup = getDancingLineConfigGroup('zh');
