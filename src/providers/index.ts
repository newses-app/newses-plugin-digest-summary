import type { InstanceSettings } from '../settings.js';
import { anthropicProvider } from './anthropic.js';
import { bedrockProvider } from './bedrock.js';
import { ollamaProvider } from './ollama.js';
import { openaiProvider } from './openai.js';
import type { Provider } from './types.js';

export type { Asked, AskOutcome, AskRequest, Capacity, Provider, Timing } from './types.js';

/** The model the settings choose, sending its requests through the hook's `fetch`. */
export function providerFor(settings: InstanceSettings, fetch: typeof globalThis.fetch): Provider {
  if (settings.provider === 'bedrock') return bedrockProvider(settings, fetch);
  if (settings.provider === 'ollama') return ollamaProvider(settings, fetch);
  if (settings.provider === 'openai') return openaiProvider(settings, fetch);
  return anthropicProvider(settings, fetch);
}
