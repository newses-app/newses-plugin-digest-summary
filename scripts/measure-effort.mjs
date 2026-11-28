// Writes digest overviews at each effort with Claude, through the Anthropic API or Amazon
// Bedrock, or once with a self-hosted model, to choose the settings: the tokens each used, how
// long it took, how many articles it read, and what it wrote: the lead, then each section's
// points with the titles of the articles they cite. Every Claude run is billed to the key.
//
//   npm run build && ANTHROPIC_API_KEY=sk-ant-... node scripts/measure-effort.mjs [DIGEST.json ...]
//     [--efforts low,medium,high] [--model claude-opus-5-5] [--copies N]
//     [--length brief|standard|detailed] [--instructions TEXT]
//
//   AWS_BEARER_TOKEN_BEDROCK=... node scripts/measure-effort.mjs --provider bedrock
//     [--region us-east-1] [--routing global|geography] [--efforts ...] [--model ...] [DIGEST.json ...]
//
//   node scripts/measure-effort.mjs --provider ollama --base-url http://localhost:11434
//     --model qwen3:8b [--context 16384] [--parallel 1] [--thinking] [DIGEST.json ...]
//
//   node scripts/measure-effort.mjs --provider openai --base-url http://localhost:8080/v1
//     --model MODEL [--context 16384] [--parallel 1] [DIGEST.json ...]   (OPENAI_API_KEY if it needs one)
//
// A digest file is what `digest.compose` is given (see scripts/sample-digest.json, the default).
// `--copies N` adds N copies of its articles as unlisted ones, to measure a digest large enough
// to be read in parts. `--length` and `--instructions` are a user's settings; the default sections
// are used. Each run has the 5 minutes a digest gives a plugin, less the plugin's margin.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DIGEST_LIMITS } from '@newses/plugin-api';
import { MemoryStore } from '@newses/plugin-api/testing';
import { compose, planOf } from '../dist/digest.js';
import { providerFor } from '../dist/providers/index.js';
import { EFFORTS, instanceSettings, MODELS, userSettings } from '../dist/settings.js';
import { usedThisMonth } from '../dist/usage.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    provider: { type: 'string', default: 'anthropic' },
    'base-url': { type: 'string' },
    region: { type: 'string', default: 'us-east-1' },
    routing: { type: 'string', default: 'global' },
    efforts: { type: 'string', default: EFFORTS.join(',') },
    model: { type: 'string' },
    context: { type: 'string', default: '16384' },
    parallel: { type: 'string', default: '1' },
    thinking: { type: 'boolean', default: false },
    copies: { type: 'string', default: '0' },
    length: { type: 'string', default: 'standard' },
    instructions: { type: 'string', default: '' },
  },
});
const bedrock = values.provider === 'bedrock';
const local = values.provider !== 'anthropic' && !bedrock;
const apiKey = local
  ? process.env.OPENAI_API_KEY
  : bedrock
    ? process.env.AWS_BEARER_TOKEN_BEDROCK
    : process.env.ANTHROPIC_API_KEY;
if (bedrock && !apiKey) throw new Error('Set AWS_BEARER_TOKEN_BEDROCK to a Bedrock API key');
if (!local && !bedrock && !apiKey)
  throw new Error('Set ANTHROPIC_API_KEY to a key from the Claude Console');
if (local && !values['base-url']) throw new Error('Set --base-url to the self-hosted server');
const files = positionals.length
  ? positionals
  : [new URL('sample-digest.json', import.meta.url).pathname];
const copies = Number(values.copies);
const reader = userSettings.parse({ length: values.length, instructions: values.instructions });

/** The digest with `copies` more of its articles, unlisted, under new ids. */
function enlarged(input) {
  const articles = [...input.entries, ...input.unlisted];
  const extra = Array.from({ length: copies }, (_, copy) =>
    articles.map((entry) => ({ ...entry, id: entry.id + (copy + 1) * 100_000 })),
  ).flat();
  return { ...input, unlisted: [...input.unlisted, ...extra], more: input.more + extra.length };
}

/** The settings of each run: one per effort with Claude, one with a self-hosted model. */
const runs = local
  ? [
      instanceSettings.parse({
        provider: values.provider,
        baseUrl: values['base-url'],
        ...(apiKey && { localApiKey: apiKey }),
        localModel: values.model ?? 'qwen3:8b',
        contextTokens: Number(values.context),
        parallelRequests: Number(values.parallel),
        thinking: values.thinking,
        monthlyTokens: 1_000_000_000,
        userMonthlyTokens: 1_000_000_000,
      }),
    ]
  : values.efforts.split(',').map((effort) =>
      instanceSettings.parse({
        ...(bedrock
          ? {
              provider: 'bedrock',
              bedrockApiKey: apiKey,
              bedrockRegion: values.region,
              bedrockRouting: values.routing,
            }
          : { apiKey }),
        model: values.model ?? MODELS[0],
        effort,
        monthlyTokens: 1_000_000_000,
        userMonthlyTokens: 1_000_000_000,
      }),
    );

for (const file of files) {
  const input = enlarged(JSON.parse(readFileSync(file, 'utf8')));
  for (const settings of runs) {
    const provider = providerFor(settings, globalThis.fetch);
    const storage = new MemoryStore();
    const started = Date.now();
    const result = await compose({
      provider,
      settings,
      userSettings: reader,
      input,
      storage,
      userStorage: null,
      logger: console,
      signal: new AbortController().signal,
      deadline: started + DIGEST_LIMITS.timeoutSeconds * 1000 - 3_000,
      now: () => new Date(),
    });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const tokens = await usedThisMonth(storage, new Date());
    const articles = input.entries.length + input.unlisted.length;
    const plan = planOf(input, settings, reader, provider.capacity);
    const read = plan?.entries.length ?? 0;
    const requests = plan?.planned.length ?? 0;
    console.log(`\n## ${file}: ${String(articles)} articles, ${provider.label}`);
    console.log(
      `${result.outcome}, ${String(read)} articles read in ${String(requests)} requests, ${String(tokens)} tokens, ${seconds} s`,
    );
    const titles = new Map([...input.entries, ...input.unlisted].map((e) => [e.id, e.title]));
    console.log(`\n${result.overview ?? '(no lead)'}\n`);
    for (const section of result.sections ?? []) {
      console.log(`### ${section.heading}\n`);
      for (const item of section.items) {
        console.log(`- ${item.text}`);
        for (const id of item.entries ?? []) console.log(`  - ${titles.get(id) ?? String(id)}`);
      }
      console.log('');
    }
  }
}
