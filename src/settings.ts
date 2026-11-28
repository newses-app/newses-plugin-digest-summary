import { DIGEST_LIMITS, feeds, multiline, secret, shownWhen, url } from '@newses/plugin-api';
import { z } from 'zod';

/**
 * Who writes the overview: Claude through the Anthropic API, a model on an Ollama server, or one
 * on a server speaking the OpenAI chat completions API (llama.cpp, vLLM, LM Studio, LocalAI…).
 */
export const PROVIDERS = ['anthropic', 'ollama', 'openai'] as const;

/** The Claude models an admin can choose: the current Opus, Sonnet, and Haiku. */
export const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;

/** How much the model thinks before it writes. */
export const EFFORTS = ['low', 'medium', 'high'] as const;

/** Which of a user's feeds the overview reads. */
export const FEED_CHOICES = ['all', 'only', 'except'] as const;

/** How long the overview is. */
export const LENGTHS = ['brief', 'standard', 'detailed'] as const;

/** How each section's points are shown: as paragraphs, or as a bulleted list. */
export const STYLES = ['paragraphs', 'bullets'] as const;

/** Characters of a user's own instructions, at most. */
export const INSTRUCTIONS_LENGTH = 1000;

/** The sections a user starts with: a name, and what goes in it. */
export const DEFAULT_SECTIONS = [
  { name: 'World', about: 'International news, conflicts, and diplomacy' },
  { name: 'Politics', about: 'Governments, elections, laws, and policy' },
  { name: 'Business', about: 'Companies, markets, the economy, and work' },
  { name: 'Technology', about: 'Computing, the internet, AI, gadgets, and the tech industry' },
  { name: 'Science', about: 'Research, space, the environment, and climate' },
  { name: 'Health', about: 'Medicine, public health, and wellbeing' },
  { name: 'Sports', about: 'Games, results, athletes, and leagues' },
  { name: 'Culture', about: 'Arts, entertainment, books, games, and media' },
  { name: 'Other', about: 'Notable stories that fit no other section' },
] as const;

/** The context a self-hosted model is given, in tokens, at least and by default. */
export const MIN_CONTEXT_TOKENS = 8_192;
export const DEFAULT_CONTEXT_TOKENS = 16_384;

const tokens = z.number().int().min(0).max(1_000_000_000);

/** Settings the form shows only for Claude, for a self-hosted model, or for Ollama. */
const anthropicOnly = { provider: ['anthropic'] } as const;
const selfHosted = { provider: ['ollama', 'openai'] } as const;
const ollamaOnly = { provider: ['ollama'] } as const;

/**
 * What an admin sets for the server: who writes the overview and how it is reached, the model,
 * the budgets, and what users may add. Anthropic needs the API key; a self-hosted server, its URL.
 */
export const instanceSettings = z
  .object({
    provider: z.enum(PROVIDERS).default('anthropic'),
    apiKey: shownWhen(anthropicOnly, secret().optional()),
    model: shownWhen(anthropicOnly, z.enum(MODELS).default('claude-opus-5-5')),
    effort: shownWhen(anthropicOnly, z.enum(EFFORTS).default('low')),
    baseUrl: shownWhen(selfHosted, url().optional()),
    // Never the Anthropic key, which is sent only to Anthropic.
    localApiKey: shownWhen(selfHosted, secret().optional()),
    localModel: shownWhen(selfHosted, z.string().trim().min(1).max(200).default('qwen3:8b')),
    contextTokens: shownWhen(
      selfHosted,
      z.number().int().min(MIN_CONTEXT_TOKENS).max(1_000_000).default(DEFAULT_CONTEXT_TOKENS),
    ),
    parallelRequests: shownWhen(selfHosted, z.number().int().min(1).max(6).default(1)),
    thinking: shownWhen(ollamaOnly, z.boolean().default(false)),
    monthlyTokens: tokens.default(10_000_000),
    userMonthlyTokens: tokens.default(1_000_000),
    allowInstructions: z.boolean().default(true),
  })
  .superRefine((settings, context) => {
    if (settings.provider === 'anthropic' && !settings.apiKey)
      context.addIssue({
        code: 'custom',
        path: ['apiKey'],
        message: 'Anthropic needs an API key',
      });
    if (settings.provider !== 'anthropic' && !settings.baseUrl)
      context.addIssue({
        code: 'custom',
        path: ['baseUrl'],
        message: 'A self-hosted model needs its server’s URL',
      });
  });

/** A section of the overview, by name, with what goes in it. */
export const section = z.object({
  name: z.string().trim().min(1).max(60),
  about: z.string().trim().max(200).default(''),
});

/**
 * What each user chooses: all their feeds, only some, or all but some; the sections, the length
 * and style, whether a lead opens it, and instructions of their own.
 */
export const userSettings = z.object({
  feedChoice: z.enum(FEED_CHOICES).default('all'),
  feeds: feeds(),
  sections: z
    .array(section)
    .max(DIGEST_LIMITS.sections)
    .default(() => DEFAULT_SECTIONS.map((s) => ({ ...s }))),
  length: z.enum(LENGTHS).default('standard'),
  style: z.enum(STYLES).default('paragraphs'),
  lead: z.boolean().default(true),
  instructions: multiline().max(INSTRUCTIONS_LENGTH).default(''),
});

export type InstanceSettings = z.output<typeof instanceSettings>;
export type UserSettings = z.output<typeof userSettings>;
export type Section = z.output<typeof section>;
