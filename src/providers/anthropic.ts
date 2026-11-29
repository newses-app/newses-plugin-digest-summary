import Anthropic from '@anthropic-ai/sdk';
import { english, type Say } from '../messages.js';
import type { InstanceSettings } from '../settings.js';
import { tokensOf } from '../usage.js';
import { withDetail } from './http.js';
import type { Asked, AskRequest, Provider } from './types.js';

/** The API's host, which an admin approves for the plugin. */
export const API_HOST = 'api.anthropic.com';

/** Server-side fallback when the model declines, on direct requests only. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** Input tokens one request reads at most; a larger digest is read in parts. */
export const PART_TOKENS = 100_000;

/** A request's `max_tokens`, thinking included. */
const MAX_TOKENS = 16_000;

/**
 * A client sending requests through the hook's `fetch` to `baseURL`, with `apiKey` as a bearer
 * token, or in `x-api-key` when `header` says so. The host, key, and logging are set here, so
 * nothing in the server's environment (`ANTHROPIC_*`) changes where requests go or what
 * credentials they carry.
 */
export function clientFor(
  options: { baseURL: string; apiKey: string | undefined; header?: 'bearer' | 'x-api-key' },
  fetch: typeof globalThis.fetch,
): Anthropic {
  const apiKey = options.apiKey ?? '';
  return new Anthropic({
    // Given in code, so the SDK reads no key, token, or profile of its own.
    apiKey,
    authToken: null,
    ...(options.header === 'x-api-key' && {
      defaultHeaders: { authorization: null, 'x-api-key': apiKey },
    }),
    baseURL: options.baseURL,
    fetch,
    maxRetries: 1,
    timeout: 40_000,
    logLevel: 'off',
  });
}

/** The text a response ends with: its text blocks after any switch to a fallback model. */
export function finalText(content: readonly { type: string; text?: string }[]): string {
  const switched = content.findLastIndex((block) => block.type === 'fallback');
  return content
    .slice(switched + 1)
    .map((block) => (block.type === 'text' ? (block.text ?? '') : ''))
    .join('');
}

/** An API failure as people read it, in their language, without anything from the request. */
export function failureText(error: unknown, say: Say = english): string {
  if (error instanceof Anthropic.AuthenticationError) return say('text.anthropic.unauthorized');
  if (error instanceof Anthropic.PermissionDeniedError) return say('text.anthropic.forbidden');
  if (error instanceof Anthropic.NotFoundError) return say('text.anthropic.notFound');
  if (error instanceof Anthropic.RateLimitError) return say('text.anthropic.rateLimited');
  if (error instanceof Anthropic.APIConnectionTimeoutError) return say('text.anthropic.timeout');
  if (error instanceof Anthropic.APIConnectionError)
    return withDetail(
      say('text.anthropic.unreachable'),
      error.cause instanceof Error ? error.cause.message : null,
    );
  if (error instanceof Anthropic.APIError && error.status !== undefined)
    return say('text.anthropic.status', { status: String(error.status) });
  return error instanceof Error ? error.message : String(error);
}

/**
 * Claude through a Messages API: the fixed prompt cached for every reader's digests, structured
 * outputs, and, where the API has it, the server's default fallback model when the model declines.
 */
export function messagesProvider(options: {
  name: Provider['name'];
  label: string;
  client: Anthropic;
  /** The model as the API names it: `claude-opus-5-5`, `global.anthropic.claude-opus-5-5`. */
  model: string;
  effort: InstanceSettings['effort'];
  /** Whether the API falls back to another model when the model declines. */
  fallback: boolean;
  check: (signal: AbortSignal) => Promise<{ ok: boolean; message: string }>;
}): Provider {
  const { client } = options;
  return {
    name: options.name,
    label: options.label,
    capacity: { kind: 'grow', partTokens: PART_TOKENS },
    parallel: 6,
    async ask(request: AskRequest): Promise<Asked> {
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create(
          {
            model: options.model,
            max_tokens: MAX_TOKENS,
            ...(options.fallback && { betas: [FALLBACK_BETA], fallbacks: 'default' as const }),
            output_config: { effort: options.effort, format: request.format },
            // The fixed prompt first, cached for every reader's digests; then the reader's own.
            system: [
              { type: 'text', text: request.system[0], cache_control: { type: 'ephemeral' } },
              { type: 'text', text: request.system[1] },
            ],
            messages: [{ role: 'user', content: request.prompt }],
          },
          { signal: request.signal, timeout: request.timeoutMs, maxRetries: 0 },
        );
      } catch (error) {
        return {
          ok: false,
          outcome: error instanceof Anthropic.APIConnectionTimeoutError ? 'timed out' : 'failed',
          tokens: 0,
          error,
        };
      }
      const tokens = tokensOf(response.usage);
      if (response.stop_reason === 'refusal') return { ok: false, outcome: 'refused', tokens };
      if (response.stop_reason !== 'end_turn') return { ok: false, outcome: 'invalid', tokens };
      return { ok: true, text: finalText(response.content), tokens };
    },
    check: options.check,
  };
}

/** Claude through the Anthropic API, with the server's default fallback model. */
export function anthropicProvider(
  settings: Pick<InstanceSettings, 'apiKey' | 'model' | 'effort'>,
  fetch: typeof globalThis.fetch,
  say: Say = english,
): Provider {
  const client = clientFor({ baseURL: `https://${API_HOST}`, apiKey: settings.apiKey }, fetch);
  return messagesProvider({
    name: 'anthropic',
    label: say(`text.label.claude.${settings.effort}`, { model: settings.model }),
    client,
    model: settings.model,
    effort: settings.effort,
    fallback: true,
    async check(signal) {
      try {
        await client.models.retrieve(settings.model, null, { signal });
      } catch (error) {
        return { ok: false, message: failureText(error, say) };
      }
      return { ok: true, message: say('text.anthropic.works', { model: settings.model }) };
    },
  });
}
