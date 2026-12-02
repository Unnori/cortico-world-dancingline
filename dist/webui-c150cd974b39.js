const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
    }
    return el;
}
const LINE_KEYS = [
    { key: 'greeting', zh: '启动问候', en: 'Greeting', hintZh: '每行一条，随机不重复抽取', hintEn: 'One per line, random non-repeating draw' },
    { key: 'level_start', zh: '首把开场', en: 'First Start', hintZh: '每关第 1 次开始弹出', hintEn: 'Shown on attempt #1 only' },
    { key: 'upcoming_burst', zh: '连点预警', en: 'Burst Cue', hintZh: '进入密集连点前触发', hintEn: 'Before dense click bursts' },
    { key: 'long_straight', zh: '长直道放松', en: 'Long Straight', hintZh: '进入长直道前触发', hintEn: 'Before long straight stretches' },
    { key: 'diamond_collected', zh: '吃到钻石', en: 'Diamond +1', hintZh: '支持 {diamonds}、{percent}', hintEn: 'Supports {diamonds}, {percent}' },
    { key: 'diamond_missed', zh: '漏掉钻石', en: 'Diamond Missed', hintZh: '支持 {percent}', hintEn: 'Supports {percent}' },
    { key: 'crown_collected', zh: '拿到皇冠', en: 'Crown +1', hintZh: '支持 {crowns}、{percent}', hintEn: 'Supports {crowns}, {percent}' },
    { key: 'crash', zh: '失误气泡', en: 'Crash Bubble', hintZh: '支持 {percent}、{time}', hintEn: 'Supports {percent}, {time}' },
];
const DEFAULT_PRESET_ENTRIES = [
    {
        id: 'companion_neutral',
        name: '元气陪玩',
        nameEn: 'Vivid Companion',
        desc: '活泼陪伴风，多句随机抽取，覆盖节拍预警与收集节点。',
        descEn: 'Lively Chinese cue pool covering bursts, diamonds, crowns, and crashes.',
        builtin: true,
    },
    {
        id: 'companion_en',
        name: '英文陪玩',
        nameEn: 'Vivid Companion (EN)',
        desc: '英文陪伴风多句随机池。',
        descEn: 'Lively English cue pool covering bursts, diamonds, crowns, and crashes.',
        builtin: true,
    },
    {
        id: 'coach',
        name: '节奏教练',
        nameEn: 'Rhythm Coach',
        desc: '干练拍点指引，专注连点时机与失误复盘。',
        descEn: 'Focused timing and rhythm coaching lines.',
        builtin: true,
    },
    {
        id: 'chill',
        name: '佛系陪听',
        nameEn: 'Chill Listener',
        desc: '舒缓鼓励向，顺着音乐享受节奏。',
        descEn: 'Relaxed, low-pressure encouragement.',
        builtin: true,
    },
    {
        id: 'minimal',
        name: '极简提示',
        nameEn: 'Minimal Cues',
        desc: '仅保留连点预警与皇冠关键提示。',
        descEn: 'Key burst warnings and crown alerts only.',
        builtin: true,
    },
    {
        id: 'silent',
        name: '纯静默',
        nameEn: 'Silent',
        desc: '清空本地气泡，仅保留桌宠结算与工具主动发言。',
        descEn: 'Disables local preset bubbles; keeps pet recaps and dl_say.',
        builtin: true,
    },
];
const MOOD_ITEMS = [
    { value: 'normal', zh: '平常', en: 'Neutral' },
    { value: 'focus', zh: '专注', en: 'Alert' },
    { value: 'happy', zh: '开心', en: 'Upbeat' },
    { value: 'celebrate', zh: '庆祝', en: 'Cheering' },
    { value: 'sad', zh: '失落', en: 'Bummed' },
    { value: 'shock', zh: '震惊', en: 'Startled' },
];
function joinLines(arr) {
    return Array.isArray(arr) ? arr.join('\n') : '';
}
function splitLines(raw) {
    return raw
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
}
function normalizeClientPresetId(raw) {
    const s = (raw ?? '').trim();
    return !s || s === 'yunhui' ? 'companion_neutral' : s;
}
const controlPanel = {
    mount(ctx) {
        const ui = ctx.ui;
        const isEn = ctx.language !== 'zh' && ctx.language !== 'zh-Hant';
        const root = ui.h('div', 'un-dl-root dl-panel');
        ctx.root.replaceChildren(root);
        const makeUnPill = (text, tone) => {
            const el = ui.h('span', 'un-dl-pill', text);
            el.dataset.tone = tone;
            return el;
        };
        const setUnPill = (el, text, tone) => {
            el.textContent = text;
            el.className = 'un-dl-pill';
            el.dataset.tone = tone;
        };
        let currentState = null;
        let busy = false;
        let dirtyLines = false;
        let viewedPlaybook = null;
        let selectedPlaybookLevel = '';
        let selectedRevisionNum = null;
        let activeTab = 'play';
        let activeLinesSubTab = 'companion';
        let historyFilter = 'all';
        let cachedPresets = [...DEFAULT_PRESET_ENTRIES];
        const makeCheck = (labelText, initial, onChange) => {
            const wrap = ui.h('label', 'dl-check-wrap');
            const chk = ui.h('input', 'dl-check');
            chk.type = 'checkbox';
            chk.checked = initial;
            chk.addEventListener('change', () => onChange(chk.checked), { signal: ctx.signal });
            wrap.append(chk, ui.h('span', '', labelText));
            return { wrap, chk };
        };
        // -----------------------------------------------------------------------
        // 顶部常驻概览栏（手账票据卡：状态灯 + 纯内联轻 SVG 赛道进度 + 实时战况）
        // -----------------------------------------------------------------------
        const topStrip = ui.h('div', 'dl-top-strip');
        const topHead = ui.h('div', 'dl-top-head');
        const topTitle = ui.h('span', 'dl-top-title', isEn ? 'Live Session' : '实时状态');
        const badgeRow = ui.rowbar();
        const installPill = makeUnPill(isEn ? 'Checking...' : '检测中...', 'slate');
        const connPill = makeUnPill(isEn ? 'Offline' : '未连线', 'slate');
        const modePill = makeUnPill(isEn ? 'Mode: Companion' : '陪玩模式', 'sky');
        const scriptPill = makeUnPill(isEn ? 'Playbook: Idle' : '秘籍待生成', 'slate');
        const runChip = ui.chip('', 'plain');
        runChip.hidden = true;
        badgeRow.append(installPill, connPill, modePill, scriptPill, runChip);
        topHead.append(topTitle, badgeRow);
        const topDivider = ui.h('hr', 'un-dl-ticket-divider');
        const trackBarWrap = ui.h('div', 'un-dl-track-bar');
        const trackSvgHost = ui.h('div', 'un-dl-svg-wrap');
        const trackMetaRow = ui.h('div', 'un-dl-track-meta un-dl-tabular');
        trackBarWrap.append(trackSvgHost, trackMetaRow);
        const statsHost = ui.h('div', 'dl-stats-host');
        topStrip.append(topHead, topDivider, trackBarWrap, statsHost);
        // -----------------------------------------------------------------------
        // 4 栏标签页导航
        // -----------------------------------------------------------------------
        const tabsBar = ui.h('div', 'dl-tabs');
        const tabMeta = [
            { id: 'play', zh: '控制台与代玩', en: 'Play & Setup' },
            { id: 'playbook', zh: '通关秘籍本', en: 'Playbooks' },
            { id: 'lines', zh: '台词与预设', en: 'Lines & Presets' },
            { id: 'history', zh: '战绩与歌单', en: 'History & Catalog' },
        ];
        const tabButtons = new Map();
        const tabPanels = new Map();
        const switchMainTab = (next) => {
            activeTab = next;
            for (const [id, btn] of tabButtons) {
                btn.classList.toggle('is-active', id === next);
            }
            for (const [id, panel] of tabPanels) {
                panel.classList.toggle('is-hidden', id !== next);
            }
        };
        for (const t of tabMeta) {
            const btn = ui.h('button', `dl-tab-btn${t.id === activeTab ? ' is-active' : ''}`, isEn ? t.en : t.zh);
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
            title: isEn ? 'Steam Detection & Mod Injection' : 'Steam 目录与 Mod 注入',
            desc: isEn
                ? 'Embeds an interactive companion overlay into the corner of Steam Dancing Line for live cues, mood portraits, and run recaps, plus optional Guide-Path Autopilot.'
                : '将桌宠接入 Steam 版《跳舞的线》游戏角落：陪玩互动、节点吐槽冒泡、同步手操/代打战绩并汇报战果，也支持自定义立绘台词与实验性引导线代打。',
        });
        const onboardBanner = ui.h('div', 'dl-onboard-banner', isEn
            ? 'Quick Start: 1. Close Dancing Line and confirm the game folder below. 2. Click Inject Mod to install cleanly. 3. Launch Dancing Line from Steam to connect automatically.'
            : '新手 3 步上手：① 关闭《跳舞的线》并确认下方游戏路径正确；② 点击「一键注入 Mod」写入局内 Mod，随时可点「清空注入」完整还原；③ 从 Steam 启动游戏即可自动连线陪玩。');
        const pathInput = ui.input({
            cls: 'mono dl-path-input',
            placeholder: isEn ? 'Leave empty for auto-detect' : '留空自动识别 Steam 路径',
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
        const maintenanceSummary = ui.h('summary', 'dl-secondary-summary', isEn ? '🎨 Custom Sprites & Uninstall' : '🎨 自制立绘与维护');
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
        const uninstallBtn = ui.button(isEn ? 'Uninstall' : '清空注入', {
            variant: 'danger',
            size: 'sm',
            onClick: () => {
                void onConfirmUninstall();
            },
        });
        maintActions.append(openSpritesInnerBtn, restoreSpritesBtn, uninstallBtn);
        const spriteBox = ui.h('div', 'dl-sprite-box');
        const spriteRow = ui.rowbar();
        const spriteProtectPill = makeUnPill(isEn ? 'Bundled Sprites' : '默认立绘', 'slate');
        spriteRow.append(spriteProtectPill);
        const spriteChips = ui.rowbar();
        const spriteHelp = ui.h('div', 'dl-sprite-help', isEn
            ? 'Put custom transparent PNGs in dl_companion/sprites/ (companion.png & expressions/*.png). See AGENT_SPRITE_WORKFLOW.md inside to batch-generate all 6 slots; updates never overwrite custom art.'
            : '自定义透明 PNG 放入 dl_companion/sprites/（含 companion.png 与 expressions/）。目录内附 AGENT_SPRITE_WORKFLOW.md，支持单图批量生成全套 6 张差分，更新不会覆盖自制立绘。');
        spriteBox.append(spriteRow, spriteChips, spriteHelp);
        maintenanceBody.append(maintActions, spriteBox);
        maintenanceDetails.append(maintenanceSummary, maintenanceBody);
        const installMsg = ui.msgline('');
        installSheet.body.append(onboardBanner, pathRow, installActions, installMsg, maintenanceDetails);
        // 游玩模式切换
        const modeSheet = ui.sheet({
            title: isEn ? 'Play Mode' : '游玩模式',
        });
        const modeGrid = ui.h('div', 'dl-mode-grid');
        const compCard = ui.h('div', 'dl-mode-card is-selected');
        const compHead = ui.h('div', 'dl-mode-card-head');
        const compTitle = ui.h('span', 'dl-mode-card-title', isEn ? '🎮 Companion Mode' : '🎮 陪玩模式');
        const compBadge = makeUnPill(isEn ? 'Active' : '✓ 当前', 'mint');
        compHead.append(compTitle, compBadge);
        const compDesc = ui.h('div', 'dl-mode-card-desc', isEn
            ? 'You control every tap; the desktop pet watches from the corner and calls cues.'
            : '由你亲自操作，桌宠在角落陪跑并播报节点，不接管控制。');
        const companionModeBtn = ui.button(isEn ? 'Switch to Companion' : '切换为陪玩模式', {
            onClick: () => {
                void onSelectPlayMode('companion');
            },
        });
        compCard.append(compHead, compDesc, companionModeBtn);
        const apCard = ui.h('div', 'dl-mode-card is-ap');
        const apHead = ui.h('div', 'dl-mode-card-head');
        const apTitle = ui.h('span', 'dl-mode-card-title', isEn ? '🤖 Autopilot' : '🤖 桌宠代玩');
        const apExpPill = makeUnPill(isEn ? 'Beta' : 'Beta · 实验性', 'amber');
        const apBadge = makeUnPill(isEn ? 'Active' : '✓ 当前', 'lavender');
        apBadge.hidden = true;
        const apBadgeWrap = ui.rowbar();
        apBadgeWrap.append(apExpPill, apBadge);
        apHead.append(apTitle, apBadgeWrap);
        const apDesc = ui.h('div', 'dl-mode-card-desc', isEn
            ? 'Strictly follows official Guide Path to draft & run a Playbook (writes saves; fine-tunes drift only, never explores new routes). Off-guide diamonds (The Plains), alternate endings (The War), and broken official guides (The Desert) are unsupported.'
            : '严格读取官方内置引导线生成秘籍并代打，会正常写入存档；仅在偏航时微调拍点，不自主探索新路线。引导线外钻石（如《田野》）、多结局支线（如《战殇》）及官方引导异常关（如《沙漠》）无法覆盖。');
        const autopilotModeBtn = ui.button(isEn ? 'Switch to Autopilot' : '切换为桌宠代玩', {
            variant: 'danger',
            onClick: () => {
                void onSelectPlayMode('autopilot');
            },
        });
        apCard.append(apHead, apDesc, autopilotModeBtn);
        modeGrid.append(compCard, apCard);
        const modeStatusBar = ui.rowbar();
        const modeLockPill = makeUnPill(isEn ? 'Switchable' : '🔓 可切换', 'mint');
        const retryCountPill = makeUnPill(isEn ? 'Retries 0/5' : '连败计数 0/5', 'slate');
        modeStatusBar.append(modeLockPill, retryCountPill);
        const modeAdvDetails = ui.h('details', 'dl-secondary-box');
        const modeAdvSummary = ui.h('summary', 'dl-secondary-summary', isEn ? '⚙️ Autopilot Options & Risk Disclosure' : '⚙️ 代玩设置与风险声明');
        const modeAdvBody = ui.h('div', 'dl-secondary-body');
        const riskBox = ui.h('details', 'dl-risk-box');
        riskBox.open = true;
        const riskTitle = ui.h('summary', 'dl-risk-title', isEn ? '⚠️ Save & Guide-Path Disclosure' : '⚠️ 存档污染、引导线限制与作弊风险声明');
        const riskList = ui.h('ul', 'dl-risk-list');
        const riskItems = isEn
            ? [
                'Modifies local & Steam saves directly: progress, diamonds, crowns, and clears are saved.',
                'Runs from official Guide Path scripts rather than human input.',
                'Does not explore off-guide routes: off-route diamonds (The Plains), alternate endings (The War), and misaligned guides (The Desert) are unsupported.',
                'Locked while a track is actively running; unlocks on menu exit or run end.',
            ]
            : [
                '直接写入本地与 Steam 存档，无法避免成绩记录。',
                '基于官方内置引导线自动化点击，在一定程度上属于作弊行为。',
                '不自主探路：引导线外钻石（如《田野》）、多结局支线（如《战殇》）与官方引导异常关（如《沙漠》）无法微调通过。',
                '奔跑途中锁定模式，退回选关或本把结束后可切回。',
            ];
        for (const itemText of riskItems) {
            riskList.append(ui.h('li', '', itemText));
        }
        riskBox.append(riskTitle, riskList);
        const fxRow = ui.h('div', 'dl-fx-row');
        const followHeadToggle = makeCheck(isEn ? 'Escort line head in Autopilot · F7' : '代玩时跟随线头移动 · F7 切换', true, (checked) => {
            void runAction('setAutopilotVisuals', [{ followHead: checked }], modeMsg);
        });
        const dynamicFxToggle = makeCheck(isEn ? 'Dynamic scene lighting & 3D tilt FX' : '随场景灯光、雾效与视角动态渲染', true, (checked) => {
            void runAction('setAutopilotVisuals', [{ dynamicFx: checked }], modeMsg);
        });
        const autoStartToggle = makeCheck(isEn ? 'Auto-start when Playbook is ready' : '秘籍就绪后自动发车', false, (checked) => {
            void runAction('setAutopilotSettings', [{ autoStart: checked }], modeMsg);
        });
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
        const hiddenAdvSummary = ui.h('summary', 'dl-hidden-adv-summary', isEn ? 'Advanced Continuous Play' : '高级连续推关设置');
        const hiddenAdvBody = ui.h('div', 'dl-hidden-adv-body');
        const hiddenWarn = ui.h('p', 'dl-hidden-warn', isEn
            ? 'Default stops after each clear; unlocking allows continuous autonomous runs.'
            : '默认通关即停手汇报；解禁后将连续自动推关并增加 Token 消耗。');
        const allowContinuousToggle = makeCheck(isEn ? 'Allow continuous runs after clear' : '允许通关后继续自主推进', false, (checked) => {
            void onToggleAllowContinuous(checked);
        });
        hiddenAdvBody.append(hiddenWarn, allowContinuousToggle.wrap);
        hiddenAdvDetails.append(hiddenAdvSummary, hiddenAdvBody);
        modeAdvBody.append(riskBox, fxRow, retryRow, hiddenAdvDetails);
        modeAdvDetails.append(modeAdvSummary, modeAdvBody);
        const modeMsg = ui.msgline('');
        modeSheet.body.append(modeGrid, modeStatusBar, modeMsg, modeAdvDetails);
        // 快捷互动气泡
        const bubbleSheet = ui.sheet({
            title: isEn ? 'In-Game Bubble' : '发送气泡',
        });
        const sayInput = ui.input({
            placeholder: isEn ? 'Bubble text...' : '输入气泡文本...',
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
        tabPanels.get('play').append(installSheet.el, modeSheet.el, bubbleSheet.el);
        // -----------------------------------------------------------------------
        // Tab 2: 通关秘籍本
        // -----------------------------------------------------------------------
        const playbookSheet = ui.sheet({
            title: isEn ? 'Playbooks [Beta]' : '通关秘籍本 [Beta]',
            desc: isEn
                ? 'Auto-drafted v1 from official Guide Path; highlights edited beats ✏️ and crash marks ✗. Off-guide diamonds, alternate endings, and broken official guides are unsupported.'
                : '按内置引导线生成 v1，高亮显示修改拍点 ✏️ 与失误标记 ✗；不覆盖引导线外钻石、多结局与异常引导关。',
        });
        const pbToolbar = ui.rowbar();
        pbToolbar.classList.add('dl-pb-toolbar');
        const pbSelect = ui.select({ options: [{ value: '', label: isEn ? 'Select playbook...' : '选择关卡秘籍...' }] });
        pbSelect.addEventListener('change', () => {
            selectedPlaybookLevel = pbSelect.value;
            selectedRevisionNum = null;
            if (selectedPlaybookLevel) {
                void loadPlaybook(selectedPlaybookLevel);
            }
        }, { signal: ctx.signal });
        const pbLoadBtn = ui.button(isEn ? 'Refresh' : '刷新', {
            size: 'sm',
            onClick: () => {
                const lvl = pbSelect.value || currentState?.activePlaybook?.level || currentState?.game?.level || '';
                if (lvl)
                    void loadPlaybook(lvl);
            },
        });
        const pbMetaPill = makeUnPill(isEn ? 'Idle' : '暂无秘籍', 'slate');
        pbToolbar.append(pbSelect, pbLoadBtn, pbMetaPill);
        const pbRevBar = ui.rowbar();
        pbRevBar.classList.add('dl-pb-revbar');
        const pbSummaryBox = ui.h('div', 'dl-pb-summary');
        const pbTimelineBox = ui.h('div', 'dl-pb-timeline');
        playbookSheet.body.append(pbToolbar, pbRevBar, pbSummaryBox, pbTimelineBox);
        tabPanels.get('playbook').append(playbookSheet.el);
        const linesSheet = ui.sheet({
            title: isEn ? 'Cue Lines & Presets' : '台词与预设',
            desc: isEn
                ? 'One phrase per line, drawn randomly without repeats; built-in presets stay protected.'
                : '每行一条，随机不重复抽取；系统预设不可删改。',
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
        const presetTypePill = makeUnPill(isEn ? 'System' : '系统预设', 'sky');
        const dirtyPill = makeUnPill(isEn ? 'Unsaved Edits' : '有未保存修改', 'amber');
        dirtyPill.hidden = true;
        presetRow.append(presetSelect, applyPresetBtn, presetTypePill, dirtyPill);
        const presetDescLine = ui.h('div', 'dl-preset-desc', isEn
            ? (DEFAULT_PRESET_ENTRIES.find((p) => p.id === 'companion_en')?.descEn ?? '')
            : (DEFAULT_PRESET_ENTRIES[0].desc));
        const customPresetRow = ui.rowbar();
        customPresetRow.classList.add('dl-preset-row');
        const customNameInput = ui.input({
            cls: 'dl-preset-name-input',
            placeholder: isEn ? 'Custom preset name...' : '自制预设名称...',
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
                ? 'Style prompt for AI cue generation...'
                : '台词风格要求，由桌宠 AI 生成并写入...',
        });
        const aiGenBtn = ui.button(isEn ? '✨ Ask AI to Generate Lines' : '✨ AI 生成整套台词', {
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
        const subTabMeta = [
            { id: 'companion', zh: '陪玩台词', en: 'Companion' },
            { id: 'autopilot', zh: '代玩台词', en: 'Autopilot' },
            { id: 'levels', zh: '分关卡 JSON', en: 'Per-Level JSON' },
        ];
        const subButtons = new Map();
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
        const levelsWrap = ui.field(isEn ? 'Per-Level Overrides' : '分关卡覆盖', levelsArea);
        levelsWrap.classList.add('dl-levels-field', 'is-hidden');
        const switchLinesSubTab = (next) => {
            activeLinesSubTab = next;
            for (const [id, b] of subButtons) {
                b.classList.toggle('is-active', id === next);
            }
            editorsGrid.classList.toggle('is-hidden', next !== 'companion');
            apEditorsGrid.classList.toggle('is-hidden', next !== 'autopilot');
            levelsWrap.classList.toggle('is-hidden', next !== 'levels');
        };
        for (const st of subTabMeta) {
            const b = ui.h('button', `dl-tab-btn${st.id === activeLinesSubTab ? ' is-active' : ''}`, isEn ? st.en : st.zh);
            b.type = 'button';
            b.addEventListener('click', () => switchLinesSubTab(st.id), { signal: ctx.signal });
            subButtons.set(st.id, b);
            linesSubBar.append(b);
        }
        const lineInputs = new Map();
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
        const apLineInputs = new Map();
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
                if (currentState)
                    syncLineEditors(currentState.lines);
            },
        });
        linesActions.append(saveLinesBtn, resetLinesBtn);
        const linesMsg = ui.msgline('');
        linesSheet.body.append(presetCard, aiRow, linesSubBar, editorsGrid, apEditorsGrid, levelsWrap, linesActions, linesMsg);
        tabPanels.get('lines').append(linesSheet.el);
        // -----------------------------------------------------------------------
        // Tab 4: 战绩与歌单（区分玩家手操 vs 桌宠代打记录）
        // -----------------------------------------------------------------------
        const historySheet = ui.sheet({
            title: isEn ? 'History & Catalog' : '战绩与歌单',
        });
        const histFilterBar = ui.h('div', 'dl-subtabs');
        const histFilterMeta = [
            { id: 'all', zh: '全部战绩', en: 'All Records' },
            { id: 'companion', zh: '🎮 玩家手操', en: '🎮 Manual' },
            { id: 'autopilot', zh: '🤖 桌宠代打', en: '🤖 Autopilot' },
        ];
        const histFilterBtns = new Map();
        for (const fm of histFilterMeta) {
            const fb = ui.h('button', `dl-tab-btn${fm.id === historyFilter ? ' is-active' : ''}`, isEn ? fm.en : fm.zh);
            fb.type = 'button';
            fb.addEventListener('click', () => {
                historyFilter = fm.id;
                for (const [k, btn] of histFilterBtns)
                    btn.classList.toggle('is-active', k === fm.id);
                if (currentState)
                    renderHistoryAndEvents(currentState);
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
        historySheet.body.append(histFilterBar, historyTable.el, ui.section(isEn ? 'Game Catalog' : '全歌单进度'), catalogNote, catalogTable.el, ui.section(isEn ? 'Event Stream' : '事件流水'), eventsLog.el);
        tabPanels.get('history').append(historySheet.el);
        root.append(topStrip, tabsBar, tabPanels.get('play'), tabPanels.get('playbook'), tabPanels.get('lines'), tabPanels.get('history'));
        // -----------------------------------------------------------------------
        // Helpers & Actions
        // -----------------------------------------------------------------------
        function setMsg(target, text, bad = false) {
            target.textContent = text;
            target.classList.toggle('bad', bad);
        }
        function readLineEditorsToBank() {
            let levels = {};
            const rawLevels = levelsArea.value.trim();
            if (rawLevels) {
                try {
                    const parsed = JSON.parse(rawLevels);
                    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                        setMsg(linesMsg, isEn ? 'levels must be a JSON object.' : '分关卡覆盖必须是一个 JSON 对象。', true);
                        return null;
                    }
                    levels = parsed;
                }
                catch (err) {
                    setMsg(linesMsg, isEn
                        ? `Invalid levels JSON: ${err instanceof Error ? err.message : String(err)}`
                        : `levels JSON 格式有误：${err instanceof Error ? err.message : String(err)}`, true);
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
        function syncLineEditors(bank) {
            for (const item of LINE_KEYS) {
                const ta = lineInputs.get(item.key);
                if (ta)
                    ta.value = joinLines(bank.default?.[item.key]);
                if (item.key !== 'greeting') {
                    const apTa = apLineInputs.get(item.key);
                    if (apTa)
                        apTa.value = joinLines(bank.autopilot?.[item.key]);
                }
            }
            levelsArea.value = JSON.stringify(bank.levels ?? {}, null, 2);
            dirtyLines = false;
            dirtyPill.hidden = true;
        }
        function syncPresetOptions(presets, activePreset) {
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
        function syncPresetActionStates() {
            const selected = cachedPresets.find((p) => p.id === presetSelect.value) ?? cachedPresets[0];
            const isBuiltin = selected ? selected.builtin : true;
            presetDescLine.textContent = selected ? (isEn ? (selected.descEn ?? selected.desc) : selected.desc) : '';
            setUnPill(presetTypePill, isBuiltin ? (isEn ? 'System' : '系统预设') : (isEn ? 'Custom' : '自制预设'), isBuiltin ? 'sky' : 'mint');
            updateCustomBtn.disabled = busy || isBuiltin;
            deletePresetBtn.disabled = busy || isBuiltin;
            if (!isBuiltin && selected && document.activeElement !== customNameInput) {
                customNameInput.value = selected.name;
            }
            else if (isBuiltin && document.activeElement !== customNameInput && cachedPresets.some((p) => p.name === customNameInput.value)) {
                customNameInput.value = '';
            }
        }
        function renderInstall(install, connected = Boolean(currentState?.connected)) {
            const labelMap = {
                installed: { zh: `已注入 v${install.installedVersion ?? install.bundledVersion}`, en: `Installed v${install.installedVersion ?? install.bundledVersion}`, tone: 'mint' },
                outdated: { zh: `可更新 v${install.bundledVersion}`, en: `Update v${install.bundledVersion}`, tone: 'amber' },
                foreign_hid: { zh: '第三方 hid.dll', en: 'Foreign hid.dll', tone: 'amber' },
                not_installed: { zh: '未注入', en: 'Not Installed', tone: 'slate' },
                invalid_game_dir: { zh: '目录无效', en: 'Invalid Directory', tone: 'sakura' },
                no_game_dir: { zh: '未检测到游戏', en: 'Game Not Found', tone: 'slate' },
            };
            const meta = labelMap[install.status];
            setUnPill(installPill, isEn ? meta.en : meta.zh, meta.tone);
            if (install.gameRunning) {
                runChip.hidden = false;
                runChip.textContent = isEn ? 'Dancing Line.exe running' : 'Dancing Line.exe 运行中';
            }
            else {
                runChip.hidden = true;
            }
            if (document.activeElement !== pathInput) {
                pathInput.value = install.gameDir ?? currentState?.config.gameDir ?? '';
            }
            onboardBanner.hidden = install.status === 'installed' && connected;
            if (install.status === 'outdated') {
                onboardBanner.textContent = isEn
                    ? `Mod v${install.bundledVersion} is available. Close Dancing Line and click Update; custom PNG sprites are preserved.`
                    : `发现新版 Mod v${install.bundledVersion}：请先关闭《跳舞的线》后点击「更新」，自制 PNG 立绘会自动保留。`;
            }
            else if (install.status === 'installed' && !connected) {
                onboardBanner.textContent = isEn
                    ? 'Mod injected! Launch Dancing Line from Steam to connect automatically; switch modes below or customize sprites and lines in the tabs above.'
                    : 'Mod 已注入就绪！从 Steam 启动《跳舞的线》即可自动连线；进关后桌宠会在角落陪玩，可在下方切换陪玩/代打，或在上方页签调整立绘与台词。';
            }
            else if (install.status === 'not_installed' || install.status === 'no_game_dir' || install.status === 'invalid_game_dir' || install.status === 'foreign_hid') {
                onboardBanner.textContent = isEn
                    ? 'Quick Start: 1. Close Dancing Line and confirm the game folder below. 2. Click Inject Mod to install cleanly. 3. Launch Dancing Line from Steam to connect automatically.'
                    : '新手 3 步上手：① 关闭《跳舞的线》并确认下方游戏路径正确；② 点击「一键注入 Mod」写入局内 Mod，随时可点「清空注入」完整还原；③ 从 Steam 启动游戏即可自动连线陪玩。';
            }
            injectBtn.textContent =
                install.status === 'installed'
                    ? (isEn ? 'Verify / Repair Inject' : '校验 / 修复注入')
                    : install.status === 'outdated'
                        ? (isEn ? `Update to v${install.bundledVersion}` : `更新到 v${install.bundledVersion}`)
                        : (isEn ? 'Inject Mod' : '一键注入 Mod');
            injectBtn.disabled = busy || !install.gameDir || install.status === 'invalid_game_dir';
            restoreSpritesBtn.disabled = busy || !install.gameDir || install.status === 'invalid_game_dir';
            uninstallBtn.disabled = busy || !install.gameDir || install.status === 'not_installed' || install.status === 'invalid_game_dir' || install.status === 'no_game_dir';
            const customProtected = Boolean(install.customSpritesProtected);
            setUnPill(spriteProtectPill, customProtected
                ? (isEn ? 'Custom Sprites Protected' : '🛡️ 已保护自制立绘')
                : (isEn ? 'Bundled Sprites Active' : '默认立绘'), customProtected ? 'mint' : 'slate');
            spriteChips.replaceChildren();
            for (const slot of install.spriteFilesStatus ?? []) {
                const label = slot.name.replace(/^expressions\//, '');
                const tag = slot.status === 'custom' ? (isEn ? 'Custom' : '自制') : slot.status === 'bundled' ? (isEn ? 'Bundled' : '内置') : (isEn ? 'Missing' : '空');
                const tone = slot.status === 'custom' ? 'accent' : slot.status === 'missing' ? 'warn' : 'plain';
                spriteChips.append(ui.chip(`${label}: ${tag}`, tone));
            }
        }
        function renderTrackSvg(state) {
            const g = state.game;
            const inLevel = Boolean(g?.in_level);
            const pct = inLevel ? Math.max(0, Math.min(100, Number(g?.percent ?? 0))) : 0;
            const diamonds = inLevel ? Math.max(0, Number(g?.diamonds ?? 0)) : 0;
            const totalDiamonds = inLevel ? Math.max(0, Number(g?.total_diamonds ?? 10)) : 10;
            const crowns = inLevel ? Math.max(0, Math.min(3, Number(g?.crowns ?? 0))) : 0;
            const isAp = (state.autopilot?.effectiveMode ?? g?.play_mode) === 'autopilot';
            const svg = svgEl('svg', {
                viewBox: '0 0 420 20',
                width: '420',
                height: '20',
                role: 'img',
                'aria-label': inLevel
                    ? `${g?.level_title || g?.level} ${pct}%`
                    : (isEn ? 'Idle track meter' : '待机赛道进度条'),
            });
            const railX = 2;
            const railY = 6;
            const railW = 248;
            const railH = 8;
            // Track rail background
            svg.append(svgEl('rect', {
                x: railX,
                y: railY,
                width: railW,
                height: railH,
                rx: 4,
                fill: 'var(--sheet-3, #e6e7e6)',
            }));
            // Filled progress segment
            if (pct > 0) {
                svg.append(svgEl('rect', {
                    x: railX,
                    y: railY,
                    width: Math.max(6, Math.round((railW * pct) / 100)),
                    height: railH,
                    rx: 4,
                    fill: isAp ? 'var(--un-dl-lavender-dot)' : 'var(--un-dl-mint-dot)',
                }));
            }
            // 25% / 50% / 75% subtle tick dividers
            for (const mark of [0.25, 0.5, 0.75]) {
                const mx = railX + Math.round(railW * mark);
                svg.append(svgEl('line', {
                    x1: mx,
                    y1: railY,
                    x2: mx,
                    y2: railY + railH,
                    stroke: 'var(--sheet, #fbfbfb)',
                    'stroke-width': 1.2,
                    opacity: 0.75,
                }));
            }
            // Diamond pips (up to 10)
            const shownDiamonds = Math.min(10, Math.max(totalDiamonds, 10));
            const dStartX = 264;
            for (let i = 0; i < shownDiamonds; i += 1) {
                const cx = dStartX + i * 10;
                const filled = inLevel && i < diamonds;
                svg.append(svgEl('rect', {
                    x: cx - 3,
                    y: 7,
                    width: 6,
                    height: 6,
                    rx: 1,
                    transform: `rotate(45 ${cx} 10)`,
                    fill: filled ? 'var(--un-dl-sky-dot)' : 'var(--line-2, #d0d2d0)',
                    opacity: filled ? 1 : 0.55,
                }));
            }
            // 3 Crown pips
            const cStartX = 376;
            for (let i = 0; i < 3; i += 1) {
                const cx = cStartX + i * 15;
                const filled = inLevel && i < crowns;
                svg.append(svgEl('polygon', {
                    points: `${cx - 5},14 ${cx - 5},7 ${cx - 2},10 ${cx},6 ${cx + 2},10 ${cx + 5},7 ${cx + 5},14`,
                    fill: filled ? 'var(--un-dl-amber-dot)' : 'var(--line-2, #d0d2d0)',
                    opacity: filled ? 1 : 0.55,
                }));
            }
            trackSvgHost.replaceChildren(svg);
            const leftText = inLevel
                ? (isEn
                    ? `${g?.level_title || g?.level} · ${pct}%`
                    : `《${g?.level_title || g?.level}》 · ${pct}%`)
                : state.connected
                    ? (isEn ? 'Ready at level select' : '已连线 · 位于选关界面')
                    : (isEn ? 'Waiting for Dancing Line' : '待机 · 启动游戏后实时显示进度');
            const rightText = inLevel
                ? (isEn
                    ? `Diamonds ${diamonds}/${totalDiamonds || 10} · Crowns ${crowns}/3`
                    : `钻石 ${diamonds}/${totalDiamonds || 10} · 皇冠 ${crowns}/3`)
                : (isEn ? 'Track · Diamonds · Crowns' : '进度 · 钻石 · 皇冠');
            trackMetaRow.replaceChildren(ui.h('span', '', leftText), ui.h('span', '', rightText));
        }
        function renderStats(state) {
            renderTrackSvg(state);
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
                        ? (isEn ? 'Autopilot' : '桌宠代玩')
                        : (isEn ? 'Companion' : '陪玩手操'),
                    accent: (state.autopilot?.effectiveMode ?? g?.play_mode) === 'autopilot',
                },
            ]);
            statsHost.replaceChildren(grid);
        }
        function renderHistoryAndEvents(state) {
            const filteredHistory = state.history.filter((h) => {
                const mode = h.playMode === 'autopilot' ? 'autopilot' : 'companion';
                return historyFilter === 'all' || mode === historyFilter;
            });
            if (filteredHistory.length === 0) {
                historyTable.clear(isEn ? 'No runs recorded yet.' : '暂无对应模式的游玩历史记录。');
            }
            else {
                historyTable.clear();
            }
            for (const h of filteredHistory) {
                const dText = h.totalDiamonds > 0 ? `${h.bestDiamonds} / ${h.totalDiamonds}` : `${h.bestDiamonds}`;
                const crashText = h.lastCrashPercents.length > 0 ? h.lastCrashPercents.map((p) => `${p}%`).join('、') : '—';
                const modeText = h.playMode === 'autopilot'
                    ? (isEn ? '🤖 Autopilot' : '🤖 桌宠代打')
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
            }
            else {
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
        function renderPlaybookViewer(state) {
            const list = state.playbooks ?? [];
            const curSelected = selectedPlaybookLevel || pbSelect.value || state.activePlaybook?.level || list[0]?.level || '';
            pbSelect.replaceChildren();
            if (list.length === 0 && !state.activePlaybook) {
                const emptyOpt = document.createElement('option');
                emptyOpt.value = '';
                emptyOpt.textContent = isEn ? 'No saved playbooks yet' : '暂无已保存的关卡秘籍';
                pbSelect.append(emptyOpt);
            }
            else {
                for (const item of list) {
                    const opt = document.createElement('option');
                    opt.value = item.level;
                    opt.textContent = isEn
                        ? `${item.cleared ? '🏆 ' : ''}${item.levelTitle} · v${item.currentRevision} · ${item.stepCount} beats · ${item.mistakeCount} miss`
                        : `${item.cleared ? '🏆 ' : ''}《${item.levelTitle}》· v${item.currentRevision} · ${item.stepCount} 拍 · ${item.mistakeCount} 失误`;
                    pbSelect.append(opt);
                }
                if (state.activePlaybook && !list.some((x) => x.level === state.activePlaybook.level)) {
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
            const record = (state.activePlaybook && (!curSelected || state.activePlaybook.level === curSelected) ? state.activePlaybook : null) ||
                (viewedPlaybook && viewedPlaybook.level === curSelected ? viewedPlaybook : null);
            pbRevBar.replaceChildren();
            pbSummaryBox.replaceChildren();
            pbTimelineBox.replaceChildren();
            if (!record || record.revisions.length === 0) {
                setUnPill(pbMetaPill, isEn ? 'No Playbook Selected' : '尚未选择 / 生成秘籍', 'slate');
                if (curSelected && (!viewedPlaybook || viewedPlaybook.level !== curSelected)) {
                    void loadPlaybook(curSelected);
                }
                pbTimelineBox.append(ui.h('div', 'dl-pb-empty', isEn ? 'Enter a level in Autopilot (or pick one above) to inspect its timeline & mistake trail.' : '在桌宠代玩模式下进入关卡后，写好的 [时间 -> 动作] 通关秘籍与改错红叉留痕会展示在此。'));
                return;
            }
            const targetRevNum = selectedRevisionNum && record.revisions.some((r) => r.revision === selectedRevisionNum)
                ? selectedRevisionNum
                : record.currentRevision;
            const rev = record.revisions.find((r) => r.revision === targetRevNum) ?? record.revisions[record.revisions.length - 1];
            setUnPill(pbMetaPill, isEn
                ? (record.clearedWithRevision
                    ? `🏆 ${record.levelTitle} v${record.currentRevision} · Cleared`
                    : `${record.levelTitle} v${record.currentRevision} · ${record.mistakes.length} mistake(s)`)
                : (record.clearedWithRevision
                    ? `🏆 《${record.levelTitle}》v${record.currentRevision} · 已通关`
                    : `《${record.levelTitle}》v${record.currentRevision} · ${record.mistakes.length} 条失误`), record.clearedWithRevision ? 'mint' : 'lavender');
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
                        if (currentState)
                            renderPlaybookViewer(currentState);
                    },
                });
                pbRevBar.append(btn);
            }
            const revStatusTag = rev.obsolete
                ? (isEn ? `❌ v${rev.revision} Archive` : `❌ v${rev.revision} 旧版`)
                : (isEn ? `📜 v${rev.revision} Active` : `📜 v${rev.revision} 当前`);
            const sumTitle = ui.h('div', 'dl-pb-sum-title', `${revStatusTag} · ${rev.summary}`);
            pbSummaryBox.append(sumTitle);
            if (rev.mistakes.length > 0) {
                const mUl = ui.h('ul', 'dl-pb-mistakes');
                for (const m of rev.mistakes) {
                    const rootTag = m.rootCauseStepId
                        ? (isEn
                            ? ` · Drift Root #${m.rootCauseStepId}${m.rootCauseOffset !== undefined ? ` · ${m.rootCauseOffset.toFixed(2)}u` : ''}`
                            : ` · 首偏根因 #${m.rootCauseStepId}${m.rootCauseOffset !== undefined ? ` · 偏 ${m.rootCauseOffset.toFixed(2)}u` : ''}`)
                        : '';
                    mUl.append(ui.h('li', '', isEn
                        ? `✗ Run #${m.attempt} @ ${m.time.toFixed(2)}s · ${m.percent}% · ${m.reason}${rootTag}${m.fixedByRevision ? ` → fixed v${m.fixedByRevision}` : ''}`
                        : `✗ 第 ${m.attempt} 次 @ ${m.time.toFixed(2)}s · ${m.percent}% · ${m.reason}${rootTag}${m.fixedByRevision ? ` → v${m.fixedByRevision} 已修` : ''}`));
                }
                pbSummaryBox.append(mUl);
            }
            const cpSorted = [...(record.checkpoints ?? [])].sort((a, b) => a - b);
            let nextCp = 0;
            const maxShown = 500;
            for (const step of rev.steps.slice(0, maxShown)) {
                while (nextCp < cpSorted.length && step.time >= cpSorted[nextCp]) {
                    pbTimelineBox.append(ui.h('div', 'dl-pb-cp', isEn
                        ? `━━ Checkpoint #${nextCp + 1} @ ${cpSorted[nextCp].toFixed(2)}s ━━`
                        : `━━ 存档点 #${nextCp + 1} @ ${cpSorted[nextCp].toFixed(2)}s ━━`));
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
                    const badge = ui.h('span', 'dl-pb-crash-tag', isEn
                        ? `✗ Missed #${crashHit.attempt} @ ${crashHit.time.toFixed(2)}s · ${crashHit.reason}${crashHit.fixedByRevision ? ` → v${crashHit.fixedByRevision}` : ''}`
                        : `✗ 第${crashHit.attempt}次失误 @ ${crashHit.time.toFixed(2)}s · ${crashHit.reason}${crashHit.fixedByRevision ? ` → v${crashHit.fixedByRevision}` : ''}`);
                    row.append(numSpan, strike, badge);
                }
                else if (rootHit) {
                    const strike = ui.h('s', 'dl-pb-strike', mainText);
                    const badge = ui.h('span', 'dl-pb-crash-tag', isEn
                        ? `⚠️ Run #${rootHit.attempt} Drift Root${rootHit.rootCauseOffset !== undefined ? ` · ${rootHit.rootCauseOffset.toFixed(2)}u` : ''}${rootHit.fixedByRevision ? ` → v${rootHit.fixedByRevision}` : ''}`
                        : `⚠️ 第${rootHit.attempt}次首偏根因${rootHit.rootCauseOffset !== undefined ? ` · ${rootHit.rootCauseOffset.toFixed(2)}u` : ''}${rootHit.fixedByRevision ? ` → v${rootHit.fixedByRevision}` : ''}`);
                    row.append(numSpan, strike, badge);
                }
                else {
                    const txt = ui.h('span', 'dl-pb-main', mainText);
                    row.append(numSpan, txt);
                    if (step.editedNote) {
                        row.append(ui.h('span', 'dl-pb-edit-tag', `✏️ ${step.editedNote}`));
                    }
                }
                pbTimelineBox.append(row);
            }
            if (rev.steps.length > maxShown) {
                pbTimelineBox.append(ui.h('div', 'dl-pb-empty', isEn
                    ? `Showing first ${maxShown} of ${rev.steps.length} beats; full file saved in local Markdown.`
                    : `仅展示前 ${maxShown} / ${rev.steps.length} 拍，完整版见本地 Markdown。`));
            }
        }
        function renderModeControls(state) {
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
            setUnPill(modePill, isAp ? (isEn ? 'Mode: Autopilot' : '桌宠代玩') : (isEn ? 'Mode: Companion' : '陪玩模式'), isAp ? 'lavender' : 'sky');
            compCard.classList.toggle('is-selected', !isAp);
            apCard.classList.toggle('is-selected', isAp);
            compBadge.hidden = isAp;
            apBadge.hidden = !isAp;
            setUnPill(modeLockPill, ap.modeLocked ? (isEn ? 'Locked in run' : '🔒 奔跑中已锁定') : (isEn ? 'Switchable' : '🔓 可切换'), ap.modeLocked ? 'sakura' : 'mint');
            riskBox.open = !ap.riskAccepted;
            companionModeBtn.disabled = busy || ap.modeLocked || !isAp;
            autopilotModeBtn.disabled = busy || ap.modeLocked || isAp;
            companionModeBtn.textContent = !isAp
                ? (isEn ? 'Active' : '当前模式')
                : (isEn ? 'Switch to Companion' : '切换为陪玩模式');
            autopilotModeBtn.textContent = isAp
                ? (isEn ? 'Active' : '当前模式')
                : (isEn ? 'Switch to Autopilot' : '切换为桌宠代玩');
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
            setUnPill(scriptPill, ap.waitingScript
                ? (isEn ? 'Writing Playbook...' : '⏳ 秘籍编写中')
                : ap.scriptReady
                    ? (isEn ? `Playbook v${ap.scriptRevision}` : `📜 秘籍 v${ap.scriptRevision}`)
                    : (isEn ? 'Playbook Idle' : '秘籍待生成'), ap.scriptReady ? 'mint' : ap.waitingScript ? 'amber' : 'slate');
            setUnPill(retryCountPill, isEn
                ? `Retries ${ap.consecutiveAutoRetries}/${ap.maxRetries}`
                : `连败计数 ${ap.consecutiveAutoRetries}/${ap.maxRetries}`, ap.consecutiveAutoRetries > ap.maxRetries ? 'sakura' : ap.consecutiveAutoRetries > 0 ? 'amber' : 'slate');
        }
        function applySnapshot(state) {
            currentState = state;
            renderInstall(state.install, state.connected);
            renderModeControls(state);
            setUnPill(connPill, state.connected
                ? (isEn ? `Online v${state.modVersion ?? '?'}` : `已连线 v${state.modVersion ?? '?'}`)
                : (isEn ? 'Offline' : '未连线'), state.connected ? 'mint' : 'slate');
            sayBtn.disabled = busy || !state.connected;
            // Never gray out AI line generation when World is active: event-push wakes the main pet seamlessly
            aiGenBtn.disabled = busy;
            aiGenBtn.title = state.canGenerateAiLines
                ? ''
                : (isEn
                    ? 'Pushes a cue-line generation event to your companion'
                    : '点击向桌宠推送生成请求并热同步');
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
        async function runAction(method, args, targetMsg = installMsg) {
            if (busy)
                return null;
            busy = true;
            const lock = ui.disable(injectBtn, openSpritesBtn, openSpritesInnerBtn, restoreSpritesBtn, uninstallBtn, saveDirBtn, pickBtn, redetectBtn, companionModeBtn, autopilotModeBtn, saveRetryBtn, resetRetryBtn, pbLoadBtn, applyPresetBtn, saveNewPresetBtn, updateCustomBtn, deletePresetBtn, saveLinesBtn, aiGenBtn, sayBtn);
            try {
                const res = (await ctx.invoke(method, args));
                if (ctx.signal.aborted)
                    return null;
                if (res?.state)
                    applySnapshot(res.state);
                if (typeof res?.message === 'string') {
                    setMsg(targetMsg, res.message, !res.ok);
                    ui.toast(res.message, res.ok ? 'ok' : 'bad');
                }
                void ctx.refresh();
                return res;
            }
            catch (err) {
                if (ctx.signal.aborted)
                    return null;
                const msg = err instanceof Error ? err.message : String(err);
                setMsg(targetMsg, msg, true);
                ui.toast(msg, 'bad');
                return null;
            }
            finally {
                lock.dispose();
                busy = false;
                if (!ctx.signal.aborted && currentState) {
                    renderInstall(currentState.install, currentState.connected);
                    renderModeControls(currentState);
                    syncPresetActionStates();
                }
            }
        }
        async function onSelectPlayMode(targetMode) {
            const riskAlreadyAccepted = Boolean(currentState?.autopilot?.riskAccepted ?? currentState?.config.autopilotRiskAccepted);
            let acceptRisk = riskAlreadyAccepted;
            if (targetMode === 'autopilot') {
                const confirmed = await ui.confirm({
                    title: isEn ? 'Enable Autopilot?' : '启用桌宠代玩？',
                    body: isEn
                        ? 'Autopilot writes clears, diamonds, and crowns directly to your local and Steam saves, and locks manual turns during active runs. Proceed?'
                        : '该模式会直接写入本地与 Steam 存档，存在一定作弊性质；曲目奔跑期间将锁定模式并禁用手操。确认切换吗？',
                    danger: true,
                });
                if (ctx.signal.aborted || !confirmed)
                    return;
                acceptRisk = true;
            }
            await runAction('setPlayMode', [targetMode, acceptRisk], modeMsg);
        }
        async function onPickDir() {
            const picked = await ctx.pickPath({
                kind: 'directory',
                title: isEn ? 'Select Dancing Line Folder' : '选择游戏安装目录',
                currentPath: pathInput.value.trim() || currentState?.install.gameDir || undefined,
            });
            if (ctx.signal.aborted || !picked)
                return;
            pathInput.value = picked;
            await runAction('setGameDir', [picked]);
            if (!ctx.signal.aborted && ctx.setConfig) {
                void ctx.setConfig('world:dancingline', { 'worlds.dancingline.gameDir': picked }).catch(() => undefined);
            }
        }
        async function loadPlaybook(levelKey) {
            try {
                const res = (await ctx.invoke('getPlaybook', [levelKey]));
                if (ctx.signal.aborted)
                    return;
                if (res?.ok && res.playbook) {
                    viewedPlaybook = res.playbook;
                    if (currentState)
                        renderPlaybookViewer(currentState);
                }
            }
            catch {
                // ignore transient fetch errors
            }
        }
        async function onConfirmRestoreSprites() {
            const confirmed = await ui.confirm({
                title: isEn ? 'Restore bundled default sprites?' : '恢复内置默认立绘？',
                body: isEn
                    ? 'This overwrites custom companion.png and expressions/*.png inside dl_companion/sprites/.'
                    : '将会覆盖 dl_companion/sprites/ 下的自定义 companion.png 与 expressions/*.png。',
                danger: true,
            });
            if (ctx.signal.aborted || !confirmed)
                return;
            await runAction('restoreBundledSprites', []);
        }
        async function onToggleAllowContinuous(wantEnable) {
            if (wantEnable) {
                const confirmed = await ui.confirm({
                    title: isEn ? 'Unlock continuous autopilot?' : '开启连续推关？',
                    body: isEn
                        ? 'Allows the desktop pet to continue playing subsequent levels after a clear without waiting for a manual stop.'
                        : '解除单关通关停手限制后，桌宠将在通关后继续推进后续关卡并消耗更多 Token。确认开启吗？',
                    danger: true,
                });
                if (ctx.signal.aborted)
                    return;
                if (!confirmed) {
                    allowContinuousToggle.chk.checked = false;
                    return;
                }
            }
            await runAction('setAutopilotSettings', [{ allowContinuous: wantEnable, continuousRiskAck: wantEnable }], modeMsg);
        }
        async function onConfirmUninstall() {
            const confirmed = await ui.confirm({
                title: isEn ? 'Uninstall overlay Mod?' : '卸载局内 Mod？',
                body: isEn
                    ? 'Removes hid.dll and managed files in dl_companion/, restores any backed-up hid.dll, and keeps custom PNGs.'
                    : '将移除 hid.dll 与管理文件，还原原有 hid.dll 备份，并保留自制 PNG 立绘。',
                danger: true,
            });
            if (ctx.signal.aborted || !confirmed)
                return;
            await runAction('uninstall', []);
        }
        async function onSendSay() {
            const text = sayInput.value.trim();
            if (!text) {
                setMsg(sayMsg, isEn ? 'Enter bubble text first.' : '请先输入气泡文本。', true);
                sayInput.focus();
                return;
            }
            const res = await runAction('testSay', [text, sayMood.value], sayMsg);
            if (!ctx.signal.aborted && res?.ok)
                sayInput.value = '';
        }
        async function onApplyPreset() {
            const preset = presetSelect.value || 'companion_neutral';
            dirtyLines = false;
            const res = await runAction('applyPreset', [preset], linesMsg);
            if (!ctx.signal.aborted && res?.ok && res.state)
                syncLineEditors(res.state.lines);
        }
        async function onSaveCustomPreset(updateCurrent) {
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
            if (!bank)
                return;
            const payload = updateCurrent && selected && !selected.builtin
                ? { id: selected.id, name, lines: bank }
                : { name, lines: bank };
            dirtyLines = false;
            const res = await runAction('saveCustomPreset', [payload], linesMsg);
            if (!ctx.signal.aborted && res?.ok && res.state) {
                syncLineEditors(res.state.lines);
                if (res.presetId)
                    presetSelect.value = res.presetId;
                syncPresetActionStates();
            }
        }
        async function onDeleteCustomPreset() {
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
            if (ctx.signal.aborted || !confirmed)
                return;
            dirtyLines = false;
            const res = await runAction('deleteCustomPreset', [selected.id], linesMsg);
            if (!ctx.signal.aborted && res?.ok && res.state)
                syncLineEditors(res.state.lines);
        }
        async function onGenerateAi() {
            dirtyLines = false;
            const saveAsName = customNameInput.value.trim();
            const res = await runAction('generateAiLines', [aiPromptInput.value.trim(), saveAsName], linesMsg);
            if (!ctx.signal.aborted && res?.ok && res.mode === 'inline' && res.state) {
                syncLineEditors(res.state.lines);
            }
        }
        async function onSaveLines() {
            const bank = readLineEditorsToBank();
            if (!bank)
                return;
            const res = await runAction('saveLines', [bank], linesMsg);
            if (!ctx.signal.aborted && res?.ok && res.state)
                syncLineEditors(res.state.lines);
        }
        // Stream live updates & initial fetch
        ctx.stream({
            message(raw) {
                try {
                    const msg = JSON.parse(raw);
                    if (msg.type === 'snapshot' && msg.snapshot) {
                        applySnapshot(msg.snapshot);
                    }
                }
                catch {
                    // ignore
                }
            },
        });
        void ctx
            .invoke('state')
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
