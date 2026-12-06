/// <reference lib="dom" />
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PanelSnapshot } from '../src/protocol.ts';

interface InvokeCall {
  method: string;
  args: unknown[];
}

function sampleState(overrides: Partial<PanelSnapshot> = {}): PanelSnapshot {
  return {
    connected: true,
    modVersion: '0.3.0',
    discoveryFile: 'C:\\Local\\Coopanion\\dancingline-bridge.json',
    install: {
      status: 'installed',
      gameDir: 'E:\\Steam\\steamapps\\common\\Dancing Line',
      detectedSource: 'configured',
      gameRunning: false,
      hasForeignHid: false,
      hasForeignBackup: false,
      installedVersion: '0.3.0',
      bundledVersion: '0.3.0',
      managedFiles: ['hid.dll'],
      note: '局内 Mod v0.3.0 已就绪。',
    },
    config: {
      gameDir: 'E:\\Steam\\steamapps\\common\\Dancing Line',
      linePreset: 'companion_neutral',
      avatarHeightPx: 220,
      lookaheadSec: 2.6,
      warningCooldownSec: 3.8,
      localGameplayCues: true,
      localReactionBubbles: true,
    },
    game: {
      in_level: true,
      phase: 'playing',
      level: 'The_Beach',
      level_title: '海滩',
      percent: 42,
      time: 31.5,
      diamonds: 5,
      total_diamonds: 10,
      crowns: 1,
      clicks: 90,
      bursts: 3,
      attempts: 2,
      revives: 1,
    },
    session: {
      level: 'The_Beach',
      levelTitle: '海滩',
      enteredAt: 1000,
      attempts: 2,
      revives: 1,
      cleared: false,
      bestPercent: 42,
      bestTime: 31.5,
      diamondsCollectedMax: 5,
      totalDiamonds: 10,
      crownsMax: 1,
      crashes: [{ attempt: 1, percent: 25, time: 18.0, reason: 'crash', diamonds: 2 }],
      missedDiamonds: [],
    },
    lines: {
      default: {
        greeting: ['hello'],
        upcoming_burst: ['连点！'],
      },
      levels: { Piano: { level_start: ['钢琴开场'] } },
    },
    history: [
      {
        level: 'The_Alley',
        levelTitle: '小径',
        plays: 3,
        clears: 1,
        bestPercent: 100,
        bestDiamonds: 10,
        totalDiamonds: 10,
        bestCrowns: 3,
        totalCrashes: 2,
        lastCrashPercents: [81],
        lastPlayedAt: 2000,
      },
    ],
    catalog: [
      {
        level: 'The_Piano',
        title: '钢琴',
        unlocked: true,
        completed: true,
        perfect: false,
        best_percent: 100,
        best_diamonds: 9,
        total_diamonds: 10,
        best_crowns: 2,
        clicks: 132,
        duration_sec: 62.5,
      },
    ],
    recentEvents: [{ ts: 2000, kind: 'level.complete', text: '通关《小径》' }],
    activePlaybook: {
      level: 'The_Beach',
      levelTitle: '海滩',
      durationSec: 65,
      totalDiamonds: 10,
      checkpoints: [35.0],
      currentRevision: 2,
      revisions: [
        {
          revision: 1,
          createdAt: 1000,
          author: 'auto_draft',
          summary: '初版草稿',
          obsolete: true,
          steps: [{ id: 1, time: 21.5, action: 'tap' }],
          mistakes: [{ attempt: 1, revision: 1, time: 21.55, percent: 33, reason: '落水（WATER）', failedStepId: 1, fixedByRevision: 2, ts: 1100 }],
        },
        {
          revision: 2,
          createdAt: 1200,
          author: 'patch',
          summary: '提前 0.14s 躲避水面',
          steps: [{ id: 1, time: 21.36, action: 'tap', prevTime: 21.5, editedNote: '原 21.50s → 21.36s' }],
          mistakes: [],
        },
      ],
      mistakes: [],
      updatedAt: 1200,
    },
    playbooks: [
      {
        level: 'The_Beach',
        levelTitle: '海滩',
        currentRevision: 2,
        stepCount: 1,
        mistakeCount: 1,
        cleared: false,
        updatedAt: 1200,
      },
    ],
    canGenerateAiLines: true,
    ...overrides,
  };
}

let bundle: { panels: Record<string, { mount(ctx: unknown): void }> };
let dom: JSDOM;

function makeMockUi(doc: Document, signal: AbortSignal) {
  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, text?: string | null) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  return {
    h,
    esc: (v: unknown) => String(v ?? ''),
    sheet: (opts: { title: string; en?: string; desc?: string }) => {
      const el = h('section', 'sheet');
      const head = h('h3', '', opts.title);
      if (opts.en) head.append(h('span', 'en', opts.en));
      const note = h('div', 'note');
      const desc = opts.desc ? h('p', 'sh-desc', opts.desc) : null;
      const body = h('div', 'sh-body');
      el.append(head);
      if (desc) el.append(desc);
      el.append(body);
      return { el, body, note, desc };
    },
    rowbar: () => h('div', 'rowbar'),
    section: (title: string) => h('h4', 'sec', title),
    actions: () => h('div', 'actions'),
    button: (label: string, opts?: { variant?: string; onClick?: (ev: MouseEvent) => void }) => {
      const btn = h('button', `btn ${opts?.variant ?? ''}`.trim(), label);
      btn.type = 'button';
      if (opts?.onClick) btn.addEventListener('click', opts.onClick, { signal });
      return btn;
    },
    pill: (text: string, tone?: string) => h('span', `pill ${tone ?? ''}`.trim(), text),
    chip: (text: string, tone?: string) => h('span', `chip ${tone ?? ''}`.trim(), text),
    msgline: (text?: string, bad?: boolean) => h('div', `msgline ${bad ? 'bad' : ''}`.trim(), text ?? ''),
    placeholder: (text: string) => h('div', 'placeholder', text),
    input: (opts?: { value?: string; placeholder?: string; cls?: string; onInput?: (v: string) => void }) => {
      const el = h('input', `field ${opts?.cls ?? ''}`.trim());
      if (opts?.value != null) el.value = opts.value;
      if (opts?.placeholder) el.placeholder = opts.placeholder;
      if (opts?.onInput) el.addEventListener('input', () => opts.onInput!(el.value), { signal });
      return el;
    },
    select: (opts?: { options?: Array<string | { value: string; label?: string }>; value?: string }) => {
      const el = h('select', 'field');
      for (const item of opts?.options ?? []) {
        const opt = h('option');
        if (typeof item === 'string') {
          opt.value = item;
          opt.textContent = item;
        } else {
          opt.value = item.value;
          opt.textContent = item.label ?? item.value;
        }
        el.append(opt);
      }
      if (opts?.value != null) el.value = opts.value;
      return el;
    },
    textarea: (opts?: { rows?: number; cls?: string; placeholder?: string; onInput?: (v: string) => void }) => {
      const el = h('textarea', `field ${opts?.cls ?? ''}`.trim());
      if (opts?.rows) el.rows = opts.rows;
      if (opts?.placeholder) el.placeholder = opts.placeholder;
      if (opts?.onInput) el.addEventListener('input', () => opts.onInput!(el.value), { signal });
      return el;
    },
    field: (label: string, control: HTMLElement) => {
      const wrap = h('label', 'fieldwrap');
      wrap.append(h('span', 'fieldlabel', label), control);
      return wrap;
    },
    statgrid: (items: Array<{ k: string; v: string | number; unit?: string }>) => {
      const grid = h('div', 'statgrid');
      for (const it of items) {
        const box = h('div', 'stat');
        box.append(h('div', 'k', it.k), h('div', 'v', `${it.v}${it.unit ?? ''}`));
        grid.append(box);
      }
      return grid;
    },
    table: () => {
      const el = h('div', 'tablewrap');
      const tbl = h('table');
      const body = h('tbody');
      tbl.append(body);
      el.append(tbl);
      return {
        el,
        body,
        addRow: (cells: unknown[]) => {
          const tr = h('tr');
          for (const c of cells) {
            if (c && typeof c === 'object' && 'nodeType' in c) {
              const td = h('td');
              td.append(c as Node);
              tr.append(td);
            } else {
              tr.append(h('td', '', String(c ?? '')));
            }
          }
          body.append(tr);
          return tr;
        },
        clear: (empty?: string) => {
          body.replaceChildren();
          if (empty != null) {
            const tr = h('tr');
            tr.append(h('td', 'placeholder', empty));
            body.append(tr);
          }
        },
      };
    },
    log: () => {
      const el = h('div', 'logview');
      return {
        el,
        append: (line: string) => {
          const row = h('div', 'logline', line);
          el.append(row);
          return row;
        },
        clear: () => el.replaceChildren(),
        count: 0,
        stuck: true,
        scrollToEnd: () => undefined,
      };
    },
    disable: () => ({ dispose: () => undefined }),
    confirm: async () => true,
    busy: () => ({ dispose: () => undefined }),
    toast: () => ({ dispose: () => undefined }),
    fmt: { clock: () => '12:00:00' },
  };
}

beforeAll(async () => {
  const script = fileURLToPath(new URL('../scripts/build-webui.mjs', import.meta.url));
  execFileSync(process.execPath, [script], { stdio: 'ignore' });
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as {
    cortico: { webUiClient: string; webUiStyle: string };
  };
  expect(pkg.cortico.webUiClient).toMatch(/^dist\/webui-[a-f0-9]{12}\.js$/);
  expect(pkg.cortico.webUiStyle).toMatch(/^dist\/webui-[a-f0-9]{12}\.css$/);

  const clientPath = fileURLToPath(new URL(`../${pkg.cortico.webUiClient}`, import.meta.url));
  const stylePath = fileURLToPath(new URL(`../${pkg.cortico.webUiStyle}`, import.meta.url));
  const builtJs = readFileSync(clientPath, 'utf8');
  const builtCss = readFileSync(stylePath, 'utf8');
  expect(builtJs).not.toMatch(/^\s*import\s+[^;]+from\s+['"][^'"]+['"]/m);
  expect(builtJs).not.toMatch(/[\u{1F300}-\u{1FAFF}]|\u26A0|\u2728|\u2705|\u274C/u);
  expect(builtCss).toContain(':root[data-color-mode="dark"] .un-dl-root');
  expect(builtCss).toContain('var(--sheet');
  expect(builtCss).toContain('var(--un-dl-sky-fill)');
  expect(builtCss).not.toContain('rgba(15, 23, 42');
  expect(builtCss).not.toContain('#dbeafe');

  bundle = (await import(pathToFileURL(clientPath).href)).default;
  dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>');
  const win = dom.window as unknown as Record<string, unknown>;
  (globalThis as unknown as Record<string, unknown>).window = win;
  (globalThis as unknown as Record<string, unknown>).document = win.document;
  (globalThis as unknown as Record<string, unknown>).Event = win.Event;
});

afterAll(() => {
  dom?.window.close();
});

function mountControl(calls: InvokeCall[], language: 'zh' | 'en' = 'zh', state = sampleState()) {
  const root = dom.window.document.createElement('div');
  const ac = new dom.window.AbortController();
  const signal = ac.signal as unknown as AbortSignal;
  const ctx = {
    pageId: 'world:dancingline',
    panelId: 'control',
    language,
    root,
    signal,
    ui: makeMockUi(dom.window.document, signal),
    invoke: async (method: string, args: unknown[] = []) => {
      calls.push({ method, args });
      if (method === 'state') return state;
      return { ok: true, message: `ok:${method}`, state };
    },
    pickPath: async () => 'D:\\Games\\Dancing Line',
    setConfig: async () => 'ok',
    stream: () => ({ dispose: () => undefined, send: () => undefined, open: true }),
    refresh: async () => undefined,
  };
  bundle.panels.control!.mount(ctx);
  return root;
}

describe('DancingLine WebUI control panel', () => {
  it('mounts status, live game stats, line editors, and triggers inject/uninstall RPCs', async () => {
    const calls: InvokeCall[] = [];
    const root = mountControl(calls);
    await new Promise((r) => setTimeout(r, 10));

    expect(calls.some((c) => c.method === 'state')).toBe(true);
    expect(root.querySelector('.un-dl-root')).not.toBeNull();
    expect(root.querySelector('.un-dl-svg-wrap svg')).not.toBeNull();
    const localIcons = root.querySelectorAll('svg.un-dl-ico');
    expect(localIcons.length).toBeGreaterThan(5);
    expect(localIcons[0]!.getAttribute('viewBox')).toBe('0 0 256 256');
    expect(localIcons[0]!.getAttribute('fill')).toBe('currentColor');
    expect(root.textContent).toContain('已注入 v0.3.0');
    expect(root.textContent).toContain('海滩');
    expect(root.textContent).toContain('42%');
    expect(root.textContent).toContain('小径');
    expect(root.textContent).toContain('钢琴');
    expect(root.textContent).toContain('1 / 1 / 1');

    calls.length = 0;
    const buttons = Array.from(root.querySelectorAll('button'));
    const injectBtn = buttons.find((b) => b.textContent?.includes('校验 / 修复注入'))!;
    injectBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.some((c) => c.method === 'install')).toBe(true);

    calls.length = 0;
    const uninstallBtn = buttons.find((b) => b.textContent?.includes('清空注入'))!;
    uninstallBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.some((c) => c.method === 'uninstall')).toBe(true);
  });

  it('supports directory picker and English labels', async () => {
    const calls: InvokeCall[] = [];
    const root = mountControl(calls, 'en');
    await new Promise((r) => setTimeout(r, 10));
    expect(root.textContent).toContain('Steam Detection & Mod Injection');
    expect(root.textContent).toContain('Embeds an interactive companion overlay');
    expect(root.textContent).toContain('Live Session');

    // First-time user onboarding banner appears cleanly when not yet installed or game offline
    const base = sampleState();
    const uninstRoot = mountControl(
      calls,
      'zh',
      sampleState({
        connected: false,
        install: { ...base.install, status: 'not_installed' },
      }),
    );
    await new Promise((r) => setTimeout(r, 10));
    const uninstBanner = uninstRoot.querySelector('.dl-onboard-banner') as HTMLElement;
    expect(uninstBanner.hidden).toBe(false);
    expect(uninstBanner.textContent).toContain('新手 3 步上手');

    const readyRoot = mountControl(
      calls,
      'zh',
      sampleState({
        connected: false,
        install: { ...base.install, status: 'installed' },
      }),
    );
    await new Promise((r) => setTimeout(r, 10));
    const readyBanner = readyRoot.querySelector('.dl-onboard-banner') as HTMLElement;
    expect(readyBanner.hidden).toBe(false);
    expect(readyBanner.textContent).toContain('Mod 已注入就绪');

    calls.length = 0;
    const browseBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === 'Browse...')!;
    browseBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(calls.find((c) => c.method === 'setGameDir')?.args).toEqual(['D:\\Games\\Dancing Line']);
  });

  it('renders Phase 3 autopilot risk warning, run lock, and dispatches setPlayMode when unlocked', async () => {
    const calls: InvokeCall[] = [];
    const menuState = sampleState({
      game: {
        in_level: false,
        phase: 'menu',
        level: '',
        level_title: '',
        percent: 0,
        time: 0,
        diamonds: 0,
        total_diamonds: 0,
        crowns: 0,
        clicks: 0,
        bursts: 0,
        attempts: 0,
        play_mode: 'companion',
        mode_locked: false,
      },
      session: null,
      autopilot: {
        playMode: 'companion',
        effectiveMode: 'companion',
        riskAccepted: false,
        modeLocked: false,
        lockReason: null,
        dynamicFx: true,
        followHead: true,
        autoStart: false,
        maxRetries: 5,
        allowContinuous: false,
        canStart: false,
        scriptReady: false,
        scriptRevision: 0,
        waitingScript: false,
        consecutiveAutoRetries: 0,
        continuousClearsInSession: 0,
      },
    });
    const root = mountControl(calls, 'zh', menuState);
    await new Promise((r) => setTimeout(r, 10));

    expect(root.textContent).toContain('存档污染、引导线限制与作弊风险声明');
    expect(root.textContent).toContain('《田野》');
    expect(root.textContent).toContain('《战殇》');
    expect(root.textContent).toContain('《沙漠》');
    expect(root.textContent).toContain('不自主探索新路线');
    expect(root.textContent).toContain('桌宠代玩');
    expect(root.textContent).not.toContain('伴侣');
    expect(root.textContent).not.toContain('插件');
    expect(root.textContent).not.toContain('Mod语言');
    expect(root.textContent).not.toContain('Manual ⇄ Autopilot');
    expect(root.textContent).toContain('Beta · 实验性');
    expect(root.textContent).toContain('通关秘籍本');
    expect(root.textContent).toContain('21.36s');

    calls.length = 0;
    const apBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('切换为桌宠代玩'))!;
    expect(apBtn.disabled).toBe(false);
    apBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    expect(calls.find((c) => c.method === 'setPlayMode')?.args).toEqual(['autopilot', true]);

    // When locked inside active run, both mode buttons must be disabled
    const lockedRoot = mountControl(
      calls,
      'zh',
      sampleState({
        autopilot: {
          playMode: 'autopilot',
          effectiveMode: 'autopilot',
          riskAccepted: true,
          modeLocked: true,
          lockReason: '局内锁定',
          dynamicFx: true,
          followHead: true,
          autoStart: true,
          maxRetries: 5,
          allowContinuous: false,
          canStart: false,
          scriptReady: true,
          scriptRevision: 2,
          waitingScript: false,
          consecutiveAutoRetries: 1,
          continuousClearsInSession: 0,
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(lockedRoot.textContent).toContain('奔跑中已锁定');
    const compLockedBtn = Array.from(lockedRoot.querySelectorAll('button')).find((b) => b.textContent?.includes('切换为陪玩模式'))!;
    expect(compLockedBtn.disabled).toBe(true);

    // Switch to archived v1 in Playbook viewer -> crossed-out mistake appears!
    const v1Btn = Array.from(lockedRoot.querySelectorAll('button')).find((b) => b.textContent?.startsWith('v1'))!;
    v1Btn.click();
    expect(lockedRoot.querySelector('s.dl-pb-strike')?.textContent).toContain('21.50s');
    expect(lockedRoot.querySelector('.dl-pb-crash-tag')?.textContent).toContain('WATER');
  });

  it('organizes controls into 4 clean tabs, protects system presets, and manages custom presets', async () => {
    const calls: InvokeCall[] = [];
    const customState = sampleState({
      config: {
        gameDir: 'E:\\Steam\\steamapps\\common\\Dancing Line',
        linePreset: 'custom_mine',
        avatarHeightPx: 220,
        lookaheadSec: 2.6,
        warningCooldownSec: 3.8,
        localGameplayCues: true,
        localReactionBubbles: true,
      },
      presets: [
        { id: 'companion_neutral', name: '元气陪玩（默认）', desc: '默认', builtin: true },
        { id: 'custom_mine', name: '自制预设A', desc: '我的', builtin: false },
      ],
    });
    const root = mountControl(calls, 'zh', customState);
    await new Promise((r) => setTimeout(r, 10));

    // Confirm scrubbed test/personal strings are gone
    expect(root.textContent).not.toContain('Phase 3');
    expect(root.textContent).not.toContain('云洄');
    expect(root.textContent).not.toContain('大肥鱼');
    expect(root.textContent).not.toContain('测试气泡');

    // Switch to Lines & Presets tab
    const tabBtns = Array.from(root.querySelectorAll('.dl-tab-btn'));
    const linesTab = tabBtns.find((b) => b.textContent === '台词与预设') as HTMLButtonElement;
    linesTab.click();
    expect(linesTab.classList.contains('is-active')).toBe(true);

    // Custom preset selected -> update/delete enabled; switching select to builtin -> disabled
    const deleteBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === '删除自制预设') as HTMLButtonElement;
    expect(deleteBtn.disabled).toBe(false);

    const presetSelect = Array.from(root.querySelectorAll('select')).find((s) =>
      Array.from(s.options).some((o) => o.value === 'companion_neutral'),
    ) as HTMLSelectElement;
    presetSelect.value = 'companion_neutral';
    presetSelect.dispatchEvent(new dom.window.Event('change'));
    expect(deleteBtn.disabled).toBe(true);

    // Switch back to custom preset and create a new custom preset via UI
    const nameInput = root.querySelector('.dl-preset-name-input') as HTMLInputElement;
    nameInput.value = '新建自制预设';
    const saveNewBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === '另存为自制预设') as HTMLButtonElement;
    calls.length = 0;
    saveNewBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    const saveCall = calls.find((c) => c.method === 'saveCustomPreset');
    expect(saveCall).toBeDefined();
    expect((saveCall!.args[0] as { name: string }).name).toBe('新建自制预设');

    // AI Generate Cue Lines button stays enabled even when cognition subagent isn't mounted (event push)
    const noCogRoot = mountControl(calls, 'zh', sampleState({
      canGenerateAiLines: false,
      history: [
        {
          level: 'The_Alley',
          levelTitle: '小径',
          playMode: 'companion',
          plays: 3,
          clears: 1,
          bestPercent: 100,
          bestDiamonds: 10,
          totalDiamonds: 10,
          bestCrowns: 3,
          totalCrashes: 2,
          lastCrashPercents: [81],
          lastPlayedAt: 2000,
        },
        {
          level: 'The_Piano',
          levelTitle: '钢琴',
          playMode: 'autopilot',
          plays: 1,
          clears: 1,
          bestPercent: 100,
          bestDiamonds: 10,
          totalDiamonds: 10,
          bestCrowns: 3,
          totalCrashes: 0,
          lastCrashPercents: [],
          lastPlayedAt: 3000,
        },
      ],
    }));
    await new Promise((r) => setTimeout(r, 10));
    const aiBtn = Array.from(noCogRoot.querySelectorAll('button')).find((b) => b.textContent?.includes('AI 生成整套台词')) as HTMLButtonElement;
    expect(aiBtn.disabled).toBe(false);
    expect(noCogRoot.querySelectorAll('.dl-mode-card')).toHaveLength(2);

    // Open Sprites Folder button dispatches openSpritesFolder RPC
    calls.length = 0;
    const openSpritesBtn = Array.from(noCogRoot.querySelectorAll('button')).find((b) => b.textContent?.includes('打开立绘目录')) as HTMLButtonElement;
    openSpritesBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.some((c) => c.method === 'openSpritesFolder')).toBe(true);

    // History filter switches between Manual and Autopilot rows cleanly
    const apFilterBtn = Array.from(noCogRoot.querySelectorAll('button')).find((b) => b.textContent === '桌宠代打') as HTMLButtonElement;
    apFilterBtn.click();
    expect(noCogRoot.textContent).toContain('桌宠代打');
    expect(noCogRoot.querySelectorAll('tbody tr').length).toBeGreaterThan(0);

    // Populated catalog and history tables must NOT keep an empty placeholder row
    expect(noCogRoot.textContent).not.toContain('暂无歌单缓存。');
    expect(noCogRoot.textContent).not.toContain('暂无对应模式的游玩历史记录。');

    // Empty catalog DOES show the placeholder text
    const emptyCatalogRoot = mountControl(calls, 'zh', sampleState({ catalog: [], history: [] }));
    await new Promise((r) => setTimeout(r, 10));
    expect(emptyCatalogRoot.textContent).toContain('暂无歌单缓存。');
    expect(emptyCatalogRoot.textContent).toContain('暂无对应模式的游玩历史记录。');
  });

  it('renders full English localization without author/Mod-language header clutter and selects companion_en preset', async () => {
    const calls: InvokeCall[] = [];
    const base = sampleState();
    const enState = sampleState({
      config: {
        ...base.config,
        linePreset: 'companion_en',
      },
      install: {
        ...base.install,
        note: 'Companion Mod v0.5.1 is ready.',
      },
      activePlaybook: base.activePlaybook
        ? {
            ...base.activePlaybook,
            checkpoints: [15.0],
            clearedWithRevision: 2,
          }
        : undefined,
    });
    const root = mountControl(calls, 'en', enState);
    await new Promise((r) => setTimeout(r, 10));

    expect(root.textContent).not.toContain('Author:');
    expect(root.textContent).not.toContain('云纪');
    expect(root.textContent).not.toContain('Mod: Chinese');
    expect(root.textContent).not.toContain('Mod: English');
    expect(root.querySelector('select.dl-lang-select')).toBeNull();
    expect(root.textContent).toContain('Retries 0/5');
    expect(root.textContent).toContain('Vivid Companion (EN)');
    expect(root.textContent).toContain('· Cleared');
    expect(root.textContent).toContain('✓Active');
    expect(root.textContent).toContain('v2 Active');
    expect(root.querySelector('.dl-pb-sum-title svg.un-dl-ico')).not.toBeNull();
    expect(root.textContent).toContain('Checkpoint #1');
    const v1Btn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.startsWith('v1')) as HTMLButtonElement;
    v1Btn.click();
    expect(root.textContent).toContain('v1 Archive');
    expect(root.textContent).not.toContain('连败计数');
    expect(root.textContent).not.toContain('旧版');
    expect(root.textContent).not.toContain('存档点');
  });
});
