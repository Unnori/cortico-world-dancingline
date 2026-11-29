import { existsSync, mkdirSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  LevelIntelSnapshot,
  PlaybookAction,
  PlaybookMistakeRecord,
  PlaybookRecord,
  PlaybookRevision,
  PlaybookStep,
  PlaybookSummary,
} from './protocol.ts';

const MAX_REVISIONS_KEPT = 12;

export function sanitizeLevelFileKey(level: string): string {
  const cleaned = level
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/\s+/g, '_');
  return cleaned || 'unknown_level';
}

export function playbookJsonPath(playbooksDir: string, level: string): string {
  return join(playbooksDir, `${sanitizeLevelFileKey(level)}.json`);
}

export function playbookMarkdownPath(playbooksDir: string, level: string): string {
  return join(playbooksDir, `${sanitizeLevelFileKey(level)}.md`);
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function formatTime(sec: number): string {
  return `${sec.toFixed(2)}s`;
}

export function buildDraftStepsFromIntel(intel: LevelIntelSnapshot): PlaybookStep[] {
  const steps: PlaybookStep[] = [];
  const clicks = [...(intel.clickTimes ?? [])].filter((t) => Number.isFinite(t) && t >= 0).sort((a, b) => a - b);
  const diaTimes = [...(intel.diamondTimes ?? [])].sort((a, b) => a - b);
  const checkpoints = [...(intel.checkpoints ?? [])].sort((a, b) => a - b);
  const bursts = intel.burstRanges ?? [];
  const straights = intel.straightRanges ?? [];

  for (let i = 0; i < clicks.length; i += 1) {
    const t = round3(clicks[i]!);
    const tags: string[] = [];

    const cpIdx = checkpoints.findIndex((cp) => Math.abs(cp - t) <= 0.65);
    if (cpIdx >= 0) tags.push(`存档点#${cpIdx + 1}`);

    const diaIdx = diaTimes.findIndex((dt) => Math.abs(dt - t) <= 0.45);
    if (diaIdx >= 0) tags.push(`靠近钻石#${diaIdx + 1}`);

    const burst = bursts.find((b) => t >= b.start - 0.12 && t <= b.end + 0.12);
    if (burst && Math.abs(t - burst.start) <= 0.18) {
      tags.push(`连点段(${burst.count}拍)起拍`);
    } else if (!burst) {
      const straight = straights.find((s) => Math.abs(t - s.end) <= 0.25);
      if (straight) tags.push('长直道末转向');
    }

    steps.push({
      id: i + 1,
      time: t,
      action: 'tap',
      ...(tags.length > 0 ? { note: tags.join(' / ') } : {}),
    });
  }
  return steps;
}

export interface StepOverrideInput {
  step_id?: number;
  target_time?: number;
  new_time?: number;
  delta_sec?: number;
  action?: PlaybookAction;
  note?: string;
}

export interface CreatePlaybookOptions {
  author?: 'pet' | 'auto_draft' | 'patch';
  summary: string;
  useReferenceDraft?: boolean;
  overrides?: StepOverrideInput[];
  steps?: Array<{ time: number; action?: PlaybookAction; note?: string }>;
}

export function normalizeCustomSteps(
  rawSteps: Array<{ time: number; action?: PlaybookAction; note?: string }>,
): PlaybookStep[] {
  const cleaned = rawSteps
    .filter((s) => Number.isFinite(s.time) && s.time >= 0)
    .map((s) => ({
      time: round3(s.time),
      action: (s.action === 'pause' ? 'pause' : 'tap') as PlaybookAction,
      ...(typeof s.note === 'string' && s.note.trim() ? { note: s.note.trim() } : {}),
    }))
    .sort((a, b) => a.time - b.time);

  return cleaned.map((s, idx) => ({
    id: idx + 1,
    ...s,
  }));
}

export function applyStepOverrides(
  baseSteps: PlaybookStep[],
  edits: StepOverrideInput[],
  opts?: { insertSteps?: Array<{ time: number; action?: PlaybookAction; note?: string }>; removeStepIds?: number[]; editReason?: string },
): { steps: PlaybookStep[]; changedCount: number; editedDescriptions: string[] } {
  const removeSet = new Set(opts?.removeStepIds ?? []);
  const cloned: PlaybookStep[] = baseSteps
    .filter((s) => !removeSet.has(s.id))
    .map((s) => ({ ...s, prevTime: undefined, editedNote: undefined }));

  const descriptions: string[] = [];
  let changed = removeSet.size;
  if (removeSet.size > 0) {
    descriptions.push(`删去步骤 #${[...removeSet].join(', #')}`);
  }

  for (const edit of edits) {
    let idx = -1;
    if (typeof edit.step_id === 'number' && Number.isFinite(edit.step_id)) {
      idx = cloned.findIndex((s) => s.id === edit.step_id);
    }
    if (idx < 0 && typeof edit.target_time === 'number' && Number.isFinite(edit.target_time)) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < cloned.length; i += 1) {
        const d = Math.abs(cloned[i]!.time - edit.target_time);
        if (d < bestDist && d <= 2.5) {
          bestDist = d;
          idx = i;
        }
      }
    }
    if (idx < 0) continue;

    const target = cloned[idx]!;
    const oldTime = target.time;
    const oldAction = target.action;
    let nextTime = oldTime;
    if (typeof edit.new_time === 'number' && Number.isFinite(edit.new_time) && edit.new_time >= 0) {
      nextTime = round3(edit.new_time);
    } else if (typeof edit.delta_sec === 'number' && Number.isFinite(edit.delta_sec)) {
      nextTime = round3(Math.max(0, oldTime + edit.delta_sec));
    }
    const nextAction: PlaybookAction =
      edit.action === 'pause' || edit.action === 'tap' ? edit.action : oldAction;

    const editTag =
      edit.note?.trim() ||
      opts?.editReason?.trim() ||
      (nextTime !== oldTime
        ? `从 ${formatTime(oldTime)} 调整至 ${formatTime(nextTime)}`
        : nextAction !== oldAction
          ? `动作改为 ${nextAction}`
          : '已调整');

    if (nextTime !== oldTime) {
      target.prevTime = oldTime;
    }
    target.time = nextTime;
    target.action = nextAction;
    if (typeof edit.note === 'string' && edit.note.trim()) {
      target.note = edit.note.trim();
    }
    target.editedNote = `原 ${formatTime(oldTime)} → ${formatTime(nextTime)}（${editTag}）`;
    changed += 1;
    descriptions.push(`#${target.id}: ${formatTime(oldTime)} → ${formatTime(nextTime)} (${editTag})`);
  }

  for (const ins of opts?.insertSteps ?? []) {
    if (!Number.isFinite(ins.time) || ins.time < 0) continue;
    const t = round3(ins.time);
    cloned.push({
      id: 0,
      time: t,
      action: ins.action === 'pause' ? 'pause' : 'tap',
      ...(ins.note?.trim() ? { note: ins.note.trim() } : {}),
      editedNote: `新增于 ${formatTime(t)}${ins.note?.trim() ? `（${ins.note.trim()}）` : ''}`,
    });
    changed += 1;
    descriptions.push(`新增 ${formatTime(t)}`);
  }

  cloned.sort((a, b) => a.time - b.time);
  const reindexed = cloned.map((s, idx) => ({
    ...s,
    id: idx + 1,
  }));

  return { steps: reindexed, changedCount: changed, editedDescriptions: descriptions };
}

export function findNearestStepForCrash(steps: PlaybookStep[], crashTime: number): PlaybookStep | undefined {
  if (steps.length === 0) return undefined;
  let bestBefore: PlaybookStep | undefined;
  let bestBeforeDist = Number.POSITIVE_INFINITY;
  let bestAny: PlaybookStep | undefined;
  let bestAnyDist = Number.POSITIVE_INFINITY;

  for (const s of steps) {
    const absD = Math.abs(s.time - crashTime);
    if (absD < bestAnyDist) {
      bestAnyDist = absD;
      bestAny = s;
    }
    if (s.time <= crashTime + 0.12) {
      const d = crashTime + 0.12 - s.time;
      if (d < bestBeforeDist) {
        bestBeforeDist = d;
        bestBefore = s;
      }
    }
  }
  return bestBefore ?? bestAny;
}

export function createPlaybookRevisionRecord(
  existing: PlaybookRecord | null,
  intel: LevelIntelSnapshot,
  opts: CreatePlaybookOptions,
): PlaybookRecord {
  const baseSteps =
    opts.useReferenceDraft || !opts.steps || opts.steps.length === 0
      ? buildDraftStepsFromIntel(intel)
      : normalizeCustomSteps(opts.steps);

  const { steps } =
    opts.overrides && opts.overrides.length > 0
      ? applyStepOverrides(baseSteps, opts.overrides, { editReason: opts.summary })
      : { steps: baseSteps };

  const now = Date.now();
  const nextRevNum = existing ? existing.currentRevision + 1 : 1;
  const oldRevs = (existing?.revisions ?? []).map((r) => ({ ...r, obsolete: true }));

  const newRev: PlaybookRevision = {
    revision: nextRevNum,
    createdAt: now,
    author: opts.author ?? (opts.useReferenceDraft ? 'auto_draft' : 'pet'),
    summary: opts.summary.trim() || `第 ${nextRevNum} 版秘籍（共 ${steps.length} 拍）`,
    steps,
    mistakes: [],
    obsolete: false,
  };

  const keptRevs = [...oldRevs, newRev].slice(-MAX_REVISIONS_KEPT);
  return {
    level: intel.level,
    levelTitle: intel.levelTitle || existing?.levelTitle || intel.level,
    durationSec: intel.durationSec || existing?.durationSec || (steps.at(-1)?.time ?? 0),
    totalDiamonds: intel.totalDiamonds || existing?.totalDiamonds || 0,
    checkpoints: intel.checkpoints.length > 0 ? [...intel.checkpoints] : (existing?.checkpoints ?? []),
    currentRevision: nextRevNum,
    revisions: keptRevs,
    mistakes: [...(existing?.mistakes ?? [])],
    ...(existing?.clearedWithRevision ? { clearedWithRevision: existing.clearedWithRevision } : {}),
    updatedAt: now,
  };
}

export function annotateCrashOnPlaybook(
  record: PlaybookRecord,
  crash: {
    attempt: number;
    time: number;
    percent: number;
    reason: string;
    killSound?: string;
    rootCauseStepId?: number;
    rootCauseTime?: number;
    rootCauseOffset?: number;
    rootCauseDtMs?: number;
  },
): PlaybookRecord {
  const revIdx = record.revisions.findIndex((r) => r.revision === record.currentRevision);
  if (revIdx < 0) return record;
  const curRev = record.revisions[revIdx]!;
  const nearest = findNearestStepForCrash(curRev.steps, crash.time);
  const mistake: PlaybookMistakeRecord = {
    attempt: crash.attempt,
    revision: curRev.revision,
    time: round3(crash.time),
    percent: crash.percent,
    reason: crash.reason,
    ...(crash.killSound ? { killSound: crash.killSound } : {}),
    ...(nearest ? { failedStepId: nearest.id, failedStepTime: nearest.time } : {}),
    ...(crash.rootCauseStepId !== undefined ? { rootCauseStepId: crash.rootCauseStepId } : {}),
    ...(crash.rootCauseTime !== undefined ? { rootCauseTime: round3(crash.rootCauseTime) } : {}),
    ...(crash.rootCauseOffset !== undefined ? { rootCauseOffset: crash.rootCauseOffset } : {}),
    ...(crash.rootCauseDtMs !== undefined ? { rootCauseDtMs: Math.round(crash.rootCauseDtMs) } : {}),
    ts: Date.now(),
  };

  const dup = curRev.mistakes.some(
    (m) => m.attempt === mistake.attempt && Math.abs(m.time - mistake.time) <= 0.15,
  );
  if (dup) return record;

  const updatedRevs = record.revisions.map((r, i) =>
    i === revIdx ? { ...r, mistakes: [...r.mistakes, mistake] } : r,
  );
  return {
    ...record,
    revisions: updatedRevs,
    mistakes: [...record.mistakes, mistake].slice(-40),
    updatedAt: Date.now(),
  };
}

export function patchPlaybookRevision(
  record: PlaybookRecord,
  params: {
    summary: string;
    reason?: string;
    edits?: StepOverrideInput[];
    insertSteps?: Array<{ time: number; action?: PlaybookAction; note?: string }>;
    removeStepIds?: number[];
  },
): { record: PlaybookRecord; changedCount: number; descriptions: string[] } {
  const curRev =
    record.revisions.find((r) => r.revision === record.currentRevision) ?? record.revisions.at(-1);
  if (!curRev) {
    throw new Error(`关卡 ${record.level} 尚无现成秘籍版本，请先调用 dl_write_playbook 创建初版秘籍。`);
  }

  const nextRevNum = record.currentRevision + 1;
  const { steps, changedCount, editedDescriptions } = applyStepOverrides(
    curRev.steps,
    params.edits ?? [],
    {
      insertSteps: params.insertSteps,
      removeStepIds: params.removeStepIds,
      editReason: params.reason || params.summary,
    },
  );

  const now = Date.now();
  const updatedOldRevs = record.revisions.map((r) => {
    if (r.revision !== curRev.revision) {
      return { ...r, obsolete: true };
    }
    return {
      ...r,
      obsolete: true,
      mistakes: r.mistakes.map((m) => (m.fixedByRevision ? m : { ...m, fixedByRevision: nextRevNum })),
    };
  });

  const newRev: PlaybookRevision = {
    revision: nextRevNum,
    createdAt: now,
    author: 'patch',
    summary: params.summary.trim() || `v${nextRevNum} 局部修正（改动 ${changedCount} 处）`,
    steps,
    mistakes: [],
    obsolete: false,
  };

  const keptRevs = [...updatedOldRevs, newRev].slice(-MAX_REVISIONS_KEPT);
  const updatedAllMistakes = record.mistakes.map((m) =>
    m.revision === curRev.revision && !m.fixedByRevision ? { ...m, fixedByRevision: nextRevNum } : m,
  );

  return {
    record: {
      ...record,
      currentRevision: nextRevNum,
      revisions: keptRevs,
      mistakes: updatedAllMistakes,
      updatedAt: now,
    },
    changedCount,
    descriptions: editedDescriptions,
  };
}

export function renderPlaybookMarkdown(record: PlaybookRecord): string {
  const lines: string[] = [];
  lines.push(`# 《${record.levelTitle}》伴侣通关秘籍`);
  lines.push('');
  lines.push(
    `> 关卡键：\`${record.level}\` · 当前生效版本：**v${record.currentRevision}** · 总时长：${record.durationSec.toFixed(1)}s · 钻石：${record.totalDiamonds} · 复活点：${
      record.checkpoints.length > 0 ? record.checkpoints.map((c, i) => `#${i + 1}@${c.toFixed(2)}s`).join(' / ') : '无'
    }` + (record.clearedWithRevision ? ` · **已使用 v${record.clearedWithRevision} 通关！**` : ''),
  );
  lines.push('');

  const curRev =
    record.revisions.find((r) => r.revision === record.currentRevision) ?? record.revisions.at(-1);
  if (curRev) {
    lines.push(`## 最新版秘籍 · v${curRev.revision}（共 ${curRev.steps.length} 拍）`);
    lines.push(`> 修订说明：${curRev.summary}`);
    lines.push('');

    const cpSorted = [...record.checkpoints].sort((a, b) => a - b);
    let nextCpIdx = 0;
    for (const step of curRev.steps) {
      while (nextCpIdx < cpSorted.length && step.time >= cpSorted[nextCpIdx]!) {
        lines.push(`- **━━ 存档点 #${nextCpIdx + 1}（Revive 重回轴点 @ ${cpSorted[nextCpIdx]!.toFixed(2)}s）━━**`);
        nextCpIdx += 1;
      }
      const actionBadge = step.action === 'pause' ? '⏸️ 暂停 (Pause)' : '👆 点击 (Tap)';
      const notePart = step.note ? ` — ${step.note}` : '';
      const editPart = step.editedNote ? ` **✏️ [${step.editedNote}]**` : '';
      lines.push(`${step.id}. \`[${formatTime(step.time)}]\` ${actionBadge}${notePart}${editPart}`);
    }
    lines.push('');
  }

  const archived = record.revisions.filter((r) => r.revision !== record.currentRevision).reverse();
  if (archived.length > 0) {
    lines.push('## 试错留痕与旧版秘籍（已废弃对照）');
    lines.push('');
    for (const rev of archived) {
      const mList = rev.mistakes;
      const statusText =
        mList.length > 0
          ? `发现 ${mList.length} 处失误${mList[0]?.fixedByRevision ? ` → 已在 v${mList[0].fixedByRevision} 修正` : ''}`
          : '已由新版覆盖';
      lines.push(`### ❌ v${rev.revision}（已废弃 · ${statusText}）`);
      lines.push(`> 当时说明：${rev.summary}`);
      if (mList.length > 0) {
        for (const m of mList) {
          const rootPart = m.rootCauseStepId
            ? `；首偏根因 #${m.rootCauseStepId}${m.rootCauseTime !== undefined ? ` @ ${formatTime(m.rootCauseTime)}` : ''}${
                m.rootCauseOffset !== undefined ? `（侧偏 ${m.rootCauseOffset.toFixed(2)}u` : ''
              }${m.rootCauseDtMs !== undefined ? `, 时差 ${m.rootCauseDtMs >= 0 ? '+' : ''}${Math.round(m.rootCauseDtMs)}ms` : ''}${
                m.rootCauseOffset !== undefined ? '）' : ''
              }`
            : '';
          lines.push(
            `- ✗ **第 ${m.attempt} 次尝试在 \`${formatTime(m.time)}\` (${m.percent}%) 失误**：${m.reason}${
              m.failedStepId ? `（靠近步骤 #${m.failedStepId} @ ${formatTime(m.failedStepTime ?? m.time)}${rootPart}）` : rootPart ? `（${rootPart.slice(1)}）` : ''
            }`,
          );
        }
      }
      lines.push('');

      // Show key steps from old revision (all failed/root-cause/nearby steps + surrounding context) so markdown stays crisp
      const highlightIds = new Set<number>();
      for (const m of mList) {
        if (m.failedStepId) {
          for (let d = -2; d <= 2; d += 1) highlightIds.add(m.failedStepId + d);
        }
        if (m.rootCauseStepId) {
          for (let d = -1; d <= 1; d += 1) highlightIds.add(m.rootCauseStepId + d);
        }
      }
      const stepsToShow =
        highlightIds.size > 0 ? rev.steps.filter((s) => highlightIds.has(s.id)) : rev.steps.slice(0, 12);
      for (const step of stepsToShow) {
        const crashOnThis = mList.find((m) => m.failedStepId === step.id);
        if (crashOnThis) {
          lines.push(
            `${step.id}. ~~[${formatTime(step.time)}] ${step.action === 'pause' ? 'Pause' : 'Tap'}${step.note ? ` (${step.note})` : ''}~~ ❌ **第${crashOnThis.attempt}次在此翻车 @ ${formatTime(crashOnThis.time)} (${crashOnThis.reason})**`,
          );
        } else {
          lines.push(`${step.id}. \`[${formatTime(step.time)}]\` ${step.action === 'pause' ? 'Pause' : 'Tap'}${step.note ? ` — ${step.note}` : ''}`);
        }
      }
      if (highlightIds.size > 0 && stepsToShow.length < rev.steps.length) {
        lines.push(`*(其余 ${rev.steps.length - stepsToShow.length} 个未报错拍点已折叠，完整时间轴见同名 JSON)*`);
      }
      lines.push('');
    }
  }

  return `${lines.join('\n')}\n`;
}

export class PlaybookStore {
  private readonly dir: string;
  private readonly legacyDir: string;
  private cache = new Map<string, PlaybookRecord>();
  private loadedAll = false;

  constructor(dataDir: string) {
    this.dir = join(dataDir, 'dancingline-playbooks');
    this.legacyDir = join(dataDir, 'playbooks');
  }

  get directory(): string {
    return this.dir;
  }

  async ensureLoaded(): Promise<void> {
    if (this.loadedAll) return;
    this.loadedAll = true;
    await mkdir(this.dir, { recursive: true });
    const loadFromDir = async (sourceDir: string, migrateToPrimary: boolean) => {
      const entries = await readdir(sourceDir, { withFileTypes: true }).catch(() => []);
      for (const ent of entries) {
        if (!ent.isFile() || !ent.name.endsWith('.json')) continue;
        try {
          const raw = await readFile(join(sourceDir, ent.name), 'utf8');
          const parsed = JSON.parse(raw) as PlaybookRecord;
          if (parsed && typeof parsed.level === 'string' && Array.isArray(parsed.revisions)) {
            if (!this.cache.has(parsed.level)) {
              this.cache.set(parsed.level, parsed);
              if (migrateToPrimary) {
                await writeFile(playbookJsonPath(this.dir, parsed.level), `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
                await writeFile(playbookMarkdownPath(this.dir, parsed.level), renderPlaybookMarkdown(parsed), 'utf8');
              }
            }
          }
        } catch {
          // Ignore malformed file
        }
      }
    };
    await loadFromDir(this.dir, false);
    if (existsSync(this.legacyDir)) {
      await loadFromDir(this.legacyDir, true);
    }
  }

  async clearAll(): Promise<number> {
    await this.ensureLoaded();
    const count = this.cache.size;
    this.cache.clear();
    await rm(this.dir, { recursive: true, force: true }).catch(() => undefined);
    await rm(this.legacyDir, { recursive: true, force: true }).catch(() => undefined);
    this.loadedAll = false;
    return count;
  }

  async get(level: string): Promise<PlaybookRecord | null> {
    await this.ensureLoaded();
    return this.cache.get(level) ?? null;
  }

  async save(record: PlaybookRecord): Promise<PlaybookRecord> {
    await this.ensureLoaded();
    await mkdir(this.dir, { recursive: true });
    this.cache.set(record.level, record);
    const jsonPath = playbookJsonPath(this.dir, record.level);
    const mdPath = playbookMarkdownPath(this.dir, record.level);
    await writeFile(jsonPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    await writeFile(mdPath, renderPlaybookMarkdown(record), 'utf8');
    return record;
  }

  listSummaries(): PlaybookSummary[] {
    return [...this.cache.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => {
        const curRev = r.revisions.find((v) => v.revision === r.currentRevision) ?? r.revisions.at(-1);
        return {
          level: r.level,
          levelTitle: r.levelTitle,
          currentRevision: r.currentRevision,
          stepCount: curRev?.steps.length ?? 0,
          mistakeCount: r.mistakes.length,
          cleared: Boolean(r.clearedWithRevision),
          updatedAt: r.updatedAt,
          filePath: playbookMarkdownPath(this.dir, r.level),
        };
      });
  }
}

export function getActiveSteps(record: PlaybookRecord | null): PlaybookStep[] {
  if (!record) return [];
  const cur = record.revisions.find((r) => r.revision === record.currentRevision) ?? record.revisions.at(-1);
  return cur?.steps ?? [];
}

export function formatStepWindow(
  steps: PlaybookStep[],
  centerTime: number,
  beforeSec = 3.5,
  afterSec = 1.5,
  maxSteps = 12,
): string {
  if (steps.length === 0) return '';
  const minT = Math.max(0, centerTime - beforeSec);
  const maxT = centerTime + afterSec;
  let inWin = steps.filter((s) => s.time >= minT && s.time <= maxT);
  if (inWin.length === 0) {
    const nearest = findNearestStepForCrash(steps, centerTime);
    if (!nearest) return '';
    const idx = steps.findIndex((s) => s.id === nearest.id);
    inWin = steps.slice(Math.max(0, idx - 3), Math.min(steps.length, idx + 4));
  } else if (inWin.length > maxSteps) {
    let centerIdx = 0;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (let i = 0; i < inWin.length; i += 1) {
      const diff = Math.abs(inWin[i]!.time - centerTime);
      if (diff < bestDiff) {
        bestDiff = diff;
        centerIdx = i;
      }
    }
    const half = Math.floor(maxSteps / 2);
    const start = Math.max(0, Math.min(inWin.length - maxSteps, centerIdx - half));
    inWin = inWin.slice(start, start + maxSteps);
  }
  const body = inWin
    .map((s) => `#${s.id}=${s.time.toFixed(3)}s${s.action === 'pause' ? '(P)' : ''}`)
    .join(',');
  return `窗口[${inWin[0]!.time.toFixed(2)}~${inWin.at(-1)!.time.toFixed(2)}s]: ${body}`;
}

export function formatIntelText(
  intel: LevelIntelSnapshot,
  existing: PlaybookRecord | null,
  rangeStart = 1,
  rangeLimit = 30,
  centerTime?: number,
  windowSec = 5,
): string {
  const lines: string[] = [];
  const remix = intel.remixTitle ? ` [${intel.remixTitle}]` : '';
  const spd = intel.levelSpeed && Math.abs(intel.levelSpeed - 1) > 0.005 ? ` · ${intel.levelSpeed.toFixed(3)}x` : '';
  const guide = intel.guidePoints !== undefined ? ` · 引导线${intel.guidePoints}点` : '';
  const brk = intel.guideBreakCount ? ` · 坐标断裂${intel.guideBreakCount}处` : '';
  const cps = intel.checkpoints.length > 0 ? intel.checkpoints.map((c, i) => `#${i + 1}@${c.toFixed(2)}s`).join(',') : '无';
  lines.push(`《${intel.levelTitle}》(${intel.level})${remix} | ${intel.durationSec.toFixed(1)}s${spd} · ${intel.clicks}拍${guide}${brk} · ${intel.totalDiamonds}钻 · 存档:${cps}`);
  if (intel.diamondTimes.length > 0) {
    lines.push(`钻:${intel.diamondTimes.map((t, i) => `#${i + 1}@${t.toFixed(2)}s`).join(',')}`);
  }
  if (intel.burstRanges.length > 0) {
    lines.push(`连点:${intel.burstRanges.slice(0, 12).map((b) => `${b.start.toFixed(1)}~${b.end.toFixed(1)}s(${b.count})`).join(' ')}`);
  }
  if (intel.guideBreaks && intel.guideBreaks.length > 0) {
    lines.push(`断裂点:${intel.guideBreaks.slice(0, 8).map((b) => `#${b.idx + 1}@${b.time.toFixed(2)}s(dy=${b.dy.toFixed(1)},d=${b.dist.toFixed(1)})`).join(' ')}`);
  }
  if (existing) {
    const steps = getActiveSteps(existing);
    lines.push(`本地秘籍:v${existing.currentRevision}(${steps.length}拍/错${existing.mistakes.length}${existing.clearedWithRevision ? `/曾通v${existing.clearedWithRevision}` : ''})`);
  }

  if (typeof centerTime === 'number' && Number.isFinite(centerTime)) {
    const minT = Math.max(0, centerTime - Math.max(1, windowSec));
    const maxT = centerTime + Math.max(1, windowSec);
    const items: string[] = [];
    for (let i = 0; i < intel.clickTimes.length; i += 1) {
      const t = intel.clickTimes[i]!;
      if (t >= minT && t <= maxT) {
        items.push(`#${i + 1}=${t.toFixed(3)}s`);
      }
    }
    lines.push(`局部拍点[${minT.toFixed(1)}~${maxT.toFixed(1)}s]: ${items.length > 0 ? items.slice(0, 40).join(',') : '(无)'}`);
    return lines.join('\n');
  }

  const startIdx = Math.max(0, rangeStart - 1);
  const limit = Math.min(80, Math.max(10, rangeLimit));
  const slice = intel.clickTimes.slice(startIdx, startIdx + limit);
  lines.push(`拍点[${startIdx + 1}..${startIdx + slice.length}/${intel.clickTimes.length}]: ${slice.map((t, i) => `#${startIdx + i + 1}=${t.toFixed(3)}s`).join(',')}`);
  if (startIdx + slice.length < intel.clickTimes.length) {
    lines.push(`(未完可用 center_time 精准查局部或 start_step=${startIdx + slice.length + 1}，常规运行无需全扫)`);
  }
  return lines.join('\n');
}
