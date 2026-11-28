import type { WebUiPanelContext, WebUiSelectOptions } from 'cortico/web/shared/client-panel.ts';
import type {
  CompanionMood,
  InstallStatus,
  LevelLineSet,
  LineBank,
  LinePresetEntry,
  PanelSnapshot,
  PlaybookRecord,
} from '../protocol.ts';

interface ActionResponse {
  ok: boolean;
  mode?: 'inline' | 'event_pushed';
  message: string;
  presetId?: string;
  state: PanelSnapshot;
}

type MainTabId = 'play' | 'playbook' | 'lines' | 'history';
type LinesSubTabId = 'companion' | 'autopilot' | 'levels';

const LINE_KEYS: Array<{
  key: 'greeting' | 'level_start' | 'upcoming_burst' | 'long_straight' | 'diamond_collected' | 'diamond_missed' | 'crown_collected' | 'crash';
  zh: string;
  en: string;
  hintZh: string;
  hintEn: string;
}> = [
  { key: 'greeting', zh: '启动问候', en: 'Greeting', hintZh: '每行一条，游戏内随机抽取（不连重复）', hintEn: 'Random non-repeating draw (one per line)' },
  { key: 'level_start', zh: '首把开场', en: 'First Start', hintZh: '每关第1次开始时弹出', hintEn: 'Shown on attempt #1 only' },
  { key: 'upcoming_burst', zh: '连点预警', en: 'Burst Cue', hintZh: '前方进入密集节奏连点时触发', hintEn: 'Triggered ahead of dense click bursts' },
  { key: 'long_straight', zh: '长直道放松', en: 'Long Straight', hintZh: '前方长直线过渡段触发', hintEn: 'Shown before long straight stretches' },
  { key: 'diamond_collected', zh: '吃到钻石', en: 'Diamond +1', hintZh: '支持 {diamonds}、{percent}', hintEn: 'Supports {diamonds}, {percent}' },
  { key: 'diamond_missed', zh: '漏掉钻石', en: 'Diamond Missed', hintZh: '支持 {percent}', hintEn: 'Supports {percent}' },
  { key: 'crown_collected', zh: '拿到皇冠', en: 'Crown +1', hintZh: '支持 {crowns}、{percent}', hintEn: 'Supports {crowns}, {percent}' },
  { key: 'crash', zh: '失误本地气泡', en: 'Local Crash Bubble', hintZh: '开启失误气泡后弹出；支持 {percent}、{time}', hintEn: 'Supports {percent}, {time}' },
];

const DEFAULT_PRESET_ENTRIES: LinePresetEntry[] = [
  {
    id: 'companion_neutral',
    name: '元气伴侣（默认）',
    nameEn: 'Energetic Companion (Default ZH)',
    desc: '活泼陪伴风，多句随机抽取、节拍预警与关卡节点全覆盖',
    descEn: 'Warm, lively Chinese companion lines with multi-line pools & beat cues',
    builtin: true,
  },
  {
    id: 'companion_en',
    name: '英文元气伴侣',
    nameEn: 'Energetic Companion (Default EN)',
    desc: '英文陪伴风，多句随机抽取与关卡节点全覆盖',
    descEn: 'Lively English companion lines with random multi-line pools & beat cues',
    builtin: true,
  },
  {
    id: 'coach',
    name: '节奏教练',
    nameEn: 'Rhythm Coach',
    desc: '干练拍点指引与失误复盘',
    descEn: 'Crisp beat prompts and run debriefs',
    builtin: true,
  },
  {
    id: 'chill',
    name: '佛系陪听',
    nameEn: 'Chill Listener',
    desc: '舒缓鼓励向，顺着音乐享受节奏',
    descEn: 'Relaxed music-first encouragement',
    builtin: true,
  },
  {
    id: 'minimal',
    name: '极简提示',
    nameEn: 'Minimal Cues',
    desc: '仅保留连点预警与皇冠关键提示',
    descEn: 'Keeps only burst cues and crown milestones',
    builtin: true,
  },
  {
    id: 'silent',
    name: '纯静默',
    nameEn: 'Silent',
    desc: '清空所有本地预设气泡',
    descEn: 'Clears all local preset bubbles',
    builtin: true,
  },
];

const MOOD_ITEMS: Array<{ value: CompanionMood; zh: string; en: string }> = [
  { value: 'normal', zh: 'normal（平常）', en: 'normal (Neutral)' },
  { value: 'focus', zh: 'focus（专注）', en: 'focus (Alert)' },
  { value: 'happy', zh: 'happy（开心）', en: 'happy (Upbeat)' },
  { value: 'celebrate', zh: 'celebrate（庆祝）', en: 'celebrate (Cheering)' },
  { value: 'sad', zh: 'sad（失落）', en: 'sad (Bummed)' },
  { value: 'shock', zh: 'shock（震惊）', en: 'shock (Startled)' },
];

function joinLines(arr?: string[]): string {
  return Array.isArray(arr) ? arr.join('\n') : '';
}

function splitLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeClientPresetId(raw: string | undefined): string {
  const s = (raw ?? '').trim();
  return !s || s === 'yunhui' ? 'companion_neutral' : s;
}

const controlPanel = {
  mount(ctx: WebUiPanelContext): void {
    const ui = ctx.ui;
    const isEn = ctx.language === 'en';
    const root = ui.h('div', 'dl-panel');
    ctx.root.replaceChildren(root);

    let currentState: PanelSnapshot | null = null;
    let busy = false;
    let dirtyLines = false;
    let viewedPlaybook: PlaybookRecord | null = null;
    let selectedPlaybookLevel = '';
    let selectedRevisionNum: number | null = null;
    let activeTab: MainTabId = 'play';
    let activeLinesSubTab: LinesSubTabId = 'companion';
    let historyFilter: 'all' | 'companion' | 'autopilot' = 'all';
    let cachedPresets: LinePresetEntry[] = [...DEFAULT_PRESET_ENTRIES];

    const makeCheck = (labelText: string, initial: boolean, onChange: (checked: boolean) => void) => {
      const wrap = ui.h('label', 'dl-check-wrap');
      const chk = ui.h('input', 'dl-check') as HTMLInputElement;
      chk.type = 'checkbox';
      chk.checked = initial;
      chk.addEventListener('change', () => onChange(chk.checked), { signal: ctx.signal });
      wrap.append(chk, ui.h('span', '', labelText));
      return { wrap, chk };
    };

    // -----------------------------------------------------------------------
    // 顶部常驻概览栏（状态灯 + 实时战况）
    // -----------------------------------------------------------------------
    const topStrip = ui.h('div', 'dl-top-strip');
    const topHead = ui.h('div', 'dl-top-head');
    const topTitle = ui.h('span', 'dl-top-title', isEn ? 'Live Session' : '实时状态概览');
    const badgeRow = ui.rowbar();
    const authorPill = ui.pill(isEn ? 'Author: 云纪' : '作者：云纪', 'plain');
    const modLangSelect = ui.select({
      options: [
        { value: 'auto', label: isEn ? 'Mod: Auto' : 'Mod语言: 自动' },
        { value: 'zh', label: isEn ? 'Mod: 中文' : 'Mod语言: 中文' },
        { value: 'en', label: isEn ? 'Mod: English' : 'Mod语言: English' },
      ],
      value: 'auto',
    });
    modLangSelect.classList.add('dl-lang-select');
    modLangSelect.addEventListener('change', () => {
      void runAction('setModLanguage', [modLangSelect.value], installMsg);
    }, { signal: ctx.signal });
    const installPill = ui.pill(isEn ? 'Checking...' : '检测中...', 'plain');
    const connPill = ui.pill(isEn ? 'Game Offline' : '游戏未连线', 'off');
    const modePill = ui.pill(isEn ? 'Mode: Companion' : '当前：陪玩模式', 'off');
    const scriptPill = ui.pill(isEn ? 'Playbook: Idle' : '秘籍：待生成', 'off');
    const runChip = ui.chip('', 'plain');
    runChip.hidden = true;
    badgeRow.append(authorPill, modLangSelect, installPill, connPill, modePill, scriptPill, runChip);
    topHead.append(topTitle, badgeRow);

    const statsHost = ui.h('div', 'dl-stats-host');
    topStrip.append(topHead, statsHost);

    // -----------------------------------------------------------------------
    // 4 栏标签页导航
    // -----------------------------------------------------------------------
    const tabsBar = ui.h('div', 'dl-tabs');
    const tabMeta: Array<{ id: MainTabId; zh: string; en: string }> = [
      { id: 'play', zh: '控制台与代玩', en: 'Play & Setup' },
      { id: 'playbook', zh: '通关秘籍本', en: 'Playbooks' },
      { id: 'lines', zh: '台词与预设', en: 'Lines & Presets' },
      { id: 'history', zh: '战绩与歌单', en: 'History & Catalog' },
    ];
    const tabButtons = new Map<MainTabId, HTMLButtonElement>();
    const tabPanels = new Map<MainTabId, HTMLDivElement>();

    const switchMainTab = (next: MainTabId): void => {
      activeTab = next;
      for (const [id, btn] of tabButtons) {
        btn.classList.toggle('is-active', id === next);
      }
      for (const [id, panel] of tabPanels) {
        panel.classList.toggle('is-hidden', id !== next);
      }
    };

    for (const t of tabMeta) {
      const btn = ui.h('button', `dl-tab-btn${t.id === activeTab ? ' is-active' : ''}`, isEn ? t.en : t.zh) as HTMLButtonElement;
      btn.type = 'button';
      btn.addEventListener('click', () => switchMainTab(t.id), { signal: ctx.signal });
      tabButtons.set(t.id, btn);
      tabsBar.append(btn);

      const pane = ui.h('div', `dl-tab-panel${t.id === activeTab ? '' : ' is-hidden'}`);
      tabPanels.set(t.id, pane);
    }

    // -----------------------------------------------------------------------
    // Tab 1: 控制台与代玩（首页显眼一键注入 + 大卡片手操/代玩切换 + 次要折叠）
    // -----------------------------------------------------------------------
    const installSheet = ui.sheet({
      title: isEn ? 'Steam Detection & Reversible Mod Injection' : '第 1 步：Steam Mod 注入与启动',
      en: 'Steam AppID 4395300',
      desc: isEn
        ? '1) Inject mod below -> 2) Launch Steam Dancing Line -> 3) Pick Manual or Autopilot mode.'
        : '新手 3 步上手：① 点下方「一键注入 Mod」 → ② 打开 Steam《跳舞的线》→ ③ 下方自由切换手操/伴侣代玩。',
    });

    const onboardBanner = ui.h(
      'div',
      'dl-onboard-banner',
      isEn
        ? 'Getting started: click Install / Update Mod below, then launch Dancing Line from Steam.'
        : '提示：尚未检测到已就绪注入；请确认下方游戏路径无误后点击蓝色「一键注入 Mod」按钮（游戏需处于关闭状态）。',
    );

    const pathInput = ui.input({
      cls: 'mono dl-path-input',
      placeholder: isEn ? 'Steam Dancing Line directory (empty = auto)' : '留空自动识别 Steam 路径，或点击右侧浏览',
    });
    const pickBtn = ui.button(isEn ? 'Browse...' : '选择目录', {
      size: 'sm',
      onClick: () => {
        void onPickDir();
      },
    });
    const redetectBtn = ui.button(isEn ? 'Auto-Detect Steam' : '重测 Steam 路径', {
      size: 'sm',
      onClick: () => {
        void runAction('detectSteam', [true]);
      },
    });
    const pathRow = ui.rowbar();
    pathRow.classList.add('dl-path-row');
    pathRow.append(pathInput, pickBtn, redetectBtn);

    const installActions = ui.actions();
    const injectBtn = ui.button(isEn ? 'Install / Update Mod' : '一键注入 Mod', {
      variant: 'primary',
      onClick: () => {
        void runAction('install', []);
      },
    });
    const saveDirBtn = ui.button(isEn ? 'Apply Path' : '应用路径', {
      size: 'sm',
      onClick: () => {
        void runAction('setGameDir', [pathInput.value.trim()]);
      },
    });
    const openSpritesBtn = ui.button(isEn ? 'Open Sprites Folder' : '📂 打开立绘目录', {
      size: 'sm',
      onClick: () => {
        void runAction('openSpritesFolder', []);
      },
    });
    installActions.append(injectBtn, saveDirBtn, openSpritesBtn);

    // 把低频维护项（卸载、立绘更换工作流）收到二级折叠里
    const maintenanceDetails = ui.h('details', 'dl-secondary-box');
    const maintenanceSummary = ui.h(
      'summary',
      'dl-secondary-summary',
      isEn ? '🎨 Custom Sprites (dl_companion/sprites/) & Uninstall / Repair' : '🎨 自制立绘更换工作流与维护操作（打开目录 / 恢复默认 / 清空注入）',
    );
    const maintenanceBody = ui.h('div', 'dl-secondary-body');

    const maintActions = ui.actions();
    const openSpritesInnerBtn = ui.button(isEn ? 'Open Sprites Folder' : '📂 打开立绘根目录', {
      variant: 'primary',
      size: 'sm',
      onClick: () => {
        void runAction('openSpritesFolder', []);
      },
    });
    const restoreSpritesBtn = ui.button(isEn ? 'Restore Default Sprites' : '恢复默认立绘', {
      size: 'sm',
      onClick: () => {
        void onConfirmRestoreSprites();
      },
    });
    const uninstallBtn = ui.button(isEn ? 'Uninstall (Clean)' : '清空注入', {
      variant: 'danger',
      size: 'sm',
      onClick: () => {
        void onConfirmUninstall();
      },
    });
    maintActions.append(openSpritesInnerBtn, restoreSpritesBtn, uninstallBtn);

    const spriteBox = ui.h('div', 'dl-sprite-box');
    const spriteRow = ui.rowbar();
    const spriteProtectPill = ui.pill(isEn ? 'Bundled Sprites' : '默认立绘', 'plain');
    spriteRow.append(spriteProtectPill);
    const spriteChips = ui.rowbar();
    const spriteHelp = ui.h(
      'div',
      'dl-sprite-help',
      isEn
        ? 'Put custom transparent PNGs in <GameDir>/dl_companion/sprites/companion.png and expressions/*.png. See AGENT_SPRITE_WORKFLOW.md inside dl_companion/sprites/ for one-image AI batch generation prompts.'
        : '立绘根目录位于游戏目录 dl_companion/sprites/（含 companion.png 与 expressions/）。文件夹内附有 AGENT_SPRITE_WORKFLOW.md：只需上传 1 张角色图给 ChatGPT / Agent 即可按内置泛化提示词一键生成全套 6 张差分并对齐放好位置，升级更新绝不覆盖。',
    );
    spriteBox.append(spriteRow, spriteChips, spriteHelp);
    maintenanceBody.append(maintActions, spriteBox);
    maintenanceDetails.append(maintenanceSummary, maintenanceBody);

    const installMsg = ui.msgline('');
    installSheet.body.append(onboardBanner, pathRow, installActions, installMsg, maintenanceDetails);

    // 双卡片大号游玩模式切换器
    const modeSheet = ui.sheet({
      title: isEn ? 'Step 2: Play Mode Switcher' : '第 2 步：游玩模式切换（点卡片即切）',
      en: 'Manual ⇄ Autopilot',
      desc: isEn
        ? 'Switch freely anytime except while actively running on a track.'
        : '随时点击下方任意一张卡片切换；仅在曲目正在奔跑途中锁定，退回选关或跑完本局即可切回。',
    });

    const modeGrid = ui.h('div', 'dl-mode-grid');

    const compCard = ui.h('div', 'dl-mode-card is-selected');
    const compHead = ui.h('div', 'dl-mode-card-head');
    const compTitle = ui.h('span', 'dl-mode-card-title', isEn ? '🎮 Manual Companion' : '🎮 玩家手操（陪玩模式）');
    const compBadge = ui.pill(isEn ? 'Active' : '✓ 当前使用中', 'on');
    compHead.append(compTitle, compBadge);
    const compDesc = ui.h(
      'div',
      'dl-mode-card-desc',
      isEn
        ? 'You control every tap; the companion watches from the corner, cheers diamonds, and warns on bursts.'
        : '你亲自点击过弯，伴侣在角落陪伴提醒与欢呼，不接管操控，纯净手操体验。',
    );
    const companionModeBtn = ui.button(isEn ? 'Companion Mode (Manual)' : '陪玩模式（手操）', {
      onClick: () => {
        void onSelectPlayMode('companion');
      },
    });
    compCard.append(compHead, compDesc, companionModeBtn);

    const apCard = ui.h('div', 'dl-mode-card is-ap');
    const apHead = ui.h('div', 'dl-mode-card-head');
    const apTitle = ui.h('span', 'dl-mode-card-title', isEn ? '🤖 Companion Autopilot [Beta]' : '🤖 伴侣自己玩（代打 · 实验性）');
    const apExpPill = ui.pill(isEn ? 'Beta · Experimental' : 'Beta · 实验性', 'plain');
    const apBadge = ui.pill(isEn ? 'Active' : '✓ 当前使用中', 'on');
    apBadge.hidden = true;
    const apBadgeWrap = ui.rowbar();
    apBadgeWrap.append(apExpPill, apBadge);
    apHead.append(apTitle, apBadgeWrap);
    const apDesc = ui.h(
      'div',
      'dl-mode-card-desc',
      isEn
        ? 'Experimental [Beta]: Strictly follows built-in official Guide Path to draft v1 Playbook and fine-tunes timing only when drifting — it does NOT explore new routes by itself. Off-guide diamonds (e.g. The Plains), alternate endings (e.g. The War), and maps with broken official guides (e.g. The Desert) cannot be beaten or 100%-collected via Autopilot.'
        : '实验性特性：严格读取官方内置引导线生成 v1 秘籍并代打（正常写存档）；伴侣只会在偏移时微调脚本，不会自主探索新路线。因此：引导线外钻石（如《田野》离线钻石）、多结局支线（如《战殇》）无法触发与拾取，极少数内置引导线与实景不符的关卡（如《沙漠》等）也无法靠微调通行。',
    );
    const autopilotModeBtn = ui.button(isEn ? 'Autopilot [Beta]' : '伴侣自己玩（Beta 实验性）', {
      variant: 'danger',
      onClick: () => {
        void onSelectPlayMode('autopilot');
      },
    });
    apCard.append(apHead, apDesc, autopilotModeBtn);

    modeGrid.append(compCard, apCard);

    const modeStatusBar = ui.rowbar();
    const modeLockPill = ui.pill(isEn ? 'Unlocked (Switchable)' : '🔓 当前可随时切换模式', 'on');
    const retryCountPill = ui.pill('连败计数 0/5', 'plain');
    modeStatusBar.append(modeLockPill, retryCountPill);

    // 折叠收纳：代玩细节、风险声明与连打高级项
    const modeAdvDetails = ui.h('details', 'dl-secondary-box');
    const modeAdvSummary = ui.h(
      'summary',
      'dl-secondary-summary',
      isEn ? '⚙️ Autopilot Options, Retry Cap & Risk Disclosure' : '⚙️ 代玩高级参数、连败上限与风险声明（次要 · 点击展开）',
    );
    const modeAdvBody = ui.h('div', 'dl-secondary-body');

    const riskBox = ui.h('details', 'dl-risk-box') as HTMLDetailsElement;
    riskBox.open = true;
    const riskTitle = ui.h(
      'summary',
      'dl-risk-title',
      isEn ? '⚠️ Save Pollution, Guide-Line Limits & Cheat Risk Disclosure' : '⚠️ 存档污染、引导线机制限制与作弊风险声明（开启前必读）',
    );
    const riskList = ui.h('ul', 'dl-risk-list');
    const riskItems = isEn
      ? [
          'Pollutes local & Steam saves directly: clears, diamonds, and crowns WILL be saved permanently.',
          'Counts as cheating to some extent: turns are automated strictly from built-in Playbook & official Guide Path.',
          'Honest route boundaries: companion does NOT invent new routes — off-route diamonds (e.g. The Plains), multi-ending branches (e.g. The War), and maps with misaligned official guide data (e.g. The Desert) are beyond Autopilot.',
          'Locked while actively running: returns to unlocked state as soon as a run ends or returns to menu.',
        ]
      : [
          '直接写入本地与 Steam 存档：代玩跑出的进度、钻石、皇冠与通关均按原机制写入存档。',
          '在一定程度上属于作弊行为：请自主评估并自愿承担风险后开启。',
          '如实告知原理限制：代玩仅循游戏官方内置引导线并局部微调，并非伴侣自行探路——引导线外钻石（如《田野》离线钻石）无法获取，多结局支线（如《战殇》）无法触发，极少数引导线与赛道实景不符的关卡（如《沙漠》等）也无法微调通过。',
          '奔跑途中不可切换：仅在曲目正在进行时锁定，退回选关或本局结束立即可切回手操。',
        ];
    for (const itemText of riskItems) {
      riskList.append(ui.h('li', '', itemText));
    }
    riskBox.append(riskTitle, riskList);

    const fxRow = ui.h('div', 'dl-fx-row');
    const followHeadToggle = makeCheck(
      isEn ? 'Escort & drift alongside arrow head in Autopilot (F7 quick toggle)' : '代玩时立绘飞入赛道跟随箭头走动（开跑前可按 F7 快捷切换）',
      true,
      (checked) => {
        void runAction('setAutopilotVisuals', [{ followHead: checked }], modeMsg);
      },
    );
    const dynamicFxToggle = makeCheck(
      isEn ? 'Dynamic scene FX (silhouette / 3D perspective / color tint)' : '局内场景动态渲染（黑屏剪影 · 镜头 3D 透视 · 光源变色）',
      true,
      (checked) => {
        void runAction('setAutopilotVisuals', [{ dynamicFx: checked }], modeMsg);
      },
    );
    const autoStartToggle = makeCheck(
      isEn ? 'Auto-start immediately after Playbook ready' : '秘籍写完后自动发车（关闭时写完解锁并等待点击开始）',
      false,
      (checked) => {
        void runAction('setAutopilotSettings', [{ autoStart: checked }], modeMsg);
      },
    );
    fxRow.append(followHeadToggle.wrap, dynamicFxToggle.wrap, autoStartToggle.wrap);

    const retryRow = ui.rowbar();
    retryRow.classList.add('dl-retry-row');
    const retryLimitLabel = ui.h('span', 'dl-inline-label', isEn ? 'Max auto retries:' : '单关连败上限：');
    const maxRetriesInput = ui.input({ cls: 'dl-num-input', value: '5' });
    maxRetriesInput.type = 'number';
    maxRetriesInput.min = '0';
    maxRetriesInput.max = '15';
    const saveRetryBtn = ui.button(isEn ? 'Save Cap' : '保存上限', {
      size: 'sm',
      onClick: () => {
        const val = Math.min(15, Math.max(0, Math.round(Number(maxRetriesInput.value) || 0)));
        void runAction('setAutopilotSettings', [{ maxRetries: val }], modeMsg);
      },
    });
    const resetRetryBtn = ui.button(isEn ? 'Reset Counter' : '重置计数', {
      size: 'sm',
      onClick: () => {
        void runAction('resetRetryCounter', [], modeMsg);
      },
    });
    retryRow.append(retryLimitLabel, maxRetriesInput, saveRetryBtn, resetRetryBtn);

    const hiddenAdvDetails = ui.h('details', 'dl-hidden-adv');
    const hiddenAdvSummary = ui.h(
      'summary',
      'dl-hidden-adv-summary',
      isEn ? 'Experimental Continuous Play Settings (Hidden)' : '高风险实验性连打设置（默认收起）',
    );
    const hiddenAdvBody = ui.h('div', 'dl-hidden-adv-body');
    const hiddenWarn = ui.h(
      'p',
      'dl-hidden-warn',
      isEn
        ? 'Safety default: stops after clearing 1 level. Unlocking continuous play enables autonomous post-clear retries.'
        : '默认规则：每通关一关立刻停手汇报战绩。仅在自愿承担额外存档与 Token 消耗风险时手动解禁。',
    );
    const allowContinuousToggle = makeCheck(
      isEn ? 'Allow post-clear autonomous continuation (allowContinuousAutopilot)' : '允许通关后继续自主推关 / 连打（非必要保持关闭）',
      false,
      (checked) => {
        void onToggleAllowContinuous(checked);
      },
    );
    hiddenAdvBody.append(hiddenWarn, allowContinuousToggle.wrap);
    hiddenAdvDetails.append(hiddenAdvSummary, hiddenAdvBody);

    modeAdvBody.append(riskBox, fxRow, retryRow, hiddenAdvDetails);
    modeAdvDetails.append(modeAdvSummary, modeAdvBody);

    const modeMsg = ui.msgline('');
    modeSheet.body.append(modeGrid, modeStatusBar, modeMsg, modeAdvDetails);

    // 快捷互动气泡
    const bubbleSheet = ui.sheet({
      title: isEn ? 'In-Game Bubble & Expression' : '快捷互动气泡',
      en: 'Overlay Say',
    });
    const sayInput = ui.input({
      placeholder: isEn ? 'Type a short bubble message...' : '输入想让游戏内伴侣立刻说的话...',
    });
    const sayMood = ui.select({
      options: MOOD_ITEMS.map((m) => ({ value: m.value, label: isEn ? m.en : m.zh })),
      value: 'happy',
    });
    const sayBtn = ui.button(isEn ? 'Send Bubble' : '发送气泡', {
      variant: 'primary',
      onClick: () => {
        void onSendSay();
      },
    });
    const sayRow = ui.rowbar();
    sayRow.classList.add('dl-say-row');
    sayRow.append(sayInput, sayMood, sayBtn);
    const sayMsg = ui.msgline('');
    bubbleSheet.body.append(sayRow, sayMsg);

    tabPanels.get('play')!.append(installSheet.el, modeSheet.el, bubbleSheet.el);

    // -----------------------------------------------------------------------
    // Tab 2: 通关秘籍本
    // -----------------------------------------------------------------------
    const playbookSheet = ui.sheet({
      title: isEn ? 'Playbook & Mistake Trail Viewer [Beta]' : '通关秘籍本 [Beta · 实验性]（时间轴与试错留痕）',
      en: 'Playbook Reader',
      desc: isEn
        ? 'Strictly auto-drafted from official built-in HintTapField Guide Path (no autonomous exploration); patches track crossed-out mistakes (✗) and spatial breaks. Off-guide diamonds, alternate endings, and broken official guides cannot be fixed by patching.'
        : '首次进关自动严格读取官方内置引导线生成 v1（不自主探新路）；失败或漏钻后可局部加删/微调拍点，旧版保留红叉留痕（✗）并标出修正处（✏️）。引导线外钻石（如《田野》）、多结局支线（如《战殇》）及官方引导异常关（如《沙漠》等）除外。',
    });

    const pbToolbar = ui.rowbar();
    pbToolbar.classList.add('dl-pb-toolbar');
    const pbSelect = ui.select({ options: [{ value: '', label: isEn ? 'Select saved playbook...' : '选择已保存的关卡秘籍...' }] });
    pbSelect.addEventListener('change', () => {
      selectedPlaybookLevel = pbSelect.value;
      selectedRevisionNum = null;
      if (selectedPlaybookLevel) {
        void loadPlaybook(selectedPlaybookLevel);
      }
    }, { signal: ctx.signal });
    const pbLoadBtn = ui.button(isEn ? 'Load Playbook' : '查看 / 刷新', {
      size: 'sm',
      onClick: () => {
        const lvl = pbSelect.value || currentState?.activePlaybook?.level || currentState?.game?.level || '';
        if (lvl) void loadPlaybook(lvl);
      },
    });
    const pbMetaPill = ui.pill(isEn ? 'No Playbook Loaded' : '暂无秘籍', 'plain');
    pbToolbar.append(pbSelect, pbLoadBtn, pbMetaPill);

    const pbRevBar = ui.rowbar();
    pbRevBar.classList.add('dl-pb-revbar');
    const pbSummaryBox = ui.h('div', 'dl-pb-summary');
    const pbTimelineBox = ui.h('div', 'dl-pb-timeline');
    playbookSheet.body.append(pbToolbar, pbRevBar, pbSummaryBox, pbTimelineBox);
    tabPanels.get('playbook')!.append(playbookSheet.el);

    // -----------------------------------------------------------------------
    // Tab 3: 台词与预设（系统不可删 + 自制预设增删改 + AI 事件推送生成）
    // -----------------------------------------------------------------------
    const linesSheet = ui.sheet({
      title: isEn ? 'Cue Lines, Custom Presets & Pet AI Generator' : '台词库、自制预设管理与伴侣 AI 生成',
      en: 'lines.json',
      desc: isEn
        ? 'Random non-repeating draw per category. System presets stay protected; click Ask Pet AI to push a generation request directly to your pet.'
        : '所有台词按行随机抽取（自动避开连续重复）；点击 AI 生成会主动向桌宠发请求由它写好并直接写入；自制预设支持随时新建/改名/删除。',
    });

    const presetCard = ui.h('div', 'dl-preset-card');
    const presetRow = ui.rowbar();
    presetRow.classList.add('dl-preset-row');
    const presetSelect = ui.select({
      options: DEFAULT_PRESET_ENTRIES.map((p) => ({
        value: p.id,
        label: `[${isEn ? 'System' : '系统'}] ${isEn ? (p.nameEn ?? p.name) : p.name}`,
      })),
      value: isEn ? 'companion_en' : 'companion_neutral',
    });
    const applyPresetBtn = ui.button(isEn ? 'Apply Preset' : '应用预设', {
      variant: 'primary',
      size: 'sm',
      onClick: () => {
        void onApplyPreset();
      },
    });
    const presetTypePill = ui.pill(isEn ? 'System Preset (Undeletable)' : '系统预设 · 不可删除', 'plain');
    const dirtyPill = ui.pill(isEn ? 'Unsaved Edits' : '有未保存修改', 'plain');
    dirtyPill.hidden = true;
    presetRow.append(presetSelect, applyPresetBtn, presetTypePill, dirtyPill);

    const presetDescLine = ui.h(
      'div',
      'dl-preset-desc',
      isEn
        ? (DEFAULT_PRESET_ENTRIES.find((p) => p.id === 'companion_en')?.descEn ?? '')
        : (DEFAULT_PRESET_ENTRIES[0]!.desc),
    );

    const customPresetRow = ui.rowbar();
    customPresetRow.classList.add('dl-preset-row');
    const customNameInput = ui.input({
      cls: 'dl-preset-name-input',
      placeholder: isEn ? 'Custom preset name...' : '输入自制预设名称（新建或重命名当前自制预设）...',
    });
    const saveNewPresetBtn = ui.button(isEn ? 'Save as New Custom' : '另存为自制预设', {
      size: 'sm',
      onClick: () => {
        void onSaveCustomPreset(false);
      },
    });
    const updateCustomBtn = ui.button(isEn ? 'Update Custom' : '更新当前自制预设', {
      size: 'sm',
      onClick: () => {
        void onSaveCustomPreset(true);
      },
    });
    const deletePresetBtn = ui.button(isEn ? 'Delete Custom' : '删除自制预设', {
      variant: 'danger',
      size: 'sm',
      onClick: () => {
        void onDeleteCustomPreset();
      },
    });
    customPresetRow.append(customNameInput, saveNewPresetBtn, updateCustomBtn, deletePresetBtn);
    presetCard.append(presetRow, presetDescLine, customPresetRow);

    presetSelect.addEventListener('change', () => {
      syncPresetActionStates();
    }, { signal: ctx.signal });

    const aiPromptInput = ui.input({
      placeholder: isEn
        ? 'Style prompt (pushed to pet in chat to generate & sync)...'
        : '台词风格要求（点击右侧按钮直接推送给桌宠，生成后自动写入并同步游戏）...',
    });
    const aiGenBtn = ui.button(isEn ? 'Ask Pet AI to Generate Lines' : '✨ 让伴侣 AI 生成整套台词', {
      variant: 'primary',
      size: 'sm',
      onClick: () => {
        void onGenerateAi();
      },
    });
    const aiRow = ui.rowbar();
    aiRow.classList.add('dl-ai-row');
    aiRow.append(aiPromptInput, aiGenBtn);

    const linesSubBar = ui.h('div', 'dl-subtabs');
    const subTabMeta: Array<{ id: LinesSubTabId; zh: string; en: string }> = [
      { id: 'companion', zh: '陪玩台词', en: 'Companion' },
      { id: 'autopilot', zh: '代玩台词', en: 'Autopilot' },
      { id: 'levels', zh: '分关卡 JSON', en: 'Per-Level JSON' },
    ];
    const subButtons = new Map<LinesSubTabId, HTMLButtonElement>();
    const editorsGrid = ui.h('div', 'dl-lines-grid');
    const apEditorsGrid = ui.h('div', 'dl-lines-grid is-hidden');

    const levelsArea = ui.textarea({
      rows: 7,
      cls: 'mono',
      placeholder: '{"Piano":{"level_start":["..."],"percents":[{"percent":30,"text":"..."}]}}',
      onInput: () => {
        dirtyLines = true;
        dirtyPill.hidden = false;
      },
    });
    const levelsWrap = ui.field(isEn ? 'Per-Level Overrides (JSON)' : '分关卡覆盖（levels JSON）', levelsArea);
    levelsWrap.classList.add('dl-levels-field', 'is-hidden');

    const switchLinesSubTab = (next: LinesSubTabId): void => {
      activeLinesSubTab = next;
      for (const [id, b] of subButtons) {
        b.classList.toggle('is-active', id === next);
      }
      editorsGrid.classList.toggle('is-hidden', next !== 'companion');
      apEditorsGrid.classList.toggle('is-hidden', next !== 'autopilot');
      levelsWrap.classList.toggle('is-hidden', next !== 'levels');
    };

    for (const st of subTabMeta) {
      const b = ui.h('button', `dl-tab-btn${st.id === activeLinesSubTab ? ' is-active' : ''}`, isEn ? st.en : st.zh) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', () => switchLinesSubTab(st.id), { signal: ctx.signal });
      subButtons.set(st.id, b);
      linesSubBar.append(b);
    }

    const lineInputs = new Map<string, HTMLTextAreaElement>();
    for (const item of LINE_KEYS) {
      const ta = ui.textarea({
        rows: 3,
        placeholder: isEn ? item.hintEn : item.hintZh,
        onInput: () => {
          dirtyLines = true;
          dirtyPill.hidden = false;
        },
      });
      lineInputs.set(item.key, ta);
      const wrap = ui.field(isEn ? item.en : item.zh, ta);
      wrap.classList.add('dl-line-field');
      editorsGrid.append(wrap);
    }

    const apLineInputs = new Map<string, HTMLTextAreaElement>();
    for (const item of LINE_KEYS.filter((k) => k.key !== 'greeting')) {
      const ta = ui.textarea({
        rows: 3,
        placeholder: isEn ? item.hintEn : item.hintZh,
        onInput: () => {
          dirtyLines = true;
          dirtyPill.hidden = false;
        },
      });
      apLineInputs.set(item.key, ta);
      const wrap = ui.field(isEn ? `[AP] ${item.en}` : `[代玩] ${item.zh}`, ta);
      wrap.classList.add('dl-line-field');
      apEditorsGrid.append(wrap);
    }

    const linesActions = ui.actions();
    const saveLinesBtn = ui.button(isEn ? 'Save & Sync Lines' : '保存并同步到游戏', {
      variant: 'primary',
      onClick: () => {
        void onSaveLines();
      },
    });
    const resetLinesBtn = ui.button(isEn ? 'Discard Edits' : '放弃未保存编辑', {
      onClick: () => {
        dirtyLines = false;
        dirtyPill.hidden = true;
        if (currentState) syncLineEditors(currentState.lines);
      },
    });
    linesActions.append(saveLinesBtn, resetLinesBtn);
    const linesMsg = ui.msgline('');

    linesSheet.body.append(
      presetCard,
      aiRow,
      linesSubBar,
      editorsGrid,
      apEditorsGrid,
      levelsWrap,
      linesActions,
      linesMsg,
    );
    tabPanels.get('lines')!.append(linesSheet.el);

    // -----------------------------------------------------------------------
    // Tab 4: 战绩与歌单（区分玩家手操 vs 伴侣代打记录）
    // -----------------------------------------------------------------------
    const historySheet = ui.sheet({
      title: isEn ? 'Level History, Song Catalog & Events' : '关卡战绩（手操 / 代打分开记录）、全歌单与事件',
      en: 'Session & Catalog',
    });
    const histFilterBar = ui.h('div', 'dl-subtabs');
    const histFilterMeta: Array<{ id: 'all' | 'companion' | 'autopilot'; zh: string; en: string }> = [
      { id: 'all', zh: '全部战绩', en: 'All Records' },
      { id: 'companion', zh: '🎮 玩家手操', en: '🎮 Manual' },
      { id: 'autopilot', zh: '🤖 伴侣代打', en: '🤖 Autopilot' },
    ];
    const histFilterBtns = new Map<'all' | 'companion' | 'autopilot', HTMLButtonElement>();
    for (const fm of histFilterMeta) {
      const fb = ui.h('button', `dl-tab-btn${fm.id === historyFilter ? ' is-active' : ''}`, isEn ? fm.en : fm.zh) as HTMLButtonElement;
      fb.type = 'button';
      fb.addEventListener('click', () => {
        historyFilter = fm.id;
        for (const [k, btn] of histFilterBtns) btn.classList.toggle('is-active', k === fm.id);
        if (currentState) renderHistoryAndEvents(currentState);
      }, { signal: ctx.signal });
      histFilterBtns.set(fm.id, fb);
      histFilterBar.append(fb);
    }

    const catalogNote = ui.msgline('');
    const historyTable = ui.table({
      head: isEn
        ? ['Level', 'Mode', 'Runs / Clears', 'Best %', 'Diamonds', 'Crowns', 'Recent Crashes']
        : ['曲目', '模式', '游玩 / 通关', '最高进度', '最佳钻石', '最高皇冠', '近期失误点'],
      maxHeight: '220px',
    });
    const catalogTable = ui.table({
      head: isEn
        ? ['Catalog Level', 'Status', 'Best %', 'Diamonds', 'Crowns', 'Clicks']
        : ['歌单曲目', '状态', '最高进度', '钻石', '皇冠', '点击数'],
      maxHeight: '220px',
    });
    const eventsLog = ui.log({ max: 25, maxHeight: '160px', empty: isEn ? 'No events yet.' : '尚无事件记录。' });
    historySheet.body.append(
      histFilterBar,
      historyTable.el,
      ui.section(isEn ? 'Unlocked / Game Catalog' : '全歌单进度（启动游戏后同步）'),
      catalogNote,
      catalogTable.el,
      ui.section(isEn ? 'Event Stream' : '事件流水'),
      eventsLog.el,
    );
    tabPanels.get('history')!.append(historySheet.el);

    root.append(
      topStrip,
      tabsBar,
      tabPanels.get('play')!,
      tabPanels.get('playbook')!,
      tabPanels.get('lines')!,
      tabPanels.get('history')!,
    );

    // -----------------------------------------------------------------------
    // Helpers & Actions
    // -----------------------------------------------------------------------
    function setMsg(target: HTMLDivElement, text: string, bad = false): void {
      target.textContent = text;
      target.classList.toggle('bad', bad);
    }

    function readLineEditorsToBank(): LineBank | null {
      let levels: Record<string, LevelLineSet> = {};
      const rawLevels = levelsArea.value.trim();
      if (rawLevels) {
        try {
          const parsed = JSON.parse(rawLevels) as unknown;
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            setMsg(linesMsg, isEn ? 'levels must be a JSON object.' : '分关卡覆盖必须是一个 JSON 对象。', true);
            return null;
          }
          levels = parsed as Record<string, LevelLineSet>;
        } catch (err) {
          setMsg(
            linesMsg,
            isEn
              ? `Invalid levels JSON: ${err instanceof Error ? err.message : String(err)}`
              : `levels JSON 格式有误：${err instanceof Error ? err.message : String(err)}`,
            true,
          );
          return null;
        }
      }

      return {
        default: {
          greeting: splitLines(lineInputs.get('greeting')?.value ?? ''),
          level_start: splitLines(lineInputs.get('level_start')?.value ?? ''),
          upcoming_burst: splitLines(lineInputs.get('upcoming_burst')?.value ?? ''),
          long_straight: splitLines(lineInputs.get('long_straight')?.value ?? ''),
          diamond_collected: splitLines(lineInputs.get('diamond_collected')?.value ?? ''),
          diamond_missed: splitLines(lineInputs.get('diamond_missed')?.value ?? ''),
          crown_collected: splitLines(lineInputs.get('crown_collected')?.value ?? ''),
          crash: splitLines(lineInputs.get('crash')?.value ?? ''),
        },
        autopilot: {
          level_start: splitLines(apLineInputs.get('level_start')?.value ?? ''),
          upcoming_burst: splitLines(apLineInputs.get('upcoming_burst')?.value ?? ''),
          long_straight: splitLines(apLineInputs.get('long_straight')?.value ?? ''),
          diamond_collected: splitLines(apLineInputs.get('diamond_collected')?.value ?? ''),
          diamond_missed: splitLines(apLineInputs.get('diamond_missed')?.value ?? ''),
          crown_collected: splitLines(apLineInputs.get('crown_collected')?.value ?? ''),
          crash: splitLines(apLineInputs.get('crash')?.value ?? ''),
        },
        levels,
      };
    }

    function syncLineEditors(bank: LineBank): void {
      for (const item of LINE_KEYS) {
        const ta = lineInputs.get(item.key);
        if (ta) ta.value = joinLines(bank.default?.[item.key]);
        if (item.key !== 'greeting') {
          const apTa = apLineInputs.get(item.key);
          if (apTa) apTa.value = joinLines(bank.autopilot?.[item.key]);
        }
      }
      levelsArea.value = JSON.stringify(bank.levels ?? {}, null, 2);
      dirtyLines = false;
      dirtyPill.hidden = true;
    }

    function syncPresetOptions(presets: LinePresetEntry[] | undefined, activePreset: string): void {
      cachedPresets = presets && presets.length > 0 ? presets : [...DEFAULT_PRESET_ENTRIES];
      const normalizedActive = normalizeClientPresetId(activePreset);
      const prevSelectVal = presetSelect.value;
      presetSelect.replaceChildren();
      for (const p of cachedPresets) {
        const opt = document.createElement('option');
        opt.value = p.id;
        const pName = isEn ? (p.nameEn ?? p.name) : p.name;
        opt.textContent = `[${p.builtin ? (isEn ? 'System' : '系统') : (isEn ? 'Custom' : '自制')}] ${pName}`;
        presetSelect.append(opt);
      }
      const targetVal = cachedPresets.some((p) => p.id === normalizedActive)
        ? normalizedActive
        : cachedPresets.some((p) => p.id === prevSelectVal)
          ? prevSelectVal
          : isEn
            ? 'companion_en'
            : 'companion_neutral';
      presetSelect.value = targetVal;
      syncPresetActionStates();
    }

    function syncPresetActionStates(): void {
      const selected = cachedPresets.find((p) => p.id === presetSelect.value) ?? cachedPresets[0];
      const isBuiltin = selected ? selected.builtin : true;
      presetDescLine.textContent = selected ? (isEn ? (selected.descEn ?? selected.desc) : selected.desc) : '';
      presetTypePill.textContent = isBuiltin
        ? (isEn ? 'System Preset (Undeletable)' : '系统预设 · 不可删除')
        : (isEn ? 'Custom Preset (Editable)' : '玩家自制预设 · 可改可删');
      presetTypePill.className = `pill ${isBuiltin ? '' : 'on'}`.trim();
      updateCustomBtn.disabled = busy || isBuiltin;
      deletePresetBtn.disabled = busy || isBuiltin;
      if (!isBuiltin && selected && document.activeElement !== customNameInput) {
        customNameInput.value = selected.name;
      } else if (isBuiltin && document.activeElement !== customNameInput && cachedPresets.some((p) => p.name === customNameInput.value)) {
        customNameInput.value = '';
      }
    }

    function renderInstall(install: InstallStatus): void {
      const labelMap: Record<InstallStatus['status'], { zh: string; en: string; tone: 'on' | 'off' | 'plain' }> = {
        installed: { zh: `已注入 v${install.installedVersion ?? install.bundledVersion}`, en: `Installed v${install.installedVersion ?? install.bundledVersion}`, tone: 'on' },
        outdated: { zh: `可更新（v${install.installedVersion ?? '?'} → v${install.bundledVersion}）`, en: 'Update Available', tone: 'plain' },
        foreign_hid: { zh: '检测到第三方 hid.dll', en: 'Foreign hid.dll', tone: 'plain' },
        not_installed: { zh: '已找到游戏（未注入）', en: 'Game Found (Not Installed)', tone: 'off' },
        invalid_game_dir: { zh: '目录无效（无 Dancing Line.exe）', en: 'Invalid Directory', tone: 'off' },
        no_game_dir: { zh: '未检测到 Steam 目录', en: 'Game Not Found', tone: 'off' },
      };
      const meta = labelMap[install.status];
      installPill.textContent = isEn ? meta.en : meta.zh;
      installPill.className = `pill ${meta.tone === 'on' ? 'on' : meta.tone === 'off' ? 'off' : ''}`.trim();

      if (install.gameRunning) {
        runChip.hidden = false;
        runChip.textContent = isEn ? 'Dancing Line.exe running' : 'Dancing Line.exe 运行中';
      } else {
        runChip.hidden = true;
      }

      if (document.activeElement !== pathInput) {
        pathInput.value = install.gameDir ?? currentState?.config.gameDir ?? '';
      }

      onboardBanner.hidden = install.status === 'installed';
      if (install.status === 'outdated') {
        onboardBanner.textContent = isEn
          ? `New Mod v${install.bundledVersion} available. Close Dancing Line and click Update below (custom sprites are preserved).`
          : `发现新版本 Mod（v${install.bundledVersion}），关闭游戏后点击下方「更新注入」即可无损升级（自制立绘自动保留）。`;
      } else if (install.status === 'not_installed' || install.status === 'no_game_dir' || install.status === 'invalid_game_dir' || install.status === 'foreign_hid') {
        onboardBanner.textContent = isEn
          ? 'Getting started: verify the Dancing Line folder below and click One-Click Inject.'
          : '首次使用指引：确认下方游戏路径无误后，点「一键注入 Mod」即可，随后打开游戏自动连接。';
      }

      injectBtn.textContent =
        install.status === 'installed'
          ? (isEn ? 'Re-verify / Repair Inject' : '校验 / 覆盖立绘与配置')
          : install.status === 'outdated'
            ? (isEn ? `Update to v${install.bundledVersion}` : `更新注入到 v${install.bundledVersion}`)
            : (isEn ? 'One-Click Inject' : '一键注入 Mod');

      injectBtn.disabled = busy || !install.gameDir || install.status === 'invalid_game_dir';
      restoreSpritesBtn.disabled = busy || !install.gameDir || install.status === 'invalid_game_dir';
      uninstallBtn.disabled = busy || !install.gameDir || install.status === 'not_installed' || install.status === 'invalid_game_dir' || install.status === 'no_game_dir';

      const customProtected = Boolean(install.customSpritesProtected);
      spriteProtectPill.textContent = customProtected
        ? (isEn ? 'Custom Sprites Protected' : '🛡️ 已保护自制立绘')
        : (isEn ? 'Bundled Sprites Active' : '内置立绘（未自定义）');
      spriteProtectPill.className = `pill ${customProtected ? 'on' : ''}`.trim();
      spriteChips.replaceChildren();
      for (const slot of install.spriteFilesStatus ?? []) {
        const label = slot.name.replace(/^expressions\//, '');
        const tag = slot.status === 'custom' ? (isEn ? 'Custom' : '自制') : slot.status === 'bundled' ? (isEn ? 'Bundled' : '内置') : (isEn ? 'Missing' : '空');
        const tone = slot.status === 'custom' ? 'accent' : slot.status === 'missing' ? 'warn' : 'plain';
        spriteChips.append(ui.chip(`${label}: ${tag}`, tone));
      }
    }

    function renderStats(state: PanelSnapshot): void {
      const g = state.game;
      const s = state.session;
      const revives = s?.revives ?? g?.revives ?? 0;
      const grid = ui.statgrid([
        {
          k: isEn ? 'Level' : '当前曲目',
          v: g?.in_level ? (g.level_title || g.level) : (state.connected ? (isEn ? 'Menu' : '选关界面') : '—'),
          accent: Boolean(g?.in_level),
        },
        {
          k: isEn ? 'Progress' : '实时进度',
          v: g?.in_level ? `${g.percent}` : '—',
          unit: g?.in_level ? '%' : undefined,
        },
        {
          k: isEn ? 'Diamonds' : '钻石',
          v: g?.in_level ? `${g.diamonds}${g.total_diamonds ? ` / ${g.total_diamonds}` : ''}` : '—',
        },
        {
          k: isEn ? 'Crowns' : '净获皇冠',
          v: g?.in_level ? `${g.crowns} / 3` : '—',
        },
        {
          k: isEn ? 'Crashes / Revives / Retries' : '失误 / 复活 / 重开',
          v: s ? `${s.crashes.length} / ${revives} / ${Math.max(0, s.attempts - 1)}` : '—',
        },
        {
          k: isEn ? 'Play Mode' : '游玩模式',
          v: (state.autopilot?.effectiveMode ?? g?.play_mode) === 'autopilot'
            ? (isEn ? 'Autopilot' : '伴侣代玩')
            : (isEn ? 'Companion' : '陪玩手操'),
          accent: (state.autopilot?.effectiveMode ?? g?.play_mode) === 'autopilot',
        },
      ]);
      statsHost.replaceChildren(grid);
    }

    function renderHistoryAndEvents(state: PanelSnapshot): void {
      const filteredHistory = state.history.filter((h) => {
        const mode = h.playMode === 'autopilot' ? 'autopilot' : 'companion';
        return historyFilter === 'all' || mode === historyFilter;
      });
      if (filteredHistory.length === 0) {
        historyTable.clear(isEn ? 'No runs recorded yet.' : '暂无对应模式的游玩历史记录。');
      } else {
        historyTable.clear();
      }
      for (const h of filteredHistory) {
        const dText = h.totalDiamonds > 0 ? `${h.bestDiamonds} / ${h.totalDiamonds}` : `${h.bestDiamonds}`;
        const crashText = h.lastCrashPercents.length > 0 ? h.lastCrashPercents.map((p) => `${p}%`).join('、') : '—';
        const modeText = h.playMode === 'autopilot'
          ? (isEn ? '🤖 Autopilot' : '🤖 伴侣代打')
          : (isEn ? '🎮 Manual' : '🎮 玩家手操');
        historyTable.addRow([
          h.levelTitle || h.level,
          modeText,
          `${h.plays} / ${h.clears}`,
          `${h.bestPercent}%`,
          dText,
          `${h.bestCrowns}/3`,
          crashText,
        ]);
      }

      const cat = state.catalog ?? [];
      const unlockedCnt = cat.filter((c) => c.unlocked).length;
      const clearedCnt = cat.filter((c) => c.completed).length;
      const perfectCnt = cat.filter((c) => c.perfect).length;
      catalogNote.textContent = cat.length > 0
        ? (isEn
          ? `${cat.length} levels synced (${unlockedCnt} unlocked, ${clearedCnt} cleared, ${perfectCnt} perfect).`
          : `已同步 ${cat.length} 首曲目（解锁 ${unlockedCnt} · 通关 ${clearedCnt} · 完美 ${perfectCnt}）`)
        : (isEn ? 'Launch Dancing Line once to sync full level catalog.' : '连接过一次游戏后自动载入全曲目进度。');
      if (cat.length === 0) {
        catalogTable.clear(isEn ? 'Catalog not synced yet.' : '暂无歌单缓存。');
      } else {
        catalogTable.clear();
      }
      for (const item of cat.slice(0, 60)) {
        const stLabel = !item.unlocked
          ? (isEn ? 'Locked' : '未解锁')
          : item.perfect
            ? (isEn ? 'Perfect' : '完美')
            : item.completed
              ? (isEn ? 'Cleared' : '已通关')
              : (isEn ? 'Unlocked' : '已解锁');
        const dStr = item.total_diamonds > 0 ? `${item.best_diamonds}/${item.total_diamonds}` : `${item.best_diamonds}`;
        catalogTable.addRow([
          item.title || item.level,
          stLabel,
          `${item.best_percent}%`,
          dStr,
          `${item.best_crowns}/3`,
          item.clicks || '—',
        ]);
      }

      eventsLog.clear();
      for (const ev of state.recentEvents.slice(0, 20).reverse()) {
        const tone = ev.kind.includes('fail') ? 'bad' : ev.kind === 'player.crash' ? 'warn' : 'plain';
        eventsLog.append(`[${ui.fmt.clock(ev.ts)}] ${ev.text}`, tone);
      }
    }

    function renderPlaybookViewer(state: PanelSnapshot): void {
      const list = state.playbooks ?? [];
      const curSelected = selectedPlaybookLevel || pbSelect.value || state.activePlaybook?.level || list[0]?.level || '';
      pbSelect.replaceChildren();
      if (list.length === 0 && !state.activePlaybook) {
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = isEn ? 'No saved playbooks yet' : '暂无已保存的关卡秘籍';
        pbSelect.append(emptyOpt);
      } else {
        for (const item of list) {
          const opt = document.createElement('option');
          opt.value = item.level;
          opt.textContent = isEn
            ? `${item.cleared ? '🏆 ' : ''}${item.levelTitle} · v${item.currentRevision} (${item.stepCount} beats · ${item.mistakeCount} miss)`
            : `${item.cleared ? '🏆 ' : ''}《${item.levelTitle}》· v${item.currentRevision}（${item.stepCount}拍 · ${item.mistakeCount}失误）`;
          pbSelect.append(opt);
        }
        if (state.activePlaybook && !list.some((x) => x.level === state.activePlaybook!.level)) {
          const opt = document.createElement('option');
          opt.value = state.activePlaybook.level;
          opt.textContent = isEn
            ? `${state.activePlaybook.levelTitle} · v${state.activePlaybook.currentRevision}`
            : `《${state.activePlaybook.levelTitle}》· v${state.activePlaybook.currentRevision}`;
          pbSelect.append(opt);
        }
      }
      if (curSelected) {
        pbSelect.value = curSelected;
        selectedPlaybookLevel = curSelected;
      }

      const record =
        (state.activePlaybook && (!curSelected || state.activePlaybook.level === curSelected) ? state.activePlaybook : null) ||
        (viewedPlaybook && viewedPlaybook.level === curSelected ? viewedPlaybook : null);

      pbRevBar.replaceChildren();
      pbSummaryBox.replaceChildren();
      pbTimelineBox.replaceChildren();

      if (!record || record.revisions.length === 0) {
        pbMetaPill.textContent = isEn ? 'No Playbook Selected' : '尚未选择 / 生成秘籍';
        pbMetaPill.className = 'pill off';
        if (curSelected && (!viewedPlaybook || viewedPlaybook.level !== curSelected)) {
          void loadPlaybook(curSelected);
        }
        pbTimelineBox.append(ui.h('div', 'dl-pb-empty', isEn ? 'Enter a level in Autopilot (or pick one above) to inspect its timeline & mistake trail.' : '在伴侣代玩模式下进入关卡后，写好的 [时间 -> 动作] 通关秘籍与改错红叉留痕会展示在此。'));
        return;
      }

      const targetRevNum =
        selectedRevisionNum && record.revisions.some((r) => r.revision === selectedRevisionNum)
          ? selectedRevisionNum
          : record.currentRevision;
      const rev = record.revisions.find((r) => r.revision === targetRevNum) ?? record.revisions[record.revisions.length - 1]!;

      pbMetaPill.textContent = isEn
        ? (record.clearedWithRevision
          ? `🏆 ${record.levelTitle} v${record.currentRevision} (Cleared)`
          : `${record.levelTitle} v${record.currentRevision} · ${record.mistakes.length} mistake(s)`)
        : (record.clearedWithRevision
          ? `🏆 《${record.levelTitle}》v${record.currentRevision}（已通关）`
          : `《${record.levelTitle}》v${record.currentRevision} · ${record.mistakes.length} 条失误`);
      pbMetaPill.className = `pill ${record.clearedWithRevision ? 'on' : 'plain'}`;

      for (const r of [...record.revisions].reverse()) {
        const isCur = r.revision === rev.revision;
        const mTag = r.mistakes.length > 0
          ? ` ✗${r.mistakes.length}`
          : r.revision === record.currentRevision
            ? (isEn ? ' ✓Active' : ' ✓当前')
            : '';
        const btn = ui.button(`v${r.revision}${mTag}`, {
          size: 'sm',
          variant: isCur ? 'primary' : undefined,
          onClick: () => {
            selectedRevisionNum = r.revision;
            if (currentState) renderPlaybookViewer(currentState);
          },
        });
        pbRevBar.append(btn);
      }

      const revStatusTag = rev.obsolete
        ? (isEn ? `❌ v${rev.revision} (Archive)` : `❌ v${rev.revision}（旧版留痕）`)
        : (isEn ? `📜 v${rev.revision} (Active)` : `📜 v${rev.revision}（当前生效）`);
      const sumTitle = ui.h('div', 'dl-pb-sum-title', `${revStatusTag} · ${rev.summary}`);
      pbSummaryBox.append(sumTitle);
      if (rev.mistakes.length > 0) {
        const mUl = ui.h('ul', 'dl-pb-mistakes');
        for (const m of rev.mistakes) {
          const rootTag = m.rootCauseStepId
            ? (isEn
              ? ` (Drift Root #${m.rootCauseStepId}${m.rootCauseOffset !== undefined ? ` · ${m.rootCauseOffset.toFixed(2)}u` : ''})`
              : `（首偏根因 #${m.rootCauseStepId}${m.rootCauseOffset !== undefined ? ` · 偏 ${m.rootCauseOffset.toFixed(2)}u` : ''}）`)
            : '';
          mUl.append(
            ui.h(
              'li',
              '',
              isEn
                ? `✗ Run #${m.attempt} @ ${m.time.toFixed(2)}s (${m.percent}%): ${m.reason}${rootTag}${m.fixedByRevision ? ` → fixed v${m.fixedByRevision}` : ''}`
                : `✗ 第 ${m.attempt} 次 @ ${m.time.toFixed(2)}s (${m.percent}%)：${m.reason}${rootTag}${m.fixedByRevision ? ` → v${m.fixedByRevision} 已修` : ''}`,
            ),
          );
        }
        pbSummaryBox.append(mUl);
      }

      const cpSorted = [...(record.checkpoints ?? [])].sort((a, b) => a - b);
      let nextCp = 0;
      const maxShown = 500;
      for (const step of rev.steps.slice(0, maxShown)) {
        while (nextCp < cpSorted.length && step.time >= cpSorted[nextCp]!) {
          pbTimelineBox.append(
            ui.h(
              'div',
              'dl-pb-cp',
              isEn
                ? `━━ Checkpoint #${nextCp + 1} @ ${cpSorted[nextCp]!.toFixed(2)}s ━━`
                : `━━ 存档点 #${nextCp + 1} @ ${cpSorted[nextCp]!.toFixed(2)}s ━━`,
            ),
          );
          nextCp += 1;
        }
        const crashHit = rev.mistakes.find((m) => m.failedStepId === step.id);
        const rootHit = rev.mistakes.find((m) => m.rootCauseStepId === step.id && m.failedStepId !== step.id);
        const row = ui.h('div', `dl-pb-step${crashHit || rootHit ? ' is-crash' : step.editedNote ? ' is-edited' : ''}`);
        const numSpan = ui.h('span', 'dl-pb-num', `#${step.id}`);
        const actLabel = step.action === 'pause' ? '⏸️ Pause' : '👆 Tap';
        const mainText = `[${step.time.toFixed(2)}s] ${actLabel}${step.note ? ` · ${step.note}` : ''}`;

        if (crashHit) {
          const strike = ui.h('s', 'dl-pb-strike', mainText);
          const badge = ui.h(
            'span',
            'dl-pb-crash-tag',
            isEn
              ? `✗ Missed on run #${crashHit.attempt} @ ${crashHit.time.toFixed(2)}s (${crashHit.reason})${crashHit.fixedByRevision ? ` → v${crashHit.fixedByRevision}` : ''}`
              : `✗ 第${crashHit.attempt}次在此失误 @ ${crashHit.time.toFixed(2)}s (${crashHit.reason})${crashHit.fixedByRevision ? ` → v${crashHit.fixedByRevision}` : ''}`,
          );
          row.append(numSpan, strike, badge);
        } else if (rootHit) {
          const strike = ui.h('s', 'dl-pb-strike', mainText);
          const badge = ui.h(
            'span',
            'dl-pb-crash-tag',
            isEn
              ? `⚠️ Run #${rootHit.attempt} Drift Root${rootHit.rootCauseOffset !== undefined ? ` (${rootHit.rootCauseOffset.toFixed(2)}u)` : ''}${rootHit.fixedByRevision ? ` → v${rootHit.fixedByRevision}` : ''}`
              : `⚠️ 第${rootHit.attempt}次首偏根因${rootHit.rootCauseOffset !== undefined ? ` (${rootHit.rootCauseOffset.toFixed(2)}u)` : ''}${rootHit.fixedByRevision ? ` → v${rootHit.fixedByRevision}` : ''}`,
          );
          row.append(numSpan, strike, badge);
        } else {
          const txt = ui.h('span', 'dl-pb-main', mainText);
          row.append(numSpan, txt);
          if (step.editedNote) {
            row.append(ui.h('span', 'dl-pb-edit-tag', `✏️ ${step.editedNote}`));
          }
        }
        pbTimelineBox.append(row);
      }
      if (rev.steps.length > maxShown) {
        pbTimelineBox.append(
          ui.h(
            'div',
            'dl-pb-empty',
            isEn
              ? `(Showing first ${maxShown} of ${rev.steps.length} beats; full file saved in local Markdown)`
              : `（共 ${rev.steps.length} 拍，仅展示前 ${maxShown} 拍；完整版见本地 Markdown）`,
          ),
        );
      }
    }

    function renderModeControls(state: PanelSnapshot): void {
      const ap = state.autopilot ?? {
        playMode: state.config.playMode ?? 'companion',
        effectiveMode: state.game?.play_mode ?? state.config.playMode ?? 'companion',
        riskAccepted: Boolean(state.config.autopilotRiskAccepted),
        modeLocked: Boolean(state.game?.in_level && state.game?.phase === 'playing'),
        lockReason: null,
        dynamicFx: state.config.autopilotDynamicFx !== false,
        followHead: state.config.autopilotFollowHead !== false,
        autoStart: Boolean(state.config.autopilotAutoStart),
        maxRetries: state.config.autopilotMaxRetries ?? 5,
        allowContinuous: Boolean(state.config.allowContinuousAutopilot),
        canStart: Boolean(state.game?.can_start),
        scriptReady: Boolean(state.game?.script_ready),
        scriptRevision: state.game?.script_revision ?? 0,
        waitingScript: Boolean(state.game?.waiting_script),
        consecutiveAutoRetries: 0,
        continuousClearsInSession: 0,
      };
      const isAp = ap.effectiveMode === 'autopilot';
      modePill.textContent = isAp
        ? (isEn ? 'Mode: Autopilot' : '当前：伴侣自己玩（Autopilot）')
        : (isEn ? 'Mode: Companion' : '当前：陪玩模式');
      modePill.className = `pill ${isAp ? 'on' : ''}`.trim();

      compCard.classList.toggle('is-selected', !isAp);
      apCard.classList.toggle('is-selected', isAp);
      compBadge.hidden = isAp;
      apBadge.hidden = !isAp;

      modeLockPill.textContent = ap.modeLocked
        ? (isEn ? 'Locked in run (Exit to menu to unlock)' : '🔒 局内已锁定（退回选关或本把结束后可切）')
        : (isEn ? 'Unlocked · Click cards above to switch' : '🔓 当前可随时点击卡片切换模式');
      modeLockPill.className = `pill ${ap.modeLocked ? 'off' : 'on'}`.trim();

      riskBox.open = !ap.riskAccepted;
      companionModeBtn.disabled = busy || ap.modeLocked || !isAp;
      autopilotModeBtn.disabled = busy || ap.modeLocked || isAp;
      companionModeBtn.textContent = !isAp
        ? (isEn ? 'Companion Mode (Manual) · Active' : '✓ 当前：陪玩模式（手操）')
        : (isEn ? 'Companion Mode (Manual)' : '切换为 陪玩模式（手操）');
      autopilotModeBtn.textContent = isAp
        ? (isEn ? 'Autopilot (Companion Plays) · Active' : '✓ 当前：伴侣自己玩（Autopilot）')
        : (isEn ? 'Autopilot (Companion Plays)' : '切换为 伴侣自己玩（Autopilot）');

      followHeadToggle.chk.checked = ap.followHead;
      dynamicFxToggle.chk.checked = ap.dynamicFx;
      autoStartToggle.chk.checked = ap.autoStart;
      allowContinuousToggle.chk.checked = ap.allowContinuous;
      followHeadToggle.chk.disabled = busy;
      dynamicFxToggle.chk.disabled = busy;
      autoStartToggle.chk.disabled = busy;
      allowContinuousToggle.chk.disabled = busy;

      if (document.activeElement !== maxRetriesInput) {
        maxRetriesInput.value = String(ap.maxRetries);
      }
      scriptPill.textContent = ap.waitingScript
        ? (isEn ? 'Writing Playbook (Start Locked)' : '⏳ 秘籍编写中')
        : ap.scriptReady
          ? (isEn ? `Playbook v${ap.scriptRevision}` : `📜 秘籍 v${ap.scriptRevision}`)
          : (isEn ? 'Playbook Idle' : '秘籍待生成');
      scriptPill.className = `pill ${ap.scriptReady ? 'on' : ap.waitingScript ? 'plain' : 'off'}`;
      retryCountPill.textContent = isEn
        ? `Retries ${ap.consecutiveAutoRetries}/${ap.maxRetries}`
        : `连败计数 ${ap.consecutiveAutoRetries}/${ap.maxRetries}`;
      retryCountPill.className = `pill ${ap.consecutiveAutoRetries > ap.maxRetries ? 'off' : 'plain'}`;
    }

    function applySnapshot(state: PanelSnapshot): void {
      currentState = state;
      if (state.author) {
        authorPill.textContent = isEn ? `Author: ${state.author}` : `作者：${state.author}`;
      }
      if (document.activeElement !== modLangSelect) {
        modLangSelect.value = state.config.modLanguage ?? 'auto';
      }
      renderInstall(state.install);
      renderModeControls(state);
      connPill.textContent = state.connected
        ? (isEn ? `Online (v${state.modVersion ?? '?'})` : `游戏已连线 (v${state.modVersion ?? '?'})`)
        : (isEn ? 'Waiting for game' : '等待游戏连接');
      connPill.className = `pill ${state.connected ? 'on' : 'off'}`;

      sayBtn.disabled = busy || !state.connected;
      // Never gray out AI line generation when World is active: event-push wakes the main pet seamlessly
      aiGenBtn.disabled = busy;
      aiGenBtn.title = state.canGenerateAiLines
        ? ''
        : (isEn
          ? 'Pushes a cue-line generation event directly to the pet'
          : '点击将主动向桌宠推送事件生成整套台词并热同步');

      syncPresetOptions(state.presets, state.config.linePreset);
      if (!dirtyLines) {
        syncLineEditors(state.lines);
      }

      renderStats(state);
      renderPlaybookViewer(state);
      renderHistoryAndEvents(state);
      if (!installMsg.textContent) {
        setMsg(installMsg, state.install.note, state.install.status === 'invalid_game_dir');
      }
    }

    async function runAction(method: string, args: unknown[], targetMsg = installMsg): Promise<ActionResponse | null> {
      if (busy) return null;
      busy = true;
      const lock = ui.disable(
        injectBtn,
        openSpritesBtn,
        openSpritesInnerBtn,
        restoreSpritesBtn,
        uninstallBtn,
        saveDirBtn,
        pickBtn,
        redetectBtn,
        companionModeBtn,
        autopilotModeBtn,
        saveRetryBtn,
        resetRetryBtn,
        pbLoadBtn,
        applyPresetBtn,
        saveNewPresetBtn,
        updateCustomBtn,
        deletePresetBtn,
        saveLinesBtn,
        aiGenBtn,
        sayBtn,
      );
      try {
        const res = (await ctx.invoke(method, args)) as ActionResponse;
        if (res?.state) applySnapshot(res.state);
        if (typeof res?.message === 'string') {
          setMsg(targetMsg, res.message, !res.ok);
          ui.toast(res.message, res.ok ? 'ok' : 'bad');
        }
        void ctx.refresh();
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setMsg(targetMsg, msg, true);
        ui.toast(msg, 'bad');
        return null;
      } finally {
        lock.dispose();
        busy = false;
        if (currentState) {
          renderInstall(currentState.install);
          renderModeControls(currentState);
          syncPresetActionStates();
        }
      }
    }

    async function onSelectPlayMode(targetMode: 'companion' | 'autopilot'): Promise<void> {
      const riskAlreadyAccepted = Boolean(currentState?.autopilot?.riskAccepted ?? currentState?.config.autopilotRiskAccepted);
      let acceptRisk = riskAlreadyAccepted;
      if (targetMode === 'autopilot') {
        const confirmed = await ui.confirm({
          title: isEn ? 'Enable Autopilot? (Saves & Cheat Risk)' : '确认启用【伴侣自己玩（Autopilot）】？',
          body: isEn
            ? 'Autopilot directly writes clears, diamonds, and crowns to your local & Steam save and may be considered cheating. Manual turns are locked during active runs. Proceed?'
            : '请确认你已知晓并自愿承担风险：\n1. 会直接写入并污染本地/Steam 存档；\n2. 在一定程度上属于作弊行为；\n3. 曲目奔跑中模式锁定且禁用手操。\n\n确认切换吗？',
          danger: true,
        });
        if (!confirmed) return;
        acceptRisk = true;
      }
      await runAction('setPlayMode', [targetMode, acceptRisk], modeMsg);
    }

    async function onPickDir(): Promise<void> {
      const picked = await ctx.pickPath({
        kind: 'directory',
        title: isEn ? 'Select Dancing Line Folder (with Dancing Line.exe)' : '选择《跳舞的线》游戏安装目录（含 Dancing Line.exe）',
        currentPath: pathInput.value.trim() || currentState?.install.gameDir || undefined,
      });
      if (!picked) return;
      pathInput.value = picked;
      await runAction('setGameDir', [picked]);
      if (ctx.setConfig) {
        void ctx.setConfig('world:dancingline', { 'worlds.dancingline.gameDir': picked }).catch(() => undefined);
      }
    }

    async function loadPlaybook(levelKey: string): Promise<void> {
      try {
        const res = (await ctx.invoke('getPlaybook', [levelKey])) as { ok?: boolean; playbook?: PlaybookRecord | null };
        if (res?.ok && res.playbook) {
          viewedPlaybook = res.playbook;
          if (currentState) renderPlaybookViewer(currentState);
        }
      } catch {
        // ignore transient fetch errors
      }
    }

    async function onConfirmRestoreSprites(): Promise<void> {
      const confirmed = await ui.confirm({
        title: isEn ? 'Restore default bundled sprites?' : '确认恢复内置默认伴侣立绘？',
        body: isEn
          ? 'This will overwrite custom companion.png and expressions/*.png inside dl_companion/sprites/ with bundled default art.'
          : '这将会覆盖 dl_companion/sprites/ 下你自制的 companion.png 和 expressions/*.png 差分立绘。',
        danger: true,
      });
      if (!confirmed) return;
      await runAction('restoreBundledSprites', []);
    }

    async function onToggleAllowContinuous(wantEnable: boolean): Promise<void> {
      if (wantEnable) {
        const confirmed = await ui.confirm({
          title: isEn ? 'Unlock post-clear continuous play?' : '⚠️ 二次确认：开启通关后连续自主推关？',
          body: isEn
            ? 'Allows the companion to continue playing subsequent levels after clearing a stage without waiting for your manual stop.'
            : '开启后将解除「每关通关即停手汇报战果」的默认安全锁！伴侣可能连续推关并消耗更多 Token。确认解禁吗？',
          danger: true,
        });
        if (!confirmed) {
          allowContinuousToggle.chk.checked = false;
          return;
        }
      }
      await runAction('setAutopilotSettings', [{ allowContinuous: wantEnable, continuousRiskAck: wantEnable }], modeMsg);
    }

    async function onConfirmUninstall(): Promise<void> {
      const confirmed = await ui.confirm({
        title: isEn ? 'Cleanly uninstall Dancing Line Companion Mod?' : '确认清空《跳舞的线》伴侣注入？',
        body: isEn
          ? 'Removes hid.dll and managed files in dl_companion/ (restores any backed-up third-party hid.dll and keeps custom PNGs).'
          : '将移除伴侣 hid.dll 与管理文件（会自动保留玩家自制 PNG 立绘并还原原有 hid.dll 备份）。',
        danger: true,
      });
      if (!confirmed) return;
      await runAction('uninstall', []);
    }

    async function onSendSay(): Promise<void> {
      const text = sayInput.value.trim();
      if (!text) {
        setMsg(sayMsg, isEn ? 'Enter bubble text first.' : '请先输入气泡文本。', true);
        sayInput.focus();
        return;
      }
      const res = await runAction('testSay', [text, sayMood.value], sayMsg);
      if (res?.ok) sayInput.value = '';
    }

    async function onApplyPreset(): Promise<void> {
      const preset = presetSelect.value || 'companion_neutral';
      dirtyLines = false;
      const res = await runAction('applyPreset', [preset], linesMsg);
      if (res?.ok && res.state) syncLineEditors(res.state.lines);
    }

    async function onSaveCustomPreset(updateCurrent: boolean): Promise<void> {
      const selected = cachedPresets.find((p) => p.id === presetSelect.value);
      if (updateCurrent && (!selected || selected.builtin)) {
        setMsg(linesMsg, isEn ? 'Built-in presets cannot be overwritten; save as a new custom preset instead.' : '系统内置预设不可修改覆盖，请使用「另存为自制预设」。', true);
        return;
      }
      const name = customNameInput.value.trim() || (updateCurrent && selected ? selected.name : '');
      if (!name) {
        setMsg(linesMsg, isEn ? 'Enter a custom preset name first.' : '请先输入自制预设名称。', true);
        customNameInput.focus();
        return;
      }
      const bank = readLineEditorsToBank();
      if (!bank) return;
      const payload = updateCurrent && selected && !selected.builtin
        ? { id: selected.id, name, lines: bank }
        : { name, lines: bank };
      dirtyLines = false;
      const res = await runAction('saveCustomPreset', [payload], linesMsg);
      if (res?.ok && res.state) {
        syncLineEditors(res.state.lines);
        if (res.presetId) presetSelect.value = res.presetId;
        syncPresetActionStates();
      }
    }

    async function onDeleteCustomPreset(): Promise<void> {
      const selected = cachedPresets.find((p) => p.id === presetSelect.value);
      if (!selected || selected.builtin) {
        setMsg(linesMsg, isEn ? 'Built-in system presets cannot be deleted.' : '系统预设不可删除，仅支持删除自制预设。', true);
        return;
      }
      const confirmed = await ui.confirm({
        title: isEn ? `Delete custom preset "${selected.name}"?` : `确认删除自制预设「${selected.name}」？`,
        body: isEn ? 'This custom preset will be removed permanently.' : '删除后不可恢复，系统预设不受影响。',
        danger: true,
      });
      if (!confirmed) return;
      dirtyLines = false;
      const res = await runAction('deleteCustomPreset', [selected.id], linesMsg);
      if (res?.ok && res.state) syncLineEditors(res.state.lines);
    }

    async function onGenerateAi(): Promise<void> {
      dirtyLines = false;
      const saveAsName = customNameInput.value.trim();
      const res = await runAction('generateAiLines', [aiPromptInput.value.trim(), saveAsName], linesMsg);
      if (res?.ok && res.mode === 'inline' && res.state) {
        syncLineEditors(res.state.lines);
      }
    }

    async function onSaveLines(): Promise<void> {
      const bank = readLineEditorsToBank();
      if (!bank) return;
      const res = await runAction('saveLines', [bank], linesMsg);
      if (res?.ok && res.state) syncLineEditors(res.state.lines);
    }

    // Stream live updates & initial fetch
    ctx.stream({
      message(raw) {
        try {
          const msg = JSON.parse(raw) as { type?: string; snapshot?: PanelSnapshot };
          if (msg.type === 'snapshot' && msg.snapshot) {
            applySnapshot(msg.snapshot);
          }
        } catch {
          // ignore
        }
      },
    });

    void ctx
      .invoke<PanelSnapshot>('state')
      .then((snapshot) => {
        if (!ctx.signal.aborted && snapshot) {
          applySnapshot(snapshot);
        }
      })
      .catch((err) => {
        setMsg(installMsg, err instanceof Error ? err.message : String(err), true);
      });
  },
};

export const panels = { control: controlPanel };
export default { panels };
