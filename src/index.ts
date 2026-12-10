import { definePlugin, DIGEST_LIMITS } from '@newses/plugin-api';
import { compose, estimate } from './digest.js';
import { providerFor } from './providers/index.js';
import { API_HOST } from './providers/anthropic.js';
import { BEDROCK_HOST_REGIONS, bedrockHost } from './providers/bedrock.js';
import { MESSAGES, numbers } from './messages.js';
import { instanceSettings, userSettings } from './settings.js';
import { usedThisMonth } from './usage.js';

/** Of the digest's time, what is left unused, for counting what came back. */
const MARGIN_MS = 3_000;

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
  version: '0.4.1',
  // context.language and context.message arrived in plugin API 0.1.4.
  apiVersion: '^0.1.4',
  scopes: ['user'],
  hosts: [API_HOST, ...BEDROCK_HOST_REGIONS.map(bedrockHost), OLLAMA_HOST],
  settings: { instance: instanceSettings, user: userSettings },
  messages: MESSAGES,
  hooks: {
    'digest.compose': {
      async run(input, context) {
        const started = Date.now();
        const provider = providerFor(
          context.settings,
          context.fetch,
          context.message,
          context.language,
        );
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
          say: context.message,
        });
        context.logger.info('digest composed', { outcome, provider: provider.name });
        return { overview, sections };
      },
    },
    test: {
      async run(context) {
        const checked = await providerFor(
          context.settings,
          context.fetch,
          context.message,
          context.language,
        ).check(context.signal);
        if (!checked.ok) return checked;
        const now = new Date();
        const server = await usedThisMonth(context.storage, now);
        const mine = context.userStorage ? await usedThisMonth(context.userStorage, now) : 0;
        const formatted = (tokens: number) => numbers(context.language).format(tokens);
        return {
          ok: true,
          message: context.message('text.test.usage', {
            checked: checked.message,
            mine: formatted(mine),
            myLimit: formatted(context.settings.userMonthlyTokens),
            server: formatted(server),
            serverLimit: formatted(context.settings.monthlyTokens),
          }),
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
              provider: providerFor(
                context.settings,
                context.fetch,
                context.message,
                context.language,
              ),
              settings: context.settings,
              userSettings: context.userSettings ?? userSettings.parse({}),
              input: digest,
              storage: context.storage,
              userStorage: context.userStorage,
              now: () => new Date(),
              say: context.message,
              language: context.language,
            })
          : context.message('text.estimate.noDigest'),
      }),
    },
  },
});
