import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createDancingLineDefinition } from '../src/definition.ts';
import { makeHost, makeWorldCtx, waitFor } from './helpers.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

function setupTempEnv() {
  const root = mkdtempSync(join(tmpdir(), 'dl-world-'));
  const dataDir = join(root, 'data');
  const pkgDir = join(root, 'pkg');
  const gameDir = join(root, 'game');
  const bridgeFile = join(root, 'bridge.json');

  mkdirSync(dataDir, { recursive: true });
  mkdirSync(join(pkgDir, 'mod', 'dl_companion', 'expressions'), { recursive: true });
  mkdirSync(gameDir, { recursive: true });
  writeFileSync(join(pkgDir, 'mod', 'hid.dll'), 'MOD_DLL_V030');
  writeFileSync(join(pkgDir, 'mod', 'dl_companion', 'companion.png'), 'PNG');
  writeFileSync(join(pkgDir, 'mod', 'dl_companion', 'config.json'), JSON.stringify({ enabled: true }));
  writeFileSync(join(pkgDir, 'mod', 'dl_companion', 'lines.json'), JSON.stringify({ default: { greeting: ['hi'] }, levels: {} }));
  writeFileSync(join(pkgDir, 'mod', 'dl_companion', 'expressions', 'normal.png'), 'PNG');
  writeFileSync(join(gameDir, 'Dancing Line.exe'), 'EXE');

  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  return { root, dataDir, pkgDir, gameDir, bridgeFile };
}

describe('DancingLineWorld integration & event policy', () => {
  it('stays silent on retries/crashes and wakes pet only on session exit summary or level clear', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const { host, events } = makeHost();
    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile },
    });
    const world = def.create(ctx);
    await world.start(host);
    cleanups.push(() => world.stop());

    expect(existsSync(bridgeFile)).toBe(true);
    const discovery = JSON.parse(readFileSync(bridgeFile, 'utf8')) as { port: number; token: string };
    expect(discovery.port).toBeGreaterThan(0);

    // Reject wrong token
    const badWs = new WebSocket(`ws://127.0.0.1:${discovery.port}/bridge?token=wrong`);
    const badCode = await new Promise<number>((resolve) => {
      badWs.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      badWs.once('error', () => undefined);
    });
    expect(badCode).toBe(401);

    // Valid client connects
    const receivedCmds: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${discovery.port}/bridge?token=${discovery.token}`);
    cleanups.push(() => {
      try { ws.close(); } catch { /* ignore */ }
    });
    ws.on('message', (buf) => {
      receivedCmds.push(JSON.parse(buf.toString()) as Record<string, unknown>);
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    ws.send(JSON.stringify({ type: 'hello', game: 'dancing-line', version: '0.3.0' }));
    await waitFor(() => receivedCmds.some((c) => c.type === 'set_lines'), 3000, 'initial config/lines');

    // Run 1: crash twice + miss a diamond + retry -> MUST NOT wake pet
    ws.send(JSON.stringify({ ts: 1, seq: 1, type: 'level.enter', level: 'The_Beach', level_title: '海滩', clicks: 80, bursts: 3, straights: 1, total_diamonds: 10 }));
    ws.send(JSON.stringify({ ts: 2, seq: 2, type: 'level.start', level: 'The_Beach', level_title: '海滩', attempt: 1 }));
    ws.send(JSON.stringify({ ts: 3, seq: 3, type: 'diamond.missed', level: 'The_Beach', percent: 24, time: 18.2, diamond_idx: 2, diamonds: 1 }));
    ws.send(JSON.stringify({ ts: 4, seq: 4, type: 'player.crash', level: 'The_Beach', level_title: '海滩', percent: 34, time: 25.4, diamonds: 1, reason: 'crash', kill_sound: true }));
    ws.send(JSON.stringify({ ts: 5, seq: 5, type: 'level.start', level: 'The_Beach', level_title: '海滩', attempt: 2 }));
    ws.send(JSON.stringify({ ts: 6, seq: 6, type: 'player.crash', level: 'The_Beach', level_title: '海滩', percent: 67, time: 49.0, diamonds: 4, reason: 'crash', kill_sound: true }));

    await new Promise((r) => setTimeout(r, 80));
    expect(events).toHaveLength(0);

    // Exit to level selection -> MUST wake pet with objective summary
    ws.send(JSON.stringify({ ts: 7, seq: 7, type: 'level.exit', level: 'The_Beach', percent: 67 }));
    await waitFor(() => events.length === 1, 3000, 'session summary event');
    expect(events[0]!.type).toBe('dancingline.session.summary');
    expect(events[0]!.trigger).toBe('flush');
    expect(events[0]!.text).toContain('34%');
    expect(events[0]!.text).toContain('67%');
    expect(events[0]!.text).toContain('中途重开 1 次');
    expect(events[0]!.text).toContain('漏吃钻石 1 次');

    // Run 2: Clear level with checkpoint revives, 1 net crown, tail missed diamond & duplicate complete race -> wakes pet ONCE
    events.length = 0;
    ws.send(JSON.stringify({
      type: 'level.catalog',
      levels: [
        { level: 'The_Piano', title: '钢琴', unlocked: true, completed: true, perfect: false, best_percent: 100, best_diamonds: 9, total_diamonds: 10, best_crowns: 2, clicks: 132, duration_sec: 62.5 },
        { level: 'The_Storm', title: '风暴', unlocked: true, completed: false, perfect: false, best_percent: 45, best_diamonds: 4, total_diamonds: 10, best_crowns: 1, clicks: 180, duration_sec: 95.0 },
        { level: 'The_Chaos', title: '混沌', unlocked: false, completed: false, perfect: false, best_percent: 0, best_diamonds: 0, total_diamonds: 10, best_crowns: 0, clicks: 260, duration_sec: 120.0 },
      ],
    }));
    ws.send(JSON.stringify({ ts: 10, seq: 10, type: 'level.enter', level: 'The_Dragon', level_title: '龙', clicks: 237, bursts: 27, straights: 0, total_diamonds: 10 }));
    ws.send(JSON.stringify({ ts: 11, seq: 11, type: 'level.start', level: 'The_Dragon', level_title: '龙', attempt: 1 }));
    ws.send(JSON.stringify({ ts: 12, seq: 12, type: 'player.crash', level: 'The_Dragon', level_title: '龙', percent: 55, time: 70.8, diamonds: 5, attempt: 1, revives: 0, reason: 'mistake', kill_sound: false }));
    ws.send(JSON.stringify({ ts: 13, seq: 13, type: 'level.revive', level: 'The_Dragon', level_title: '龙', percent: 55, time: 74.9, diamonds: 3, crowns: 0, attempt: 1, revives: 1 }));
    ws.send(JSON.stringify({ ts: 14, seq: 14, type: 'diamond.missed', level: 'The_Dragon', percent: 96, time: 124.2, diamond_idx: 9, diamonds: 4 }));
    ws.send(JSON.stringify({ ts: 15, seq: 15, type: 'level.complete', level: 'The_Dragon', level_title: '龙', percent: 100, time: 128.9, diamonds: 4, total_diamonds: 10, crowns: 1, attempt: 1, revives: 1 }));
    ws.send(JSON.stringify({ ts: 16, seq: 16, type: 'level.complete', level: 'The_Dragon', level_title: '龙', percent: 100, time: 129.0, diamonds: 4, total_diamonds: 10, crowns: 3, attempt: 2, revives: 1 }));
    ws.send(JSON.stringify({ ts: 17, seq: 17, type: 'level.exit', level: 'The_Dragon', percent: 100 }));

    await waitFor(() => events.length >= 1, 3000, 'level clear event');
    await new Promise((r) => setTimeout(r, 80));
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('dancingline.level.cleared');
    expect(events[0]!.text).toContain('4/10');
    expect(events[0]!.text).toContain('1/3');
    expect(events[0]!.text).toContain('复活 1 次');
    expect(events[0]!.text).toContain('#10@96%');

    // Tools: dl_say & dl_set_lines & dl_status & dl_catalog
    const tools = world.tools();
    const sayTool = tools.find((t) => t.name === 'dl_say')!;
    const statusTool = tools.find((t) => t.name === 'dl_status')!;
    const setLinesTool = tools.find((t) => t.name === 'dl_set_lines')!;
    const catalogTool = tools.find((t) => t.name === 'dl_catalog')!;

    receivedCmds.length = 0;
    const callCtx = (id: string) => ({ role: 'main', log: host.log, callId: id });
    const sayOut = await sayTool.handler({ text: '干得漂亮！', mood: 'celebrate' }, callCtx('c1'));
    expect(String(sayOut)).toContain('干得漂亮');
    await waitFor(() => receivedCmds.some((c) => c.type === 'say'), 2000, 'dl_say cmd');
    expect(receivedCmds.find((c) => c.type === 'say')?.mood).toBe('celebrate');

    await setLinesTool.handler({ preset: 'minimal' }, callCtx('c2'));
    await waitFor(() => receivedCmds.some((c) => c.type === 'set_lines'), 2000, 'dl_set_lines cmd');

    const statusJson = JSON.parse(String(await statusTool.handler({}, callCtx('c3')))) as {
      connected: boolean;
      catalogSummary: { total: number; unlocked: number };
      history: Array<{ level: string; clears: number }>;
    };
    expect(statusJson.connected).toBe(true);
    expect(statusJson.catalogSummary.total).toBe(3);
    expect(statusJson.catalogSummary.unlocked).toBe(2);
    expect(statusJson.history.find((h) => h.level === 'The_Dragon')?.clears).toBe(1);

    const catUncompleted = JSON.parse(String(await catalogTool.handler({ filter: 'uncompleted' }, callCtx('c4')))) as {
      matched: number;
      levels: Array<{ level: string }>;
    };
    expect(catUncompleted.matched).toBe(1);
    expect(catUncompleted.levels[0]!.level).toBe('The_Storm');
  });

  it('installs mod and generates AI line pack via host.cognition from WebUI RPC', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const generatedJson = JSON.stringify({
      default: {
        greeting: ['AI 小伴侣报到！'],
        upcoming_burst: ['前方急弯快敲！'],
      },
      levels: {
        Piano: { level_start: ['AI 为你报幕：钢琴启程～'] },
      },
    });
    const { host, briefs } = makeHost({
      cognitionReply: { text: `\`\`\`json\n${generatedJson}\n\`\`\`` },
    });

    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile },
    });
    const world = def.create(ctx);
    await world.start(host);
    cleanups.push(() => world.stop());

    const webUi = world.webUi?.('zh');
    expect(webUi?.invoke).toBeDefined();

    const instRes = (await webUi!.invoke!('control', 'install', [])) as { ok: boolean };
    expect(instRes.ok).toBe(true);
    expect(existsSync(join(gameDir, 'hid.dll'))).toBe(true);

    const aiRes = (await webUi!.invoke!('control', 'generateAiLines', ['吐槽多一点'])) as {
      ok: boolean;
      state: { lines: { default: { greeting?: string[] }; levels: Record<string, { level_start?: string[] }> } };
    };
    expect(aiRes.ok).toBe(true);
    expect(briefs).toHaveLength(1);
    expect(aiRes.state.lines.default.greeting).toEqual(['AI 小伴侣报到！']);
    expect(aiRes.state.lines.levels.Piano?.level_start).toEqual(['AI 为你报幕：钢琴启程～']);

    const diskLines = JSON.parse(readFileSync(join(gameDir, 'dl_companion', 'lines.json'), 'utf8')) as {
      default: { greeting?: string[] };
    };
    expect(diskLines.default.greeting).toEqual(['AI 小伴侣报到！']);
  });

  it('enforces risk confirmation and mid-run lock on dl_set_mode / autopilot', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const { host, events } = makeHost();
    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile },
    });
    const world = def.create(ctx);
    await world.start(host);
    cleanups.push(() => world.stop());

    const discovery = JSON.parse(readFileSync(bridgeFile, 'utf8')) as { port: number; token: string };
    const receivedCmds: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${discovery.port}/bridge?token=${discovery.token}`);
    cleanups.push(() => {
      try { ws.close(); } catch { /* ignore */ }
    });
    ws.on('message', (buf) => {
      receivedCmds.push(JSON.parse(buf.toString()) as Record<string, unknown>);
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));
    ws.send(JSON.stringify({ type: 'hello', game: 'dancing-line', version: '0.3.0' }));
    await waitFor(() => receivedCmds.some((c) => c.type === 'set_config'), 3000, 'hello set_config');

    const setModeTool = world.tools().find((t) => t.name === 'dl_set_mode')!;
    const callCtx = (id: string) => ({ role: 'main', log: host.log, callId: id });

    // 1. Refuse autopilot without explicit risk confirmation
    const unacked = JSON.parse(String(await setModeTool.handler({ mode: 'autopilot' }, callCtx('m1')))) as {
      ok: boolean;
      requiresRiskConfirmation?: boolean;
    };
    expect(unacked.ok).toBe(false);
    expect(unacked.requiresRiskConfirmation).toBe(true);

    // 2. Allow autopilot with explicit risk acknowledgement while in menu
    receivedCmds.length = 0;
    const acked = JSON.parse(
      String(await setModeTool.handler({ mode: 'autopilot', risk_acknowledged: true }, callCtx('m2'))),
    ) as { ok: boolean; autopilot: { playMode: string; riskAccepted: boolean } };
    expect(acked.ok).toBe(true);
    expect(acked.autopilot.playMode).toBe('autopilot');
    expect(acked.autopilot.riskAccepted).toBe(true);
    await waitFor(
      () => receivedCmds.some((c) => c.type === 'set_config' && (c.config as Record<string, unknown>)?.play_mode === 'autopilot'),
      2000,
      'autopilot set_config push',
    );

    // 3. Once run starts, lock mode switching until exit
    ws.send(JSON.stringify({
      type: 'state',
      in_level: true,
      phase: 'playing',
      level: 'The_Piano',
      level_title: '钢琴',
      percent: 12,
      time: 8.2,
      diamonds: 1,
      total_diamonds: 10,
      crowns: 0,
      clicks: 132,
      bursts: 6,
      attempts: 1,
      revives: 0,
      play_mode: 'autopilot',
      mode_locked: true,
    }));
    ws.send(JSON.stringify({ ts: 20, seq: 20, type: 'level.start', level: 'The_Piano', level_title: '钢琴', attempt: 1, play_mode: 'autopilot' }));
    await new Promise((r) => setTimeout(r, 30));

    const blockedMidRun = JSON.parse(String(await setModeTool.handler({ mode: 'companion' }, callCtx('m3')))) as {
      ok: boolean;
      autopilot: { modeLocked: boolean };
    };
    expect(blockedMidRun.ok).toBe(false);
    expect(blockedMidRun.autopilot.modeLocked).toBe(true);

    // Every Autopilot crash immediately flushes objective crash facts (progress & Water/Hit/Fall cause)
    const beforeCrashCount = events.length;
    ws.send(JSON.stringify({
      ts: 18,
      seq: 18,
      type: 'player.crash',
      level: 'The_Piano',
      percent: 33.4,
      time: 21.5,
      diamonds: 3,
      total_diamonds: 10,
      crowns: 1,
      reason: 'water',
      kill_sound: 'Water',
      attempt: 1,
      revives: 0,
      play_mode: 'autopilot',
    }));
    ws.send(JSON.stringify({
      ts: 19,
      seq: 19,
      type: 'player.crash',
      level: 'The_Piano',
      percent: 58.2,
      time: 37.8,
      diamonds: 6,
      total_diamonds: 10,
      crowns: 2,
      reason: 'hit_obstacle',
      kill_sound: 'Hit',
      attempt: 2,
      revives: 1,
      play_mode: 'autopilot',
    }));
    ws.send(JSON.stringify({
      ts: 20,
      seq: 20,
      type: 'player.crash',
      level: 'The_Piano',
      percent: 79.1,
      time: 49.0,
      diamonds: 8,
      total_diamonds: 10,
      crowns: 2,
      reason: 'fall',
      attempt: 3,
      revives: 2,
      play_mode: 'autopilot',
    }));
    await waitFor(
      () => events.slice(beforeCrashCount).filter((e) => e.type === 'dancingline.autopilot.crashed').length === 3,
      2000,
      'autopilot crash events',
    );
    const crashEvents = events.slice(beforeCrashCount).filter((e) => e.type === 'dancingline.autopilot.crashed');
    expect(crashEvents[0]!.trigger).toBe('flush');
    expect(crashEvents[0]!.meta?.playMode).toBe('autopilot');
    expect(crashEvents[0]!.text).toContain('33.4%');
    expect(crashEvents[0]!.text).toContain('WATER');
    expect(crashEvents[1]!.text).toContain('58.2%');
    expect(crashEvents[1]!.text).toContain('HIT');
    expect(crashEvents[2]!.text).toContain('79.1%');
    expect(crashEvents[2]!.text).toContain('FALL');

    // Clear under autopilot emits level.cleared without flooding mid-run autopilot.status events
    const beforeClearCount = events.length;
    ws.send(JSON.stringify({ ts: 205, seq: 205, type: 'diamond.collected', level: 'The_Piano', percent: 90, time: 55.0, diamonds: 9 }));
    ws.send(JSON.stringify({ ts: 206, seq: 206, type: 'crown.collected', level: 'The_Piano', percent: 95, time: 59.0, crowns: 3, star_id: 2 }));
    ws.send(JSON.stringify({
      ts: 21,
      seq: 21,
      type: 'level.complete',
      level: 'The_Piano',
      level_title: '钢琴',
      percent: 100,
      time: 62.5,
      diamonds: 9,
      total_diamonds: 10,
      crowns: 3,
      attempt: 3,
      revives: 2,
      play_mode: 'autopilot',
    }));
    ws.send(JSON.stringify({ ts: 22, seq: 22, type: 'level.exit', level: 'The_Piano', percent: 100, play_mode: 'autopilot' }));
    ws.send(JSON.stringify({
      type: 'state',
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
      revives: 0,
      play_mode: 'autopilot',
      mode_locked: false,
    }));
    await waitFor(
      () => events.slice(beforeClearCount).some((e) => e.type === 'dancingline.level.cleared'),
      2000,
      'autopilot clear event',
    );
    await new Promise((r) => setTimeout(r, 40));
    const clearEv = events.slice(beforeClearCount).find((e) => e.type === 'dancingline.level.cleared')!;
    expect(clearEv.meta?.playMode).toBe('autopilot');
    expect(clearEv.text).toContain('Autopilot');
    expect(events.slice(beforeClearCount).some((e) => e.type === 'dancingline.autopilot.status')).toBe(false);

    const unlocked = JSON.parse(String(await setModeTool.handler({ mode: 'companion' }, callCtx('m4')))) as {
      ok: boolean;
      autopilot: { playMode: string; modeLocked: boolean };
    };
    expect(unlocked.ok).toBe(true);
    expect(unlocked.autopilot.modeLocked).toBe(false);
    expect(unlocked.autopilot.playMode).toBe('companion');
  });

  it('orchestrates Phase 4 pre-start Playbook workflow, local mistake patching, confirm gate, and clear-stop guardrail', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const { host, events } = makeHost();
    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile, autopilotMaxRetries: 2 },
    });
    const world = def.create(ctx);
    await world.start(host);
    cleanups.push(() => world.stop());

    const discovery = JSON.parse(readFileSync(bridgeFile, 'utf8')) as { port: number; token: string };
    const receivedCmds: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${discovery.port}/bridge?token=${discovery.token}`);
    cleanups.push(() => {
      try { ws.close(); } catch { /* ignore */ }
    });
    ws.on('message', (buf) => {
      receivedCmds.push(JSON.parse(buf.toString()) as Record<string, unknown>);
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));
    ws.send(JSON.stringify({ type: 'hello', game: 'dancing-line', version: '0.4.0' }));
    await waitFor(() => receivedCmds.some((c) => c.type === 'set_config'), 2000, 'hello set_config');

    const callCtx = (id: string) => ({ role: 'main', log: host.log, callId: id });
    const tools = world.tools();
    const setMode = tools.find((t) => t.name === 'dl_set_mode')!;
    const readIntel = tools.find((t) => t.name === 'dl_read_intel')!;
    const writePb = tools.find((t) => t.name === 'dl_write_playbook')!;
    const patchPb = tools.find((t) => t.name === 'dl_patch_playbook')!;
    const execCtrl = tools.find((t) => t.name === 'dl_exec_control')!;

    await setMode.handler({ mode: 'autopilot', risk_acknowledged: true }, callCtx('p1'));

    // Enter Remix level pre-start -> auto-drafts v1, pushes set_script, and sends lean briefing!
    const evStart = events.length;
    receivedCmds.length = 0;
    ws.send(JSON.stringify({
      ts: 1,
      seq: 1,
      type: 'level.enter',
      level: 'The_Earth',
      level_title: '地球 Color Remix',
      remix_title: 'Color Remix',
      is_remix: true,
      clicks: 3,
      bursts: 1,
      straights: 0,
      duration_sec: 70,
      level_speed: 0.913,
      guide_points: 120,
      guide_break_count: 1,
      guide_breaks: [{ idx: 44, time: 21.4, dy: 3.5, dist: 12.0 }],
      total_diamonds: 10,
      click_times: [2.0, 21.5, 52.3],
      diamond_times: [21.6],
      checkpoints: [52.29],
      burst_ranges: [{ start: 21.0, end: 22.0, count: 2 }],
      straight_ranges: [],
      play_mode: 'autopilot',
    }));
    await waitFor(
      () => events.slice(evStart).some((e) => e.type === 'dancingline.autopilot.briefing')
        && receivedCmds.some((c) => c.type === 'set_script' && c.script_ready === true && c.revision === 1),
      2000,
      'pre-start auto-draft v1 & briefing',
    );
    const briefEv = events.slice(evStart).find((e) => e.type === 'dancingline.autopilot.briefing')!;
    expect(briefEv.text).toContain('地球 Color Remix');
    expect(briefEv.text).toContain('自动生成并下发秘籍 v1');
    expect(briefEv.meta?.autoDrafted).toBe(true);
    expect(briefEv.trigger).toBe('flush');

    // Compact local window lookup without full chart dump
    const intelOut = String(await readIntel.handler({ center_time: 21.5, window_sec: 3 }, callCtx('p2')));
    expect(intelOut).toContain('52.29s');
    expect(intelOut).toContain('Color Remix');
    expect(intelOut).toContain('0.913x');
    expect(intelOut).toContain('120');
    expect(intelOut).toContain('局部拍点');
    expect(intelOut).not.toContain('#1=2.000s');

    // One-life mode rejects revive in autopilot
    const blockedRevive = JSON.parse(String(await execCtrl.handler({ action: 'revive' }, callCtx('p2_revive')))) as {
      ok: boolean;
      blockedByOneLifeMode?: boolean;
    };
    expect(blockedRevive.ok).toBe(false);
    expect(blockedRevive.blockedByOneLifeMode).toBe(true);

    receivedCmds.length = 0;
    const writeRes = JSON.parse(
      String(await writePb.handler({ summary: '地球 Color Remix 重制版秘籍', use_reference_draft: true }, callCtx('p3'))),
    ) as { ok: boolean; revision: number; stepCount: number; autoStartEnabled: boolean };
    expect(writeRes.ok).toBe(true);
    expect(writeRes.revision).toBe(2);
    expect(writeRes.stepCount).toBe(3);
    expect(writeRes.autoStartEnabled).toBe(false);
    await waitFor(() => receivedCmds.some((c) => c.type === 'set_script' && c.script_ready === true && c.revision === 2), 2000, 'set_script v2 push');

    // Default autopilotAutoStart=false blocks initial remote start unless player confirmed
    const blockedStart = JSON.parse(String(await execCtrl.handler({ action: 'start' }, callCtx('p4')))) as {
      ok: boolean;
      requiresPlayerConfirmation?: boolean;
    };
    expect(blockedStart.ok).toBe(false);
    expect(blockedStart.requiresPlayerConfirmation).toBe(true);

    // Crash during run with coordinate break + unscripted turn -> surfaces spatial anomaly, local step window & patches to v3
    ws.send(JSON.stringify({ ts: 2, seq: 2, type: 'level.start', level: 'The_Earth', level_title: '地球 Color Remix', attempt: 1, play_mode: 'autopilot' }));
    ws.send(JSON.stringify({
      ts: 3,
      seq: 3,
      type: 'player.crash',
      level: 'The_Earth',
      level_title: '地球 Color Remix',
      percent: 33,
      time: 21.52,
      diamonds: 3,
      total_diamonds: 10,
      crowns: 0,
      reason: 'water',
      kill_sound: 'WATER',
      attempt: 1,
      revives: 0,
      play_mode: 'autopilot',
      drift: {
        has_guide: true,
        guide_points: 120,
        level_speed: 0.913,
        trace_turns: 12,
        matched_turns: 12,
        first_drift_step: 1,
        first_drift_pb_idx: 0,
        first_drift_time: 2.05,
        first_drift_guide_time: 2.0,
        first_drift_dt_ms: 50,
        first_drift_offset: 0.68,
        max_drift_step: 2,
        max_drift_pb_idx: 1,
        max_drift_time: 21.52,
        max_drift_offset: 1.24,
        hotspots: [{ step: 1, pb_idx: 0, time: 2.05, guide_time: 2.0, dt_ms: 50, offset: 0.68 }],
        fallback_count: 1,
        spatial_fallbacks: [{ step: 2, pb_idx: 1, time: 21.5, reason: 'coord_break', dy: 3.1, dist_xz: 4.8 }],
        guide_break_count: 1,
        jump_breaks: [{ gp_idx: 44, time: 21.4, dy: 3.5, dist: 12.0 }],
        unscripted_count: 1,
        unscripted_turns: [18.2],
      },
    }));
    await waitFor(() => events.some((e) => e.type === 'dancingline.autopilot.crashed'), 2000, 'crash event');
    const crashEv = events.find((e) => e.type === 'dancingline.autopilot.crashed')!;
    expect(crashEv.text).toContain('引导线首偏根因：秘籍步骤 #1');
    expect(crashEv.text).toContain('坐标脱离');
    expect(crashEv.text).toContain('引导坐标断裂');
    expect(crashEv.text).toContain('未在秘籍内转向');
    expect(crashEv.text).toContain('窗口[');
    expect(crashEv.text).toContain('存在空间异常/未脚本转向');
    expect(crashEv.text).not.toContain('疑似');
    expect(crashEv.ts).toMatch(/\+08:00$/);
    expect(crashEv.senderKey).toBe('dancingline.The_Earth');
    expect(crashEv.meta?.rootCauseStepId).toBe(1);
    const patchRes = JSON.parse(
      String(await patchPb.handler({ summary: '第1次33%落水，提前 0.12s 点击', edits: [{ step_id: 2, delta_sec: -0.12 }] }, callCtx('p5'))),
    ) as { ok: boolean; revision: number; changedCount: number; markdownFile: string };
    expect(patchRes.ok).toBe(true);
    expect(patchRes.revision).toBe(3);
    expect(patchRes.changedCount).toBe(1);
    const mdAfterPatch = readFileSync(patchRes.markdownFile, 'utf8');
    expect(mdAfterPatch).toContain('~~[21.50s] Tap');
    expect(mdAfterPatch).toContain('首偏根因 #1');

    // Retry cap enforcement (maxRetries = 2 -> 2nd crash ok, 3rd crash blocks retry)
    ws.send(JSON.stringify({ ts: 4, seq: 4, type: 'player.crash', level: 'The_Earth', percent: 40, time: 25.0, diamonds: 4, reason: 'hit_obstacle', kill_sound: 'HIT', attempt: 2, play_mode: 'autopilot' }));
    ws.send(JSON.stringify({ ts: 5, seq: 5, type: 'player.crash', level: 'The_Earth', percent: 41, time: 26.0, diamonds: 4, reason: 'fall', attempt: 3, play_mode: 'autopilot' }));
    await new Promise((r) => setTimeout(r, 40));
    const cappedRetry = JSON.parse(String(await execCtrl.handler({ action: 'retry' }, callCtx('p6')))) as {
      ok: boolean;
      blockedByRetryCap?: boolean;
    };
    expect(cappedRetry.ok).toBe(false);
    expect(cappedRetry.blockedByRetryCap).toBe(true);

    // Clear with 8/10 diamonds -> clear stop guardrail AND missed-diamond local divergence window + post-exit patch support
    ws.send(JSON.stringify({
      ts: 6,
      seq: 6,
      type: 'level.complete',
      level: 'The_Earth',
      level_title: '地球 Color Remix',
      percent: 100,
      time: 70.0,
      diamonds: 8,
      total_diamonds: 10,
      crowns: 3,
      attempt: 3,
      revives: 0,
      play_mode: 'autopilot',
      drift: {
        has_guide: true,
        missed_diamonds: [{ idx: 5, time: 52.1, min_dist: 2.8 }],
      },
    }));
    await waitFor(() => events.some((e) => e.type === 'dancingline.level.cleared'), 2000, 'clear stop event');
    const clearEv = events.find((e) => e.type === 'dancingline.level.cleared')!;
    expect(clearEv.text).toContain('通关即停手保护');
    expect(clearEv.text).toContain('漏钻 1 颗');
    expect(clearEv.text).toContain('漏钻前局部拍点');

    const blockedPostClear = JSON.parse(String(await execCtrl.handler({ action: 'retry' }, callCtx('p7')))) as {
      ok: boolean;
      blockedByClearStop?: boolean;
    };
    expect(blockedPostClear.ok).toBe(false);
    expect(blockedPostClear.blockedByClearStop).toBe(true);

    // Exit to menu -> dl_patch_playbook STILL works with level key!
    ws.send(JSON.stringify({ ts: 7, seq: 7, type: 'level.exit', level: 'The_Earth', percent: 100, play_mode: 'autopilot' }));
    await new Promise((r) => setTimeout(r, 30));
    const postExitPatch = JSON.parse(
      String(await patchPb.handler({ level: 'The_Earth', summary: '退关后补钻：微调 #3', edits: [{ step_id: 3, delta_sec: -0.08 }] }, callCtx('p8'))),
    ) as { ok: boolean; revision: number; pushedToMod: boolean };
    expect(postExitPatch.ok).toBe(true);
    expect(postExitPatch.revision).toBe(4);
    expect(postExitPatch.pushedToMod).toBe(false);

    // Off-guide missed diamonds (like The_Plains_Remix) -> honest disclosure instead of bluffing timing patches
    events.length = 0;
    ws.send(JSON.stringify({ ts: 8, seq: 8, type: 'level.enter', level: 'The_Plains_Remix', level_title: '田野', clicks: 2, total_diamonds: 10, click_times: [1.0, 2.0], play_mode: 'autopilot' }));
    await new Promise((r) => setTimeout(r, 20));
    ws.send(JSON.stringify({
      ts: 9,
      seq: 9,
      type: 'level.complete',
      level: 'The_Plains_Remix',
      level_title: '田野',
      percent: 100,
      time: 95.0,
      diamonds: 6,
      total_diamonds: 10,
      crowns: 3,
      attempt: 1,
      revives: 0,
      play_mode: 'autopilot',
      drift: {
        has_guide: true,
        guide_points: 209,
        first_drift_offset: 0.09,
        max_drift_offset: 0.14,
        fallback_count: 0,
        missed_diamonds: [{ idx: 6, time: 45.2, min_dist: 5.4 }],
      },
    }));
    await waitFor(() => events.some((e) => e.type === 'dancingline.level.cleared'), 2000, 'off-guide plains clear');
    const plainsClear = events.find((e) => e.type === 'dancingline.level.cleared')!;
    expect(plainsClear.text).toContain('引导线范围限制');
    expect(plainsClear.text).toContain('《田野》离线钻石');
    expect(plainsClear.text).toContain('《战殇》');

    // Global opening guide mismatch (like The_Desert coord_break from step #1) -> honest warning in crash event
    events.length = 0;
    ws.send(JSON.stringify({ ts: 10, seq: 10, type: 'level.enter', level: 'The_Desert', level_title: '沙漠', clicks: 2, total_diamonds: 10, click_times: [0.5, 1.0], play_mode: 'autopilot' }));
    await new Promise((r) => setTimeout(r, 20));
    ws.send(JSON.stringify({
      ts: 11,
      seq: 11,
      type: 'player.crash',
      level: 'The_Desert',
      level_title: '沙漠',
      percent: 2,
      time: 1.5,
      diamonds: 0,
      total_diamonds: 10,
      crowns: 0,
      reason: 'fall',
      attempt: 1,
      revives: 0,
      play_mode: 'autopilot',
      drift: {
        has_guide: true,
        guide_points: 286,
        trace_turns: 4,
        matched_turns: 0,
        fallback_count: 4,
        spatial_fallbacks: [
          { step: 1, pb_idx: 0, time: 0.48, reason: 'coord_break', dy: 0.45, dist_xz: 8.6 },
          { step: 2, pb_idx: 1, time: 1.04, reason: 'coord_break', dy: 0.45, dist_xz: 8.6 },
        ],
      },
    }));
    await waitFor(() => events.some((e) => e.type === 'dancingline.autopilot.crashed'), 2000, 'desert opening mismatch crash');
    const desertCrash = events.find((e) => e.type === 'dancingline.autopilot.crashed')!;
    expect(desertCrash.text).toContain('内置引导线与实景轨迹未发生匹配');
    expect(desertCrash.text).toContain('coord_break=4次');
    expect(desertCrash.text).not.toContain('疑似');
  });

  it('tracks session crowns without inflating persistent bestCrowns on crash and supports custom preset CRUD while protecting system presets', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const { host } = makeHost();
    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile, autopilotRiskAccepted: true, playMode: 'autopilot' },
    });
    const world = def.create(ctx);
    await world.start(host);
    cleanups.push(() => world.stop());

    const discovery = JSON.parse(readFileSync(bridgeFile, 'utf8')) as { port: number; token: string };
    const ws = new WebSocket(`ws://127.0.0.1:${discovery.port}/bridge?token=${discovery.token}`);
    cleanups.push(() => {
      try { ws.close(); } catch { /* ignore */ }
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));
    ws.send(JSON.stringify({ type: 'hello', game: 'dancing-line', version: '0.5.0' }));
    await new Promise((r) => setTimeout(r, 40));

    // Mid-run crowns (1 -> 2 -> 3) followed by crash should track session crownsMax=3 without writing history.bestCrowns before clear
    ws.send(JSON.stringify({ ts: 1, seq: 1, type: 'level.enter', level: 'The_Race', level_title: '赛车', clicks: 100, bursts: 2, straights: 1, total_diamonds: 10, play_mode: 'autopilot' }));
    ws.send(JSON.stringify({ ts: 2, seq: 2, type: 'level.start', level: 'The_Race', level_title: '赛车', attempt: 1, play_mode: 'autopilot' }));
    ws.send(JSON.stringify({ ts: 3, seq: 3, type: 'crown.collected', level: 'The_Race', percent: 30, time: 20, crowns: 1, star_id: 0 }));
    ws.send(JSON.stringify({ ts: 4, seq: 4, type: 'crown.collected', level: 'The_Race', percent: 55, time: 35, crowns: 2, star_id: 1 }));
    ws.send(JSON.stringify({ ts: 5, seq: 5, type: 'crown.collected', level: 'The_Race', percent: 80, time: 50, crowns: 3, star_id: 2 }));
    ws.send(JSON.stringify({ ts: 6, seq: 6, type: 'player.crash', level: 'The_Race', level_title: '赛车', percent: 88, time: 55, diamonds: 8, total_diamonds: 10, crowns: 3, reason: 'hit_obstacle', kill_sound: 'HIT', attempt: 1, play_mode: 'autopilot' }));

    const statusTool = world.tools().find((t) => t.name === 'dl_status')!;
    const pollStatus = async (pred: (s: { session?: { crownsMax: number }; history: Array<{ level: string; bestCrowns: number }> }) => boolean) => {
      for (let i = 0; i < 60; i++) {
        const s = JSON.parse(String(await statusTool.handler({}, { role: 'main', log: host.log, callId: `st_${i}` }))) as {
          session?: { crownsMax: number };
          history: Array<{ level: string; bestCrowns: number }>;
        };
        if (pred(s)) return s;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('Timed out waiting for status predicate');
    };

    const statusAfterCrash = await pollStatus((s) => s.session?.crownsMax === 3);
    expect(statusAfterCrash.session?.crownsMax).toBe(3);
    expect(statusAfterCrash.history.find((h) => h.level === 'The_Race')?.bestCrowns).toBe(0);

    // Completing with 2 net crowns commits bestCrowns = 2
    ws.send(JSON.stringify({ ts: 7, seq: 7, type: 'level.complete', level: 'The_Race', level_title: '赛车', percent: 100, time: 65, diamonds: 10, total_diamonds: 10, crowns: 2, attempt: 2, revives: 1, play_mode: 'autopilot' }));
    const statusAfterClear = await pollStatus((s) => s.history.find((h) => h.level === 'The_Race')?.bestCrowns === 2);
    expect(statusAfterClear.history.find((h) => h.level === 'The_Race')?.bestCrowns).toBe(2);

    // WebUI custom preset CRUD + system preset deletion block
    const webUi = world.webUi!('zh');
    const delBuiltin = (await webUi.invoke!('control', 'deleteCustomPreset', ['companion_neutral'])) as { ok: boolean };
    expect(delBuiltin.ok).toBe(false);

    const overwriteBuiltin = (await webUi.invoke!('control', 'saveCustomPreset', [{ id: 'coach', name: '改名教练' }])) as { ok: boolean };
    expect(overwriteBuiltin.ok).toBe(false);

    const created = (await webUi.invoke!('control', 'saveCustomPreset', [{
      name: '我的元气包',
      lines: {
        default: {
          greeting: ['自制问候A', '自制问候B'],
          crown_collected: ['自制皇冠台词1', '自制皇冠台词2'],
        },
        levels: {},
      },
    }])) as {
      ok: boolean;
      presetId: string;
      state: {
        config: { linePreset: string };
        presets?: Array<{ id: string; name: string; builtin: boolean }>;
      };
    };
    expect(created.ok).toBe(true);
    expect(created.presetId).toBeTruthy();
    expect(created.state.config.linePreset).toBe(created.presetId);
    expect(created.state.presets?.find((p) => p.id === created.presetId)?.builtin).toBe(false);

    const updated = (await webUi.invoke!('control', 'saveCustomPreset', [{
      id: created.presetId,
      name: '我的元气包v2',
      lines: {
        default: { greeting: ['更新问候1', '更新问候2'] },
        levels: {},
      },
    }])) as {
      ok: boolean;
      state: { presets?: Array<{ id: string; name: string }>; lines: { default: { greeting?: string[] } } };
    };
    expect(updated.ok).toBe(true);
    expect(updated.state.presets?.find((p) => p.id === created.presetId)?.name).toBe('我的元气包v2');
    expect(updated.state.lines.default.greeting).toEqual(['更新问候1', '更新问候2']);

    const deleted = (await webUi.invoke!('control', 'deleteCustomPreset', [created.presetId])) as {
      ok: boolean;
      state: { config: { linePreset: string }; presets?: Array<{ id: string }> };
    };
    expect(deleted.ok).toBe(true);
    expect(deleted.state.config.linePreset).toBe('companion_neutral');
    expect(deleted.state.presets?.some((p) => p.id === created.presetId)).toBe(false);
  });

  it('allows immediate switch back to companion after clear/menu even if game window is unfocused and pushes AI line request without cognition', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const { host, events } = makeHost(); // no cognition!
    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile, autopilotRiskAccepted: true, playMode: 'autopilot' },
    });
    const world = def.create(ctx);
    await world.start(host);
    cleanups.push(() => world.stop());

    const discovery = JSON.parse(readFileSync(bridgeFile, 'utf8')) as { port: number; token: string };
    const ws = new WebSocket(`ws://127.0.0.1:${discovery.port}/bridge?token=${discovery.token}`);
    cleanups.push(() => {
      try { ws.close(); } catch { /* ignore */ }
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));
    ws.send(JSON.stringify({ type: 'hello', game: 'dancing-line', version: '0.5.0' }));
    await new Promise((r) => setTimeout(r, 30));

    // Simulate post-clear state where Unity hasn't pushed an updated menu state frame yet
    ws.send(JSON.stringify({
      type: 'state',
      in_level: true,
      phase: 'post_clear',
      level: 'The_Mountains',
      level_title: '山脉',
      percent: 100,
      time: 116.3,
      diamonds: 10,
      total_diamonds: 10,
      crowns: 3,
      clicks: 279,
      bursts: 12,
      attempts: 4,
      revives: 0,
      play_mode: 'autopilot',
      mode_locked: true,
    }));
    await new Promise((r) => setTimeout(r, 30));

    const webUi = world.webUi!('zh');
    const switched = (await webUi.invoke!('control', 'setPlayMode', ['companion', true])) as {
      ok: boolean;
      state: {
        autopilot?: { effectiveMode: string; modeLocked: boolean };
        game?: { play_mode?: string };
      };
    };
    expect(switched.ok).toBe(true);
    expect(switched.state.autopilot?.modeLocked).toBe(false);
    expect(switched.state.autopilot?.effectiveMode).toBe('companion');
    expect(switched.state.game?.play_mode).toBe('companion');

    // WebUI generateAiLines without cognition pushes dancingline.lines.request to main pet
    const genRes = (await webUi.invoke!('control', 'generateAiLines', ['酷炫节拍风', '炫酷自制'])) as {
      ok: boolean;
      mode?: string;
      state: { canGenerateAiLines: boolean };
    };
    expect(genRes.ok).toBe(true);
    expect(genRes.mode).toBe('event_pushed');
    expect(genRes.state.canGenerateAiLines).toBe(true);
    const reqEv = events.find((e) => e.type === 'dancingline.lines.request');
    expect(reqEv).toBeDefined();
    expect(reqEv!.trigger).toBe('flush');
    expect(reqEv!.text).toContain('酷炫节拍风');

    // Pet responds by calling dl_set_lines with custom_preset_name
    const setLinesTool = world.tools().find((t) => t.name === 'dl_set_lines')!;
    await setLinesTool.handler(
      {
        custom_preset_name: '炫酷自制',
        default_lines: { greeting: ['炫酷上线1', '炫酷上线2'] },
      },
      { role: 'main', log: host.log, callId: 'set_custom' },
    );
    const afterSnap = (await webUi.invoke!('control', 'state', [])) as {
      presets?: Array<{ name: string; builtin: boolean }>;
      lines: { default: { greeting?: string[] } };
    };
    expect(afterSnap.presets?.some((p) => p.name === '炫酷自制' && !p.builtin)).toBe(true);
    expect(afterSnap.lines.default.greeting).toEqual(['炫酷上线1', '炫酷上线2']);

    // History keeps separate stats per level for companion (manual) vs autopilot
    ws.send(JSON.stringify({ ts: 50, seq: 50, type: 'level.enter', level: 'The_Piano', level_title: '钢琴', clicks: 100, bursts: 3, straights: 1, total_diamonds: 10, play_mode: 'companion' }));
    ws.send(JSON.stringify({ ts: 51, seq: 51, type: 'level.start', level: 'The_Piano', level_title: '钢琴', attempt: 1, play_mode: 'companion' }));
    ws.send(JSON.stringify({ ts: 52, seq: 52, type: 'player.crash', level: 'The_Piano', level_title: '钢琴', percent: 45, time: 28, diamonds: 4, total_diamonds: 10, crowns: 1, reason: 'hit_obstacle', kill_sound: 'HIT', attempt: 1, play_mode: 'companion' }));
    ws.send(JSON.stringify({ ts: 53, seq: 53, type: 'level.exit', level: 'The_Piano', percent: 45, play_mode: 'companion' }));

    ws.send(JSON.stringify({ ts: 54, seq: 54, type: 'level.enter', level: 'The_Piano', level_title: '钢琴', clicks: 100, bursts: 3, straights: 1, total_diamonds: 10, play_mode: 'autopilot' }));
    ws.send(JSON.stringify({ ts: 55, seq: 55, type: 'level.start', level: 'The_Piano', level_title: '钢琴', attempt: 1, play_mode: 'autopilot' }));
    ws.send(JSON.stringify({ ts: 56, seq: 56, type: 'level.complete', level: 'The_Piano', level_title: '钢琴', percent: 100, time: 62, diamonds: 10, total_diamonds: 10, crowns: 3, attempt: 1, revives: 0, play_mode: 'autopilot' }));

    const statusTool = world.tools().find((t) => t.name === 'dl_status')!;
    let pianoRows: Array<{ level: string; playMode?: string; bestPercent: number; clears: number }> = [];
    for (let i = 0; i < 40; i++) {
      const s = JSON.parse(String(await statusTool.handler({}, { role: 'main', log: host.log, callId: `hist_${i}` }))) as {
        history: Array<{ level: string; playMode?: string; bestPercent: number; clears: number }>;
      };
      pianoRows = s.history.filter((h) => h.level === 'The_Piano');
      if (pianoRows.length === 2 && pianoRows.some((r) => r.playMode === 'autopilot' && r.clears === 1)) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const compRow = pianoRows.find((r) => r.playMode === 'companion');
    const apRow = pianoRows.find((r) => r.playMode === 'autopilot');
    expect(compRow).toBeDefined();
    expect(compRow!.bestPercent).toBe(45);
    expect(compRow!.clears).toBe(0);
    expect(apRow).toBeDefined();
    expect(apRow!.bestPercent).toBe(100);
    expect(apRow!.clears).toBe(1);
    // Stale truncated un-cleared playbook auto-upgrades when HintTapField supplies significantly fuller chart
    const fullTimes = Array.from({ length: 16 }, (_, i) => Number(((i + 1) * 4).toFixed(2)));
    ws.send(JSON.stringify({ ts: 57, seq: 57, type: 'level.enter', level: 'The_Maze', level_title: '迷宫', clicks: 3, total_diamonds: 10, click_times: [1.0, 2.0, 3.0], play_mode: 'autopilot' }));
    await waitFor(() => {
      const snap = (webUi.invoke ? true : false);
      return snap && events.some((e) => e.type === 'dancingline.autopilot.briefing' && (e.meta as { level?: string } | undefined)?.level === 'The_Maze');
    }, 2000, 'initial Maze briefing');
    events.length = 0;
    ws.send(JSON.stringify({ ts: 58, seq: 58, type: 'level.exit', level: 'The_Maze', percent: 0, play_mode: 'autopilot' }));
    ws.send(JSON.stringify({ ts: 59, seq: 59, type: 'level.enter', level: 'The_Maze', level_title: '迷宫', clicks: fullTimes.length, total_diamonds: 10, click_times: fullTimes, play_mode: 'autopilot' }));
    await waitFor(() => events.some((e) => e.type === 'dancingline.autopilot.briefing' && (e.meta as { level?: string } | undefined)?.level === 'The_Maze'), 2000, 'upgraded Maze briefing');
    const upgradedState = (await webUi.invoke!('control', 'state', [])) as {
      activePlaybook?: { level: string; currentRevision: number; revisions: Array<{ steps: unknown[] }> } | null;
      playbooks?: Array<{ level: string; stepCount: number }>;
    };
    expect(upgradedState.activePlaybook?.level).toBe('The_Maze');
    expect(upgradedState.activePlaybook?.currentRevision).toBe(2);
    expect(upgradedState.activePlaybook?.revisions.at(-1)?.steps.length).toBe(16);
    expect(upgradedState.playbooks?.find((p) => p.level === 'The_Maze')?.stepCount).toBe(16);
  });

  it('supports bilingual EN/ZH webUi config and automatically syncs Mod language to host UI language without manual toggle', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const { host } = makeHost();
    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile },
    });
    const world = def.create(ctx);
    await world.start(host);
    cleanups.push(() => world.stop());

    const enUi = world.webUi!('en');
    expect(enUi.label).toBe('Dancing Line');
    expect(enUi.config?.[0]?.schema.title).toBe('Dancing Line');
    expect(enUi.config?.[0]?.schema.properties?.['worlds.dancingline.modLanguage']).toBeUndefined();

    const installed = (await enUi.invoke!('control', 'install', [])) as { ok: boolean };
    expect(installed.ok).toBe(true);

    const resEn = (await enUi.invoke!('control', 'state', [])) as {
      config: { linePreset: string };
      lines: { default: { level_start: string[] } };
      presets?: Array<{ id: string; nameEn?: string }>;
    };
    expect(resEn.config.linePreset).toBe('companion_neutral');
    expect(resEn.lines.default.level_start.join('\n')).toMatch(/[A-Za-z]/);
    expect(resEn.lines.default.level_start.join('\n')).not.toMatch(/[\u4e00-\u9fa5]/);
    expect(resEn.presets?.some((p) => p.id === 'companion_en' && p.nameEn?.includes('EN'))).toBe(true);

    const diskCfgEn = JSON.parse(readFileSync(join(gameDir, 'dl_companion', 'config.json'), 'utf8')) as {
      author?: string;
      language?: string;
    };
    expect(diskCfgEn.author).toBe('云纪');
    expect(diskCfgEn.language).toBe('en');

    const zhUi = world.webUi!('zh');
    expect(zhUi.config?.[0]?.schema.title).toBe('《跳舞的线》');
    const resZh = (await zhUi.invoke!('control', 'state', [])) as {
      lines: { default: { level_start: string[] } };
    };
    expect(resZh.lines.default.level_start.join('\n')).toMatch(/[\u4e00-\u9fa5]/);
    const diskCfgZh = JSON.parse(readFileSync(join(gameDir, 'dl_companion', 'config.json'), 'utf8')) as {
      language?: string;
    };
    expect(diskCfgZh.language).toBe('zh');

    // Storage parts declare dancingline-* prefix cleanly and clear removes data
    expect(enUi.storage?.map((s) => s.key)).toEqual([
      'dancingline-lines',
      'dancingline-history',
      'dancingline-catalog',
      'dancingline-playbooks',
    ]);
    const histStorage = enUi.storage!.find((s) => s.key === 'dancingline-history')!;
    expect(histStorage.location).toContain('dancingline-history.json');
    const clearHistMsg = await histStorage.clear();
    expect(clearHistMsg).toContain('history');
  });

  it('responds to bridge ping with pong, sends bye on stop, and persists customized cue lines to dl_companion/lines.json for offline companion play', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const { host } = makeHost();
    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile },
    });
    const world = def.create(ctx);
    await world.start(host);

    const zhUi = world.webUi!('zh');
    const installed = (await zhUi.invoke!('control', 'install', [])) as { ok: boolean };
    expect(installed.ok).toBe(true);

    // Customizing lines via dl_set_lines must persist directly to gameDir/dl_companion/lines.json for offline fallback
    const dlSetLines = world.tools().find((t) => t.name === 'dl_set_lines')!;
    await dlSetLines.handler(
      { default_lines: { level_start: ['自定义离线测试发车台词！'] } },
      { role: 'main', log: host.log, callId: 'set_lines_offline' },
    );
    const diskLinesAfterTool = JSON.parse(readFileSync(join(gameDir, 'dl_companion', 'lines.json'), 'utf8')) as {
      default?: { level_start?: string[] };
    };
    expect(diskLinesAfterTool.default?.level_start).toContain('自定义离线测试发车台词！');

    const discovery = JSON.parse(readFileSync(bridgeFile, 'utf8')) as { port: number; token: string };
    const receivedCmds: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${discovery.port}/bridge?token=${discovery.token}`);
    ws.on('message', (buf) => {
      receivedCmds.push(JSON.parse(buf.toString()) as Record<string, unknown>);
    });
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    ws.send(JSON.stringify({ type: 'hello', game: 'dancing-line', version: '0.5.1' }));
    await waitFor(() => receivedCmds.some((m) => m.type === 'request_state'));

    receivedCmds.length = 0;
    ws.send(JSON.stringify({ type: 'ping', ts: 424242 }));
    await waitFor(() => receivedCmds.some((m) => m.type === 'pong'));
    expect(receivedCmds.find((m) => m.type === 'pong')?.ts).toBe(424242);

    // Stopping world sends explicit 'bye' frame before closing so the Mod falls back immediately
    await world.stop();
    await waitFor(() => receivedCmds.some((m) => m.type === 'bye'));
    expect(receivedCmds.find((m) => m.type === 'bye')?.reason).toBe('shutdown');
    ws.close();

    // Restarting World re-syncs saved cue lines back into dl_companion/lines.json on start
    writeFileSync(join(gameDir, 'dl_companion', 'lines.json'), '{"default":{"level_start":["stale"]},"levels":{}}\n');
    const world2 = def.create(ctx);
    await world2.start(host);
    cleanups.push(() => world2.stop());
    const diskLinesResynced = JSON.parse(readFileSync(join(gameDir, 'dl_companion', 'lines.json'), 'utf8')) as {
      default?: { level_start?: string[] };
    };
    expect(diskLinesResynced.default?.level_start).toContain('自定义离线测试发车台词！');
  });

  it('respects cross-world isolation (never reads ctx.botDir) and keeps prompt/tool budgets within standard tier', async () => {
    const { dataDir, pkgDir, gameDir, bridgeFile } = setupTempEnv();
    const { host } = makeHost();
    const def = createDancingLineDefinition({
      extensionDir: pkgDir,
      steamDeps: { readRegSteamPath: async () => null, isGameRunning: async () => false },
    });
    const ctx = makeWorldCtx({
      dataDir,
      packageDir: pkgDir,
      cfgOverrides: { gameDir, bridgeFile },
    });
    Object.defineProperty(ctx, 'botDir', {
      get() {
        throw new Error('Cross-world isolation violation: World must not read ctx.botDir');
      },
    });
    const world = def.create(ctx);
    await world.start(host);
    cleanups.push(() => world.stop());

    const webUi = world.webUi!('zh');
    expect(webUi.panels?.[0]?.getMethods).toContain('state');
    expect(webUi.panels?.[0]?.getMethods).toContain('getPlaybook');
    expect(await webUi.invoke!('control', 'state', [])).toBeTruthy();

    const envPrompt = readFileSync(join(import.meta.dirname, '..', 'src', 'ENV_PROMPT.md'), 'utf8');
    let estTok = 0;
    for (const ch of envPrompt) {
      const cp = ch.codePointAt(0)!;
      const isCjk =
        (cp >= 0x4e00 && cp <= 0x9fff)
        || (cp >= 0x3400 && cp <= 0x4dbf)
        || (cp >= 0x3000 && cp <= 0x303f)
        || (cp >= 0xff00 && cp <= 0xffef)
        || (cp >= 0x2000 && cp <= 0x206f);
      estTok += isCjk ? 0.6 : 0.3;
    }
    expect(Math.ceil(estTok)).toBeLessThanOrEqual(350);

    const tools = world.tools();
    const avgDescLen = tools.reduce((acc, t) => acc + [...t.description].length, 0) / tools.length;
    expect(avgDescLen).toBeLessThanOrEqual(75);
  });
});
