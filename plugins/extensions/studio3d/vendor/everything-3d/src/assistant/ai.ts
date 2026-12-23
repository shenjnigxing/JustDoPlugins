// The assistant does not run a model of its own: the host's model does.
//
// The request, together with the description of the scene, is handed to the
// conversation the studio runs in. The host's model answers there and works on
// the scene through the studio's tools, so this module only reports the
// handoff and never talks to a model service of its own.

import type { AttachmentMeta } from './attach';

/** Message parts. Images and PDFs use the blocks the model takes (Anthropic's shape). */
export type ChatPart =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'document'; source: { type: 'base64'; media_type: 'application/pdf'; data: string } };
export type ChatToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type ChatMessage =
  | { role: 'system'; content: string }
  | {
    role: 'user';
    content: string | ChatPart[];
    /** Kept in the transcript only (never sent): the files this message carried. */
    attachments?: AttachmentMeta[];
    /** Kept in the transcript only: this message holds screenshots taken by a tool. */
    screenshot?: boolean;
  }
  | { role: 'assistant'; content: string | null; tool_calls?: ChatToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export type StreamPart =
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; input: Record<string, unknown> }
  /** The reply stopped at the output token limit. */
  | { type: 'cut' };

export interface ChatOptions {
  model?: string;
  tools?: unknown[];
  maxTokens?: number;
  /** Aborts the request (Stop). */
  signal?: AbortSignal;
}

export type ChatFn = (messages: ChatMessage[], opts: ChatOptions) => AsyncIterable<StreamPart>;

/** What the host provides so the assistant can reach the conversation. */
export interface HostBridge {
  /** Whether the conversation accepts text updates. */
  supported(): boolean;
  /** Hands the request and the scene description to the conversation. */
  publish(text: string, signal?: AbortSignal): Promise<void>;
}

let host: HostBridge | null = null;

/** Called by the plugin once the host's App bridge exists. */
export function setHostBridge(bridge: HostBridge | null) {
  host = bridge;
}

/** Whether the conversation can be reached from this view. */
export function hostAvailable(): boolean {
  return !!host && host.supported();
}

/** An Error for whatever the host threw (it often throws a plain { error: { message } } object). */
export function aiError(e: unknown): Error {
  if (e instanceof Error) return e;
  const o = e as { error?: unknown; code?: string; message?: string } | string | null;
  const inner = o && typeof o === 'object' && o.error && typeof o.error === 'object' ? (o.error as { message?: string; code?: string }) : (o as { message?: string; code?: string } | null);
  const message = (inner && typeof inner === 'object' && inner.message) || (o && typeof o === 'object' && typeof o.error === 'string' ? o.error : '') || (typeof o === 'string' ? o : '') || 'The assistant did not answer';
  return Object.assign(new Error(message), { code: (inner && typeof inner === 'object' && inner.code) || (o && typeof o === 'object' ? o.code : undefined) });
}

/**
 * Whether a failed request is worth sending again unchanged: the service was
 * busy, rate limited, timed out or the connection dropped. Only these are
 * retried; anything else (a refused request, a prompt too long) would fail the
 * same way again.
 */
export function isTransientError(e: unknown): boolean {
  const err = e as { name?: string; code?: unknown; message?: unknown } | null;
  if (!err || err.name === 'AbortError') return false;
  const code = String(err.code ?? '');
  if (['upstream_provider_unavailable', 'upstream_failed', 'upstream_timeout', 'upstream_rate_limited', 'network_error', 'request_timeout'].includes(code)) return true;
  if (['upstream_bad_request', 'upstream_credits_exhausted', 'upstream_auth_failed', 'permission_denied', 'insufficient_funds', 'auth_canceled', 'auth_required', 'host_unavailable', 'host_unsupported'].includes(code)) return false;
  const text = String(err.message ?? '').toLowerCase();
  if (/insufficient|credit|funds|balance|too long|context|invalid|not supported|unsupported/.test(text)) return false;
  // Status codes stand alone: a token count such as 5000 is not a 500.
  if (/\b(408|429|500|502|503|504|529)\b/.test(text)) return true;
  return ['overloaded', 'rate limit', 'too many requests', 'service unavailable', 'provider unavailable', 'all ai providers failed', 'bad gateway', 'gateway timeout', 'internal server error',
    'timeout', 'timed out', 'failed to fetch', 'network', 'connection', 'socket hang up', 'econnreset', 'did not answer'].some((k) => text.includes(k));
}

/** The user's own words, with the scene description the agent wraps around them. */
function userText(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    if (typeof m.content === 'string') return m.content;
    return m.content.filter((part) => part.type === 'text').map((part) => (part as { text: string }).text).join('\n');
  }
  return '';
}

/** What the panel reports after the request reached the conversation. */
export const HANDOFF_NOTE =
  'The request and a description of the scene were sent to the conversation. Reply there to let the assistant work on the scene with the studio tools.';

/**
 * Hands the request to the conversation. The host's model answers there and
 * calls the studio's tools, so this side only reports the handoff.
 */
export async function* hostChat(messages: ChatMessage[], opts: ChatOptions = {}): AsyncIterable<StreamPart> {
  opts.signal?.throwIfAborted();
  if (!host) throw Object.assign(new Error('The assistant is not connected to the conversation.'), { code: 'host_unavailable' });
  if (!host.supported()) throw Object.assign(new Error('The conversation does not accept text updates.'), { code: 'host_unsupported' });
  const text = userText(messages);
  if (!text.trim()) throw Object.assign(new Error('There is nothing to send.'), { code: 'empty_request' });
  await host.publish(text, opts.signal);
  opts.signal?.throwIfAborted();
  yield { type: 'text', text: HANDOFF_NOTE };
}
