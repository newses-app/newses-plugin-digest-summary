import { readFileSync } from 'node:fs';
import { type DigestComposeInput, type DigestEntry, pluginMessage } from '@newses/plugin-api';
import {
  fixtureDigestEntry,
  MemoryStore,
  runAction,
  runHook,
  runTest,
} from '@newses/plugin-api/testing';
import { describe, expect, it, vi } from 'vitest';
import { compose, estimateTokens, missingNote, PART_TOKENS, partsOf, planOf } from './digest.js';
import plugin from './index.js';
import { MESSAGES } from './messages.js';
import {
  LENGTH_LIMITS,
  MERGE_SYSTEM,
  OVERVIEW_SYSTEM,
  PART_SYSTEM,
  partFormat,
  readPart,
  readSections,
  sectionsFormat,
} from './prompts.js';
import { costOf, dollars, premiumOf, tokensIn } from './prices.js';
import { providerFor } from './providers/index.js';
import { DEFAULT_SECTIONS, instanceSettings, userSettings } from './settings.js';
import { FakeApi } from './test/fake-api.js';
import {
  answered,
  completed,
  cutOff,
  fellBack,
  ollamaAnswered,
  refused,
} from './test/responses.js';
import { monthOf } from './usage.js';

const SETTINGS = { apiKey: 'sk-ant-api03-test' };
const MONTH = `usage:${monthOf(new Date())}`;

const tech = { id: 4, title: 'Tech & Co', url: 'https://tech.example/feed', withLogin: false };
const weather = { id: 9, title: 'Weather', url: 'https://weather.example/feed', withLogin: false };
const members = { id: 2, title: 'Members', url: null, withLogin: true };
const sport = { id: 11, title: 'Sport', url: 'https://sport.example/feed', withLogin: false };

const article = (id: number, feed: DigestEntry['feed'], title = `Story ${String(id)}`) =>
  fixtureDigestEntry({
    id,
    title,
    feed,
    excerpt: `What ${title} says.`,
    contentHash: `h${String(id)}`,
  });

/** Everything one test shares: the fake API and the stores. */
function setup() {
  const api = new FakeApi();
  const storage = new MemoryStore();
  const userStorage = new MemoryStore();
  const run = (
    input: DigestComposeInput,
    options: { settings?: Record<string, unknown>; userSettings?: Record<string, unknown> } = {},
  ) =>
    runHook(plugin, 'digest.compose', input, {
      settings: { ...SETTINGS, ...options.settings },
      userSettings: options.userSettings ?? {},
      fetch: api.fetch,
      storage,
      userStorage,
    });
  return { api, storage, userStorage, run };
}

const digestOf = (
  entries: DigestEntry[],
  unlisted: DigestEntry[] = [],
  more = unlisted.length,
): DigestComposeInput => ({
  userId: 1,
  language: 'en',
  frequency: 'daily',
  entries,
  more,
  unlisted,
});

const userTurn = (body: Record<string, unknown> | undefined) =>
  (body?.messages as { content: string }[] | undefined)?.[0]?.content ?? '';
const systemOf = (body: Record<string, unknown> | undefined) =>
  (body?.system as { text: string }[] | undefined)?.[0]?.text;
/** The reader's preferences: the second system block. */
const preferencesOf = (body: Record<string, unknown> | undefined) =>
  (body?.system as { text: string }[] | undefined)?.[1]?.text ?? '';

const NAMES = DEFAULT_SECTIONS.map((section) => section.name);
const NOTHING = { overview: null, sections: null };

/** An overview's answer: a lead, and sections of points citing refs, headed by their names. */
const overviewAnswer = (
  lead: string,
  sections: {
    section: string;
    heading?: string;
    points: { text: string; refs: string[] }[];
  }[] = [],
) => ({ lead, sections: sections.map((section) => ({ heading: section.section, ...section })) });

/** One part's answer: themes by section. */
const partAnswer = (
  sections: { section: string; themes: { theme: string; articles: number; refs: string[] }[] }[],
) => ({ sections });

const outcomeOf = (logs: readonly { message: string; fields?: Record<string, unknown> }[]) =>
  logs.find((line) => line.message === 'digest composed')?.fields?.outcome;

describe('digest summary plugin', () => {
  it('has the version package.json has, and hooks only the digest and the test', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version: string;
    };
    expect(plugin.version).toBe(pkg.version);
    expect(plugin.hosts).toEqual([
      'api.anthropic.com',
      ...[
        'us-east-1',
        'us-east-2',
        'us-west-2',
        'ca-central-1',
        'eu-central-1',
        'eu-west-1',
        'eu-west-2',
        'eu-west-3',
        'ap-northeast-1',
        'ap-southeast-2',
      ].map((region) => `bedrock-runtime.${region}.amazonaws.com`),
      'ollama',
    ]);
    // Within the server's limit of hosts a plugin may ask for.
    expect(plugin.hosts?.length).toBeLessThanOrEqual(20);
    expect(Object.keys(plugin.hooks)).toEqual(['digest.compose', 'test']);
    expect(Object.keys(plugin.actions ?? {})).toEqual(['estimate']);
  });

  it('defaults to Anthropic with Opus 5.5 at low effort and budgets, and each user to all their feeds in the default sections', () => {
    expect(instanceSettings.parse(SETTINGS)).toEqual({
      ...SETTINGS,
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      effort: 'low',
      bedrockRegion: 'us-east-1',
      bedrockRouting: 'global',
      localModel: 'qwen3:8b',
      contextTokens: 16_384,
      parallelRequests: 1,
      thinking: false,
      monthlyTokens: 10_000_000,
      userMonthlyTokens: 1_000_000,
      allowInstructions: true,
    });
    // No URL by default: an admin could not save one on a host they have not approved.
    expect(instanceSettings.parse(SETTINGS)).not.toHaveProperty('baseUrl');
    expect(instanceSettings.safeParse({}).error?.issues).toEqual([
      expect.objectContaining({ path: ['apiKey'] }),
    ]);
    expect(instanceSettings.safeParse({ provider: 'ollama' }).error?.issues).toEqual([
      expect.objectContaining({ path: ['baseUrl'] }),
    ]);
    expect(
      instanceSettings.safeParse({ provider: 'openai', baseUrl: 'http://llama:8080/v1' }).success,
    ).toBe(true);
    expect(
      instanceSettings
        .safeParse({ provider: 'ollama', baseUrl: 'x', contextTokens: 4096 })
        .error?.issues.map((issue) => issue.path[0]),
    ).toEqual(['baseUrl', 'contextTokens']);
    expect(userSettings.parse({})).toEqual({
      feedChoice: 'all',
      feeds: [],
      sections: DEFAULT_SECTIONS,
      length: 'standard',
      style: 'paragraphs',
      lead: true,
      instructions: '',
    });
    expect(userSettings.safeParse({ instructions: 'x'.repeat(1001) }).success).toBe(false);
    expect(userSettings.safeParse({ sections: [{ name: ' ' }] }).success).toBe(false);
  });
});

describe('digest.compose', () => {
  it('writes one overview from the listed and unlisted articles, by feed, counting its tokens', async () => {
    const { api, storage, userStorage, run } = setup();
    api.messages.push(
      answered(
        overviewAnswer('Chips everywhere.\n\nAlso: rain.', [
          { section: 'Science', points: [{ text: 'Rain.', refs: ['a2'] }] },
          {
            section: 'Technology',
            points: [{ text: 'New chips.', refs: ['a1', 'a3', 'a1', 'a99', ' a3 '] }],
          },
        ]),
        { input: 900, output: 300 },
      ),
    );
    const { value, context } = await run(
      digestOf(
        [article(1, tech, 'New <chip>'), article(2, weather)],
        [article(3, tech), article(4, weather)],
        3,
      ),
    );
    // Sections in the reader's order, citing the entries the refs name, once each.
    expect(value).toEqual({
      overview: 'Chips everywhere.\n\nAlso: rain.',
      sections: [
        { heading: 'Technology', list: false, items: [{ text: 'New chips.', entries: [1, 3] }] },
        { heading: 'Science', list: false, items: [{ text: 'Rain.', entries: [2] }] },
      ],
    });
    expect(outcomeOf(context.logs)).toBe('written');
    const [body] = api.messageBodies;
    expect(api.messageBodies).toHaveLength(1);
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 16_000,
      fallbacks: 'default',
      output_config: { effort: 'low', format: sectionsFormat(NAMES) },
    });
    expect(systemOf(body)).toBe(OVERVIEW_SYSTEM);
    expect((body?.system as { cache_control?: unknown }[]).map((b) => b.cache_control)).toEqual([
      { type: 'ephemeral' },
      undefined,
    ]);
    expect(preferencesOf(body)).toContain(
      '<section name="World">International news, conflicts, and diplomacy</section>',
    );
    expect(preferencesOf(body)).not.toContain('<instructions>');
    expect(userTurn(body)).toBe(`Language: en
Write: an overview of this daily digest. The digest has 5 unread articles; these are the 4 newest.

<articles>
<feed>
<name>Tech &amp; Co</name>
<article ref="a1"><title>New &lt;chip&gt;</title><start>What New &lt;chip&gt; says.</start></article>
<article ref="a3"><title>Story 3</title><start>What Story 3 says.</start></article>
</feed>
<feed>
<name>Weather</name>
<article ref="a2"><title>Story 2</title><start>What Story 2 says.</start></article>
<article ref="a4"><title>Story 4</title><start>What Story 4 says.</start></article>
</feed>
</articles>`);
    expect(api.requests[0]?.headers.get('anthropic-beta')).toContain(
      'server-side-fallback-2026-07-01',
    );
    expect(await storage.get(MONTH)).toBe(1200);
    expect(await userStorage.get(MONTH)).toBe(1200);
  });

  it('says how many the digest has beyond the articles it was given', async () => {
    const { api, run } = setup();
    api.messages.push(answered(overviewAnswer('Quiet.'), { input: 10, output: 10 }));
    await run(digestOf([article(1, tech)], [article(2, tech)], 50));
    expect(userTurn(api.messageBodies[0])).toContain(
      'The digest has 51 unread articles; these are the 2 newest.',
    );
  });

  it("gives the reader's sections, length, lead, and instructions, and follows them", async () => {
    const { api, run } = setup();
    const answer = overviewAnswer('A lead nobody asked for.', [
      {
        section: 'AI & chips',
        heading: 'IA y\nchips',
        points: ['One', 'Two', 'Three'].map((text) => ({ text, refs: ['a1'] })),
      },
      { section: 'Other', points: [] },
    ]);
    api.messages.push(answered(answer, { input: 10, output: 10 }));
    const reader = {
      sections: [
        { name: 'AI & chips', about: 'Models, GPUs' },
        { name: 'ai & CHIPS' },
        { name: 'Other' },
      ],
      length: 'brief',
      style: 'bullets',
      lead: false,
      instructions: '  Skip <celebrity> news.  ',
    };
    const { value } = await run(digestOf([article(1, tech)]), { userSettings: reader });
    const [body] = api.messageBodies;
    expect(preferencesOf(body)).toBe(`<reader_preferences>
<sections>
<section name="AI &amp; chips">Models, GPUs</section>
<section name="Other"></section>
</sections>
<length>Up to 2 points a section, each about one story, the most widely covered first. Each point one sentence on its story, at most 30 words: shorter when the story has less to say. When a section has more stories than 2, its last point may instead be a roundup of the next most widely covered: "Also:" in the language named, then a few words on each story, separated by semicolons, citing an article for each; leave out what still does not fit.</length>
<lead>No lead: leave it empty.</lead>
<instructions>
Skip &lt;celebrity&gt; news.
</instructions>
</reader_preferences>`);
    expect(body?.output_config).toEqual({
      effort: 'low',
      format: sectionsFormat(['AI & chips', 'Other']),
    });
    // No lead, bullets, the brief length's 2 points, and the heading on one line.
    expect(value).toEqual({
      overview: null,
      sections: [
        {
          heading: 'IA y chips',
          list: true,
          items: [
            { text: 'One', entries: [1] },
            { text: 'Two', entries: [1] },
          ],
        },
      ],
    });

    // Instructions are left out when the server does not allow them.
    api.messages.push(answered(answer, { input: 10, output: 10 }));
    await run(digestOf([article(1, tech)]), {
      settings: { allowInstructions: false },
      userSettings: reader,
    });
    expect(preferencesOf(api.messageBodies[1])).not.toContain('celebrity');
  });

  it('keeps sections within the digest’s limits, leaving out what it does not take', async () => {
    const { api, run } = setup();
    const names = Array.from({ length: 12 }, (_, i) => `S${String(i + 1)}`);
    const refs = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
    api.messages.push(
      answered(
        overviewAnswer('', [
          { section: 'Unknown', points: [{ text: 'Made up', refs }] },
          { section: 'S2', heading: '  ', points: [{ text: 'Second', refs }] },
          ...names.map((section) => ({
            section,
            points: Array.from({ length: 3 }, () => ({ text: 'x'.repeat(700), refs: ['a1'] })),
          })),
        ]),
        { input: 10, output: 10 },
      ),
    );
    const entries = Array.from({ length: 7 }, (_, i) => article(i + 1, tech));
    const { value } = await run(digestOf(entries), {
      userSettings: { sections: names.map((name) => ({ name })) },
    });
    const sections = value?.sections ?? [];
    // A section named twice is joined, its heading its name when the answer gave none.
    expect(sections[1]?.heading).toBe('S2');
    expect(sections[1]?.items[0]).toEqual({ text: 'Second', entries: [1, 2, 3, 4, 5] });
    expect(sections[0]?.items[0]?.text).toHaveLength(600);
    expect(sections.map((section) => section.items.length)).toEqual([3, 3, 3, 3, 2]);
    expect(value?.overview).toBeNull();
  });

  it('reads only the feeds the user chose, or all but those', async () => {
    const digest = digestOf([article(1, tech), article(2, weather)]);
    const only = setup();
    only.api.messages.push(answered(overviewAnswer('Tech.'), { input: 10, output: 10 }));
    await only.run(digest, { userSettings: { feedChoice: 'only', feeds: [tech.id] } });
    expect(userTurn(only.api.messageBodies[0])).toContain('Story 1');
    expect(userTurn(only.api.messageBodies[0])).not.toContain('Story 2');

    const except = setup();
    except.api.messages.push(answered(overviewAnswer('Rain.'), { input: 10, output: 10 }));
    await except.run(digest, { userSettings: { feedChoice: 'except', feeds: [tech.id] } });
    expect(userTurn(except.api.messageBodies[0])).not.toContain('Story 1');
    expect(userTurn(except.api.messageBodies[0])).toContain('Story 2');

    const none = setup();
    const { value, context } = await none.run(digest, {
      userSettings: { feedChoice: 'only', feeds: [] },
    });
    expect(value).toEqual(NOTHING);
    expect(none.api.requests).toEqual([]);
    expect(outcomeOf(context.logs)).toBe('none');
  });

  it('never sends articles of feeds with a login, or pages', async () => {
    const { api, run } = setup();
    const page = fixtureDigestEntry({ id: 7, title: 'My page', feed: null });
    const { value } = await run(digestOf([article(5, members, 'Secret plans'), page]));
    expect(value).toEqual(NOTHING);
    expect(api.requests).toEqual([]);

    api.messages.push(answered(overviewAnswer('Tech.'), { input: 10, output: 10 }));
    await run(digestOf([article(5, members, 'Secret plans'), page, article(6, tech)]));
    const turn = userTurn(api.messageBodies[0]);
    expect(turn).toContain('Story 6');
    expect(turn).not.toContain('Secret plans');
    expect(turn).not.toContain('My page');
  });

  it('reads the fallback model’s answer after a refusal, counting both attempts', async () => {
    const { api, storage, run } = setup();
    api.messages.push(fellBack(overviewAnswer('Fallen back.')));
    const { value } = await run(digestOf([article(1, tech)]));
    expect(value).toEqual({ overview: 'Fallen back.', sections: [] });
    expect(await storage.get(MONTH)).toBe(900 + 950 + 120);
  });

  it('adds nothing when the answer is refused, cut off, or not the format asked for', async () => {
    for (const [answer, outcome] of [
      [refused, 'refused'],
      [cutOff, 'invalid'],
      [answered({ overview: 'the old shape' }, { input: 10, output: 10 }), 'invalid'],
      [answered(overviewAnswer('  '), { input: 10, output: 10 }), 'invalid'],
      [
        answered(overviewAnswer('', [{ section: 'World', points: [{ text: ' ', refs: [] }] }]), {
          input: 10,
          output: 10,
        }),
        'invalid',
      ],
      [{ status: 500, error: 'api_error' }, 'failed'],
    ] as const) {
      const { api, run } = setup();
      api.messages.push(answer);
      const { value, context } = await run(digestOf([article(1, tech)]));
      expect([outcome, value]).toEqual([outcome, NOTHING]);
      expect(outcomeOf(context.logs)).toBe(outcome);
    }
  });

  it('adds nothing when the API does not answer in time', async () => {
    const { api, storage, userStorage } = setup();
    api.messages.push('hang');
    const started = Date.now();
    const result = await compose({
      provider: providerFor(instanceSettings.parse(SETTINGS), api.fetch),
      settings: instanceSettings.parse(SETTINGS),
      userSettings: userSettings.parse({}),
      input: digestOf([article(1, tech)]),
      storage,
      userStorage,
      logger: {
        debug: () => undefined,
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
      },
      signal: new AbortController().signal,
      deadline: Date.now() + 50,
      now: () => new Date(),
    });
    expect(result).toEqual({ ...NOTHING, outcome: 'timed out' });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('makes no request past either budget', async () => {
    const { api, storage, userStorage, run } = setup();
    await userStorage.set(MONTH, 999_000);
    const { value, context } = await run(digestOf([article(1, tech)]));
    expect(value).toEqual(NOTHING);
    expect(outcomeOf(context.logs)).toBe('over budget');
    await userStorage.delete(MONTH);
    await storage.set(MONTH, 10_000_000);
    await run(digestOf([article(1, tech)]));
    expect(api.requests).toEqual([]);
  });
});

/** A feed's articles with long excerpts, so many of them take more than one request. */
const many = (feed: DigestEntry['feed'], from: number, count: number) =>
  Array.from({ length: count }, (_, i) =>
    fixtureDigestEntry({
      id: from + i,
      title: `Report ${String(from + i)}`,
      feed,
      excerpt: 'x'.repeat(1300),
    }),
  );

/** Articles the first part of a digest read by Claude in parts holds. */
const firstPartOf = (entries: DigestEntry[]) =>
  planOf(
    digestOf(entries),
    instanceSettings.parse(SETTINGS),
    userSettings.parse({}),
  )?.parts?.[0]?.reduce((n, piece) => n + piece.articles.length, 0) ?? 0;

/** A part's answer, the overview's points, and its sections, of the tech feed's first report. */
const chipsPart = partAnswer([
  { section: 'Technology', themes: [{ theme: 'Chips', articles: 150, refs: ['a1'] }] },
]);
const chipsPoints = [{ section: 'Technology', points: [{ text: 'Chips.', refs: ['a1'] }] }];
const chipsSections = [
  { heading: 'Technology', list: false, items: [{ text: 'Chips.', entries: [1] }] },
];

describe('large digests', () => {
  /** A feed of `count` articles of the same size. */
  const feedOf = (feed: string, count: number) => ({
    feed,
    articles: Array.from({ length: count }, () => ({
      ref: 'a1',
      title: 'a',
      excerpt: 'x'.repeat(300),
    })),
  });
  const size = estimateTokens(
    `<article ref="a1"><title>a</title><start>${'x'.repeat(300)}</start>`,
  );
  const shape = (parts: ReturnType<typeof partsOf>) =>
    parts.map((part) => part.map((piece) => [piece.feed, piece.articles.length]));

  it('packs feeds into as few parts as they take, of about the same size', () => {
    // 12 articles, 5 a part at most: 3 parts of 4, feed B going on in the next part.
    expect(shape(partsOf([feedOf('A', 3), feedOf('B', 2), feedOf('C', 7)], size * 5))).toEqual([
      [
        ['A', 3],
        ['B', 1],
      ],
      [
        ['B', 1],
        ['C', 3],
      ],
      [['C', 4]],
    ]);
  });

  it('keeps a feed whole when it stays within a tenth over its part’s share', () => {
    // 20 articles, 10 a part at most: 2 parts of 10; B's 1 joins A's 9 whole, as does D's 1.
    expect(
      shape(partsOf([feedOf('A', 9), feedOf('B', 1), feedOf('C', 9), feedOf('D', 1)], size * 10)),
    ).toEqual([
      [
        ['A', 9],
        ['B', 1],
      ],
      [
        ['C', 9],
        ['D', 1],
      ],
    ]);
  });

  it('leaves no part nearly empty when a small feed comes before a large one', () => {
    // As a real digest came: 2 articles, then 78 of one feed, then many small feeds.
    const feeds = [
      feedOf('Science', 2),
      feedOf('Post', 78),
      feedOf('Week', 37),
      ...Array.from({ length: 30 }, (_, i) => feedOf(`Small ${String(i)}`, 4)),
    ];
    const limit = size * 60;
    const parts = partsOf(feeds, limit);
    const sizes = parts.map((part) => part.reduce((n, piece) => n + piece.articles.length, 0));
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(237);
    expect(parts).toHaveLength(Math.ceil(237 / 60));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(Math.max(...sizes) / 2);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(60);
  });

  it('reads a digest too large for one request in parts, then writes the overview from their themes', async () => {
    const { api, storage, run } = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    const whole = entries.length * estimateTokens('x'.repeat(1340));
    expect(whole).toBeGreaterThan(PART_TOKENS);
    api.messages.push(
      answered(
        partAnswer([
          {
            section: 'Technology',
            themes: [{ theme: 'Chips <b>', articles: 120, refs: ['a1', 'a2', 'a1', 'a999'] }],
          },
          { section: 'Unknown', themes: [{ theme: 'Made up', articles: 1, refs: ['a3'] }] },
        ]),
        { input: 40_000, output: 500 },
      ),
      answered(
        partAnswer([
          { section: 'Science', themes: [{ theme: 'Storms', articles: 90, refs: ['a151'] }] },
        ]),
        { input: 40_000, output: 500 },
      ),
      answered(
        overviewAnswer('Chips and storms.', [
          { section: 'Technology', points: [{ text: 'Chips.', refs: ['a1', 'a2'] }] },
          { section: 'Science', points: [{ text: 'Storms.', refs: ['a151'] }] },
        ]),
        { input: 1_000, output: 300 },
      ),
    );
    const { value } = await run(digestOf(entries.slice(0, 100), entries.slice(100)));
    expect(value).toEqual({
      overview: 'Chips and storms.',
      sections: [
        { heading: 'Technology', list: false, items: [{ text: 'Chips.', entries: [1, 2] }] },
        { heading: 'Science', list: false, items: [{ text: 'Storms.', entries: [1001] }] },
      ],
    });
    const bodies = api.messageBodies;
    expect(bodies.map(systemOf)).toEqual([PART_SYSTEM, PART_SYSTEM, MERGE_SYSTEM]);
    expect(bodies[0]?.output_config).toEqual({ effort: 'low', format: partFormat(NAMES) });
    expect(bodies[2]?.output_config).toEqual({ effort: 'low', format: sectionsFormat(NAMES) });
    // The parts get the sections, not the overview's length or lead.
    expect(preferencesOf(bodies[0])).toContain('<section name="World">');
    expect(preferencesOf(bodies[0])).not.toContain('<length>');
    expect(preferencesOf(bodies[2])).toContain('<length>');
    expect(userTurn(bodies[0])).toContain('<article ref="a1"><title>Report 1<');
    expect(userTurn(bodies[1])).toContain('<article ref="a300"><title>Report 1150<');
    expect(userTurn(bodies[2])).toBe(`Language: en
Write: an overview of this daily digest. The digest has 300 unread articles.

<parts>
<part number="1">
<section name="Technology">
<theme articles="120" refs="a1 a2">Chips &lt;b&gt;</theme>
</section>
</part>
<part number="2">
<section name="Science">
<theme articles="90" refs="a151">Storms</theme>
</section>
</part>
</parts>`);
    expect(await storage.get(MONTH)).toBe(40_500 + 40_500 + 1_300);
  });

  it('reads the parts when time has passed since the digest started', async () => {
    // Each reading of the clock a millisecond on, so the parts' share of the time left is not whole.
    const TOKENS = { input: 10, output: 10 };
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 1));
    try {
      const { api, run } = setup();
      const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
      api.messages.push(
        answered(chipsPart, TOKENS),
        answered(
          partAnswer([
            { section: 'Science', themes: [{ theme: 'Storms', articles: 150, refs: ['a151'] }] },
          ]),
          TOKENS,
        ),
        answered(overviewAnswer('Chips and storms.'), TOKENS),
      );
      const { value } = await run(digestOf(entries.slice(0, 100), entries.slice(100)));
      expect(value).toEqual({ overview: 'Chips and storms.', sections: [] });
    } finally {
      clock.mockRestore();
    }
  });

  it('writes the overview from the parts that answered when one fails', async () => {
    const TOKENS = { input: 10, output: 10 };
    const { api, run } = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    api.messages.push(
      answered(chipsPart, TOKENS),
      { status: 529, error: 'overloaded_error' },
      answered(overviewAnswer('Chips.', chipsPoints), TOKENS),
    );
    const { value, context } = await run(digestOf(entries));
    const first = firstPartOf(entries);
    expect(value).toEqual({
      overview: `Chips.\n\nThis overview covers ${String(first)} of 300 articles: of the 2 parts they were read in, 1 failed.`,
      sections: chipsSections,
    });
    expect(outcomeOf(context.logs)).toBe('partial');
    expect(userTurn(api.messageBodies[2])).toBe(`Language: en
Write: an overview of this daily digest. The digest has 300 unread articles; these themes are from ${String(first)} of them.

<parts>
<part number="1">
<section name="Technology">
<theme articles="150" refs="a1">Chips</theme>
</section>
</part>
</parts>`);
  });

  it('says what is missing without a lead when the reader has none', async () => {
    const TOKENS = { input: 10, output: 10 };
    const { api, run } = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    api.messages.push(
      answered(chipsPart, TOKENS),
      { status: 529, error: 'overloaded_error' },
      answered(overviewAnswer('Lead', chipsPoints), TOKENS),
    );
    const { value } = await run(digestOf(entries), { userSettings: { lead: false } });
    expect(value?.overview).toMatch(
      new RegExp(`^This overview covers ${String(firstPartOf(entries))} of 300 articles`),
    );
    expect(value?.sections).toEqual(chipsSections);
  });

  it('says which parts ran out of time and which failed', async () => {
    const TOKENS = { input: 10, output: 10 };
    const { api, storage, userStorage } = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150), ...many(sport, 2001, 150)];
    api.messages.push(
      answered(chipsPart, TOKENS),
      'hang',
      { status: 529, error: 'overloaded_error' },
      answered(overviewAnswer('Chips.', chipsPoints), TOKENS),
    );
    const result = await compose({
      provider: providerFor(instanceSettings.parse(SETTINGS), api.fetch),
      settings: instanceSettings.parse(SETTINGS),
      userSettings: userSettings.parse({}),
      input: digestOf(entries),
      storage,
      userStorage,
      logger: {
        debug: () => undefined,
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
      },
      signal: new AbortController().signal,
      deadline: Date.now() + 500,
      now: () => new Date(),
    });
    expect(result).toEqual({
      overview: `Chips.\n\nThis overview covers ${String(firstPartOf(entries))} of 450 articles: of the 3 parts they were read in, 1 ran out of time and 1 failed.`,
      sections: chipsSections,
      outcome: 'partial',
    });
  });

  it('adds nothing when every part fails, without asking for the overview', async () => {
    const { api, run } = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    api.messages.push(
      { status: 529, error: 'overloaded_error' },
      { status: 529, error: 'overloaded_error' },
    );
    const { value, context } = await run(digestOf(entries));
    expect(value).toEqual(NOTHING);
    expect(outcomeOf(context.logs)).toBe('failed');
    expect(api.messageBodies).toHaveLength(2);
  });

  it('adds nothing when the overview from the parts is refused', async () => {
    const { api, run } = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    api.messages.push(
      answered(chipsPart, { input: 10, output: 10 }),
      answered(chipsPart, { input: 10, output: 10 }),
      refused,
    );
    const { value, context } = await run(digestOf(entries));
    expect(value).toEqual(NOTHING);
    expect(outcomeOf(context.logs)).toBe('refused');
  });
});

describe('test', () => {
  it('checks the key with the model, and says what this month used', async () => {
    const { api, storage, userStorage } = setup();
    await storage.set(MONTH, 1_234_567);
    await userStorage.set(MONTH, 4_321);
    const options = { settings: SETTINGS, fetch: api.fetch, storage, userStorage };
    const { value } = await runTest(plugin, options);
    expect(value).toEqual({
      ok: true,
      message:
        "The API key works with claude-opus-5-5. Tokens this month: yours 4,321 of 1,000,000, the server's 1,234,567 of 10,000,000.",
    });
    expect(api.requests[0]).toMatchObject({ method: 'GET', path: '/v1/models/claude-opus-5-5' });
    expect(api.requests[0]?.headers.get('authorization')).toBe('Bearer sk-ant-api03-test');

    api.modelStatus = 401;
    const failed = await runTest(plugin, options);
    expect(failed.value).toEqual({
      ok: false,
      message: 'The API key was refused (HTTP 401): check it in the server’s settings',
    });
  });
});

describe('messages', () => {
  it('has every message in every language', () => {
    const english = Object.keys(MESSAGES.en).sort();
    for (const [language, messages] of Object.entries(MESSAGES))
      expect(Object.keys(messages).sort(), language).toEqual(english);
  });

  it("says what a test found, and what is wrong with settings, in the reader's language", async () => {
    const { api, storage, userStorage } = setup();
    await storage.set(MONTH, 1_234_567);
    const { value } = await runTest(plugin, {
      settings: SETTINGS,
      fetch: api.fetch,
      storage,
      userStorage,
      language: 'de',
    });
    expect(value.message).toBe(
      'Der API-Schlüssel funktioniert mit claude-opus-5-5. Tokens in diesem Monat: deine 0 von 1.000.000, die des Servers 1.234.567 von 10.000.000.',
    );
    const [issue] =
      instanceSettings.safeParse({ ...SETTINGS, provider: 'ollama' }).error?.issues ?? [];
    expect(issue?.message).toBe('text.settings.baseUrl');
    expect(pluginMessage(MESSAGES, 'es', issue?.message ?? '')).toBe(
      'Un modelo propio necesita la URL de su servidor',
    );
  });

  it("estimates, and says what an overview left out, in the reader's language", async () => {
    const context = setup();
    const { value } = await runAction(plugin, 'estimate', {
      settings: SETTINGS,
      fetch: context.api.fetch,
      storage: context.storage,
      userStorage: context.userStorage,
      language: 'it',
      digest: { ...digestOf([article(1, weather)]), language: 'it' },
    });
    expect(value.message).toMatch(
      /^Un riepilogo di prova ora: 1 articolo in 1 richiesta a claude-opus-5-5 con impegno basso, circa [\d.]+ token, circa 0,\d\d\sUSD\. L'output è stimato\.$/,
    );
    const say = (key: string, params?: Record<string, string | number>) =>
      pluginMessage(MESSAGES, 'it', key, params) ?? key;
    expect(
      missingNote({ read: 12_000, given: 30_000, parts: 3, timedOut: 1, failed: 1 }, say, 'it'),
    ).toBe(
      'Questa panoramica copre 12.000 articoli su 30.000: delle 3 parti in cui sono stati letti, per 1 il tempo è scaduto e 1 non sono riuscite.',
    );
  });
});

describe('estimate cost', () => {
  const estimateOf = (
    setup_: ReturnType<typeof setup>,
    digest: DigestComposeInput,
    options: { settings?: Record<string, unknown>; userSettings?: Record<string, unknown> } = {},
  ) =>
    runAction(plugin, 'estimate', {
      settings: { ...SETTINGS, ...options.settings },
      userSettings: options.userSettings ?? {},
      fetch: setup_.api.fetch,
      storage: setup_.storage,
      userStorage: setup_.userStorage,
      digest,
    });

  it('prices what the overview of a test digest would read, making no request', async () => {
    const context = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    const digest = digestOf(entries.slice(0, 100), entries.slice(100));
    const { value } = await estimateOf(context, digest);
    expect(context.api.requests).toEqual([]);
    expect(value.ok).toBe(true);
    // Opus: $4 per million input, $20 per million output; 3,000 output a part, 5,000 the overview.
    const planned =
      planOf(digest, instanceSettings.parse(SETTINGS), userSettings.parse({}))?.planned ?? [];
    expect(planned).toHaveLength(3);
    expect(value.message).toBe(
      `A test digest now: 300 articles in 3 requests to claude-opus-5-5 at low effort, about ${new Intl.NumberFormat('en').format(tokensIn(planned))} tokens, ${dollars(costOf('claude-opus-5-5', planned))}. The output is estimated.`,
    );
    const haiku = await estimateOf(context, digest, { settings: { model: 'claude-haiku-5-5' } });
    expect(haiku.value.message).toContain('to claude-haiku-5-5 at low effort');
    expect(haiku.value.message).toMatch(/about \$0\.0\d\./);
  });

  it('reads only the chosen feeds, and says when it would add nothing', async () => {
    const context = setup();
    const digest = digestOf([article(1, tech), article(2, weather), article(3, members)]);
    const only = await estimateOf(context, digest, {
      userSettings: { feedChoice: 'only', feeds: [9] },
    });
    expect(only.value.message).toContain('A test digest now: 1 article in 1 request');
    expect(only.value.message).toContain('tokens, about $0.11.');
    const none = await estimateOf(context, digest, {
      userSettings: { feedChoice: 'only', feeds: [77] },
    });
    expect(none.value).toEqual({
      ok: true,
      message:
        "None of the test digest's articles are from feeds it reads, so it would add nothing.",
    });
    await context.userStorage.set(MONTH, 999_990);
    const over = await estimateOf(context, digest);
    expect(over.value.message).toMatch(
      /^A test digest now: 2 articles, about [\d,]+ tokens, more than the 10 left of this month's budget, so it would add nothing\.$/,
    );
  });
});

describe('prices', () => {
  it('prices input, cache writes and reads, and output', () => {
    const million = { input: 1_000_000, cacheWrite: 0, cacheRead: 0, output: 0 };
    expect(costOf('claude-opus-5-5', [million])).toBe(4);
    expect(costOf('claude-opus-5-5', [{ ...million, input: 0, cacheWrite: 1_000_000 }])).toBe(5);
    expect(costOf('claude-sonnet-5-5', [{ ...million, input: 0, cacheRead: 1_000_000 }])).toBe(0.1);
    expect(costOf('claude-sonnet-5-5', [{ ...million, input: 0, output: 1_000_000 }])).toBe(10);
    // Haiku's prompt price by each request's prompt.
    const part = { input: 100_000, cacheWrite: 0, cacheRead: 0, output: 0 };
    expect(costOf('claude-haiku-5-5', [part, part])).toBeCloseTo(0.02);
    expect(costOf('claude-haiku-5-5', [{ ...part, input: 100_001 }])).toBeCloseTo(0.05);
    expect([dollars(0.953), dollars(0.004)]).toEqual(['about $0.95', 'less than $0.01']);
    // Bedrock within a geography: 10% over list prices.
    expect(costOf('claude-opus-5-5', [million], 1.1)).toBeCloseTo(4.4);
    expect(
      [
        { provider: 'anthropic', bedrockRouting: 'geography' },
        { provider: 'bedrock', bedrockRouting: 'global' },
        { provider: 'bedrock', bedrockRouting: 'geography' },
      ].map((settings) => premiumOf(settings as Parameters<typeof premiumOf>[0])),
    ).toEqual([1, 1, 1.1]);
  });
});

const OLLAMA = { provider: 'ollama', baseUrl: 'http://ollama:11434' };
const OPENAI = { provider: 'openai', baseUrl: 'http://llm.lan:8080/v1/' };
const quiet = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** The system message and user turn of a chat request, as both self-hosted APIs take them. */
const chatTurns = (body: Record<string, unknown> | null | undefined) =>
  (body?.messages as { role: string; content: string }[] | undefined) ?? [];

describe('self-hosted models', () => {
  it('writes the overview with Ollama, giving the context, the format, and the output it may take', async () => {
    const { api, storage, userStorage, run } = setup();
    api.chats.push(
      ollamaAnswered(
        overviewAnswer('A busy day.', [
          { section: 'Technology', points: [{ text: 'Chips are faster.', refs: ['a1'] }] },
        ]),
        { input: 900, output: 200 },
      ),
    );
    const { value, context } = await run(digestOf([article(1, tech)]), {
      settings: OLLAMA,
      userSettings: { instructions: 'Explain jargon.' },
    });
    expect(value).toEqual({
      overview: 'A busy day.',
      sections: [
        {
          heading: 'Technology',
          list: false,
          items: [{ text: 'Chips are faster.', entries: [1] }],
        },
      ],
    });
    expect(outcomeOf(context.logs)).toBe('written');
    expect(api.requests.map((r) => r.path)).toEqual(['/api/chat']);
    const [body] = api.bodiesTo('/api/chat');
    expect(body).toMatchObject({
      model: 'qwen3:8b',
      stream: false,
      think: false,
      truncate: false,
      format: sectionsFormat(NAMES).schema,
      options: { num_ctx: 16_384, num_predict: 4_000 },
    });
    const [system, user] = chatTurns(body);
    expect(system?.role).toBe('system');
    expect(system?.content.startsWith(OVERVIEW_SYSTEM)).toBe(true);
    expect(system?.content).toContain('<instructions>\nExplain jargon.\n</instructions>');
    expect(user?.content).toContain('<title>Story 1</title>');
    expect(JSON.stringify(body)).not.toContain('cache_control');
    // The Anthropic key the admin set before is never sent elsewhere.
    expect(api.requests[0]?.headers.has('authorization')).toBe(false);
    // Its tokens count against the budgets; its speed is kept for estimates.
    expect(await storage.get(MONTH)).toBe(1_100);
    expect(await userStorage.get(MONTH)).toBe(1_100);
    expect(await storage.get('speed')).toEqual({ prompt: 1_000, output: 50 });
  });

  it('sends a key to an Ollama behind a proxy only when one is set', async () => {
    const api = new FakeApi();
    api.chats.push(ollamaAnswered(overviewAnswer('Lead.'), { input: 10, output: 10 }));
    const settings = { ...OLLAMA, baseUrl: 'https://llm.example', localApiKey: 'proxy-token' };
    await runHook(plugin, 'digest.compose', digestOf([article(1, tech)]), {
      settings,
      hosts: ['llm.example'],
      fetch: api.fetch,
    });
    expect(await runTest(plugin, { settings, hosts: ['llm.example'], fetch: api.fetch })).toEqual(
      expect.objectContaining({ value: expect.objectContaining({ ok: true }) as unknown }),
    );
    expect(api.requests.map((r) => [r.path, r.headers.get('authorization')])).toEqual([
      ['/api/chat', 'Bearer proxy-token'],
      ['/api/show', 'Bearer proxy-token'],
    ]);
  });

  it('thinks only when the admin lets it, with room for it', async () => {
    const { api, run } = setup();
    api.chats.push(ollamaAnswered(overviewAnswer('Lead.'), { input: 10, output: 10 }));
    await run(digestOf([article(1, tech)]), {
      settings: { ...OLLAMA, thinking: true },
      userSettings: { length: 'brief' },
    });
    expect(api.bodiesTo('/api/chat')[0]).toMatchObject({
      think: true,
      options: { num_predict: 6_000 },
    });
  });

  it('adds nothing when Ollama cuts the answer off or fails', async () => {
    const { api, run } = setup();
    api.chats.push(ollamaAnswered(overviewAnswer('Lead.'), { input: 10, output: 4000 }, 'length'));
    const cut = await run(digestOf([article(1, tech)]), { settings: OLLAMA });
    expect(cut.value).toEqual(NOTHING);
    expect(outcomeOf(cut.context.logs)).toBe('invalid');
    api.chats.push({ status: 500, error: 'model runner has unexpectedly stopped' });
    const failed = await run(digestOf([article(1, tech)]), { settings: OLLAMA });
    expect(failed.value).toEqual(NOTHING);
    expect(outcomeOf(failed.context.logs)).toBe('failed');
    expect(failed.context.logs).toContainEqual(
      expect.objectContaining({
        message: 'digest request failed',
        fields: expect.objectContaining({
          provider: 'ollama',
          error: expect.stringContaining('HTTP 500') as unknown,
        }) as unknown,
      }),
    );
  });

  it('writes the overview with a server of the OpenAI API, sending the key only when set', async () => {
    const { api, storage } = setup();
    const answer = overviewAnswer('Lead.', [
      { section: 'Science', points: [{ text: 'Rain.', refs: ['a1'] }] },
    ]);
    api.completions.push(completed(answer, { input: 700, output: 100 }), completed(answer, null));
    const options = { settings: OPENAI, hosts: ['llm.lan'] };
    const keyed = await runHook(plugin, 'digest.compose', digestOf([article(1, weather)]), {
      ...options,
      settings: { ...OPENAI, localApiKey: 'local-key' },
      fetch: api.fetch,
      storage,
    });
    expect(keyed.value?.sections).toEqual([
      { heading: 'Science', list: false, items: [{ text: 'Rain.', entries: [1] }] },
    ]);
    expect(api.requests[0]?.path).toBe('/v1/chat/completions');
    expect(api.requests[0]?.headers.get('authorization')).toBe('Bearer local-key');
    expect(api.requests[0]?.body).toMatchObject({
      model: 'qwen3:8b',
      max_tokens: 4_000,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'digest', strict: true, schema: sectionsFormat(NAMES).schema },
      },
    });
    expect(chatTurns(api.requests[0]?.body)[0]?.content.startsWith(OVERVIEW_SYSTEM)).toBe(true);
    expect(await storage.get(MONTH)).toBe(800);
    // Without a key, no authorization; without usage, tokens counted by estimate.
    await runHook(plugin, 'digest.compose', digestOf([article(1, weather)]), {
      ...options,
      fetch: api.fetch,
      storage,
    });
    expect(api.requests[1]?.headers.has('authorization')).toBe(false);
    expect(await storage.get(MONTH)).toBeGreaterThan(1_000);
  });

  it('adds nothing when the OpenAI API answer is refused or cut off', async () => {
    const { api } = setup();
    for (const [answer, outcome] of [
      [completed(overviewAnswer('Lead.'), { input: 1, output: 1 }, 'content_filter'), 'refused'],
      [completed(overviewAnswer('Lead.'), { input: 1, output: 1 }, 'length'), 'invalid'],
    ] as const) {
      api.completions.push(answer);
      const { value, context } = await runHook(
        plugin,
        'digest.compose',
        digestOf([article(1, tech)]),
        { settings: OPENAI, hosts: ['llm.lan'], fetch: api.fetch },
      );
      expect(value).toEqual(NOTHING);
      expect(outcomeOf(context.logs)).toBe(outcome);
    }
  });

  it('reads the newest articles its context holds, in at most 6 parts, one at a time', async () => {
    const { api, run } = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150), ...many(sport, 2001, 150)];
    const capacity = { kind: 'context', contextTokens: 16_384, thinking: false } as const;
    const plan = planOf(
      digestOf(entries.slice(0, 100), entries.slice(100)),
      instanceSettings.parse(OLLAMA),
      userSettings.parse({}),
      capacity,
    );
    expect(plan?.parts?.length).toBe(6);
    expect(plan?.chosen).toBe(450);
    const read = plan?.entries.length ?? 0;
    expect(read).toBeGreaterThan(60);
    expect(read).toBeLessThan(450);
    // The newest, in the digest's order, and refs only for them.
    expect(plan?.entries.map((entry) => entry.id)).toEqual(entries.slice(0, read).map((e) => e.id));
    expect(plan?.ids.size).toBe(read);
    for (let i = 0; i < 6; i++)
      api.chats.push(ollamaAnswered(chipsPart, { input: 9_000, output: 300 }));
    api.chats.push(
      ollamaAnswered(overviewAnswer('Chips.', chipsPoints), { input: 2_000, output: 400 }),
    );
    const { value } = await run(digestOf(entries.slice(0, 100), entries.slice(100)), {
      settings: OLLAMA,
    });
    expect(value).toEqual({ overview: 'Chips.', sections: chipsSections });
    expect(api.maxInFlight).toBe(1);
    const bodies = api.bodiesTo('/api/chat');
    expect(bodies).toHaveLength(7);
    expect(chatTurns(bodies[0])[0]?.content.startsWith(PART_SYSTEM)).toBe(true);
    expect(bodies[0]?.options).toMatchObject({ num_predict: 3_000 });
    expect(chatTurns(bodies[6])[0]?.content.startsWith(MERGE_SYSTEM)).toBe(true);
    expect(chatTurns(bodies[6])[1]?.content).toContain(
      `The digest has 450 unread articles; these are the ${String(read)} newest.`,
    );
    // Each part fits the context, its prompt estimated at 3 characters a token.
    for (const body of bodies.slice(0, 6)) {
      const text = chatTurns(body)
        .map((turn) => turn.content)
        .join('');
      expect(estimateTokens(text) + 3_000).toBeLessThan(16_384);
    }
  });

  /** Parts a self-hosted model with the default context reads these entries in. */
  const partsFor = (entries: DigestEntry[]) =>
    planOf(digestOf(entries), instanceSettings.parse(OLLAMA), userSettings.parse({}), {
      kind: 'context',
      contextTokens: 16_384,
      thinking: false,
    })?.parts?.length ?? 0;

  it('reads no more parts than the request merging them holds', () => {
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    const planWith = (contextTokens: number, length: 'brief' | 'detailed' = 'brief') =>
      planOf(digestOf(entries), instanceSettings.parse(OLLAMA), userSettings.parse({ length }), {
        kind: 'context',
        contextTokens,
        thinking: false,
      });
    const small = planWith(8_192);
    expect(small?.maxParts).toBeGreaterThan(1);
    expect(small?.maxParts).toBeLessThan(6);
    expect(small?.parts?.length).toBe(small?.maxParts);
    // The merge's prompt, with each part's themes, and its output fit the context.
    const merge = small?.planned.at(-1);
    expect((merge?.input ?? 0) + (merge?.output ?? 0)).toBeLessThan(8_192);
    // A detailed overview takes at most half the context, and still leaves room for its parts.
    const detailed = planWith(8_192, 'detailed');
    expect(detailed?.output.overview).toBe(4_096);
    expect(detailed?.maxParts).toBeLessThan(small?.maxParts ?? 0);
    const last = detailed?.planned.at(-1);
    expect((last?.input ?? 0) + (last?.output ?? 0)).toBeLessThan(8_192);
    expect(planWith(65_536)?.maxParts).toBe(6);
  });

  it('reads parts at once up to the requests the admin allows', async () => {
    const { api, run } = setup();
    const entries = [...many(tech, 1, 30), ...many(weather, 1001, 30)];
    const parts = partsFor(entries);
    expect(parts).toBeGreaterThan(2);
    for (let i = 0; i < parts; i++)
      api.chats.push(ollamaAnswered(chipsPart, { input: 10, output: 10 }));
    api.chats.push(
      ollamaAnswered(overviewAnswer('Chips.', chipsPoints), { input: 10, output: 10 }),
    );
    await run(digestOf(entries), { settings: { ...OLLAMA, parallelRequests: 2 } });
    expect(api.bodiesTo('/api/chat')).toHaveLength(parts + 1);
    expect(api.maxInFlight).toBe(2);
  });

  it('thinks only to write the overview, reading parts without, when the admin lets it', async () => {
    const { api, run } = setup();
    const entries = [...many(tech, 1, 30), ...many(weather, 1001, 30)];
    const settings = { ...OLLAMA, thinking: true };
    const plan = planOf(
      digestOf(entries),
      instanceSettings.parse(settings),
      userSettings.parse({}),
      { kind: 'context', contextTokens: 16_384, thinking: true },
    );
    const parts = plan?.parts?.length ?? 0;
    expect(parts).toBeGreaterThan(1);
    expect(plan?.output).toEqual({ part: 3_000, overview: 8_000 });
    for (let i = 0; i < parts; i++)
      api.chats.push(ollamaAnswered(chipsPart, { input: 10, output: 10 }));
    api.chats.push(
      ollamaAnswered(overviewAnswer('Chips.', chipsPoints), { input: 10, output: 10 }),
    );
    await run(digestOf(entries), { settings });
    const bodies = api.bodiesTo('/api/chat');
    expect(bodies).toHaveLength(parts + 1);
    for (const body of bodies.slice(0, parts))
      expect(body).toMatchObject({ think: false, options: { num_predict: 3_000 } });
    expect(bodies.at(-1)).toMatchObject({ think: true, options: { num_predict: 8_000 } });
  });

  it('leaves out the parts there was no time to start, saying so', async () => {
    const { api, storage, userStorage } = setup();
    const entries = [...many(tech, 1, 30), ...many(weather, 1001, 30)];
    const parts = partsFor(entries);
    api.chats.push(
      ollamaAnswered(chipsPart, { input: 10, output: 10 }),
      'hang',
      ollamaAnswered(overviewAnswer('Chips.', chipsPoints), { input: 10, output: 10 }),
    );
    const result = await compose({
      provider: providerFor(instanceSettings.parse(OLLAMA), api.fetch),
      settings: instanceSettings.parse(OLLAMA),
      userSettings: userSettings.parse({}),
      input: digestOf(entries),
      storage,
      userStorage,
      logger: quiet,
      signal: new AbortController().signal,
      deadline: Date.now() + 500,
      now: () => new Date(),
    });
    // The first part answered, the second hung until the parts' time ended, the rest never began.
    expect(api.bodiesTo('/api/chat')).toHaveLength(3);
    expect(result.outcome).toBe('partial');
    expect(result.overview).toMatch(
      new RegExp(
        `^Chips\\.\\n\\nThis overview covers \\d+ of 60 articles: of the ${String(parts)} parts they were read in, ${String(parts - 1)} ran out of time\\.$`,
      ),
    );
  });
});

describe('test with a self-hosted model', () => {
  const testWith = (api: FakeApi, settings: Record<string, unknown>, hosts?: string[]) =>
    runTest(plugin, { settings, fetch: api.fetch, ...(hosts && { hosts }) });

  it('checks Ollama has the model, with the context and thinking set', async () => {
    const api = new FakeApi();
    expect((await testWith(api, OLLAMA)).value).toEqual({
      ok: true,
      message:
        "Ollama at ollama:11434 has qwen3:8b, with 16,384 tokens of context. Tokens this month: yours 0 of 1,000,000, the server's 0 of 10,000,000.",
    });
    expect(api.requests[0]).toMatchObject({ path: '/api/show', body: { model: 'qwen3:8b' } });
    expect((await testWith(api, { ...OLLAMA, contextTokens: 65_536 })).value).toEqual({
      ok: false,
      message:
        'qwen3:8b takes at most 40,960 tokens of context, fewer than the 65,536 set: lower Context.',
    });
    api.show = { model_info: {}, capabilities: ['completion'] };
    expect((await testWith(api, { ...OLLAMA, thinking: true })).value.message).toBe(
      'qwen3:8b does not think: turn Thinking off.',
    );
    api.show = { status: 404, error: "model 'qwen3:8b' not found" };
    expect((await testWith(api, OLLAMA)).value).toEqual({
      ok: false,
      message:
        'qwen3:8b is not on the Ollama server at ollama:11434: pull it there with `ollama pull qwen3:8b`.',
    });
  });

  it('says what to change when the server refuses to reach the host', async () => {
    const api = new FakeApi();
    api.refuse = new TypeError('ollama is not approved for the plugin digest-summary');
    expect((await testWith(api, OLLAMA)).value.message).toBe(
      'ollama:11434 is not approved for this plugin: add it under Approved hosts',
    );
    api.refuse = new TypeError('fetch failed', {
      cause: Object.assign(new Error('172.18.0.4 is a private address'), {
        code: 'blocked_address',
      }),
    });
    expect((await testWith(api, OLLAMA)).value.message).toBe(
      "ollama:11434 is on a private network: the server's operator must add it to PLUGIN_TRUSTED_HOSTS",
    );
    api.refuse = new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
    expect((await testWith(api, OLLAMA)).value.message).toBe(
      'ollama:11434 could not be reached: connect ECONNREFUSED',
    );
  });

  it('checks the OpenAI API server lists the model, and takes the key', async () => {
    const api = new FakeApi();
    expect((await testWith(api, OPENAI, ['llm.lan'])).value).toMatchObject({
      ok: true,
      message: expect.stringMatching(/^llm\.lan:8080 has qwen3:8b\. Tokens this month/) as unknown,
    });
    expect(api.requests[0]?.path).toBe('/v1/models');
    api.models = ['gemma3:12b', 'llama3.1:8b'];
    expect((await testWith(api, OPENAI, ['llm.lan'])).value.message).toBe(
      'llm.lan:8080 has no model qwen3:8b; it has gemma3:12b, llama3.1:8b.',
    );
    api.models = { status: 401, error: 'invalid_api_key' };
    expect((await testWith(api, OPENAI, ['llm.lan'])).value.message).toBe(
      'llm.lan:8080 refused the API key (HTTP 401): check it in the server’s settings.',
    );
  });
});

describe('estimate with a self-hosted model', () => {
  it('says what its context holds and that it costs nothing a token, and how long it would take', async () => {
    const context = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    const digest = digestOf(entries.slice(0, 100), entries.slice(100));
    const estimateNow = async () =>
      (
        await runAction(plugin, 'estimate', {
          settings: OLLAMA,
          fetch: context.api.fetch,
          storage: context.storage,
          userStorage: context.userStorage,
          digest,
        })
      ).value.message;
    const first = await estimateNow();
    expect(context.api.requests).toEqual([]);
    expect(first).toMatch(
      /^A test digest now: \d+ articles in 7 requests to qwen3:8b on Ollama, about [\d,]+ tokens\. It runs on your own server, at no charge per token\. Those are the newest \d+ of 300, as many as 16,384 tokens of context hold in 6 parts\.$/,
    );
    await context.storage.set('speed', { prompt: 2_000, output: 40 });
    expect(await estimateNow()).toMatch(
      /hold in 6 parts\. At the speed it last answered at, it would take up to about \d+ minutes\. That is longer than the 5 minutes a digest waits, so parts would be left out\.$/,
    );
    await context.storage.set('speed', { prompt: 50_000, output: 5_000 });
    expect(await estimateNow()).toMatch(/it would take up to about 1 minute\.$/);
  });
});

const BEDROCK = { provider: 'bedrock', bedrockApiKey: 'ABSKQmVkcm9ja0FQSUtleS10ZXN0' };

describe('Amazon Bedrock', () => {
  const overviewOn = (api: FakeApi, lead: string) =>
    api.messages.push(answered(overviewAnswer(lead), { input: 900, output: 120 }));

  it("writes the overview with Claude on Bedrock, sending only Bedrock's key to the region's runtime", async () => {
    const { api, storage, run } = setup();
    overviewOn(api, 'On Bedrock.');
    // The Anthropic key is set too, and never sent to AWS.
    const { value } = await run(digestOf([article(1, tech)]), { settings: BEDROCK });
    expect(value).toEqual({ overview: 'On Bedrock.', sections: [] });
    expect(await storage.get(MONTH)).toBe(1_020);
    const [request] = api.requests;
    expect(request).toMatchObject({
      method: 'POST',
      host: 'bedrock-runtime.us-east-1.amazonaws.com',
      path: '/anthropic/v1/messages',
    });
    expect(request?.headers.get('x-api-key')).toBe(BEDROCK.bedrockApiKey);
    expect(request?.headers.get('authorization')).toBeNull();
    expect([...(request?.headers.values() ?? [])].join(' ')).not.toContain('sk-ant');
    // Bedrock has no server-side fallback: no beta, no fallbacks.
    expect(request?.headers.get('anthropic-beta')).toBeNull();
    const body = request?.body ?? {};
    expect(body).not.toHaveProperty('fallbacks');
    expect(body).toMatchObject({
      model: 'global.anthropic.claude-opus-5-5',
      output_config: { effort: 'low', format: { type: 'json_schema' } },
      system: [{ cache_control: { type: 'ephemeral' } }, {}],
    });
  });

  it("routes within the region's geography when the admin chooses, with the model and effort set", async () => {
    const { api, run } = setup();
    overviewOn(api, 'In the EU.');
    const settings = {
      ...BEDROCK,
      bedrockRegion: 'eu-west-1',
      bedrockRouting: 'geography',
      model: 'claude-haiku-5-5',
      effort: 'medium',
    };
    expect((await run(digestOf([article(1, tech)]), { settings })).value?.overview).toBe(
      'In the EU.',
    );
    expect(api.requests[0]?.host).toBe('bedrock-runtime.eu-west-1.amazonaws.com');
    expect(api.requests[0]?.body).toMatchObject({
      model: 'eu.anthropic.claude-haiku-5-5',
      output_config: { effort: 'medium' },
    });
  });

  it('needs its key and a region, and refuses a geography Bedrock does not have there', () => {
    const issuesOf = (settings: Record<string, unknown>) =>
      instanceSettings
        .safeParse({ ...BEDROCK, ...settings })
        .error?.issues.map((issue) => [
          issue.path[0],
          pluginMessage(
            MESSAGES,
            'en',
            issue.message,
            issue.code === 'custom' ? (issue.params as Record<string, string>) : {},
          ) ?? issue.message,
        ]);
    expect(issuesOf({ bedrockApiKey: undefined })).toEqual([
      ['bedrockApiKey', 'Bedrock needs an API key'],
    ]);
    expect(issuesOf({ bedrockRegion: 'US East' })?.[0]?.[0]).toBe('bedrockRegion');
    expect(issuesOf({ bedrockRegion: 'sa-east-1', bedrockRouting: 'geography' })).toEqual([
      ['bedrockRouting', 'Bedrock routes requests from sa-east-1 only globally'],
    ]);
    expect(
      issuesOf({
        bedrockRegion: 'ap-northeast-1',
        bedrockRouting: 'geography',
        model: 'claude-sonnet-5-5',
      }),
    ).toEqual([['bedrockRouting', 'Bedrock has claude-sonnet-5-5 within Japan only globally']]);
    for (const settings of [
      { bedrockRegion: 'ap-northeast-1', bedrockRouting: 'geography' },
      { bedrockRegion: 'ca-central-1', bedrockRouting: 'geography' },
      { bedrockRegion: 'sa-east-1' },
    ])
      expect(issuesOf(settings)).toBeUndefined();
    // An Anthropic key alone is not one for Bedrock.
    expect(instanceSettings.safeParse({ ...SETTINGS, provider: 'bedrock' }).success).toBe(false);
  });

  it('adds nothing when Claude on Bedrock declines or fails', async () => {
    for (const [answer, outcome] of [
      [refused, 'refused'],
      [{ status: 403, error: 'AccessDeniedException' }, 'failed'],
    ] as const) {
      const { api, run } = setup();
      api.messages.push(answer);
      const { value, context } = await run(digestOf([article(1, tech)]), { settings: BEDROCK });
      expect([outcome, value]).toEqual([outcome, NOTHING]);
      expect(outcomeOf(context.logs)).toBe(outcome);
      expect(api.requests).toHaveLength(1);
    }
  });
});

describe('test with Bedrock', () => {
  const testWith = (api: FakeApi, settings: Record<string, unknown> = {}) =>
    runTest(plugin, { settings: { ...BEDROCK, ...settings }, fetch: api.fetch });

  it('checks the key with a request of a few tokens, and says what to change when it fails', async () => {
    const api = new FakeApi();
    api.messages.push(answered('Hello', { input: 8, output: 2 }));
    expect((await testWith(api)).value).toEqual({
      ok: true,
      message:
        "The Bedrock API key works with global.anthropic.claude-opus-5-5 in us-east-1. Tokens this month: yours 0 of 1,000,000, the server's 0 of 10,000,000.",
    });
    expect(api.requests[0]).toMatchObject({
      host: 'bedrock-runtime.us-east-1.amazonaws.com',
      path: '/anthropic/v1/messages',
      body: { model: 'global.anthropic.claude-opus-5-5', max_tokens: 16 },
    });

    api.messages.push({
      status: 401,
      error: 'The security token included in the request is invalid.',
    });
    expect((await testWith(api)).value).toEqual({
      ok: false,
      message: 'Bedrock refused the API key (HTTP 401): check it in the server’s settings',
    });
    api.messages.push({ status: 403, error: 'You don’t have access to the model.' });
    expect(
      (await testWith(api, { bedrockRegion: 'eu-west-1', bedrockRouting: 'geography' })).value
        .message,
    ).toBe(
      'The Bedrock API key may not use claude-opus-5-5 in eu-west-1, within the EU (HTTP 403): its IAM user needs bedrock:InvokeModel and bedrock:CallWithBearerToken, and the AWS account access to the model: You don’t have access to the model.',
    );
    api.messages.push({
      status: 403,
      error:
        'anthropic.claude-haiku-5-5 is not available for this account. You can explore other available models on Amazon Bedrock. For additional access options, contact AWS Sales at https://aws.amazon.com/contact-us/sales-support/',
    });
    expect(
      (await testWith(api, { bedrockRegion: 'us-east-2', model: 'claude-haiku-5-5' })).value
        .message,
    ).toBe(
      'The AWS account may not use claude-haiku-5-5 on Bedrock yet (HTTP 403): AWS holds some models back from new or little-used accounts. Choose another model, or ask AWS Support to enable it',
    );
    api.messages.push({
      status: 403,
      error:
        'Model access is denied due to IAM user or service role is not authorized to perform the required AWS Marketplace actions (aws-marketplace:ViewSubscriptions, aws-marketplace:Subscribe) to enable access to this model.',
    });
    expect((await testWith(api)).value.message).toMatch(
      /^The AWS account has not turned on claude-opus-5-5 \(HTTP 403\): an AWS admin turns it on once/,
    );
    api.messages.push({
      status: 403,
      error:
        'User: arn:aws:iam::123456789012:user/newses-digest is not authorized to perform: bedrock:InvokeModel on resource: arn:aws:bedrock:us-east-2:123456789012:inference-profile/global.anthropic.claude-opus-5-5',
    });
    expect((await testWith(api, { bedrockRegion: 'us-east-2' })).value.message).toMatch(
      /^The Bedrock API key's IAM user may not invoke claude-opus-5-5 in us-east-2 \(HTTP 403\): its policy needs bedrock:InvokeModel on us-east-2's inference profiles, and bedrock:CallWithBearerToken: User: /,
    );
    api.messages.push({ status: 429, error: 'Too many requests' });
    expect((await testWith(api)).value.message).toBe(
      'Rate limited by Bedrock (HTTP 429): the account’s quota for claude-opus-5-5 in us-east-1 is used up for now',
    );
  });

  it("says to approve the region's host when it is not approved", async () => {
    const api = new FakeApi();
    expect((await testWith(api, { bedrockRegion: 'sa-east-1' })).value).toEqual({
      ok: false,
      message:
        'bedrock-runtime.sa-east-1.amazonaws.com is not approved for this plugin: add it under Approved hosts',
    });
    expect(api.requests).toEqual([]);
  });
});

describe('estimate with Bedrock', () => {
  it("prices it at Anthropic's list prices globally, and 10% more within a geography", async () => {
    const context = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    const digest = digestOf(entries.slice(0, 100), entries.slice(100));
    const estimateNow = async (settings: Record<string, unknown>) =>
      (
        await runAction(plugin, 'estimate', {
          settings: { ...BEDROCK, ...settings },
          fetch: context.api.fetch,
          storage: context.storage,
          userStorage: context.userStorage,
          digest,
        })
      ).value.message;
    const planned =
      planOf(digest, instanceSettings.parse(BEDROCK), userSettings.parse({}))?.planned ?? [];
    const tokens = new Intl.NumberFormat('en').format(tokensIn(planned));
    expect(await estimateNow({})).toBe(
      `A test digest now: 300 articles in 3 requests to claude-opus-5-5 at low effort on Bedrock in us-east-1, about ${tokens} tokens, ${dollars(costOf('claude-opus-5-5', planned))}. The output is estimated.`,
    );
    expect(await estimateNow({ bedrockRegion: 'eu-central-1', bedrockRouting: 'geography' })).toBe(
      `A test digest now: 300 articles in 3 requests to claude-opus-5-5 at low effort on Bedrock in eu-central-1, within the EU, about ${tokens} tokens, ${dollars(costOf('claude-opus-5-5', planned, 1.1))}. The output is estimated.`,
    );
    expect(context.api.requests).toEqual([]);
  });
});

describe('settings by provider', () => {
  const shownWhenOf = (name: keyof typeof instanceSettings.shape) =>
    (instanceSettings.shape[name].meta()?.newses as { shownWhen?: unknown } | undefined)?.shownWhen;

  it("shows each provider's own settings only, and the budgets always", () => {
    expect(shownWhenOf('apiKey')).toEqual({ provider: ['anthropic'] });
    for (const name of ['model', 'effort'] as const)
      expect(shownWhenOf(name)).toEqual({ provider: ['anthropic', 'bedrock'] });
    for (const name of ['bedrockApiKey', 'bedrockRegion', 'bedrockRouting'] as const)
      expect(shownWhenOf(name)).toEqual({ provider: ['bedrock'] });
    for (const name of [
      'baseUrl',
      'localApiKey',
      'localModel',
      'contextTokens',
      'parallelRequests',
    ] as const)
      expect(shownWhenOf(name)).toEqual({ provider: ['ollama', 'openai'] });
    expect(shownWhenOf('thinking')).toEqual({ provider: ['ollama'] });
    for (const name of [
      'provider',
      'monthlyTokens',
      'userMonthlyTokens',
      'allowInstructions',
    ] as const)
      expect(shownWhenOf(name)).toBeUndefined();
    // Still secrets and a URL, with the marks shownWhen keeps.
    expect(instanceSettings.shape.apiKey.unwrap().meta()?.newses).toEqual({ secret: true });
    expect(instanceSettings.shape.bedrockApiKey.unwrap().meta()?.newses).toEqual({ secret: true });
    expect(instanceSettings.shape.baseUrl.unwrap().meta()?.newses).toEqual({ url: true });
  });
});

describe('refs written into text', () => {
  const ids = new Map([
    ['a1', 11],
    ['a2', 12],
    ['a3', 13],
  ]);

  it('leaves them out of points, the lead, and themes, citing them instead', () => {
    const overview = readSections(
      JSON.stringify({
        lead: 'Chips and storms (a1, a2).',
        sections: [
          {
            section: 'Technology',
            heading: 'Technology',
            points: [
              { text: 'Chips sell out (a1, a2, a3).', refs: ['a1'] },
              { text: 'Storms close schools [a3]; more rain (refs: a2) is due.', refs: [] },
              { text: 'Steak sauce (A1) and (a9) stay, as do (a1, a9).', refs: ['a2'] },
            ],
          },
        ],
      }),
      { names: ['Technology'], length: 'standard', ids },
    );
    expect(overview).toEqual({
      lead: 'Chips and storms.',
      sections: [
        {
          heading: 'Technology',
          points: [
            { text: 'Chips sell out.', entries: [11, 12, 13] },
            { text: 'Storms close schools; more rain is due.', entries: [13, 12] },
            { text: 'Steak sauce (A1) and (a9) stay, as do (a1, a9).', entries: [12] },
          ],
        },
      ],
    });
    const part = readPart(
      JSON.stringify({
        sections: [
          {
            section: 'Technology',
            themes: [{ theme: 'Chips sell out (a2, a3)', articles: 2, refs: ['a2'] }],
          },
        ],
      }),
      { names: ['Technology'], ids, themes: 4 },
    );
    expect(part?.sections[0]?.themes).toEqual([
      { theme: 'Chips sell out', articles: 2, refs: ['a2', 'a3'] },
    ]);
  });

  it('tells the model refs go only in refs', () => {
    expect(OVERVIEW_SYSTEM).toContain('refs go only in refs, never in the text');
  });
});

describe('length', () => {
  it('asks for up to the length’s points of one story each, at most its length, with a roundup for the rest', async () => {
    const { api, run } = setup();
    api.messages.push(answered(overviewAnswer('Lead.'), { input: 10, output: 10 }));
    await run(digestOf([article(1, tech)]), { userSettings: { length: 'detailed' } });
    expect(preferencesOf(api.messageBodies[0])).toContain(
      '<length>Up to 5 points a section, each about one story, the most widely covered first. Each point up to four sentences on its story, at most 80 words: shorter when the story has less to say. When a section has more stories than 5, its last point may instead be a roundup of the next most widely covered: "Also:" in the language named, then a few words on each story, separated by semicolons, citing an article for each; leave out what still does not fit.</length>',
    );
    // Lengths are maximums: none asks for a number of sentences a story may not have.
    expect(Object.values(LENGTH_LIMITS).map((limits) => limits.sentences)).toEqual([
      'one sentence',
      'up to two sentences',
      'up to four sentences',
    ]);
  });

  it('keeps unrelated stories out of one point or theme, joining only the same story across parts', () => {
    for (const system of [OVERVIEW_SYSTEM, MERGE_SYSTEM]) {
      expect(system).toContain('Each point is about one story');
      expect(system).toContain('Never add a second story to a point');
      expect(system).toContain('a roundup, one for each of its stories');
    }
    expect(PART_SYSTEM).toContain('each about one story');
    expect(PART_SYSTEM).toContain('Never add a second story to a theme');
    expect(PART_SYSTEM).toContain('articles that report its story,');
    expect(PART_SYSTEM).not.toContain('roundup');
    expect(MERGE_SYSTEM).toContain('Themes about different stories stay separate points');
  });

  it('gives parts room for as many themes a section as the overview has points', async () => {
    const { api, run } = setup();
    const entries = [...many(tech, 1, 150), ...many(weather, 1001, 150)];
    const themes = Array.from({ length: 7 }, (_, i) => ({
      theme: `Theme ${String(i + 1)}`,
      articles: 2,
      refs: ['a1'],
    }));
    api.messages.push(
      answered(partAnswer([{ section: 'Technology', themes }]), { input: 10, output: 10 }),
      answered(partAnswer([]), { input: 10, output: 10 }),
      answered(overviewAnswer('Chips.', chipsPoints), { input: 10, output: 10 }),
    );
    await run(digestOf(entries), { userSettings: { length: 'detailed' } });
    const [part, , merge] = api.messageBodies;
    expect(preferencesOf(part)).toContain(
      '<themes>Up to 5 themes a section, each about one story; a section with more keeps the 5 most widely covered.</themes>',
    );
    expect(preferencesOf(part)).not.toContain('<length>');
    expect(userTurn(merge).match(/<theme /g)).toHaveLength(5);
    // The brief length's parts keep room for 4.
    api.messages.push(
      answered(partAnswer([{ section: 'Technology', themes }]), { input: 10, output: 10 }),
      answered(partAnswer([]), { input: 10, output: 10 }),
      answered(overviewAnswer('Chips.', chipsPoints), { input: 10, output: 10 }),
    );
    await run(digestOf(entries), { userSettings: { length: 'brief' } });
    expect(userTurn(api.messageBodies[5]).match(/<theme /g)).toHaveLength(4);
  });
});
