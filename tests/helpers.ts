import type { CognitionRequest, EventEnvelope, WorldHost } from 'cortico/core/types.ts';
import type { WorldContext } from 'cortico/world.ts';
import { dancingLineDefaults, type DancingLineConfig } from '../src/config.ts';

export interface RecordedEvent {
  type: string;
  ts?: string;
  senderKey?: string;
  text: string;
  trigger?: string;
  meta?: Record<string, unknown>;
}

export function makeHost(opts: {
  cognitionReply?: { text: string } | { error: string };
} = {}) {
  const events: RecordedEvent[] = [];
  const briefs: CognitionRequest[] = [];
  let cursor = 0;

  const host = {
    pushEvent: async (
      event: { type: string; ts?: string; senderKey?: string; text: string; meta?: Record<string, unknown> },
      pushOpts?: { trigger?: string },
    ) => {
      events.push({
        type: event.type,
        ts: event.ts,
        senderKey: event.senderKey,
        text: event.text,
        trigger: pushOpts?.trigger,
        meta: event.meta,
      });
      cursor += 1;
      return { ...event, cursor, origin: 'external' } as EventEnvelope;
    },
    pushDeferred: () => undefined,
    store: {
      get: () => undefined,
      latestCursor: () => cursor,
      range: () => [],
      around: () => [],
      grep: () => [],
    },
    modelFacts: { accepts: false },
    blob: () => null,
    reportUsage: () => undefined,
    ...(opts.cognitionReply
      ? {
          cognition: {
            request: async (req: CognitionRequest) => {
              briefs.push(req);
              return opts.cognitionReply!;
            },
          },
        }
      : {}),
    log: {
      trace: () => undefined,
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
      emit: () => undefined,
      child: () => host.log,
    },
  } as unknown as WorldHost;

  return { host, events, briefs };
}

export function makeWorldCtx(opts: {
  dataDir: string;
  packageDir: string;
  cfgOverrides?: Partial<DancingLineConfig>;
}): WorldContext<DancingLineConfig> {
  const cfg: DancingLineConfig = {
    ...dancingLineDefaults(),
    enabled: true,
    ...opts.cfgOverrides,
  };

  return {
    id: 'dancingline',
    cfg,
    timezone: 'Asia/Shanghai',
    botName: '云洄',
    botDir: opts.dataDir,
    packageDir: opts.packageDir,
    dataDir: opts.dataDir,
    repoRoot: opts.packageDir,
    secret: () => '',
    storeSecret: () => undefined,
    persist: (patch) => {
      Object.assign(cfg, patch);
    },
    restart: async () => undefined,
  };
}

export async function waitFor(check: () => boolean, timeoutMs = 4000, label = 'condition'): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${label}`);
}
