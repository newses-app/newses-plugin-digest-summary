/*
 * A stand-in for the model servers in tests: api.anthropic.com's Messages and Models APIs, and
 * Bedrock's Messages API under `/anthropic`,
 * Ollama's `/api/chat` and `/api/show`, and the OpenAI API's `/v1/chat/completions` and
 * `/v1/models`, answering with responses shaped as theirs (src/test/responses.ts) and keeping
 * each request it was sent.
 */

export interface SentRequest {
  method: string;
  host: string;
  path: string;
  headers: Headers;
  body: Record<string, unknown> | null;
}

/** What the fake answers a Messages request with: a message, or a status and error. */
export type MessageAnswer = Record<string, unknown> | { status: number; error: string } | 'hang';

export class FakeApi {
  readonly requests: SentRequest[] = [];
  /** Answers to Messages requests, in order. */
  readonly messages: MessageAnswer[] = [];
  /** The status `GET /v1/models/:id` answers with. */
  modelStatus = 200;
  /** Answers to Ollama's `/api/chat`, and to the OpenAI API's `/v1/chat/completions`, in order. */
  readonly chats: MessageAnswer[] = [];
  readonly completions: MessageAnswer[] = [];
  /** What Ollama's `/api/show` answers: the model's details, or a status and error. */
  show: Record<string, unknown> | { status: number; error: string } = {
    model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': 40_960 },
    capabilities: ['completion', 'thinking'],
  };
  /** What the OpenAI API's `/v1/models` lists, or the status it answers with. */
  models: string[] | { status: number; error: string } = ['qwen3:8b'];
  /** Thrown for every request instead of answering, as the server's `fetch` refuses them. */
  refuse: Error | null = null;
  /** Requests to answer at once, and the most there were. */
  #inFlight = 0;
  maxInFlight = 0;

  readonly fetch: typeof globalThis.fetch = async (input, init) => {
    // The plugin's context gives a Request; the SDK, given this directly, a URL and options.
    const request = input instanceof Request ? input : new Request(input, init);
    if (this.refuse) throw this.refuse;
    const url = new URL(request.url);
    const text = request.method === 'GET' ? '' : await request.text();
    this.requests.push({
      method: request.method,
      host: url.host,
      path: url.pathname,
      headers: request.headers,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
    });
    const route = `${request.method} ${url.pathname}`;
    if (route === 'POST /v1/messages' || route === 'POST /anthropic/v1/messages')
      return this.#message(this.messages, request.signal);
    if (route === 'POST /api/chat') return this.#message(this.chats, request.signal);
    if (route === 'POST /v1/chat/completions')
      return this.#message(this.completions, request.signal);
    if (route === 'POST /api/show')
      return 'status' in this.show && 'error' in this.show
        ? error(this.show.status as number, this.show.error as string)
        : json(this.show);
    if (route === 'GET /v1/models')
      return Array.isArray(this.models)
        ? json({ object: 'list', data: this.models.map((id) => ({ id, object: 'model' })) })
        : error(this.models.status, this.models.error);
    if (request.method === 'GET' && url.pathname.startsWith('/v1/models/'))
      return this.modelStatus === 200
        ? json({
            type: 'model',
            id: url.pathname.slice('/v1/models/'.length),
            display_name: 'Claude',
            created_at: '2026-10-01T00:00:00Z',
          })
        : error(this.modelStatus, 'authentication_error');
    return error(404, 'not_found_error');
  };

  /** The Messages requests sent, their bodies. */
  get messageBodies(): Record<string, unknown>[] {
    return this.bodiesTo('/v1/messages');
  }

  /** The bodies of the POST requests sent to a path. */
  bodiesTo(path: string): Record<string, unknown>[] {
    return this.requests
      .filter((request) => request.method === 'POST' && request.path === path)
      .map((request) => request.body ?? {});
  }

  async #message(answers: MessageAnswer[], signal: AbortSignal): Promise<Response> {
    const answer = answers.shift();
    if (answer === undefined) throw new Error('the fake API has no answer left for a message');
    this.#inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.#inFlight);
    try {
      // A turn of the event loop, so requests sent together overlap.
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (answer === 'hang')
        return await new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            reject(signal.reason as Error);
          });
        });
      if ('status' in answer && 'error' in answer)
        return error(answer.status as number, answer.error as string);
      return json(answer);
    } finally {
      this.#inFlight--;
    }
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const error = (status: number, type: string) =>
  json({ type: 'error', error: { type, message: type } }, status);
