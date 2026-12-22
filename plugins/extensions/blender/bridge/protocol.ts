import { z } from 'zod';

/**
 * Wire protocol between the MCP server and the Blender add-on.
 *
 * The transport is newline-delimited JSON over a loopback TCP socket. Every
 * frame carries the shared token so a second local process cannot drive the
 * running Blender session.
 */

export const BRIDGE_PROTOCOL_VERSION = 1;
export const BRIDGE_DEFAULT_PORT = 9765;
export const BRIDGE_MAX_FRAME_BYTES = 12 * 1024 * 1024;
export const BRIDGE_REQUEST_TIMEOUT_MS = 120_000;

export const bridgeRequestSchema = z.object({
  id: z.string().uuid(),
  version: z.literal(BRIDGE_PROTOCOL_VERSION),
  token: z.string().min(16).max(256),
  command: z.string().min(1).max(64),
  params: z.record(z.string(), z.unknown()).default({}),
});
export type BridgeRequest = z.infer<typeof bridgeRequestSchema>;

export const bridgeErrorSchema = z.object({
  code: z.string().min(1).max(64),
  message: z.string().max(4096),
});
export type BridgeErrorPayload = z.infer<typeof bridgeErrorSchema>;

export const bridgeResponseSchema = z.object({
  id: z.string().uuid(),
  version: z.literal(BRIDGE_PROTOCOL_VERSION),
  ok: z.boolean(),
  result: z.record(z.string(), z.unknown()).optional(),
  error: bridgeErrorSchema.optional(),
});
export type BridgeResponse = z.infer<typeof bridgeResponseSchema>;

export type BridgeFailureKind =
  | 'unavailable'
  | 'timeout'
  | 'protocol'
  | 'rejected'
  | 'closed';

export class BridgeError extends Error {
  constructor(
    readonly kind: BridgeFailureKind,
    message: string,
    readonly code = 'BRIDGE_ERROR',
  ) {
    super(message);
    this.name = 'BridgeError';
  }
}

export function encodeFrame(value: unknown): string {
  return JSON.stringify(value) + '\n';
}

export function decodeFrames(buffer: string): { frames: unknown[]; rest: string } {
  const frames: unknown[] = [];
  let rest = buffer;
  for (;;) {
    const index = rest.indexOf('\n');
    if (index < 0) break;
    const line = rest.slice(0, index).trim();
    rest = rest.slice(index + 1);
    if (!line) continue;
    frames.push(JSON.parse(line));
  }
  return { frames, rest };
}
