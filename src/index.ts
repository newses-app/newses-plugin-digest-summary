import { definePlugin, DIGEST_LIMITS } from '@newses/plugin-api';
import { compose, estimate } from './digest.js';
import { providerFor } from './providers/index.js';
import { API_HOST } from './providers/anthropic.js';
import { BEDROCK_HOST_REGIONS, bedrockHost } from './providers/bedrock.js';
import { instanceSettings, userSettings } from './settings.js';
import { usedThisMonth } from './usage.js';

/** Of the digest's time, what is left unused, for counting what came back. */
const MARGIN_MS = 3_000;

const formatted = (tokens: number) => new Intl.NumberFormat('en').format(tokens);

/** The host a self-hosted Ollama has on the Docker network of the plugin's compose example. */
const OLLAMA_HOST = 'ollama';

/**
 * Opens each user's email digest with an overview of what their unread articles are about, in
 * topic sections whose points link the articles they draw on, written by Claude through the
 * Anthropic API or Amazon Bedrock, or by a self-hosted model (Ollama, or a server with the OpenAI chat completions
 * API) from the titles and excerpts of the unread articles the digest counts, of the feeds the
 * user chooses, with the sections, length, style, and instructions the user chooses.
 */
export default definePlugin({
  id: 'digest-summary',
  // Keep in step with package.json; a test checks they match.
  version: '0.3.1',
  apiVersion: '^0.1.3',
  scopes: ['user'],
  hosts: [API_HOST, ...BEDROCK_HOST_REGIONS.map(bedrockHost), OLLAMA_HOST],
  settings: { instance: instanceSettings, user: userSettings },
  messages: {
    en: {
      name: 'Digest summary',
      description:
        'Opens your email digest with an overview of what your unread articles are about, written by an AI model: a lead on their common themes, then topic sections whose points link the articles they draw on. The title, feed name, and first lines of the unread articles of the feeds you choose go, with your sections and instructions, to the model the server’s admin chose: Claude through Anthropic (api.anthropic.com), with the server’s API key under Anthropic’s commercial terms; Claude through Amazon Bedrock (bedrock-runtime.REGION.amazonaws.com, in the region the admin set), with the server’s Bedrock API key under that AWS account’s terms; or a model the server’s operator runs, at the address the admin set. Articles from feeds with a login, and pages you published, are never sent, nor are links.',
      'settings.provider': 'Model from',
      'settings.provider.hint':
        'Anthropic bills each request to the API key, and Amazon Bedrock to the AWS account of its API key. A self-hosted model runs on a server you run, such as the Ollama of the plugin’s Docker example. Each needs its host approved above.',
      'settings.provider.option.anthropic': 'Anthropic (Claude)',
      'settings.provider.option.bedrock': 'Amazon Bedrock (Claude)',
      'settings.provider.option.ollama': 'Ollama, self-hosted',
      'settings.provider.option.openai':
        'Self-hosted server with the OpenAI API (llama.cpp, vLLM, LM Studio…)',
      'settings.apiKey': 'Anthropic API key',
      'settings.apiKey.hint':
        'From the Claude Console (platform.claude.com), under API keys: every request is billed to it. Sent only to Anthropic. Stored as a secret.',
      'settings.model': 'Claude model',
      'settings.model.hint': 'Opus writes best, Haiku costs least. The same models on Bedrock.',
      'settings.model.option.claude-opus-5-5': 'Claude Opus 5.5',
      'settings.model.option.claude-sonnet-5-5': 'Claude Sonnet 5.5',
      'settings.model.option.claude-haiku-5-5': 'Claude Haiku 5.5',
      'settings.effort': 'Claude effort',
      'settings.effort.hint':
        'How much Claude thinks before it writes; more costs more tokens and takes longer, and a digest waits at most five minutes.',
      'settings.effort.option.low': 'Low',
      'settings.effort.option.medium': 'Medium',
      'settings.effort.option.high': 'High',
      'settings.bedrockApiKey': 'Bedrock API key',
      'settings.bedrockApiKey.hint':
        'A long-term Amazon Bedrock API key, from the Bedrock console (API keys) or the IAM user it belongs to, which needs bedrock:InvokeModel and bedrock:CallWithBearerToken: every request is billed to its AWS account. Give it an expiry and replace it before then. Sent only to Bedrock. Stored as a secret.',
      'settings.bedrockRegion': 'Bedrock region',
      'settings.bedrockRegion.hint':
        'The AWS region requests are sent to, such as us-east-1 or eu-west-1. Approve its host above: bedrock-runtime.REGION.amazonaws.com.',
      'settings.bedrockRouting': 'Bedrock routing',
      'settings.bedrockRouting.hint':
        'Where Bedrock may run each request. Within the region’s geography (the US, which includes Canada’s regions, the EU, Australia, or Japan) costs 10% more.',
      'settings.bedrockRouting.option.global': 'Any region worldwide',
      'settings.bedrockRouting.option.geography': 'Within the region’s geography',
      'settings.baseUrl': 'Self-hosted server’s URL',
      'settings.baseUrl.hint':
        'Ollama’s, such as http://ollama:11434; or the OpenAI API’s, ending in /v1, such as http://llama:8080/v1. Its host must be approved above, and, on a private network, listed in the server’s PLUGIN_TRUSTED_HOSTS.',
      'settings.localApiKey': 'Self-hosted server’s key',
      'settings.localApiKey.hint':
        'Only if the server asks for one, such as a server with the OpenAI API started with a key, or an Ollama behind a proxy that checks a bearer token. Sent as a bearer token. Stored as a secret.',
      'settings.localModel': 'Self-hosted model',
      'settings.localModel.hint':
        'As the server names it, such as qwen3:8b on Ollama. Pull it there first; Send test checks it.',
      'settings.contextTokens': 'Context, in tokens',
      'settings.contextTokens.hint':
        'What the model reads and writes in one request: the newest articles that fit are read, in up to 6 requests and one more for the overview. Sent to Ollama with each request; a server with the OpenAI API must be started with at least this much (llama.cpp’s -c). More reads more articles, takes more memory, and takes longer.',
      'settings.parallelRequests': 'Requests at once',
      'settings.parallelRequests.hint':
        'Parts of a large digest read together. Keep to what the server runs at once (Ollama’s OLLAMA_NUM_PARALLEL), or they wait their turn.',
      'settings.thinking': 'Let the self-hosted model think first',
      'settings.thinking.hint':
        'For Ollama models that think, such as Qwen 3: the model thinks before writing the overview (parts of a large digest are read without), from the answer’s room and time, so overviews take longer. Off by default, which writes faster.',
      'settings.monthlyTokens': 'Tokens a month, for the server',
      'settings.monthlyTokens.hint':
        'Once used, no more overviews are written until the month ends (UTC). Self-hosted models count too. Send test shows how many are used.',
      'settings.userMonthlyTokens': 'Tokens a month, for each user',
      'settings.userMonthlyTokens.hint':
        'A digest of 1,000 unread articles reads about 100,000 tokens.',
      'settings.allowInstructions': 'Users may add their own instructions',
      'settings.allowInstructions.hint':
        'When off, the instructions users wrote under For me are kept but not sent.',
      'settings.feedChoice': 'Feeds to read',
      'settings.feedChoice.option.all': 'All my feeds',
      'settings.feedChoice.option.only': 'Only the feeds below',
      'settings.feedChoice.option.except': 'All but the feeds below',
      'settings.feeds': 'Feeds',
      'settings.feeds.hint': 'Used when only some feeds are read, or all but some.',
      'settings.sections': 'Sections',
      'settings.sections.hint':
        'The topics stories are sorted into, in this order; sections nothing fits are left out. Name a section in any language: its heading is written in your digest’s. With none, the default sections are used.',
      'settings.sections.item.name': 'Name',
      'settings.sections.item.about': 'What goes in it',
      'settings.length': 'Length',
      'settings.length.hint': 'Longer overviews cost more tokens.',
      'settings.length.option.brief': 'Brief: up to 2 short points a section',
      'settings.length.option.standard': 'Standard: up to 3 points a section',
      'settings.length.option.detailed': 'Detailed: up to 5 longer points a section',
      'settings.style': 'Points shown as',
      'settings.style.option.paragraphs': 'Paragraphs',
      'settings.style.option.bullets': 'Bullets',
      'settings.lead': 'Open with a lead on the common themes',
      'settings.instructions': 'Your instructions',
      'settings.instructions.hint':
        'What to focus on, leave out, or how to write, such as “Skip celebrity news; explain jargon.” Up to 1,000 characters, sent to the model with your articles. They cannot change what is sent or the overview’s format.',
      'action.estimate': 'Estimate cost',
      'action.estimate.hint':
        'What the overview of a test digest of your unread articles from the last day would read and cost now, and with a self-hosted model how long it would take, without sending it.',
    },
  },
  hooks: {
    'digest.compose': {
      async run(input, context) {
        const started = Date.now();
        const provider = providerFor(context.settings, context.fetch);
        const { overview, sections, outcome } = await compose({
          provider,
          settings: context.settings,
          userSettings: context.userSettings ?? userSettings.parse({}),
          input,
          storage: context.storage,
          userStorage: context.userStorage,
          logger: context.logger,
          signal: context.signal,
          deadline: started + DIGEST_LIMITS.timeoutSeconds * 1000 - MARGIN_MS,
          now: () => new Date(),
        });
        context.logger.info('digest composed', { outcome, provider: provider.name });
        return { overview, sections };
      },
    },
    test: {
      async run(context) {
        const checked = await providerFor(context.settings, context.fetch).check(context.signal);
        if (!checked.ok) return checked;
        const now = new Date();
        const server = await usedThisMonth(context.storage, now);
        const mine = context.userStorage ? await usedThisMonth(context.userStorage, now) : 0;
        return {
          ok: true,
          message: `${checked.message} Tokens this month: yours ${formatted(mine)} of ${formatted(context.settings.userMonthlyTokens)}, the server's ${formatted(server)} of ${formatted(context.settings.monthlyTokens)}.`,
        };
      },
    },
  },
  actions: {
    // What digest.compose would cost for a test digest now, making no request.
    estimate: {
      digest: true,
      run: async (context, digest) => ({
        ok: true,
        message: digest
          ? await estimate({
              provider: providerFor(context.settings, context.fetch),
              settings: context.settings,
              userSettings: context.userSettings ?? userSettings.parse({}),
              input: digest,
              storage: context.storage,
              userStorage: context.userStorage,
              now: () => new Date(),
            })
          : 'No test digest to estimate.',
      }),
    },
  },
});
