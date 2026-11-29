import { z } from 'zod';
import { estimateTokens } from '../tokens.js';
import { english, type Say } from '../messages.js';
import type { InstanceSettings } from '../settings.js';
import { errorDetail, isTimeout, reachText, requestJson, ServerError, trimmed } from './http.js';
import type { Asked, AskRequest, Provider } from './types.js';

/** Low, so the overview keeps to the articles; not zero, which repeats itself on small models. */
const TEMPERATURE = 0.2;

const completion = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
          refusal: z.string().nullable().optional(),
        }),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number() })
    .nullable()
    .optional(),
});

const models = z.object({ data: z.array(z.object({ id: z.string() })) });

/**
 * A model on a server speaking the OpenAI chat completions API (`/chat/completions` under the
 * URL set, which ends in `/v1`): llama.cpp's server, vLLM, LM Studio, LocalAI, Ollama's `/v1`.
 * The answer is held to the format's JSON schema (`response_format`); the key, when set, is
 * sent as a bearer token. The server's own context must be at least `contextTokens`.
 */
export function openaiProvider(
  settings: Pick<
    InstanceSettings,
    'baseUrl' | 'localApiKey' | 'localModel' | 'contextTokens' | 'parallelRequests'
  >,
  fetch: typeof globalThis.fetch,
  say: Say = english,
): Provider {
  const base = trimmed(settings.baseUrl ?? '');
  const host = base ? new URL(base).host : 'the server';
  const model = settings.localModel;
  const headers: Record<string, string> = settings.localApiKey
    ? { authorization: `Bearer ${settings.localApiKey}` }
    : {};
  return {
    name: 'openai',
    label: say('text.label.openai', { model, host }),
    capacity: { kind: 'context', contextTokens: settings.contextTokens, thinking: false },
    parallel: settings.parallelRequests,
    async ask(request: AskRequest): Promise<Asked> {
      let answer: z.infer<typeof completion>;
      try {
        const { status, body } = await requestJson(fetch, `${base}/chat/completions`, {
          body: {
            model,
            messages: [
              { role: 'system', content: `${request.system[0]}\n\n${request.system[1]}` },
              { role: 'user', content: request.prompt },
            ],
            response_format: {
              type: 'json_schema',
              json_schema: { name: 'digest', strict: true, schema: request.format.schema },
            },
            max_tokens: request.maxTokens,
            temperature: TEMPERATURE,
            stream: false,
          },
          headers,
          signal: request.signal,
        });
        if (status !== 200) throw new ServerError(status, errorDetail(body));
        const parsed = completion.safeParse(body);
        if (!parsed.success) throw new Error('The server answered with something else');
        answer = parsed.data;
      } catch (error) {
        return { ok: false, outcome: isTimeout(error) ? 'timed out' : 'failed', tokens: 0, error };
      }
      const [choice] = answer.choices;
      const text = choice?.message.content ?? '';
      // Servers that leave usage out are counted by estimate, so the budgets still hold.
      const tokens = answer.usage
        ? answer.usage.prompt_tokens + answer.usage.completion_tokens
        : estimateTokens(request.system.join('') + request.prompt + text);
      if (choice?.message.refusal || choice?.finish_reason === 'content_filter')
        return { ok: false, outcome: 'refused', tokens };
      if (choice?.finish_reason && choice.finish_reason !== 'stop')
        return { ok: false, outcome: 'invalid', tokens };
      return { ok: true, text, tokens };
    },
    async check(signal) {
      if (!base) return { ok: false, message: say('text.openai.noUrl') };
      let listed: z.infer<typeof models>;
      try {
        const { status, body } = await requestJson(fetch, `${base}/models`, { headers, signal });
        if (status === 401 || status === 403)
          return {
            ok: false,
            message: say('text.openai.refusedKey', { host, status }),
          };
        if (status !== 200) throw new ServerError(status, errorDetail(body));
        const parsed = models.safeParse(body);
        if (!parsed.success)
          return {
            ok: false,
            message: say('text.openai.noList', { host }),
          };
        listed = parsed.data;
      } catch (error) {
        return { ok: false, message: reachText(error, host, say) };
      }
      const ids = listed.data.map((entry) => entry.id);
      if (!ids.includes(model))
        return {
          ok: false,
          message: ids.length
            ? say('text.openai.noModelHas', { host, model, models: ids.slice(0, 5).join(', ') })
            : say('text.openai.noModel', { host, model }),
        };
      return { ok: true, message: say('text.openai.works', { host, model }) };
    },
  };
}
