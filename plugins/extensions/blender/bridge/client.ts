import { randomUUID } from 'node:crypto';
import { createConnection, type Socket } from 'node:net';

import {
  BRIDGE_MAX_FRAME_BYTES,
  BRIDGE_PROTOCOL_VERSION,
  BRIDGE_REQUEST_TIMEOUT_MS,
  BridgeError,
  bridgeRequestSchema,
  bridgeResponseSchema,
  decodeFrames,
  encodeFrame,
} from './protocol';

export interface BridgeClientOptions {
  host: string;
  port: number;
  token: string;
  timeoutMs?: number;
}

interface PendingCall {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: BridgeError) => void;
  timer: NodeJS.Timeout;
}

/**
 * Loopback client for the Blender add-on socket.
 *
 * Read-only commands may be retried once after a reconnect. Writes are never
 * replayed automatically: an uncertain write must be read back first.
 */
export class BlenderBridgeClient {
  private socket: Socket | undefined;
  private buffer = '';
  private readonly pending = new Map<string, PendingCall>();
  private closed = false;

  constructor(private readonly options: BridgeClientOptions) {}

  get connected(): boolean {
    return this.socket !== undefined && !this.socket.destroyed;
  }

  async open(): Promise<void> {
    if (this.connected) return;
    if (this.closed) throw new BridgeError('closed', 'The Blender bridge is closed.');
    const socket = await new Promise<Socket>((resolve, reject) => {
      const connection = createConnection(
        { host: this.options.host, port: this.options.port },
        () => resolve(connection),
      );
      connection.setNoDelay(true);
      const timer = setTimeout(() => {
        connection.destroy();
        reject(new BridgeError('timeout', 'The Blender bridge did not accept a connection.'));
      }, 10_000);
      timer.unref?.();
      connection.once('error', error => {
        clearTimeout(timer);
        reject(
          new BridgeError(
            'unavailable',
            'Could not reach the Blender add-on bridge. Start the bridge in the Blender add-on preferences.',
            (error as NodeJS.ErrnoException).code ?? 'ECONNREFUSED',
          ),
        );
      });
    });
    this.socket = socket;
    this.buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', chunk => this.receive(chunk.toString()));
    socket.on('error', error => this.failAll(new BridgeError('closed', error.message)));
    socket.on('close', () => {
      this.socket = undefined;
      this.failAll(new BridgeError('closed', 'The Blender bridge closed the connection.'));
    });
  }

  private receive(chunk: string) {
    this.buffer += chunk;
    if (this.buffer.length > BRIDGE_MAX_FRAME_BYTES) {
      this.close();
      this.failAll(new BridgeError('protocol', 'The Blender bridge sent an oversized frame.'));
      return;
    }
    let decoded: { frames: unknown[]; rest: string };
    try {
      decoded = decodeFrames(this.buffer);
    } catch {
      this.close();
      this.failAll(new BridgeError('protocol', 'The Blender bridge sent malformed JSON.'));
      return;
    }
    this.buffer = decoded.rest;
    for (const frame of decoded.frames) this.settle(frame);
  }

  private settle(frame: unknown) {
    const parsed = bridgeResponseSchema.safeParse(frame);
    if (!parsed.success) {
      this.failAll(new BridgeError('protocol', 'The Blender bridge sent an unexpected response.'));
      return;
    }
    const response = parsed.data;
    const call = this.pending.get(response.id);
    if (!call) return;
    this.pending.delete(response.id);
    clearTimeout(call.timer);
    if (response.ok) call.resolve(response.result ?? {});
    else
      call.reject(
        new BridgeError(
          'rejected',
          response.error?.message ?? 'Blender rejected the request.',
          response.error?.code ?? 'BLENDER_ERROR',
        ),
      );
  }

  private failAll(error: BridgeError) {
    for (const call of this.pending.values()) {
      clearTimeout(call.timer);
      call.reject(error);
    }
    this.pending.clear();
  }

  async request(
    command: string,
    params: Record<string, unknown>,
    options: { readOnly?: boolean; timeoutMs?: number } = {},
  ): Promise<Record<string, unknown>> {
    if (this.closed) throw new BridgeError('closed', 'The Blender bridge is closed.');
    if (!this.connected) await this.open();
    const request = bridgeRequestSchema.parse({
      id: randomUUID(),
      version: BRIDGE_PROTOCOL_VERSION,
      token: this.options.token,
      command,
      params,
    });
    const socket = this.socket;
    if (!socket) throw new BridgeError('unavailable', 'The Blender bridge is not connected.');
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(request.id);
        reject(new BridgeError('timeout', `Blender did not answer "${command}" in time.`));
      }, options.timeoutMs ?? this.options.timeoutMs ?? BRIDGE_REQUEST_TIMEOUT_MS);
      timer.unref?.();
      this.pending.set(request.id, { resolve, reject, timer });
      socket.write(encodeFrame(request), error => {
        if (!error) return;
        this.pending.delete(request.id);
        clearTimeout(timer);
        reject(new BridgeError('closed', error.message));
      });
    });
  }

  close(): void {
    this.closed = true;
    this.failAll(new BridgeError('closed', 'The Blender bridge is closed.'));
    this.socket?.end();
    this.socket?.destroy();
    this.socket = undefined;
  }
}
