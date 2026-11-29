import Anthropic from '@anthropic-ai/sdk';
import { english, type Say } from '../messages.js';
import { geographyOf, type InstanceSettings } from '../settings.js';
import { clientFor, messagesProvider } from './anthropic.js';
import { reachText, withDetail } from './http.js';
import type { Provider } from './types.js';

/**
 * The regions whose hosts the plugin asks for, the most used with Claude, so an admin can pick
 * theirs among them; an admin may approve any other region's host too.
 */
export const BEDROCK_HOST_REGIONS = [
  'us-east-1',
  'us-east-2',
  'us-west-2',
  'ca-central-1',
  'eu-central-1',
  'eu-west-1',
  'eu-west-2',
  'eu-west-3',
  'ap-northeast-1',
  'ap-southeast-2',
] as const;

/** The host of Bedrock's runtime in a region, which an admin approves for the plugin. */
export const bedrockHost = (region: string) => `bedrock-runtime.${region}.amazonaws.com`;

type BedrockSettings = Pick<
  InstanceSettings,
  'bedrockApiKey' | 'bedrockRegion' | 'bedrockRouting' | 'model' | 'effort'
>;

/**
 * The inference profile a request names: `global.anthropic.claude-opus-5-5`, or, routed within
 * the region's geography, `eu.anthropic.claude-opus-5-5`. The settings refuse a geography the
 * region or model does not have.
 */
export function bedrockModel(settings: BedrockSettings): string {
  const geography =
    settings.bedrockRouting === 'geography' ? geographyOf(settings.bedrockRegion) : null;
  return `${geography ?? 'global'}.anthropic.${settings.model}`;
}

/** Where requests may run, for the messages: `in us-east-1`, `in eu-west-1, within the EU`. */
function whereOf(settings: BedrockSettings, say: Say): string {
  const geography =
    settings.bedrockRouting === 'geography' ? geographyOf(settings.bedrockRegion) : null;
  return say(`text.where.${geography ?? 'region'}`, { region: settings.bedrockRegion });
}

/** The message in an error's body: AWS's `{message}`, or the Messages API's `{error: {message}}`. */
function detailOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  const nested = record.error;
  const message =
    record.message ??
    record.Message ??
    (typeof nested === 'object' && nested !== null
      ? (nested as Record<string, unknown>).message
      : null);
  return typeof message === 'string' && message ? message.slice(0, 200) : null;
}

/**
 * Why Bedrock denied a request (HTTP 403), from its message: AWS holds the model back from the
 * account, which only AWS can change; the account has not subscribed to the model, which the key's
 * user may not do; or the user's policy does not allow it, such as one written for another region.
 */
function deniedText(
  detail: string | null,
  settings: BedrockSettings,
  where: string,
  say: Say,
): string {
  const params = { model: settings.model, where, region: settings.bedrockRegion };
  if (/not available for this account/i.test(detail ?? ''))
    return say('text.bedrock.unavailable', params);
  if (/marketplace/i.test(detail ?? ''))
    return withDetail(say('text.bedrock.marketplace', params), detail);
  if (/not authorized to perform/i.test(detail ?? ''))
    return withDetail(say('text.bedrock.notAuthorized', params), detail);
  return withDetail(say('text.bedrock.denied', params), detail);
}

/**
 * A Bedrock failure as people read it, in their language, saying what to change, without
 * anything from the request; what Bedrock said stays as it said it.
 */
export function bedrockFailureText(
  error: unknown,
  settings: BedrockSettings,
  say: Say = english,
): string {
  const host = bedrockHost(settings.bedrockRegion);
  const where = whereOf(settings, say);
  if (error instanceof Anthropic.APIConnectionTimeoutError)
    return say('text.reach.timeout', { host });
  if (error instanceof Anthropic.APIConnectionError)
    return reachText(error.cause ?? error, host, say);
  if (error instanceof Anthropic.APIError && error.status !== undefined) {
    const detail = detailOf(error.error);
    const params = { model: settings.model, where };
    if (error.status === 401) return say('text.bedrock.unauthorized');
    if (error.status === 403) return deniedText(detail, settings, where, say);
    if (error.status === 404) return withDetail(say('text.bedrock.notFound', params), detail);
    if (error.status === 429) return say('text.bedrock.rateLimited', params);
    return withDetail(say('text.bedrock.status', { status: String(error.status) }), detail);
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Claude through Amazon Bedrock's Messages API, at its runtime in the region set, with the server's
 * Bedrock API key in `x-api-key`. As with Anthropic, the fixed prompt is cached and answers are
 * held to the format; Bedrock has no server-side fallback, so a refusal is the answer.
 */
export function bedrockProvider(
  settings: BedrockSettings,
  fetch: typeof globalThis.fetch,
  say: Say = english,
): Provider {
  const client = clientFor(
    {
      baseURL: `https://${bedrockHost(settings.bedrockRegion)}/anthropic`,
      apiKey: settings.bedrockApiKey,
      header: 'x-api-key',
    },
    fetch,
  );
  const model = bedrockModel(settings);
  const where = whereOf(settings, say);
  return messagesProvider({
    name: 'bedrock',
    label: say(`text.label.bedrock.${settings.effort}`, { model: settings.model, where }),
    client,
    model,
    effort: settings.effort,
    fallback: false,
    // Bedrock's runtime neither lists models nor counts tokens for these, so a request of a few
    // tokens checks the key, its permissions, and the model.
    async check(signal) {
      try {
        await client.beta.messages.create(
          {
            model,
            max_tokens: 16,
            output_config: { effort: 'low' },
            messages: [{ role: 'user', content: 'Hello' }],
          },
          { signal, timeout: 20_000, maxRetries: 0 },
        );
      } catch (error) {
        return { ok: false, message: bedrockFailureText(error, settings, say) };
      }
      return { ok: true, message: say('text.bedrock.works', { model, where }) };
    },
  });
}
