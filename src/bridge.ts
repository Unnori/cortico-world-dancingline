import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server, type IncomingMessage } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  CompanionMood,
  ExecControlAction,
  GameStateSnapshot,
  LevelCatalogEntry,
  LineBank,
  ModConfigPatch,
  ModEventMessage,
  ModInboundMessage,
  OutboundCommand,
  PlaybookAction,
} from './protocol.ts';

export function defaultBridgeFilePath(): string {
  const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
  return join(localAppData, 'Coopanion', 'dancingline-bridge.json');
}

export interface BridgeHandlers {
  onHello: (version: string, game: string) => void;
  onState: (state: GameStateSnapshot) => void;
  onCatalog?: (levels: LevelCatalogEntry[]) => void;
  onEvent: (event: ModEventMessage) => void;
  onDisconnect: () => void;
  log?: (msg: string) => void;
}

export class DancingLineBridgeServer {
  readonly discoveryFile: string;
  private readonly token: string;
  private readonly handlers: BridgeHandlers;

  private httpServer: Server | null = null;
  private wss: WebSocketServer | null = null;
  private socket: WebSocket | null = null;
  private alive = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private port = 0;
  private wroteDiscovery = false;

  constructor(discoveryFile: string, handlers: BridgeHandlers) {
    this.discoveryFile = discoveryFile.trim() || defaultBridgeFilePath();
    this.token = randomBytes(16).toString('hex');
    this.handlers = handlers;
  }

  get connected(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  get listenPort(): number {
    return this.port;
  }

  async start(): Promise<void> {
    if (this.httpServer) return;

    this.wss = new WebSocketServer({ noServer: true });
    this.httpServer = createServer((_req, res) => {
      res.statusCode = 404;
      res.end('Dancing Line Companion Bridge (WebSocket /bridge only)\n');
    });

    this.httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/bridge') {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const reqToken = url.searchParams.get('token') ?? '';
      if (reqToken !== this.token) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss?.handleUpgrade(req, socket, head, (ws) => {
        this.attachClient(ws);
      });
    });

    await new Promise<void>((resolve, reject) => {
      const server = this.httpServer!;
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        const addr = server.address();
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });

    await this.writeDiscovery();

    this.pingTimer = setInterval(() => {
      const ws = this.socket;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (!this.alive) {
        this.handlers.log?.('bridge keepalive timeout, closing stale socket');
        ws.terminate();
        return;
      }
      this.alive = false;
      ws.ping();
    }, 4_000);
    this.pingTimer.unref();

    this.handlers.log?.(`bridge listening on 127.0.0.1:${this.port}`);
  }

  private async writeDiscovery(): Promise<void> {
    await mkdir(dirname(this.discoveryFile), { recursive: true });
    const payload = {
      port: this.port,
      token: this.token,
      pid: process.pid,
      updatedAt: Date.now(),
    };
    await writeFile(this.discoveryFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    this.wroteDiscovery = true;
  }

  private attachClient(ws: WebSocket): void {
    const prev = this.socket;
    if (prev && prev !== ws) {
      this.socket = null;
      try {
        prev.close(1000, 'replaced');
      } catch {
        // ignore
      }
    }

    this.socket = ws;
    this.alive = true;

    ws.on('pong', () => {
      if (this.socket === ws) this.alive = true;
    });

    ws.on('message', (data) => {
      if (this.socket !== ws) return;
      this.alive = true;
      const text = typeof data === 'string' ? data : data.toString('utf8');
      let parsed: ModInboundMessage | null = null;
      try {
        parsed = JSON.parse(text) as ModInboundMessage;
      } catch {
        this.handlers.log?.(`ignored non-JSON frame (${text.slice(0, 80)})`);
        return;
      }
      if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') return;
      if (parsed.type === 'hello') {
        this.handlers.onHello(parsed.version ?? 'unknown', parsed.game ?? 'dancing-line');
      } else if (parsed.type === 'ping') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pong', ...(typeof parsed.ts === 'number' ? { ts: parsed.ts } : {}) }));
        }
      } else if (parsed.type === 'state') {
        const { type: _t, ...snapshot } = parsed;
        this.handlers.onState(snapshot);
      } else if (parsed.type === 'level.catalog') {
        this.handlers.onCatalog?.(Array.isArray(parsed.levels) ? parsed.levels : []);
      } else {
        this.handlers.onEvent(parsed as ModEventMessage);
      }
    });

    ws.on('close', () => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.handlers.onDisconnect();
    });

    ws.on('error', (err) => {
      this.handlers.log?.(`ws error: ${err.message}`);
    });
  }

  send(cmd: OutboundCommand): boolean {
    const ws = this.socket;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(cmd));
    return true;
  }

  sendSay(text: string, opts: { durationSec?: number; mood?: CompanionMood } = {}): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    return this.send({
      type: 'say',
      text: trimmed,
      duration_sec: opts.durationSec ?? 4.2,
      ...(opts.mood ? { mood: opts.mood } : {}),
    });
  }

  sendLines(lines: LineBank): boolean {
    return this.send({ type: 'set_lines', lines });
  }

  sendConfig(config: Partial<ModConfigPatch>): boolean {
    return this.send({ type: 'set_config', config });
  }

  sendScript(payload: {
    level: string;
    revision: number;
    script_ready: boolean;
    on_crash?: 'stop' | 'revive' | 'retry';
    max_revives?: number;
    steps: Array<{ time: number; action: PlaybookAction; note?: string }>;
  }): boolean {
    return this.send({
      type: 'set_script',
      ...payload,
    });
  }

  sendExecControl(action: ExecControlAction, reason?: string): boolean {
    return this.send({
      type: 'exec_control',
      action,
      ...(reason ? { reason } : {}),
    });
  }

  requestState(): boolean {
    return this.send({ type: 'request_state' });
  }

  async stop(): Promise<void> {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }

    const ws = this.socket;
    this.socket = null;
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'bye', reason: 'shutdown' }));
        }
        ws.close(1000, 'shutdown');
      } catch {
        // ignore
      }
    }

    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss!.close(() => resolve());
      });
      this.wss = null;
    }

    if (this.httpServer) {
      await new Promise<void>((resolve) => {
        this.httpServer!.close(() => resolve());
      });
      this.httpServer = null;
    }

    if (this.wroteDiscovery) {
      this.wroteDiscovery = false;
      try {
        const raw = await readFile(this.discoveryFile, 'utf8');
        const cur = JSON.parse(raw) as { token?: string };
        if (cur.token === this.token) {
          await rm(this.discoveryFile, { force: true });
        }
      } catch {
        // Ignore missing/unreadable discovery file
      }
    }
  }
}
