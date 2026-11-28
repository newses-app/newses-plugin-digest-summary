/*
 * Messages API responses as the API returns them, for the fake API: an answer, a refusal, an
 * answer from a fallback model after a refusal, and an answer cut off at max_tokens. Then
 * Ollama's and the OpenAI API's chat answers.
 */

const usage = (input: number, output: number) => ({
  input_tokens: input,
  output_tokens: output,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
  inference_geo: 'global',
  server_tool_use: null,
  service_tier: 'standard',
});

const thinking = { type: 'thinking', thinking: '', signature: 'EqQBCkgIBxABGAIiQ...' };

/** A message answering with `answer` as its JSON text. */
export function answered(answer: unknown, tokens: { input: number; output: number }) {
  return {
    id: 'msg_01FakeAnswered',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [thinking, { type: 'text', text: JSON.stringify(answer) }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    stop_details: null,
    usage: usage(tokens.input, tokens.output),
  };
}

/** A message the model declined: no content, `stop_reason: refusal`. */
export const refused = {
  id: 'msg_01FakeRefused',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [],
  stop_reason: 'refusal',
  stop_sequence: null,
  stop_details: {
    type: 'refusal',
    category: 'general_harms',
    explanation: 'The request was declined.',
  },
  usage: usage(900, 0),
};

/** The requested model declined, and the server's default fallback answered. */
export function fellBack(answer: unknown) {
  return {
    id: 'msg_01FakeFellBack',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-4-8',
    content: [
      { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' } },
      { type: 'text', text: JSON.stringify(answer) },
    ],
    stop_reason: 'end_turn',
    stop_sequence: null,
    stop_details: null,
    usage: {
      ...usage(950, 120),
      iterations: [
        { type: 'message', model: 'claude-opus-5-5', ...usage(900, 0) },
        { type: 'fallback_message', model: 'claude-opus-4-8', ...usage(950, 120) },
      ],
    },
  };
}

/** A message cut off at max_tokens, its JSON unfinished. */
export const cutOff = {
  id: 'msg_01FakeCutOff',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [thinking, { type: 'text', text: '{"overview": "The week in' }],
  stop_reason: 'max_tokens',
  stop_sequence: null,
  stop_details: null,
  usage: usage(900, 8000),
};

/**
 * Ollama's `/api/chat` answer, not streamed, with `answer` as its JSON text: `stop`, or `length`
 * when cut off at `num_predict`; reading at 1,000 tokens a second, writing at 50.
 */
export function ollamaAnswered(
  answer: unknown,
  tokens: { input: number; output: number },
  doneReason: 'stop' | 'length' = 'stop',
) {
  return {
    model: 'qwen3:8b',
    created_at: '2026-11-27T08:00:00.000000Z',
    message: { role: 'assistant', content: JSON.stringify(answer) },
    done_reason: doneReason,
    done: true,
    total_duration: 5_000_000_000,
    load_duration: 10_000_000,
    prompt_eval_count: tokens.input,
    prompt_eval_duration: tokens.input * 1_000_000,
    eval_count: tokens.output,
    eval_duration: tokens.output * 20_000_000,
  };
}

/** The OpenAI API's chat completion with `answer` as its JSON text, with usage or without. */
export function completed(
  answer: unknown,
  tokens: { input: number; output: number } | null,
  finishReason: 'stop' | 'length' | 'content_filter' = 'stop',
) {
  return {
    id: 'chatcmpl-fake',
    object: 'chat.completion',
    created: 1_795_000_000,
    model: 'qwen3:8b',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: JSON.stringify(answer) },
        finish_reason: finishReason,
      },
    ],
    ...(tokens && {
      usage: {
        prompt_tokens: tokens.input,
        completion_tokens: tokens.output,
        total_tokens: tokens.input + tokens.output,
      },
    }),
  };
}
