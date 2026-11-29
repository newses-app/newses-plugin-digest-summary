import { english, type Say } from './messages.js';
import type { InstanceSettings } from './settings.js';

/** US dollars per million tokens of one kind. */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

/**
 * Anthropic's list prices for the models an admin can choose, standard tier, in US dollars per
 * million tokens (https://platform.claude.com/docs/en/about-claude/pricing, November 2026), which
 * Bedrock charges too for global routing.
 * Haiku costs more for a request whose prompt is over `over.prompt` tokens. Discounts, other
 * tiers, and fallbacks to other models are not counted, so costs are estimates.
 */
const PRICES: Record<InstanceSettings['model'], Price & { over?: Price & { prompt: number } }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    over: { prompt: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05 },
  },
};
/** Writing the prompt cache (5 minutes) costs this many times input. */
const CACHE_WRITE = 1.25;

/**
 * What the settings' route costs, as a multiple of Anthropic's list prices: Bedrock's global
 * routing costs the same, and routing within a geography 10% more, for Claude 4.5 and later
 * (https://aws.amazon.com/bedrock/pricing/, November 2026).
 */
export const premiumOf = (settings: Pick<InstanceSettings, 'provider' | 'bedrockRouting'>) =>
  settings.provider === 'bedrock' && settings.bedrockRouting === 'geography' ? 1.1 : 1;

/** One request's tokens, by how they are billed; estimated before a digest. */
export interface RequestTokens {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

/** What requests cost with a model, in US dollars, times a route's premium. */
export function costOf(
  model: InstanceSettings['model'],
  requests: readonly RequestTokens[],
  premium = 1,
) {
  const cost = requests.reduce((sum, request) => {
    const prompt = request.input + request.cacheWrite + request.cacheRead;
    const base = PRICES[model];
    const price = base.over && prompt > base.over.prompt ? base.over : base;
    return (
      sum +
      (request.input * price.input +
        request.cacheWrite * price.input * CACHE_WRITE +
        request.cacheRead * price.cacheRead +
        request.output * price.output) /
        1_000_000
    );
  }, 0);
  return cost * premium;
}

/** Every token of some requests. */
export const tokensIn = (requests: readonly RequestTokens[]) =>
  requests.reduce((sum, r) => sum + r.input + r.cacheWrite + r.cacheRead + r.output, 0);

/** US dollars for a message, in the reader's language: `about $0.95`, or `less than $0.01`. */
export function dollars(amount: number, say: Say = english, language = 'en'): string {
  const usd = new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' });
  return amount < 0.005
    ? say('text.cost.under', { amount: usd.format(0.01) })
    : say('text.cost.about', { amount: usd.format(amount) });
}
