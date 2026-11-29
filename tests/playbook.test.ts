import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PlaybookStore,
  annotateCrashOnPlaybook,
  createPlaybookRevisionRecord,
  formatIntelText,
  formatStepWindow,
  getActiveSteps,
  patchPlaybookRevision,
  renderPlaybookMarkdown,
} from '../src/playbook.ts';
import type { LevelIntelSnapshot } from '../src/protocol.ts';

const cleanups: string[] = [];

afterEach(() => {
  while (cleanups.length > 0) {
    rmSync(cleanups.pop()!, { recursive: true, force: true });
  }
});

function sampleIntel(): LevelIntelSnapshot {
  return {
    level: 'The_Earth_Remix',
    levelTitle: '地球 Color Remix',
    remixTitle: 'Color Remix',
    isRemix: true,
    clicks: 4,
    bursts: 1,
    straights: 1,
    durationSec: 65,
    totalDiamonds: 10,
    clickTimes: [2.1, 21.5, 52.35, 61.2],
    diamondTimes: [21.6],
    checkpoints: [52.29],
    burstRanges: [{ start: 21.0, end: 22.0, count: 2 }],
    straightRanges: [{ start: 25.0, end: 50.0 }],
    capturedAt: 1000,
  };
}

describe('PlaybookStore & mistake trail renderer', () => {
  it('writes draft from intel, records crossed-out mistakes on old revision, and renders patch diff markdown', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dl-pb-'));
    cleanups.push(dir);
    const store = new PlaybookStore(dir);
    const intel = sampleIntel();

    // 1. Draft v1 using reference draft + explicit Pause override
    const v1 = createPlaybookRevisionRecord(null, intel, {
      summary: '初版对照引导谱面，第 53 秒设置休整暂停',
      useReferenceDraft: true,
      overrides: [{ step_id: 3, new_time: 53.0, action: 'pause', note: '存档点休整' }],
    });
    expect(v1.currentRevision).toBe(1);
    expect(getActiveSteps(v1)[1]!.time).toBe(21.5);
    expect(getActiveSteps(v1)[2]!.action).toBe('pause');

    // 2. Crash occurs at 21.55s (33%, WATER) near step #2 (21.50s), with root-cause drift from step #1
    const crashedV1 = annotateCrashOnPlaybook(v1, {
      attempt: 1,
      time: 21.55,
      percent: 33,
      reason: '落水（WATER）',
      killSound: 'WATER',
      rootCauseStepId: 1,
      rootCauseTime: 2.1,
      rootCauseOffset: 0.64,
      rootCauseDtMs: 52,
    });
    expect(crashedV1.revisions[0]!.mistakes).toHaveLength(1);
    expect(crashedV1.revisions[0]!.mistakes[0]!.failedStepId).toBe(2);
    expect(crashedV1.revisions[0]!.mistakes[0]!.rootCauseStepId).toBe(1);

    // 3. Patch only around step #2 -> creates v2, marks v1 obsolete with cross-out mark & highlights v2 edit
    const { record: v2, changedCount } = patchPlaybookRevision(crashedV1, {
      summary: '避开第 1 次尝试在 21.55s 落水：提前 0.14s 点击',
      reason: '33% 水面拐角落水，提前转弯',
      edits: [{ step_id: 2, delta_sec: -0.14 }],
    });
    expect(changedCount).toBe(1);
    expect(v2.currentRevision).toBe(2);
    expect(v2.revisions).toHaveLength(2);
    expect(v2.revisions[0]!.obsolete).toBe(true);
    expect(v2.revisions[0]!.mistakes[0]!.fixedByRevision).toBe(2);
    expect(getActiveSteps(v2)[1]!.time).toBe(21.36);
    expect(getActiveSteps(v2)[1]!.prevTime).toBe(21.5);

    const saved = await store.save(v2);
    const mdPath = store.listSummaries()[0]!.filePath!;
    expect(existsSync(mdPath)).toBe(true);
    const mdText = readFileSync(mdPath, 'utf8');
    expect(mdText).toContain('《地球 Color Remix》伴侣通关秘籍');
    expect(mdText).toContain('存档点 #1（Revive 重回轴点 @ 52.29s）');
    expect(mdText).toContain('21.50s → 21.36s');
    expect(mdText).toContain('~~[21.50s] Tap');
    expect(mdText).toContain('❌ **第1次在此翻车 @ 21.55s (落水（WATER）)**');

    const intelText = formatIntelText(
      {
        ...intel,
        levelSpeed: 0.913,
        guidePoints: 180,
        guideBreakCount: 1,
        guideBreaks: [{ idx: 2, time: 52.35, dy: 4.5, dist: 16.0 }],
      },
      saved,
      1,
      30,
      52.35,
      3,
    );
    expect(intelText).toContain('Color Remix');
    expect(intelText).toContain('0.913x');
    expect(intelText).toContain('180');
    expect(intelText).toContain('坐标断裂1处');
    expect(intelText).toContain('#1@52.29s');
    expect(intelText).toContain('局部拍点');
    expect(intelText).not.toContain('#1=2.100s');
    expect(formatStepWindow(getActiveSteps(saved), 21.4, 3, 2, 10)).toContain('#2=21.360s');
    expect(mdText).toContain('首偏根因 #1');
    expect(renderPlaybookMarkdown(saved)).toContain('Pause');
    expect(basename(store.directory)).toBe('dancingline-playbooks');
  });

  it('migrates legacy unprefixed dataDir/playbooks into dancingline-playbooks on load', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dl-pb-mig-'));
    cleanups.push(dir);
    const legacyDir = join(dir, 'playbooks');
    mkdirSync(legacyDir, { recursive: true });
    const draft = createPlaybookRevisionRecord(null, sampleIntel(), { summary: 'legacy' });
    writeFileSync(join(legacyDir, 'The_Earth_Remix.json'), JSON.stringify(draft), 'utf8');

    const store = new PlaybookStore(dir);
    const loaded = await store.get('The_Earth_Remix');
    expect(loaded).not.toBeNull();
    expect(loaded!.level).toBe('The_Earth_Remix');
    expect(existsSync(join(dir, 'dancingline-playbooks', 'The_Earth_Remix.json'))).toBe(true);
  });
});
