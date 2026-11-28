import type { ConfigGroup } from 'cortico/core/types.ts';
import type { Language } from 'cortico/core/language.ts';
import type { LinePresetId, ModConfigPatch, PlayMode } from './protocol.ts';

export type ModLanguagePreference = 'auto' | 'zh' | 'en';

export interface DancingLineConfig {
  enabled: boolean;
  gameDir: string;
  bridgeFile: string;
  modLanguage?: ModLanguagePreference;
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
    modLanguage: 'auto',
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
  cfg: DancingLineConfig,
  resolvedLang?: 'zh' | 'en',
): ModConfigPatch {
  const riskAccepted = Boolean(cfg.autopilotRiskAccepted);
  const requestedMode: PlayMode = cfg.playMode === 'autopilot' && riskAccepted ? 'autopilot' : 'companion';
  const langPref = cfg.modLanguage === 'zh' || cfg.modLanguage === 'en' ? cfg.modLanguage : (resolvedLang ?? 'auto');
  return {
    language: langPref,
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
  const isEn = language !== 'zh';
  return {
    id: 'world:dancingline',
    owner: 'world:dancingline',
    schema: {
      type: 'object',
      title: isEn ? 'Dancing Line Companion Settings (by 云纪)' : '《跳舞的线》伴侣设置（作者：云纪）',
      description: isEn
        ? 'Steam game path, overlay sprite size, bilingual Mod cues, and companion behavior. Most options hot-reload while the game runs.'
        : 'Steam 版游戏目录、立绘尺寸、局内语言、预警节奏与桌宠联动选项。绝大多数参数支持游戏运行时热更新。',
      properties: {
        'worlds.dancingline.gameDir': {
          type: 'string',
          title: isEn ? 'Game Install Directory' : '游戏安装目录',
          description: isEn
            ? 'Leave empty to auto-detect Steam AppID 4395300 (Dancing Line), or pick the folder containing Dancing Line.exe.'
            : '留空自动识别 Steam AppID 4395300（Dancing Line）；手动选择包含 Dancing Line.exe 的文件夹。',
          'x-path': { kind: 'directory' },
          'x-hot': true,
        },
        'worlds.dancingline.modLanguage': {
          type: 'string',
          title: isEn ? 'In-Game Mod Language' : '局内 Mod 语言',
          description: isEn
            ? 'auto follows Windows UI / Cortico language; zh forces Simplified Chinese; en forces English inside the game overlay.'
            : 'auto 自动跟随系统/面板语言；zh 强制中文；en 强制英文（实时热更新至游戏内提示与默认语料）。',
          enum: ['auto', 'zh', 'en'],
          'x-hot': true,
        },
        'worlds.dancingline.linePreset': {
          type: 'string',
          title: isEn ? 'Cue Line Preset' : '台词预设',
          description: isEn
            ? 'Select a built-in preset (companion_neutral / companion_en / coach / chill / minimal / silent) or a custom preset; syncs cleanly to dl_companion/lines.json.'
            : '选择系统预设（companion_neutral / companion_en / coach / chill / minimal / silent）或玩家自制预设，切换后会写入 dl_companion/lines.json 并实时热推送。',
          'x-hot': true,
        },
        'worlds.dancingline.avatarHeightPx': {
          type: 'integer',
          title: isEn ? 'Sprite Height (px)' : '立绘显示高度',
          description: isEn
            ? 'Base corner sprite height in pixels. Scrolling the mouse wheel over the sprite also updates config.json.'
            : '角落立绘基准高度（像素）。游戏内滚轮缩放也会同步写回 config.json。',
          minimum: 90,
          maximum: 520,
          'x-suffix': 'px',
          'x-hot': true,
        },
        'worlds.dancingline.lookaheadSec': {
          type: 'number',
          title: isEn ? 'Cue Lookahead Window' : '连点/直道提前预警窗口',
          description: isEn
            ? 'Seconds before an upcoming burst or long straight to trigger an in-game cue bubble.'
            : 'Mod 扫描点击时间表并提前弹出气泡提示的秒数。',
          minimum: 1.0,
          maximum: 6.0,
          multipleOf: 0.1,
          'x-suffix': 's',
          'x-hot': true,
        },
        'worlds.dancingline.warningCooldownSec': {
          type: 'number',
          title: isEn ? 'Cue Cooldown' : '预警触发最短冷却',
          description: isEn
            ? 'Minimum interval between local cue bubbles to prevent spam on dense sections.'
            : '相邻两次局内预警气泡的最短间隔，避免高密度路段刷屏。',
          minimum: 1.5,
          maximum: 15.0,
          multipleOf: 0.1,
          'x-suffix': 's',
          'x-hot': true,
        },
        'worlds.dancingline.localGameplayCues': {
          type: 'boolean',
          title: isEn ? 'Enable In-Game Gameplay Cues' : '开启局内预警与收集气泡',
          description: isEn
            ? 'Show local bubbles for fast bursts, long straights, diamonds, crowns, and progress milestones.'
            : '在游戏内角落立绘上方显示连点预警、长直道摸鱼、钻石收集/漏钻、皇冠台词与百分比节点提示。',
          'x-hot': true,
        },
        'worlds.dancingline.localReactionBubbles': {
          type: 'boolean',
          title: isEn ? 'Enable Start & Crash Reaction Bubbles' : '开启首局开场/失误本地气泡',
          description: isEn
            ? 'Show a local bubble on attempt #1 and crashes while still reporting to the pet only on clears or menu exits.'
            : '首局开始（第1次）与失误时在游戏内弹本地台词气泡；重开与退回选关仍由 World 静默记账并仅在通关/退回选关时唤醒桌宠。',
          'x-hot': true,
        },
        'worlds.dancingline.playMode': {
          type: 'string',
          title: isEn ? 'Play Mode (Companion / Experimental Autopilot)' : '游玩模式（陪玩 / 伴侣自己玩）',
          description: isEn
            ? 'companion=Manual play; autopilot=Experimental Guide-Path Autopilot (writes saves; requires risk acknowledgment before run start).'
            : 'companion=陪玩手操；autopilot=伴侣代玩（警告：会直接污染存档且一定程度视为作弊，必须先确认风险声明，且仅可在开跑前切换）。',
          enum: ['companion', 'autopilot'],
          'x-hot': true,
        },
        'worlds.dancingline.autopilotRiskAccepted': {
          type: 'boolean',
          title: isEn ? 'Acknowledge Autopilot Save & Fairness Risks' : '已确认代玩存档污染与作弊风险',
          description: isEn
            ? 'Confirms you understand Autopilot writes progress, diamonds, crowns, and clears directly to Steam/local saves.'
            : '勾选表示你已知晓开启【伴侣自己玩 / Autopilot】会写入本地/Steam 存档且无法防止污染，并自行承担相关风险。',
          'x-hot': true,
        },
        'worlds.dancingline.autopilotFollowHead': {
          type: 'boolean',
          title: isEn ? 'Autopilot Sprite Escorts Line Head' : '代玩模式跟随线头漂移走动',
          description: isEn
            ? 'When enabled, the sprite leaves the screen corner and escorts the moving line head in Autopilot.'
            : '开启 Autopilot 后，立绘飞入赛道旁随箭头漂移走动，不再停在固定角落。',
          'x-hot': true,
        },
        'worlds.dancingline.autopilotDynamicFx': {
          type: 'boolean',
          title: isEn ? 'Autopilot Scene Lighting & Camera Tilt FX' : '代玩模式场景动态渲染（局部光照 / 转视角 / 变色）',
          description: isEn
            ? 'Sync sprite tint with scene directional + local Point/Spot lights and subtle 3D camera perspective.'
            : 'Autopilot 局内开启后，立绘随场景明暗（含局部点/聚光灯）、主相机旋转（3D 透视变视角）与光源/雾效色（动态变色）联动渲染。',
          'x-hot': true,
        },
        'worlds.dancingline.autopilotAutoStart': {
          type: 'boolean',
          title: isEn ? 'Auto-Start Run When Playbook Ready' : '秘籍写完后自动发车（免手动确认开跑）',
          description: isEn
            ? 'Off (default): unlocks Start after Playbook loads so you start manually. On: launches automatically when ready.'
            : '关闭（默认）：写完秘籍后解除发车锁并请玩家点击屏幕发车；开启：秘籍就绪且选完皮肤后直接自动发车开跑。',
          'x-hot': true,
        },
        'worlds.dancingline.autopilotMaxRetries': {
          type: 'integer',
          title: isEn ? 'Autopilot Max Consecutive Retries' : '单关连续失误自改重跑上限',
          description: isEn
            ? 'Stops Autopilot auto-retries after this many consecutive crashes on a level to conserve tokens.'
            : 'Autopilot 局内连续失败超过此次数后停手等待玩家决定（避免无限试错消耗过多 Token）。',
          minimum: 0,
          maximum: 15,
          'x-hot': true,
        },
        'worlds.dancingline.allowContinuousAutopilot': {
          type: 'boolean',
          title: isEn ? '[Advanced] Allow Continuous Runs After Clear' : '[隐藏高压选项] 允许通关后继续自主尝试/连打',
          description: isEn
            ? 'Off by default (stops on every clear). Enable only if you accept continuous saves and extra token spend.'
            : '默认关闭（每关通关即停手向玩家汇报战果）；仅在完全知晓风控与Token消耗风险下手动开启，允许伴侣自主继续下一关或持续练习。',
          'x-hot': true,
        },
        'worlds.dancingline.bridgeFile': {
          type: 'string',
          title: isEn ? 'WebSocket Discovery File (Advanced)' : 'WebSocket 发现文件路径（高级）',
          description: isEn
            ? 'Leave empty for default %LOCALAPPDATA%\\Coopanion\\dancingline-bridge.json.'
            : '留空使用默认 %LOCALAPPDATA%\\Coopanion\\dancingline-bridge.json；仅测试或自定义目录时需要修改。',
          'x-hot': false,
        },
      },
    },
  };
}

export const DANCINGLINE_CONFIG_GROUP: ConfigGroup = getDancingLineConfigGroup('zh');
