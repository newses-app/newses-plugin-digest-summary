import type { OutputFormat } from '../prompts.js';
import type { InstanceSettings } from '../settings.js';

/** Why a request has no answer to read. */
export type AskOutcome = 'refused' | 'invalid' | 'failed' | 'timed out';

/** One request for an overview, or for a part's themes. */
export interface AskRequest {
  /** The fixed system prompt, then the reader's preferences. */
  system: readonly [string, string];
  prompt: string;
  format: OutputFormat;
  /** Output tokens the answer may take, thinking included. */
  maxTokens: number;
  /** The model may think first, when the admin lets it: the overview's request; parts never do. */
  thinking: boolean;
  /** Ends the request: the hook's signal and the request's own time together. */
  signal: AbortSignal;
  /** Milliseconds the request may take. */
  timeoutMs: number;
}

/** How long a self-hosted model took to read a prompt and write an answer. */
export interface Timing {
  promptTokens: number;
  promptMs: number;
  outputTokens: number;
  outputMs: number;
}

/** How one request ended: its text, or why it has none; and the tokens it used either way. */
export type Asked =
  | { ok: true; text: string; tokens: number; timing?: Timing }
  | { ok: false; outcome: AskOutcome; tokens: number; error?: unknown };

/**
 * How much one request may read: Claude's parts grow past `partTokens` for a digest larger than
 * the parts hold; a self-hosted model's context is fixed, so it reads the newest articles that fit.
 */
export type Capacity =
  | { kind: 'grow'; partTokens: number }
  | { kind: 'context'; contextTokens: number; thinking: boolean };

/** A model the plugin writes with, whoever serves it. */
export interface Provider {
  readonly name: InstanceSettings['provider'];
  /** What the messages call it: `claude-opus-5-5 at low effort`, `qwen3:8b on Ollama`. */
  readonly label: string;
  readonly capacity: Capacity;
  /** Parts read at once, at most. */
  readonly parallel: number;
  ask(request: AskRequest): Promise<Asked>;
  /** Whether the model can be reached, for the test hook, as people read it. */
  check(signal: AbortSignal): Promise<{ ok: boolean; message: string }>;
}
