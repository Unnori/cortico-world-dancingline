import type { WorldDefinition } from 'cortico/world.ts';
import { dancingLineDefaults, type DancingLineConfig } from './config.ts';
import {
  DancingLineWorld,
  DL_DESCRIBE_EVENTS,
  DL_DESCRIBE_TOOLS,
  type DancingLineWorldDeps,
} from './world.ts';

export function createDancingLineDefinition(deps: DancingLineWorldDeps = {}): WorldDefinition<DancingLineConfig> {
  return {
    id: 'dancingline',
    label: '跳舞的线',
    defaults: dancingLineDefaults,
    create: (ctx) => new DancingLineWorld(ctx, deps),
    describe: {
      tools: DL_DESCRIBE_TOOLS,
      events: DL_DESCRIBE_EVENTS,
    },
  };
}

export const dancingLineWorld = createDancingLineDefinition();
