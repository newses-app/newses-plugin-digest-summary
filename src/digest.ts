import {
  DIGEST_LIMITS,
  type DigestComposeInput,
  type DigestEntry,
  type DigestSection,
  type PluginLogger,
  type PluginStore,
} from '@newses/plugin-api';
import { PART_TOKENS } from './providers/anthropic.js';
import type { AskOutcome, Capacity, Provider, Timing } from './providers/index.js';
import {
  type FeedArticles,
  MERGE_SYSTEM,
  mergePrompt,
  type OutputFormat,
  type Overview,
  OVERVIEW_SYSTEM,
  overviewPrompt,
  PART_SYSTEM,
  partFormat,
  partPrompt,
  partThemes,
  preferencesText,
  readPart,
  readSections,
  sectionsFormat,
  sectionsOf,
} from './prompts.js';
import { counted, english, numbers, type Say } from './messages.js';
import { costOf, dollars, premiumOf, type RequestTokens, tokensIn } from './prices.js';
import {
  DEFAULT_SECTIONS,
  INSTRUCTIONS_LENGTH,
  type InstanceSettings,
  type UserSettings,
} from './settings.js';
import { estimateTokens } from './tokens.js';
import { count, remaining } from './usage.js';

export { estimateTokens, PART_TOKENS };

/** Parts a digest is read in, at most; a larger one has larger parts, or reads the newest. */
export const MAX_PARTS = 6;
/** Of the time left, the share the parts may take, leaving the rest to the merge. */
const PARTS_SHARE = 0.6;
/**
 * Output tokens Claude is expected to use, thinking included, for the budget check: a part's,
 * and the overview's by length.
 */
const PART_OUTPUT_ESTIMATE = 3_000;
export const OUTPUT_ESTIMATE = { brief: 3_000, standard: 5_000, detailed: 8_000 } as const;
/**
 * Output tokens a self-hosted model may write, without thinking: a part's, and the overview's
 * by length; thinking adds `THINKING_TOKENS` to the overview's, as parts never think. They are its `num_predict`/`max_tokens`,
 * and are kept free of its context.
 */
const LOCAL_PART_OUTPUT = 3_000;
export const LOCAL_OUTPUT = { brief: 2_000, standard: 4_000, detailed: 7_000 } as const;
const THINKING_TOKENS = 4_000;
/** Of a self-hosted model's context, the share planned for, as token counts are estimated. */
const CONTEXT_SHARE = 0.85;
/** Input tokens the parts' themes are expected to take in the request that merges them. */
const THEMES_ESTIMATE = 800;

/**
 * Output tokens the requests are given (and expected to use): a part's, and the overview's; a
 * self-hosted model's at most half its context, leaving the rest to the prompt.
 */
export function outputTokens(capacity: Capacity, length: UserSettings['length']) {
  if (capacity.kind === 'grow')
    return { part: PART_OUTPUT_ESTIMATE, overview: OUTPUT_ESTIMATE[length] };
  const thinking = capacity.thinking ? THINKING_TOKENS : 0;
  const half = Math.floor(capacity.contextTokens / 2);
  return {
    part: Math.min(half, LOCAL_PART_OUTPUT),
    overview: Math.min(half, LOCAL_OUTPUT[length] + thinking),
  };
}

/**
 * The requests reading articles of `whole` tokens are expected to take: one, or parts and a
 * merge; `preferences` is the tokens of the reader's preferences each request carries.
 */
export function plannedRequests(
  partTokens: readonly number[] | null,
  whole: number,
  options: { preferences: number; output: { part: number; overview: number } },
): RequestTokens[] {
  const request = (input: number, output = options.output.overview) => ({
    input: input + options.preferences,
    cacheWrite: 0,
    cacheRead: 0,
    output,
  });
  if (!partTokens) return [request(whole)];
  return [
    ...partTokens.map((tokens) =>
      request(estimateTokens(PART_SYSTEM) + tokens, options.output.part),
    ),
    request(estimateTokens(MERGE_SYSTEM) + THEMES_ESTIMATE * partTokens.length),
  ];
}

/** What a digest's overview ended as, for the log. */
export type DigestOutcome =
  | 'written'
  /** Written from the parts that answered, saying how many did not. */
  | 'partial'
  | 'refused'
  | 'invalid'
  | 'over budget'
  | 'failed'
  | 'timed out'
  | 'none';

/** Whether an entry may go to the API: never one of a feed with a login, or a published page. */
export const sendable = (entry: DigestEntry) => entry.feed !== null && !entry.feed.withLogin;

/** The digest's entries the user's feed choice takes, of those that may be sent. */
export function chosen(entries: readonly DigestEntry[], settings: UserSettings): DigestEntry[] {
  const picked = new Set(settings.feeds);
  return entries.filter((entry) => {
    if (!sendable(entry)) return false;
    const id = entry.feed?.id ?? 0;
    if (settings.feedChoice === 'only') return picked.has(id);
    if (settings.feedChoice === 'except') return !picked.has(id);
    return true;
  });
}

/**
 * Entries grouped by feed, feeds in the order their newest entry comes, each entry with a ref
 * (`a1`, `a2`, … in the order given), and the entry id each ref names.
 */
export function byFeed(entries: readonly DigestEntry[]): {
  feeds: FeedArticles[];
  ids: Map<string, number>;
} {
  const feeds = new Map<number, FeedArticles>();
  const ids = new Map<string, number>();
  for (const entry of entries) {
    if (!entry.feed) continue;
    let feed = feeds.get(entry.feed.id);
    if (!feed) {
      feed = { feed: entry.feed.title, articles: [] };
      feeds.set(entry.feed.id, feed);
    }
    const ref = `a${String(ids.size + 1)}`;
    ids.set(ref, entry.id);
    feed.articles.push({ ref, title: entry.title, excerpt: entry.excerpt });
  }
  return { feeds: [...feeds.values()], ids };
}

const articleTokens = (article: FeedArticles['articles'][number]) =>
  estimateTokens(
    `<article ref="${article.ref}"><title>${article.title}</title><start>${article.excerpt ?? ''}</start>`,
  );

/** Of the share a part aims at, how far over it a feed may go to stay whole in the part. */
const PART_STRETCH = 1.1;

/**
 * Feeds packed, in order, into as few parts of at most `limit` tokens as they take, each part
 * about the same size: the articles' tokens shared evenly between them. A feed joins a part whole
 * when that keeps it within `PART_STRETCH` of its share; otherwise its articles fill the part to
 * its share and go on in the next. Every part but the last reaches its share, so there are never
 * more parts than the fewest the articles take.
 */
export function partsOf(feeds: readonly FeedArticles[], limit: number): FeedArticles[][] {
  const tokensOf = (articles: readonly FeedArticles['articles'][number][]) =>
    articles.reduce((sum, article) => sum + articleTokens(article), 0);
  const total = feeds.reduce((sum, feed) => sum + tokensOf(feed.articles), 0);
  const count = Math.max(1, Math.ceil(total / limit));
  const share = Math.ceil(total / count);
  const stretch = Math.min(limit, Math.floor(share * PART_STRETCH));
  const parts: FeedArticles[][] = [];
  let part: FeedArticles[] = [];
  let size = 0;
  const close = () => {
    if (part.length > 0) parts.push(part);
    part = [];
    size = 0;
  };
  for (const feed of feeds) {
    const tokens = tokensOf(feed.articles);
    if (size + tokens <= stretch) {
      part.push(feed);
      size += tokens;
      if (size >= share) close();
      continue;
    }
    let piece: FeedArticles = { feed: feed.feed, articles: [] };
    for (const article of feed.articles) {
      const cost = articleTokens(article);
      // One article larger than a part's room still goes in a part of its own.
      if (size > 0 && size + cost > limit) {
        if (piece.articles.length > 0) part.push(piece);
        close();
        piece = { feed: feed.feed, articles: [] };
      }
      piece.articles.push(article);
      size += cost;
      if (size >= share) {
        part.push(piece);
        close();
        piece = { feed: feed.feed, articles: [] };
      }
    }
    if (piece.articles.length > 0) part.push(piece);
  }
  close();
  return parts;
}

/** How one request ended, as the digest reads it: its text, or why it has none. */
type Asked = { ok: true; text: string } | { ok: false; outcome: AskOutcome };

/**
 * The reader's preferences as the requests give them: the sections, and the second system block
 * of the overview's requests and of the parts'. Their instructions only when the server allows.
 */
export function preferencesOf(settings: InstanceSettings, userSettings: UserSettings) {
  const sections = sectionsOf(userSettings, DEFAULT_SECTIONS);
  const instructions = settings.allowInstructions
    ? userSettings.instructions.trim().slice(0, INSTRUCTIONS_LENGTH) || null
    : null;
  const options = {
    sections,
    length: userSettings.length,
    lead: userSettings.lead,
    instructions,
  };
  return {
    sections,
    names: sections.map((section) => section.name),
    overview: preferencesText(options),
    parts: preferencesText({ ...options, forParts: true }),
  };
}

/**
 * Article tokens one request to a self-hosted model may carry: its context, less the output it
 * may write, the longer system prompt, and the reader's preferences, of which `CONTEXT_SHARE`;
 * at least one article's worth.
 */
export function contextLimit(
  capacity: Extract<Capacity, { kind: 'context' }>,
  output: { part: number; overview: number },
  preferences: string,
): number {
  const prompt = Math.max(estimateTokens(OVERVIEW_SYSTEM), estimateTokens(PART_SYSTEM));
  const room =
    Math.floor((capacity.contextTokens - Math.max(output.part, output.overview)) * CONTEXT_SHARE) -
    prompt -
    estimateTokens(preferences) -
    // The user turn's lines before the articles.
    100;
  return Math.max(room, 200);
}

/**
 * Parts a self-hosted model may read a digest in: at most `MAX_PARTS`, and no more than the
 * request merging their themes holds in its context; one when it holds none.
 */
export function contextParts(
  capacity: Extract<Capacity, { kind: 'context' }>,
  output: { part: number; overview: number },
  preferences: string,
): number {
  const room =
    Math.floor((capacity.contextTokens - output.overview) * CONTEXT_SHARE) -
    estimateTokens(MERGE_SYSTEM) -
    estimateTokens(preferences) -
    100;
  return Math.max(1, Math.min(MAX_PARTS, Math.floor(room / THEMES_ESTIMATE)));
}

/** The newest entries whose articles take at most `limit` tokens, in their order; one at least. */
function newestWithin(entries: readonly DigestEntry[], limit: number): DigestEntry[] {
  let size = 0;
  const kept: DigestEntry[] = [];
  for (const entry of entries) {
    size += articleTokens({ ref: `a${String(kept.length + 1)}`, ...entry });
    if (kept.length > 0 && size > limit) break;
    kept.push(entry);
  }
  return kept;
}

/**
 * How a digest's overview would be read: the user's chosen entries of those listed and unlisted
 * (a self-hosted model's, the newest its parts hold), by feed with their refs, the reader's
 * preferences, in one request or in parts, the requests' output tokens and expected tokens;
 * null with none chosen. `total` is every unread article the digest counts.
 */
export function planOf(
  input: DigestComposeInput,
  settings: InstanceSettings,
  userSettings: UserSettings,
  capacity: Capacity = { kind: 'grow', partTokens: PART_TOKENS },
) {
  const chosenEntries = chosen([...input.entries, ...input.unlisted], userSettings);
  if (chosenEntries.length === 0) return null;
  const preferences = preferencesOf(settings, userSettings);
  const total = chosenEntries.length + Math.max(0, input.more - input.unlisted.length);
  const output = outputTokens(capacity, userSettings.length);
  let entries = chosenEntries;
  let parts: FeedArticles[][] | null;
  let byRef: ReturnType<typeof byFeed>;
  let maxParts = MAX_PARTS;
  if (capacity.kind === 'grow') {
    byRef = byFeed(entries);
    const whole = estimateTokens(OVERVIEW_SYSTEM) + articlesTokens(byRef.feeds);
    parts =
      whole <= capacity.partTokens
        ? null
        : partsOf(byRef.feeds, Math.max(capacity.partTokens, Math.ceil(whole / MAX_PARTS)));
  } else {
    const limit = contextLimit(capacity, output, preferences.overview);
    maxParts = contextParts(capacity, output, preferences.overview);
    // Feeds packed into parts leave some room unused, so a little more than the parts hold is
    // taken, and what does not fit in `maxParts` is left out.
    entries = newestWithin(chosenEntries, Math.floor(limit * maxParts * 0.95));
    byRef = byFeed(entries);
    parts = articlesTokens(byRef.feeds) <= limit ? null : partsOf(byRef.feeds, limit);
    // One part is one request: what it holds is all that is read.
    if (maxParts === 1) parts = null;
    if (parts && parts.length > maxParts) {
      parts = parts.slice(0, maxParts);
      const read = new Set(parts.flat().flatMap((feed) => feed.articles.map((a) => a.ref)));
      entries = entries.filter((_, index) => read.has(`a${String(index + 1)}`));
      byRef = {
        feeds: byRef.feeds,
        ids: new Map([...byRef.ids].filter(([ref]) => read.has(ref))),
      };
    }
  }
  const { feeds, ids } = byRef;
  const whole = estimateTokens(OVERVIEW_SYSTEM) + articlesTokens(feeds);
  const planned = plannedRequests(parts?.map(articlesTokens) ?? null, whole, {
    preferences: estimateTokens(preferences.overview),
    output,
  });
  return {
    entries,
    chosen: chosenEntries.length,
    feeds,
    ids,
    preferences,
    total,
    parts,
    maxParts,
    planned,
    output,
  };
}

/** The overview as the digest takes it: the lead as its overview, then its sections. */
export function additionsOf(
  overview: Overview,
  userSettings: Pick<UserSettings, 'lead' | 'style'>,
): { overview: string | null; sections: DigestSection[] } {
  return {
    overview: userSettings.lead && overview.lead ? overview.lead : null,
    sections: overview.sections.map((section) => ({
      heading: section.heading,
      list: userSettings.style === 'bullets',
      items: section.points.map((point) => ({ text: point.text, entries: point.entries })),
    })),
  };
}

/** Where the speed a self-hosted model last read and wrote at is kept, in the instance's store. */
const SPEED_KEY = 'speed';

/** Tokens a second a self-hosted model read prompts and wrote answers at, last measured. */
interface Speed {
  prompt: number;
  output: number;
}

async function speedOf(storage: PluginStore): Promise<Speed | null> {
  const value = (await storage.get(SPEED_KEY)) as Partial<Speed> | null;
  return typeof value?.prompt === 'number' && typeof value.output === 'number'
    ? { prompt: value.prompt, output: value.output }
    : null;
}

/** Keeps the speed of an answer that read and wrote enough to measure it. */
async function keepSpeed(storage: PluginStore, timing: Timing): Promise<void> {
  if (timing.promptMs <= 0 || timing.outputMs <= 0 || timing.outputTokens < 50) return;
  await storage.set(SPEED_KEY, {
    prompt: (timing.promptTokens * 1000) / timing.promptMs,
    output: (timing.outputTokens * 1000) / timing.outputMs,
  } satisfies Speed);
}

/**
 * Seconds the planned requests would take at a speed, at most: the parts `parallel` at a time,
 * then the overview, each writing all the output it may.
 */
function secondsAt(speed: Speed, planned: readonly RequestTokens[], parallel: number): number {
  const seconds = planned.map((r) => r.input / speed.prompt + r.output / speed.output);
  if (seconds.length === 1) return seconds[0] ?? 0;
  const parts = seconds.slice(0, -1);
  return (
    parts.reduce((sum, s) => sum + s, 0) / Math.min(parallel, parts.length) + (seconds.at(-1) ?? 0)
  );
}

/**
 * What the overview of a digest is expected to cost, making no request, as plain text in the
 * reader's language (`say`, `language`; English by default): how it would be read, its tokens,
 * and US dollars at list prices, or why it would add nothing. A self-hosted model's has no price,
 * but how many articles its context holds, and how long it would take at the speed it last
 * answered at.
 */
export async function estimate(options: {
  provider: Pick<Provider, 'label' | 'capacity' | 'parallel'>;
  settings: InstanceSettings;
  userSettings: UserSettings;
  input: DigestComposeInput;
  storage: PluginStore;
  userStorage: PluginStore | null;
  now: () => Date;
  say?: Say;
  language?: string;
}): Promise<string> {
  const { settings, provider } = options;
  const say = options.say ?? english;
  const language = options.language ?? 'en';
  const plan = planOf(options.input, settings, options.userSettings, provider.capacity);
  if (!plan) return say('text.estimate.nothing');
  const tokens = tokensIn(plan.planned);
  const left = await remaining(
    { instance: settings.monthlyTokens, user: settings.userMonthlyTokens },
    { instance: options.storage, user: options.userStorage },
    options.now(),
  );
  const formatted = (n: number) => numbers(language).format(n);
  const count = plan.entries.length;
  const sized = {
    articles: counted(say, 'text.count.articles', count, language),
    requests: counted(say, 'text.count.requests', plan.planned.length, language),
    model: provider.label,
    tokens: formatted(tokens),
  };
  if (left < tokens) return say('text.estimate.overBudget', { ...sized, left: formatted(left) });
  const { capacity } = provider;
  if (capacity.kind === 'grow')
    return say('text.estimate.claude', {
      ...sized,
      cost: dollars(costOf(settings.model, plan.planned, premiumOf(settings)), say, language),
    });
  const sentences = [say('text.estimate.selfHosted', sized)];
  if (count < plan.chosen)
    sentences.push(
      say(`text.estimate.held.${plan.maxParts === 1 ? 'one' : 'other'}`, {
        count: formatted(count),
        chosen: formatted(plan.chosen),
        context: formatted(capacity.contextTokens),
        parts: formatted(plan.maxParts),
      }),
    );
  const speed = await speedOf(options.storage);
  if (speed) {
    const minutes = Math.max(1, Math.round(secondsAt(speed, plan.planned, provider.parallel) / 60));
    sentences.push(counted(say, 'text.estimate.minutes', minutes, language));
    if (minutes * 60 > DIGEST_LIMITS.timeoutSeconds)
      sentences.push(
        say('text.estimate.tooLong', { limit: formatted(DIGEST_LIMITS.timeoutSeconds / 60) }),
      );
  }
  return sentences.join(' ');
}

/** What a digest's overview ended as, and what it adds to the digest. */
export interface Composed {
  overview: string | null;
  sections: DigestSection[] | null;
  outcome: DigestOutcome;
}

const nothing = (outcome: DigestOutcome): Composed => ({ overview: null, sections: null, outcome });

/**
 * One digest's overview: the user's chosen entries of those listed and unlisted, read in one
 * request, or in parts whose themes a last request turns into the overview, within the budgets,
 * as a lead and sections whose points cite entries. Whatever a request ends as (refused,
 * unreadable, out of time), the digest goes out without it.
 */
export async function compose(options: {
  provider: Provider;
  settings: InstanceSettings;
  userSettings: UserSettings;
  input: DigestComposeInput;
  storage: PluginStore;
  userStorage: PluginStore | null;
  logger: PluginLogger;
  signal: AbortSignal;
  /** When the overview must be written by, in ms since the epoch. */
  deadline: number;
  now: () => Date;
  /** What the overview says of itself, in the digest's language; English by default. */
  say?: Say;
}): Promise<Composed> {
  const { provider, settings, userSettings, input, storage, userStorage, logger, signal } = options;
  const plan = planOf(input, settings, userSettings, provider.capacity);
  if (!plan) return nothing('none');
  const { entries, feeds, ids, preferences, total, parts, planned, output } = plan;
  const { names } = preferences;
  const budgets = { instance: settings.monthlyTokens, user: settings.userMonthlyTokens };
  if (
    (await remaining(budgets, { instance: storage, user: userStorage }, options.now())) <
    tokensIn(planned)
  )
    return nothing('over budget');

  // Counts are read and written back, so parts answering together count one after another.
  let counting = Promise.resolve();
  const counted = (tokens: number) => {
    counting = counting.then(async () => {
      await count(storage, tokens, options.now());
      if (userStorage) await count(userStorage, tokens, options.now());
    });
    return counting;
  };

  const ask = async (
    system: readonly [string, string],
    prompt: string,
    format: OutputFormat,
    maxTokens: number,
    by: number,
    thinking: boolean,
    /** Ends at `by`, when requests share it; the request's own timer otherwise. */
    time?: AbortSignal,
  ): Promise<Asked> => {
    // Whole milliseconds: AbortSignal.timeout refuses fractions.
    const left = Math.max(1, Math.floor(by - Date.now()));
    const ownTime = time ?? AbortSignal.timeout(left);
    const asked = await provider.ask({
      system,
      prompt,
      format,
      maxTokens,
      thinking,
      signal: AbortSignal.any([signal, ownTime]),
      timeoutMs: left,
    });
    if (asked.tokens > 0) await counted(asked.tokens);
    if (asked.ok) {
      if (asked.timing) await keepSpeed(storage, asked.timing);
      return { ok: true, text: asked.text };
    }
    if (asked.outcome !== 'failed' && asked.outcome !== 'timed out')
      return { ok: false, outcome: asked.outcome };
    // Out of its own time, rather than the digest's (which ends the digest too).
    const timedOut = !signal.aborted && (ownTime.aborted || asked.outcome === 'timed out');
    logger.warn(timedOut ? 'digest request ran out of time' : 'digest request failed', {
      provider: provider.name,
      error: String(asked.error),
    });
    return { ok: false, outcome: timedOut ? 'timed out' : 'failed' };
  };

  const language = input.language;
  const frequency = input.frequency;
  const read = (text: string) => readSections(text, { names, length: userSettings.length, ids });
  if (!parts) {
    const asked = await ask(
      [OVERVIEW_SYSTEM, preferences.overview],
      overviewPrompt({ language, frequency, total, feeds }),
      sectionsFormat(names),
      output.overview,
      options.deadline,
      true,
    );
    if (!asked.ok) return nothing(asked.outcome);
    const overview = read(asked.text);
    return overview
      ? { ...additionsOf(overview, userSettings), outcome: 'written' }
      : nothing('invalid');
  }

  const partsBy = Date.now() + Math.floor((options.deadline - Date.now()) * PARTS_SHARE);
  // One timer ends the parts' time, and a part not started by then runs out of time without a
  // request: timers can fire a little before Date.now() reaches their end.
  const partsTime = AbortSignal.timeout(Math.max(1, partsBy - Date.now()));
  const found = await pooled(parts, provider.parallel, async (part) => {
    if (partsTime.aborted) return 'timed out';
    const asked = await ask(
      [PART_SYSTEM, preferences.parts],
      partPrompt({ language, feeds: part }),
      partFormat(names),
      output.part,
      partsBy,
      // Sorting articles into themes needs no thinking; writing the overview may.
      false,
      partsTime,
    );
    if (!asked.ok) return asked.outcome;
    return (
      readPart(asked.text, { names, ids, themes: partThemes(userSettings.length) }) ?? 'invalid'
    );
  });
  // A part that failed or ran out of time leaves the overview to the parts that answered.
  const answered = parts.filter((_, index) => typeof found[index] !== 'string');
  if (answered.length === 0) return nothing(found[0] as DigestOutcome);
  const asked = await ask(
    [MERGE_SYSTEM, preferences.overview],
    mergePrompt({
      language,
      frequency,
      given: entries.length,
      read: answered.length < parts.length ? articleCount(answered.flat()) : entries.length,
      total,
      parts: found.filter((part) => typeof part !== 'string'),
    }),
    sectionsFormat(names),
    output.overview,
    options.deadline,
    true,
  );
  if (!asked.ok) return nothing(asked.outcome);
  const overview = read(asked.text);
  if (!overview) return nothing('invalid');
  const additions = additionsOf(overview, userSettings);
  if (answered.length === parts.length) return { ...additions, outcome: 'written' };
  const missed = found.filter((part) => typeof part === 'string');
  const note = missingNote(
    {
      read: articleCount(answered.flat()),
      given: entries.length,
      parts: parts.length,
      timedOut: missed.filter((outcome) => outcome === 'timed out').length,
      failed: missed.filter((outcome) => outcome !== 'timed out').length,
    },
    options.say,
    input.language,
  );
  return {
    overview: additions.overview ? withNote(additions.overview, note) : note,
    sections: additions.sections,
    outcome: 'partial',
  };
}

/** Each item run, at most `size` at once, the results in the items' order. */
async function pooled<T, R>(
  items: readonly T[],
  size: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, worker));
  return results;
}

/** What an overview written from only some parts says of the rest, in the digest's language. */
export function missingNote(
  counts: { read: number; given: number; parts: number; timedOut: number; failed: number },
  say: Say = english,
  language = 'en',
): string {
  const n = (count: number) => numbers(language).format(count);
  const { timedOut, failed } = counts;
  const key = timedOut > 0 && failed > 0 ? 'both' : timedOut > 0 ? 'timedOut' : 'failed';
  return say(`text.partial.${key}`, {
    read: n(counts.read),
    given: n(counts.given),
    parts: n(counts.parts),
    timedOut: n(timedOut),
    failed: n(failed),
  });
}

/** The overview with a last paragraph, within the digest's limit. */
const withNote = (overview: string, note: string) =>
  `${overview.slice(0, DIGEST_LIMITS.overview - note.length - 2).trimEnd()}\n\n${note}`;

/** Articles in the feeds. */
const articleCount = (feeds: readonly FeedArticles[]) =>
  feeds.reduce((sum, feed) => sum + feed.articles.length, 0);

/** Tokens the articles take in a request, about. */
const articlesTokens = (feeds: readonly FeedArticles[]) =>
  feeds.reduce(
    (sum, feed) =>
      sum +
      estimateTokens(`<feed><name>${feed.feed}</name></feed>`) +
      feed.articles.reduce((n, article) => n + articleTokens(article), 0),
    0,
  );
