import { z } from 'zod';
import { english, numbers, type Say } from '../messages.js';
import type { InstanceSettings } from '../settings.js';
import { errorDetail, isTimeout, reachText, requestJson, ServerError, trimmed } from './http.js';
import type { Asked, AskRequest, Provider } from './types.js';

/** Low, so the overview keeps to the articles; not zero, which repeats itself on small models. */
const TEMPERATURE = 0.2;

const chatAnswer = z.object({
  message: z.object({ content: z.string() }),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().optional(),
  prompt_eval_duration: z.number().optional(),
  eval_count: z.number().optional(),
  eval_duration: z.number().optional(),
});

const showAnswer = z.object({
  model_info: z.record(z.string(), z.unknown()).optional(),
  capabilities: z.array(z.string()).optional(),
});

/** The longest context a model was trained for, from `/api/show`'s `<architecture>.context_length`. */
function trainedContext(info: Record<string, unknown> | undefined): number | null {
  const entry = Object.entries(info ?? {}).find(([key]) => key.endsWith('.context_length'));
  return typeof entry?.[1] === 'number' ? entry[1] : null;
}

/**
 * A model on an Ollama server, through its own API (`/api/chat`): the context set with each
 * request (`num_ctx`), so a prompt is never cut to Ollama's default; the answer held to the
 * format's JSON schema; thinking on or off as the admin chose. The key, when set, is sent as a
 * bearer token, for an Ollama behind a proxy that asks for one (Ollama itself has no keys).
 */
export function ollamaProvider(
  settings: Pick<
    InstanceSettings,
    'baseUrl' | 'localApiKey' | 'localModel' | 'contextTokens' | 'parallelRequests' | 'thinking'
  >,
  fetch: typeof globalThis.fetch,
  say: Say = english,
  language = 'en',
): Provider {
  const formatted = (n: number) => numbers(language).format(n);
  const base = trimmed(settings.baseUrl ?? '');
  const host = base ? new URL(base).host : 'the Ollama server';
  const model = settings.localModel;
  const headers: Record<string, string> = settings.localApiKey
    ? { authorization: `Bearer ${settings.localApiKey}` }
    : {};
  return {
    name: 'ollama',
    label: say('text.label.ollama', { model }),
    capacity: {
      kind: 'context',
      contextTokens: settings.contextTokens,
      thinking: settings.thinking,
    },
    parallel: settings.parallelRequests,
    async ask(request: AskRequest): Promise<Asked> {
      let answer: z.infer<typeof chatAnswer>;
      try {
        const { status, body } = await requestJson(fetch, `${base}/api/chat`, {
          body: {
            model,
            // One system message, the fixed prompt first, so Ollama reuses what it read of it.
            messages: [
              { role: 'system', content: `${request.system[0]}\n\n${request.system[1]}` },
              { role: 'user', content: request.prompt },
            ],
            stream: false,
            format: request.format.schema,
            think: settings.thinking && request.thinking,
            // An error, rather than a prompt cut short, when it does not fit.
            truncate: false,
            shift: false,
            options: {
              num_ctx: settings.contextTokens,
              num_predict: request.maxTokens,
              temperature: TEMPERATURE,
            },
          },
          headers,
          signal: request.signal,
        });
        if (status !== 200) throw new ServerError(status, errorDetail(body));
        const parsed = chatAnswer.safeParse(body);
        if (!parsed.success) throw new Error('The Ollama server answered with something else');
        answer = parsed.data;
      } catch (error) {
        return { ok: false, outcome: isTimeout(error) ? 'timed out' : 'failed', tokens: 0, error };
      }
      const promptTokens = answer.prompt_eval_count ?? 0;
      const outputTokens = answer.eval_count ?? 0;
      const tokens = promptTokens + outputTokens;
      if (answer.done_reason !== undefined && answer.done_reason !== 'stop')
        return { ok: false, outcome: 'invalid', tokens };
      return {
        ok: true,
        text: answer.message.content,
        tokens,
        ...(answer.prompt_eval_duration !== undefined &&
          answer.eval_duration !== undefined && {
            timing: {
              promptTokens,
              promptMs: answer.prompt_eval_duration / 1e6,
              outputTokens,
              outputMs: answer.eval_duration / 1e6,
            },
          }),
      };
    },
    async check(signal) {
      if (!base) return { ok: false, message: say('text.ollama.noUrl') };
      let shown: z.infer<typeof showAnswer>;
      try {
        const { status, body } = await requestJson(fetch, `${base}/api/show`, {
          body: { model },
          headers,
          signal,
        });
        if (status === 404)
          return {
            ok: false,
            message: say('text.ollama.missingModel', { model, host }),
          };
        if (status !== 200) throw new ServerError(status, errorDetail(body));
        shown = showAnswer.parse(body);
      } catch (error) {
        return { ok: false, message: reachText(error, host, say) };
      }
      const trained = trainedContext(shown.model_info);
      if (trained !== null && settings.contextTokens > trained)
        return {
          ok: false,
          message: say('text.ollama.contextTooLarge', {
            model,
            trained: formatted(trained),
            context: formatted(settings.contextTokens),
          }),
        };
      if (settings.thinking && shown.capabilities && !shown.capabilities.includes('thinking'))
        return { ok: false, message: say('text.ollama.noThinking', { model }) };
      return {
        ok: true,
        message: say('text.ollama.works', {
          host,
          model,
          context: formatted(settings.contextTokens),
        }),
      };
    },
  };
}
