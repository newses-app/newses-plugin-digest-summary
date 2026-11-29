import { english, type Say } from '../messages.js';

/*
 * Requests to a self-hosted model server through the hook's `fetch`, and their failures as
 * people read them. The server's `fetch` refuses hosts an admin has not approved, and private
 * addresses unless the operator trusts the host (`PLUGIN_TRUSTED_HOSTS`), with a `TypeError`.
 */

/** A server's answer: its status, and its body as JSON when it is JSON. */
export interface JsonAnswer {
  status: number;
  body: unknown;
}

/** A model server's answer that was not a success, for the log and the test. */
export class ServerError extends Error {
  readonly status: number;
  /** What the server said, if anything. */
  readonly detail: string | null;
  constructor(status: number, detail: string | null) {
    super(
      detail
        ? `The server answered HTTP ${String(status)}: ${detail}`
        : `The server answered HTTP ${String(status)}`,
    );
    this.name = 'ServerError';
    this.status = status;
    this.detail = detail;
  }
}

/** A message, then what the other side said after a colon, if anything. */
export const withDetail = (text: string, detail: string | null | undefined) =>
  detail ? `${text}: ${detail}` : text;

/** A URL without its trailing slashes, to append paths to. */
export const trimmed = (base: string) => base.replace(/\/+$/, '');

/** Sends JSON (or nothing, for GET) and reads JSON back; throws as `fetch` does, and on bad JSON. */
export async function requestJson(
  fetch: typeof globalThis.fetch,
  url: string,
  options: { body?: unknown; headers?: Record<string, string>; signal: AbortSignal },
): Promise<JsonAnswer> {
  const response = await fetch(url, {
    method: options.body === undefined ? 'GET' : 'POST',
    headers: {
      accept: 'application/json',
      ...(options.body !== undefined && { 'content-type': 'application/json' }),
      ...options.headers,
    },
    ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    signal: options.signal,
  });
  const text = await response.text();
  return { status: response.status, body: parsedJson(text) };
}

/** Text as JSON, or null when it is empty or not JSON. */
function parsedJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** The error message a server sent: Ollama's `{error}`, or OpenAI's `{error: {message}}`. */
export function errorDetail(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('error' in body)) return null;
  const { error } = body;
  const message =
    typeof error === 'string'
      ? error
      : typeof error === 'object' && error !== null && 'message' in error
        ? String(error.message)
        : null;
  return message ? message.slice(0, 200) : null;
}

/** Whether a failure was the request's own time running out. */
export const isTimeout = (error: unknown) =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

/**
 * A failure reaching `host` as people read it, in their language, saying what to change where
 * they can; what the other side said stays as it said it.
 */
export function reachText(error: unknown, host: string, say: Say = english): string {
  if (error instanceof ServerError)
    return withDetail(say('text.reach.status', { status: error.status }), error.detail);
  if (isTimeout(error)) return say('text.reach.timeout', { host });
  if (error instanceof TypeError) {
    if (/not (an )?approved/.test(error.message)) return say('text.reach.notApproved', { host });
    const cause: unknown = error.cause;
    const code =
      typeof cause === 'object' && cause !== null && 'code' in cause ? String(cause.code) : null;
    if (/private address/.test(error.message) || code === 'blocked_address')
      return say('text.reach.private', { host });
    return withDetail(
      say('text.reach.unreachable', { host }),
      cause instanceof Error ? cause.message : error.message,
    );
  }
  return error instanceof Error ? error.message : String(error);
}
