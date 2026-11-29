import { DIGEST_LIMITS, feeds, multiline, secret, shownWhen, url } from '@newses/plugin-api';
import { z } from 'zod';

/**
 * Who writes the overview: Claude through the Anthropic API or through Amazon Bedrock, a model on
 * an Ollama server, or one on a server speaking the OpenAI chat completions API (llama.cpp, vLLM,
 * LM Studio, LocalAI…).
 */
export const PROVIDERS = ['anthropic', 'bedrock', 'ollama', 'openai'] as const;

/** The Claude models an admin can choose: the current Opus, Sonnet, and Haiku. */
export const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;

/**
 * Where Bedrock runs a request sent to its region: in any region worldwide, at Anthropic's list
 * prices, or only within the region's geography (the US, the EU, Australia, Japan), for 10% more.
 */
export const BEDROCK_ROUTINGS = ['global', 'geography'] as const;

/** An AWS region's code, such as `us-east-1` or `ap-southeast-2`. */
const BEDROCK_REGION = /^[a-z]{2}(-[a-z]+)+-\d{1,2}$/;

/**
 * Bedrock's geographic inference profiles for the Claude models an admin can choose: the regions
 * requests may be sent to, and the models each has. Canada's regions use the US profile, which
 * all three models have (https://docs.aws.amazon.com/bedrock/latest/userguide/, the model cards,
 * November 2026). Other regions route globally only.
 */
export const BEDROCK_GEOGRAPHIES = {
  us: {
    name: 'the US',
    regions: ['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2', 'ca-central-1', 'ca-west-1'],
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  },
  eu: {
    name: 'the EU',
    regions: [
      'eu-central-1',
      'eu-central-2',
      'eu-north-1',
      'eu-south-1',
      'eu-south-2',
      'eu-west-1',
      'eu-west-2',
      'eu-west-3',
    ],
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  },
  au: {
    name: 'Australia',
    regions: ['ap-southeast-2', 'ap-southeast-4'],
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  },
  jp: {
    name: 'Japan',
    regions: ['ap-northeast-1', 'ap-northeast-3'],
    models: ['claude-opus-5-5', 'claude-haiku-5-5'],
  },
} as const satisfies Record<
  string,
  { name: string; regions: readonly string[]; models: readonly (typeof MODELS)[number][] }
>;

export type BedrockGeography = keyof typeof BEDROCK_GEOGRAPHIES;

/** The geography a region's requests stay within, when Bedrock has one there. */
export function geographyOf(region: string): BedrockGeography | null {
  for (const [geography, { regions }] of Object.entries(BEDROCK_GEOGRAPHIES))
    if ((regions as readonly string[]).includes(region)) return geography as BedrockGeography;
  return null;
}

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

/**
 * Settings the form shows only for Anthropic, for Claude from either, for Bedrock, for a
 * self-hosted model, or for Ollama.
 */
const anthropicOnly = { provider: ['anthropic'] } as const;
const claude = { provider: ['anthropic', 'bedrock'] } as const;
const bedrockOnly = { provider: ['bedrock'] } as const;
const selfHosted = { provider: ['ollama', 'openai'] } as const;
const ollamaOnly = { provider: ['ollama'] } as const;

/**
 * What an admin sets for the server: who writes the overview and how it is reached, the model,
 * the budgets, and what users may add. Anthropic needs the API key; Bedrock, its own API key; a
 * self-hosted server, its URL. Issues are message keys, shown in the admin's language.
 */
export const instanceSettings = z
  .object({
    provider: z.enum(PROVIDERS).default('anthropic'),
    apiKey: shownWhen(anthropicOnly, secret().optional()),
    model: shownWhen(claude, z.enum(MODELS).default('claude-opus-5-5')),
    effort: shownWhen(claude, z.enum(EFFORTS).default('low')),
    // Never the Anthropic key, which is sent only to Anthropic.
    bedrockApiKey: shownWhen(bedrockOnly, secret().optional()),
    bedrockRegion: shownWhen(
      bedrockOnly,
      z.string().trim().toLowerCase().regex(BEDROCK_REGION).default('us-east-1'),
    ),
    bedrockRouting: shownWhen(bedrockOnly, z.enum(BEDROCK_ROUTINGS).default('global')),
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
        message: 'text.settings.apiKey',
      });
    if (settings.provider === 'bedrock') {
      if (!settings.bedrockApiKey)
        context.addIssue({
          code: 'custom',
          path: ['bedrockApiKey'],
          message: 'text.settings.bedrockApiKey',
        });
      if (settings.bedrockRouting === 'geography') {
        const geography = geographyOf(settings.bedrockRegion);
        if (!geography)
          context.addIssue({
            code: 'custom',
            path: ['bedrockRouting'],
            message: 'text.settings.regionGlobal',
            params: { region: settings.bedrockRegion },
          });
        else if (
          !(BEDROCK_GEOGRAPHIES[geography].models as readonly string[]).includes(settings.model)
        )
          context.addIssue({
            code: 'custom',
            path: ['bedrockRouting'],
            message: `text.settings.modelGlobal.${geography}`,
            params: { model: settings.model },
          });
      }
    }
    if ((settings.provider === 'ollama' || settings.provider === 'openai') && !settings.baseUrl)
      context.addIssue({
        code: 'custom',
        path: ['baseUrl'],
        message: 'text.settings.baseUrl',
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
