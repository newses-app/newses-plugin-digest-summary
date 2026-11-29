import { english, type Say } from '../messages.js';
import type { InstanceSettings } from '../settings.js';
import { anthropicProvider } from './anthropic.js';
import { bedrockProvider } from './bedrock.js';
import { ollamaProvider } from './ollama.js';
import { openaiProvider } from './openai.js';
import type { Provider } from './types.js';

export type { Asked, AskOutcome, AskRequest, Capacity, Provider, Timing } from './types.js';

/**
 * The model the settings choose, sending its requests through the hook's `fetch`, and saying
 * what it says with `say` in `language` (English by default, as outside a hook).
 */
export function providerFor(
  settings: InstanceSettings,
  fetch: typeof globalThis.fetch,
  say: Say = english,
  language = 'en',
): Provider {
  if (settings.provider === 'bedrock') return bedrockProvider(settings, fetch, say);
  if (settings.provider === 'ollama') return ollamaProvider(settings, fetch, say, language);
  if (settings.provider === 'openai') return openaiProvider(settings, fetch, say);
  return anthropicProvider(settings, fetch, say);
}
