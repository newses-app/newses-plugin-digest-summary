import { type MessageParams, pluginMessage, type PluginMessages } from '@newses/plugin-api';

/**
 * The plugin's text in each language: what Settings > Plugins shows (`name`, `description`,
 * `settings.*`, `action.*`), and what the plugin says while it runs (`text.*`), read through
 * `context.message` in the reader's language. Every language has the keys English has; a test
 * checks. Counts take `.one` and `.other` keys, as messages have no plural forms.
 */
export const MESSAGES = {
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

    'text.test.usage':
      "{checked} Tokens this month: yours {mine} of {myLimit}, the server's {server} of {serverLimit}.",
    'text.settings.apiKey': 'Anthropic needs an API key',
    'text.settings.bedrockApiKey': 'Bedrock needs an API key',
    'text.settings.regionGlobal': 'Bedrock routes requests from {region} only globally',
    'text.settings.modelGlobal.us': 'Bedrock has {model} within the US only globally',
    'text.settings.modelGlobal.eu': 'Bedrock has {model} within the EU only globally',
    'text.settings.modelGlobal.au': 'Bedrock has {model} within Australia only globally',
    'text.settings.modelGlobal.jp': 'Bedrock has {model} within Japan only globally',
    'text.settings.baseUrl': 'A self-hosted model needs its server’s URL',
    'text.estimate.noDigest': 'No test digest to estimate.',
    'text.estimate.nothing':
      "None of the test digest's articles are from feeds it reads, so it would add nothing.",
    'text.estimate.overBudget':
      "A test digest now: {articles}, about {tokens} tokens, more than the {left} left of this month's budget, so it would add nothing.",
    'text.estimate.claude':
      'A test digest now: {articles} in {requests} to {model}, about {tokens} tokens, {cost}. The output is estimated.',
    'text.estimate.selfHosted':
      'A test digest now: {articles} in {requests} to {model}, about {tokens} tokens. It runs on your own server, at no charge per token.',
    'text.estimate.held.one':
      'Those are the newest {count} of {chosen}, as many as {context} tokens of context hold in one request.',
    'text.estimate.held.other':
      'Those are the newest {count} of {chosen}, as many as {context} tokens of context hold in {parts} parts.',
    'text.estimate.minutes.one':
      'At the speed it last answered at, it would take up to about {count} minute.',
    'text.estimate.minutes.other':
      'At the speed it last answered at, it would take up to about {count} minutes.',
    'text.estimate.tooLong':
      'That is longer than the {limit} minutes a digest waits, so parts would be left out.',
    'text.count.articles.one': '{count} article',
    'text.count.articles.other': '{count} articles',
    'text.count.requests.one': '{count} request',
    'text.count.requests.other': '{count} requests',
    'text.cost.under': 'less than {amount}',
    'text.cost.about': 'about {amount}',
    'text.partial.timedOut':
      'This overview covers {read} of {given} articles: of the {parts} parts they were read in, {timedOut} ran out of time.',
    'text.partial.failed':
      'This overview covers {read} of {given} articles: of the {parts} parts they were read in, {failed} failed.',
    'text.partial.both':
      'This overview covers {read} of {given} articles: of the {parts} parts they were read in, {timedOut} ran out of time and {failed} failed.',
    'text.label.claude.low': '{model} at low effort',
    'text.label.claude.medium': '{model} at medium effort',
    'text.label.claude.high': '{model} at high effort',
    'text.label.bedrock.low': '{model} at low effort on Bedrock {where}',
    'text.label.bedrock.medium': '{model} at medium effort on Bedrock {where}',
    'text.label.bedrock.high': '{model} at high effort on Bedrock {where}',
    'text.label.ollama': '{model} on Ollama',
    'text.label.openai': '{model} at {host}',
    'text.where.region': 'in {region}',
    'text.where.us': 'in {region}, within the US',
    'text.where.eu': 'in {region}, within the EU',
    'text.where.au': 'in {region}, within Australia',
    'text.where.jp': 'in {region}, within Japan',
    'text.anthropic.unauthorized':
      'The API key was refused (HTTP 401): check it in the server’s settings',
    'text.anthropic.forbidden': 'The API key may not use this model (HTTP 403)',
    'text.anthropic.notFound': 'The model was not found (HTTP 404)',
    'text.anthropic.rateLimited': 'Rate limited by the API (HTTP 429)',
    'text.anthropic.timeout': 'The API did not answer in time',
    'text.anthropic.unreachable': 'The API could not be reached',
    'text.anthropic.status': 'The API answered HTTP {status}',
    'text.anthropic.works': 'The API key works with {model}.',
    'text.bedrock.unavailable':
      'The AWS account may not use {model} on Bedrock yet (HTTP 403): AWS holds some models back from new or little-used accounts. Choose another model, or ask AWS Support to enable it',
    'text.bedrock.marketplace':
      "The AWS account has not turned on {model} (HTTP 403): an AWS admin turns it on once, as the plugin's README says, since the key may not",
    'text.bedrock.notAuthorized':
      "The Bedrock API key's IAM user may not invoke {model} {where} (HTTP 403): its policy needs bedrock:InvokeModel on {region}'s inference profiles, and bedrock:CallWithBearerToken",
    'text.bedrock.denied':
      'The Bedrock API key may not use {model} {where} (HTTP 403): its IAM user needs bedrock:InvokeModel and bedrock:CallWithBearerToken, and the AWS account access to the model',
    'text.bedrock.unauthorized':
      'Bedrock refused the API key (HTTP 401): check it in the server’s settings',
    'text.bedrock.notFound': 'Bedrock has no {model} {where} (HTTP 404)',
    'text.bedrock.rateLimited':
      'Rate limited by Bedrock (HTTP 429): the account’s quota for {model} {where} is used up for now',
    'text.bedrock.status': 'Bedrock answered HTTP {status}',
    'text.bedrock.works': 'The Bedrock API key works with {model} {where}.',
    'text.reach.status': 'The server answered HTTP {status}',
    'text.reach.timeout': '{host} did not answer in time',
    'text.reach.notApproved': '{host} is not approved for this plugin: add it under Approved hosts',
    'text.reach.private':
      "{host} is on a private network: the server's operator must add it to PLUGIN_TRUSTED_HOSTS",
    'text.reach.unreachable': '{host} could not be reached',
    'text.ollama.noUrl': 'Set the URL of the Ollama server.',
    'text.ollama.missingModel':
      '{model} is not on the Ollama server at {host}: pull it there with `ollama pull {model}`.',
    'text.ollama.contextTooLarge':
      '{model} takes at most {trained} tokens of context, fewer than the {context} set: lower Context.',
    'text.ollama.noThinking': '{model} does not think: turn Thinking off.',
    'text.ollama.works': 'Ollama at {host} has {model}, with {context} tokens of context.',
    'text.openai.noUrl': 'Set the URL of the server, ending in /v1.',
    'text.openai.refusedKey':
      '{host} refused the API key (HTTP {status}): check it in the server’s settings.',
    'text.openai.noList': '{host} did not list its models: check that the URL ends in /v1.',
    'text.openai.noModel': '{host} has no model {model}.',
    'text.openai.noModelHas': '{host} has no model {model}; it has {models}.',
    'text.openai.works': '{host} has {model}.',
  },
  de: {
    name: 'Zusammenfassung der Übersicht',
    description:
      'Beginnt deine E-Mail-Übersicht mit einer Zusammenfassung dessen, worum es in deinen ungelesenen Artikeln geht, geschrieben von einem KI-Modell: eine Einleitung zu ihren gemeinsamen Themen, dann Rubriken, deren Punkte auf die Artikel verlinken, auf die sie sich stützen. Titel, Feed-Name und erste Zeilen der ungelesenen Artikel der Feeds, die du wählst, gehen mit deinen Rubriken und Anweisungen an das Modell, das die Administration des Servers gewählt hat: Claude über Anthropic (api.anthropic.com), mit dem API-Schlüssel des Servers zu den kommerziellen Bedingungen von Anthropic; Claude über Amazon Bedrock (bedrock-runtime.REGION.amazonaws.com, in der von der Administration festgelegten Region), mit dem Bedrock-API-Schlüssel des Servers zu den Bedingungen dieses AWS-Kontos; oder ein Modell, das betrieben wird, wo der Server betrieben wird, unter der von der Administration festgelegten Adresse. Artikel aus Feeds mit Anmeldung und von dir veröffentlichte Seiten werden nie gesendet, Links ebenso wenig.',
    'settings.provider': 'Modell von',
    'settings.provider.hint':
      'Anthropic berechnet jede Anfrage dem API-Schlüssel, Amazon Bedrock dem AWS-Konto seines API-Schlüssels. Ein selbst gehostetes Modell läuft auf einem Server, den du betreibst, etwa dem Ollama des Docker-Beispiels des Plugins. Für jedes muss sein Host oben freigegeben sein.',
    'settings.provider.option.anthropic': 'Anthropic (Claude)',
    'settings.provider.option.bedrock': 'Amazon Bedrock (Claude)',
    'settings.provider.option.ollama': 'Ollama, selbst gehostet',
    'settings.provider.option.openai':
      'Selbst gehosteter Server mit der OpenAI-API (llama.cpp, vLLM, LM Studio…)',
    'settings.apiKey': 'Anthropic-API-Schlüssel',
    'settings.apiKey.hint':
      'Aus der Claude Console (platform.claude.com), unter API Keys: Jede Anfrage wird ihm berechnet. Wird nur an Anthropic gesendet. Als Geheimnis gespeichert.',
    'settings.model': 'Claude-Modell',
    'settings.model.hint':
      'Opus schreibt am besten, Haiku kostet am wenigsten. Dieselben Modelle auf Bedrock.',
    'settings.model.option.claude-opus-5-5': 'Claude Opus 5.5',
    'settings.model.option.claude-sonnet-5-5': 'Claude Sonnet 5.5',
    'settings.model.option.claude-haiku-5-5': 'Claude Haiku 5.5',
    'settings.effort': 'Aufwand von Claude',
    'settings.effort.hint':
      'Wie viel Claude nachdenkt, bevor es schreibt; mehr kostet mehr Tokens und dauert länger, und eine Übersicht wartet höchstens fünf Minuten.',
    'settings.effort.option.low': 'Niedrig',
    'settings.effort.option.medium': 'Mittel',
    'settings.effort.option.high': 'Hoch',
    'settings.bedrockApiKey': 'Bedrock-API-Schlüssel',
    'settings.bedrockApiKey.hint':
      'Ein langfristiger Amazon-Bedrock-API-Schlüssel aus der Bedrock-Konsole (API keys) oder vom IAM-Benutzer, zu dem er gehört, der bedrock:InvokeModel und bedrock:CallWithBearerToken braucht: Jede Anfrage wird seinem AWS-Konto berechnet. Gib ihm ein Ablaufdatum und ersetze ihn vorher. Wird nur an Bedrock gesendet. Als Geheimnis gespeichert.',
    'settings.bedrockRegion': 'Bedrock-Region',
    'settings.bedrockRegion.hint':
      'Die AWS-Region, an die Anfragen gehen, etwa us-east-1 oder eu-west-1. Gib ihren Host oben frei: bedrock-runtime.REGION.amazonaws.com.',
    'settings.bedrockRouting': 'Bedrock-Routing',
    'settings.bedrockRouting.hint':
      'Wo Bedrock jede Anfrage ausführen darf. Innerhalb des Gebiets der Region (die USA einschließlich der Regionen Kanadas, die EU, Australien oder Japan) kostet es 10 % mehr.',
    'settings.bedrockRouting.option.global': 'In jeder Region weltweit',
    'settings.bedrockRouting.option.geography': 'Innerhalb des Gebiets der Region',
    'settings.baseUrl': 'URL des selbst gehosteten Servers',
    'settings.baseUrl.hint':
      'Die von Ollama, etwa http://ollama:11434, oder die der OpenAI-API, endend auf /v1, etwa http://llama:8080/v1. Ihr Host muss oben freigegeben und, in einem privaten Netz, in PLUGIN_TRUSTED_HOSTS des Servers aufgeführt sein.',
    'settings.localApiKey': 'Schlüssel des selbst gehosteten Servers',
    'settings.localApiKey.hint':
      'Nur wenn der Server einen verlangt, etwa ein Server mit der OpenAI-API, der mit einem Schlüssel gestartet wurde, oder ein Ollama hinter einem Proxy, der ein Bearer-Token prüft. Wird als Bearer-Token gesendet. Als Geheimnis gespeichert.',
    'settings.localModel': 'Selbst gehostetes Modell',
    'settings.localModel.hint':
      'So, wie der Server es nennt, etwa qwen3:8b bei Ollama. Lade es dort zuerst herunter; Test senden prüft es.',
    'settings.contextTokens': 'Kontext in Tokens',
    'settings.contextTokens.hint':
      'Was das Modell in einer Anfrage liest und schreibt: Die neuesten Artikel, die hineinpassen, werden gelesen, in bis zu 6 Anfragen und einer weiteren für die Zusammenfassung. Wird mit jeder Anfrage an Ollama gesendet; ein Server mit der OpenAI-API muss mit mindestens so viel gestartet werden (-c bei llama.cpp). Mehr liest mehr Artikel, braucht mehr Speicher und dauert länger.',
    'settings.parallelRequests': 'Gleichzeitige Anfragen',
    'settings.parallelRequests.hint':
      'Teile einer großen Übersicht, die zusammen gelesen werden. Halte dich an das, was der Server gleichzeitig ausführt (OLLAMA_NUM_PARALLEL bei Ollama), sonst warten sie, bis sie dran sind.',
    'settings.thinking': 'Das selbst gehostete Modell zuerst nachdenken lassen',
    'settings.thinking.hint':
      'Für Ollama-Modelle, die nachdenken, etwa Qwen 3: Das Modell denkt nach, bevor es die Zusammenfassung schreibt (Teile einer großen Übersicht werden ohne gelesen), auf Kosten von Platz und Zeit der Antwort, sodass Zusammenfassungen länger dauern. Standardmäßig aus, was schneller schreibt.',
    'settings.monthlyTokens': 'Tokens pro Monat für den Server',
    'settings.monthlyTokens.hint':
      'Sind sie aufgebraucht, werden bis Monatsende (UTC) keine Zusammenfassungen mehr geschrieben. Selbst gehostete Modelle zählen auch. Test senden zeigt, wie viele verbraucht sind.',
    'settings.userMonthlyTokens': 'Tokens pro Monat für jedes Konto',
    'settings.userMonthlyTokens.hint':
      'Eine Übersicht mit 1.000 ungelesenen Artikeln liest etwa 100.000 Tokens.',
    'settings.allowInstructions': 'Eigene Anweisungen erlauben',
    'settings.allowInstructions.hint':
      'Wenn aus, bleiben die Anweisungen, die unter Für mich geschrieben wurden, erhalten, werden aber nicht gesendet.',
    'settings.feedChoice': 'Zu lesende Feeds',
    'settings.feedChoice.option.all': 'Alle meine Feeds',
    'settings.feedChoice.option.only': 'Nur die Feeds unten',
    'settings.feedChoice.option.except': 'Alle außer den Feeds unten',
    'settings.feeds': 'Feeds',
    'settings.feeds.hint': 'Gilt, wenn nur manche Feeds gelesen werden oder alle außer manchen.',
    'settings.sections': 'Rubriken',
    'settings.sections.hint':
      'Die Themen, nach denen Meldungen sortiert werden, in dieser Reihenfolge; Rubriken, zu denen nichts passt, fallen weg. Benenne eine Rubrik in jeder Sprache: Ihre Überschrift wird in der Sprache deiner Übersicht geschrieben. Ohne Rubriken gelten die vorgegebenen.',
    'settings.sections.item.name': 'Name',
    'settings.sections.item.about': 'Was hineingehört',
    'settings.length': 'Länge',
    'settings.length.hint': 'Längere Zusammenfassungen kosten mehr Tokens.',
    'settings.length.option.brief': 'Kurz: bis zu 2 kurze Punkte pro Rubrik',
    'settings.length.option.standard': 'Standard: bis zu 3 Punkte pro Rubrik',
    'settings.length.option.detailed': 'Ausführlich: bis zu 5 längere Punkte pro Rubrik',
    'settings.style': 'Punkte als',
    'settings.style.option.paragraphs': 'Absätze',
    'settings.style.option.bullets': 'Aufzählung',
    'settings.lead': 'Mit einer Einleitung zu den gemeinsamen Themen beginnen',
    'settings.instructions': 'Deine Anweisungen',
    'settings.instructions.hint':
      'Worauf du Wert legst, was wegbleiben soll oder wie geschrieben wird, etwa „Klatsch weglassen; Fachbegriffe erklären.“ Bis zu 1.000 Zeichen, mit deinen Artikeln an das Modell gesendet. Sie ändern nicht, was gesendet wird, und nicht das Format der Zusammenfassung.',
    'action.estimate': 'Kosten schätzen',
    'action.estimate.hint':
      'Was die Zusammenfassung einer Testübersicht deiner ungelesenen Artikel des letzten Tages jetzt lesen und kosten würde, und bei einem selbst gehosteten Modell, wie lange sie dauern würde, ohne sie zu senden.',

    'text.test.usage':
      '{checked} Tokens in diesem Monat: deine {mine} von {myLimit}, die des Servers {server} von {serverLimit}.',
    'text.settings.apiKey': 'Anthropic braucht einen API-Schlüssel',
    'text.settings.bedrockApiKey': 'Bedrock braucht einen API-Schlüssel',
    'text.settings.regionGlobal': 'Bedrock leitet Anfragen aus {region} nur weltweit weiter',
    'text.settings.modelGlobal.us': 'Bedrock hat {model} innerhalb der USA nur weltweit',
    'text.settings.modelGlobal.eu': 'Bedrock hat {model} innerhalb der EU nur weltweit',
    'text.settings.modelGlobal.au': 'Bedrock hat {model} innerhalb Australiens nur weltweit',
    'text.settings.modelGlobal.jp': 'Bedrock hat {model} innerhalb Japans nur weltweit',
    'text.settings.baseUrl': 'Ein selbst gehostetes Modell braucht die URL seines Servers',
    'text.estimate.noDigest': 'Keine Testübersicht zum Schätzen.',
    'text.estimate.nothing':
      'Keiner der Artikel der Testübersicht stammt aus Feeds, die sie liest, also würde sie nichts hinzufügen.',
    'text.estimate.overBudget':
      'Eine Testübersicht jetzt: {articles}, etwa {tokens} Tokens, mehr als die {left}, die vom Budget dieses Monats übrig sind, also würde sie nichts hinzufügen.',
    'text.estimate.claude':
      'Eine Testübersicht jetzt: {articles} in {requests} an {model}, etwa {tokens} Tokens, {cost}. Die Ausgabe ist geschätzt.',
    'text.estimate.selfHosted':
      'Eine Testübersicht jetzt: {articles} in {requests} an {model}, etwa {tokens} Tokens. Sie läuft auf deinem eigenen Server, ohne Kosten pro Token.',
    'text.estimate.held.one':
      'Das sind die neuesten {count} von {chosen}, so viele, wie {context} Tokens Kontext in einer Anfrage fassen.',
    'text.estimate.held.other':
      'Das sind die neuesten {count} von {chosen}, so viele, wie {context} Tokens Kontext in {parts} Teilen fassen.',
    'text.estimate.minutes.one':
      'Bei der Geschwindigkeit der letzten Antwort würde es bis zu etwa {count} Minute dauern.',
    'text.estimate.minutes.other':
      'Bei der Geschwindigkeit der letzten Antwort würde es bis zu etwa {count} Minuten dauern.',
    'text.estimate.tooLong':
      'Das ist länger als die {limit} Minuten, die eine Übersicht wartet, also würden Teile wegfallen.',
    'text.count.articles.one': '{count} Artikel',
    'text.count.articles.other': '{count} Artikel',
    'text.count.requests.one': '{count} Anfrage',
    'text.count.requests.other': '{count} Anfragen',
    'text.cost.under': 'weniger als {amount}',
    'text.cost.about': 'etwa {amount}',
    'text.partial.timedOut':
      'Diese Zusammenfassung umfasst {read} von {given} Artikeln: Von den {parts} Teilen, in denen sie gelesen wurden, liefen {timedOut} in eine Zeitüberschreitung.',
    'text.partial.failed':
      'Diese Zusammenfassung umfasst {read} von {given} Artikeln: Von den {parts} Teilen, in denen sie gelesen wurden, schlugen {failed} fehl.',
    'text.partial.both':
      'Diese Zusammenfassung umfasst {read} von {given} Artikeln: Von den {parts} Teilen, in denen sie gelesen wurden, liefen {timedOut} in eine Zeitüberschreitung und {failed} schlugen fehl.',
    'text.label.claude.low': '{model} mit niedrigem Aufwand',
    'text.label.claude.medium': '{model} mit mittlerem Aufwand',
    'text.label.claude.high': '{model} mit hohem Aufwand',
    'text.label.bedrock.low': '{model} mit niedrigem Aufwand auf Bedrock {where}',
    'text.label.bedrock.medium': '{model} mit mittlerem Aufwand auf Bedrock {where}',
    'text.label.bedrock.high': '{model} mit hohem Aufwand auf Bedrock {where}',
    'text.label.ollama': '{model} auf Ollama',
    'text.label.openai': '{model} auf {host}',
    'text.where.region': 'in {region}',
    'text.where.us': 'in {region}, innerhalb der USA',
    'text.where.eu': 'in {region}, innerhalb der EU',
    'text.where.au': 'in {region}, innerhalb Australiens',
    'text.where.jp': 'in {region}, innerhalb Japans',
    'text.anthropic.unauthorized':
      'Der API-Schlüssel wurde abgelehnt (HTTP 401): Prüfe ihn in den Einstellungen des Servers',
    'text.anthropic.forbidden': 'Der API-Schlüssel darf dieses Modell nicht verwenden (HTTP 403)',
    'text.anthropic.notFound': 'Das Modell wurde nicht gefunden (HTTP 404)',
    'text.anthropic.rateLimited': 'Von der API gedrosselt (HTTP 429)',
    'text.anthropic.timeout': 'Die API hat nicht rechtzeitig geantwortet',
    'text.anthropic.unreachable': 'Die API war nicht erreichbar',
    'text.anthropic.status': 'Die API hat mit HTTP {status} geantwortet',
    'text.anthropic.works': 'Der API-Schlüssel funktioniert mit {model}.',
    'text.bedrock.unavailable':
      'Das AWS-Konto darf {model} auf Bedrock noch nicht verwenden (HTTP 403): AWS hält manche Modelle für neue oder wenig genutzte Konten zurück. Wähle ein anderes Modell oder bitte den AWS Support, es freizuschalten',
    'text.bedrock.marketplace':
      'Das AWS-Konto hat {model} nicht eingeschaltet (HTTP 403): Eine AWS-Administration schaltet es einmal ein, wie die README des Plugins beschreibt, da der Schlüssel es nicht darf',
    'text.bedrock.notAuthorized':
      'Der IAM-Benutzer des Bedrock-API-Schlüssels darf {model} {where} nicht aufrufen (HTTP 403): Seine Richtlinie braucht bedrock:InvokeModel für die Inferenzprofile von {region} und bedrock:CallWithBearerToken',
    'text.bedrock.denied':
      'Der Bedrock-API-Schlüssel darf {model} {where} nicht verwenden (HTTP 403): Sein IAM-Benutzer braucht bedrock:InvokeModel und bedrock:CallWithBearerToken und das AWS-Konto Zugriff auf das Modell',
    'text.bedrock.unauthorized':
      'Bedrock hat den API-Schlüssel abgelehnt (HTTP 401): Prüfe ihn in den Einstellungen des Servers',
    'text.bedrock.notFound': 'Bedrock hat {model} {where} nicht (HTTP 404)',
    'text.bedrock.rateLimited':
      'Von Bedrock gedrosselt (HTTP 429): Das Kontingent des Kontos für {model} {where} ist vorerst aufgebraucht',
    'text.bedrock.status': 'Bedrock hat mit HTTP {status} geantwortet',
    'text.bedrock.works': 'Der Bedrock-API-Schlüssel funktioniert mit {model} {where}.',
    'text.reach.status': 'Der Server hat mit HTTP {status} geantwortet',
    'text.reach.timeout': '{host} hat nicht rechtzeitig geantwortet',
    'text.reach.notApproved':
      '{host} ist für dieses Plugin nicht freigegeben: Füge es unter Freigegebene Hosts hinzu',
    'text.reach.private':
      '{host} liegt in einem privaten Netz: Wer den Server betreibt, muss es zu PLUGIN_TRUSTED_HOSTS hinzufügen',
    'text.reach.unreachable': '{host} war nicht erreichbar',
    'text.ollama.noUrl': 'Gib die URL des Ollama-Servers ein.',
    'text.ollama.missingModel':
      '{model} ist nicht auf dem Ollama-Server unter {host}: Lade es dort mit `ollama pull {model}` herunter.',
    'text.ollama.contextTooLarge':
      '{model} nimmt höchstens {trained} Tokens Kontext, weniger als die eingestellten {context}: Verringere den Kontext.',
    'text.ollama.noThinking': '{model} denkt nicht nach: Schalte das Nachdenken aus.',
    'text.ollama.works': 'Ollama unter {host} hat {model}, mit {context} Tokens Kontext.',
    'text.openai.noUrl': 'Gib die URL des Servers ein, endend auf /v1.',
    'text.openai.refusedKey':
      '{host} hat den API-Schlüssel abgelehnt (HTTP {status}): Prüfe ihn in den Einstellungen des Servers.',
    'text.openai.noList':
      '{host} hat seine Modelle nicht aufgelistet: Prüfe, ob die URL auf /v1 endet.',
    'text.openai.noModel': '{host} hat kein Modell {model}.',
    'text.openai.noModelHas': '{host} hat kein Modell {model}; es hat {models}.',
    'text.openai.works': '{host} hat {model}.',
  },
  es: {
    name: 'Panorama del resumen',
    description:
      'Empieza tu resumen por correo con un panorama de lo que tratan tus artículos sin leer, escrito por un modelo de IA: una introducción a sus temas comunes y luego secciones temáticas cuyos puntos enlazan los artículos en los que se basan. El título, el nombre de la fuente y las primeras líneas de los artículos sin leer de las fuentes que elijas van, con tus secciones e instrucciones, al modelo que eligió la administración del servidor: Claude a través de Anthropic (api.anthropic.com), con la clave de API del servidor según las condiciones comerciales de Anthropic; Claude a través de Amazon Bedrock (bedrock-runtime.REGION.amazonaws.com, en la región que fijó la administración), con la clave de API de Bedrock del servidor según las condiciones de esa cuenta de AWS; o un modelo que ejecuta quien opera el servidor, en la dirección que fijó la administración. Nunca se envían artículos de fuentes con datos de acceso ni páginas que hayas publicado, ni tampoco enlaces.',
    'settings.provider': 'Modelo de',
    'settings.provider.hint':
      'Anthropic cobra cada solicitud a la clave de API, y Amazon Bedrock a la cuenta de AWS de su clave de API. Un modelo propio se ejecuta en un servidor tuyo, como el Ollama del ejemplo de Docker del complemento. Cada uno necesita su host aprobado arriba.',
    'settings.provider.option.anthropic': 'Anthropic (Claude)',
    'settings.provider.option.bedrock': 'Amazon Bedrock (Claude)',
    'settings.provider.option.ollama': 'Ollama, en tu servidor',
    'settings.provider.option.openai':
      'Servidor propio con la API de OpenAI (llama.cpp, vLLM, LM Studio…)',
    'settings.apiKey': 'Clave de API de Anthropic',
    'settings.apiKey.hint':
      'De la Claude Console (platform.claude.com), en API keys: cada solicitud se le cobra. Solo se envía a Anthropic. Se guarda como secreto.',
    'settings.model': 'Modelo de Claude',
    'settings.model.hint': 'Opus escribe mejor, Haiku cuesta menos. Los mismos modelos en Bedrock.',
    'settings.model.option.claude-opus-5-5': 'Claude Opus 5.5',
    'settings.model.option.claude-sonnet-5-5': 'Claude Sonnet 5.5',
    'settings.model.option.claude-haiku-5-5': 'Claude Haiku 5.5',
    'settings.effort': 'Esfuerzo de Claude',
    'settings.effort.hint':
      'Cuánto piensa Claude antes de escribir; más cuesta más tokens y tarda más, y un resumen espera como máximo cinco minutos.',
    'settings.effort.option.low': 'Bajo',
    'settings.effort.option.medium': 'Medio',
    'settings.effort.option.high': 'Alto',
    'settings.bedrockApiKey': 'Clave de API de Bedrock',
    'settings.bedrockApiKey.hint':
      'Una clave de API de Amazon Bedrock a largo plazo, de la consola de Bedrock (API keys) o del usuario de IAM al que pertenece, que necesita bedrock:InvokeModel y bedrock:CallWithBearerToken: cada solicitud se cobra a su cuenta de AWS. Ponle una caducidad y reemplázala antes. Solo se envía a Bedrock. Se guarda como secreto.',
    'settings.bedrockRegion': 'Región de Bedrock',
    'settings.bedrockRegion.hint':
      'La región de AWS a la que se envían las solicitudes, como us-east-1 o eu-west-1. Aprueba su host arriba: bedrock-runtime.REGION.amazonaws.com.',
    'settings.bedrockRouting': 'Enrutamiento de Bedrock',
    'settings.bedrockRouting.hint':
      'Dónde puede ejecutar Bedrock cada solicitud. Dentro de la zona geográfica de la región (EE. UU., que incluye las regiones de Canadá, la UE, Australia o Japón) cuesta un 10 % más.',
    'settings.bedrockRouting.option.global': 'Cualquier región del mundo',
    'settings.bedrockRouting.option.geography': 'Dentro de la zona geográfica de la región',
    'settings.baseUrl': 'URL del servidor propio',
    'settings.baseUrl.hint':
      'La de Ollama, como http://ollama:11434, o la de la API de OpenAI, terminada en /v1, como http://llama:8080/v1. Su host debe estar aprobado arriba y, en una red privada, figurar en PLUGIN_TRUSTED_HOSTS del servidor.',
    'settings.localApiKey': 'Clave del servidor propio',
    'settings.localApiKey.hint':
      'Solo si el servidor la pide, como un servidor con la API de OpenAI iniciado con una clave, o un Ollama detrás de un proxy que comprueba un token bearer. Se envía como token bearer. Se guarda como secreto.',
    'settings.localModel': 'Modelo propio',
    'settings.localModel.hint':
      'Tal como lo llama el servidor, como qwen3:8b en Ollama. Descárgalo allí antes; Enviar prueba lo comprueba.',
    'settings.contextTokens': 'Contexto, en tokens',
    'settings.contextTokens.hint':
      'Lo que el modelo lee y escribe en una solicitud: se leen los artículos más recientes que caben, en hasta 6 solicitudes y una más para el panorama. Se envía a Ollama con cada solicitud; un servidor con la API de OpenAI debe iniciarse con al menos esto (-c de llama.cpp). Más lee más artículos, ocupa más memoria y tarda más.',
    'settings.parallelRequests': 'Solicitudes a la vez',
    'settings.parallelRequests.hint':
      'Partes de un resumen grande que se leen juntas. No pases de lo que el servidor ejecuta a la vez (OLLAMA_NUM_PARALLEL de Ollama), o esperarán su turno.',
    'settings.thinking': 'Dejar que el modelo propio piense antes',
    'settings.thinking.hint':
      'Para modelos de Ollama que piensan, como Qwen 3: el modelo piensa antes de escribir el panorama (las partes de un resumen grande se leen sin pensar), a costa del espacio y el tiempo de la respuesta, así que los panoramas tardan más. Desactivado por defecto, lo que escribe más rápido.',
    'settings.monthlyTokens': 'Tokens al mes, para el servidor',
    'settings.monthlyTokens.hint':
      'Una vez usados, no se escriben más panoramas hasta que termine el mes (UTC). Los modelos propios también cuentan. Enviar prueba muestra cuántos se han usado.',
    'settings.userMonthlyTokens': 'Tokens al mes, para cada cuenta',
    'settings.userMonthlyTokens.hint':
      'Un resumen de 1000 artículos sin leer lee unos 100 000 tokens.',
    'settings.allowInstructions': 'Permitir instrucciones propias',
    'settings.allowInstructions.hint':
      'Desactivado, las instrucciones escritas en Para mí se conservan pero no se envían.',
    'settings.feedChoice': 'Fuentes que leer',
    'settings.feedChoice.option.all': 'Todas mis fuentes',
    'settings.feedChoice.option.only': 'Solo las fuentes de abajo',
    'settings.feedChoice.option.except': 'Todas menos las fuentes de abajo',
    'settings.feeds': 'Fuentes',
    'settings.feeds.hint': 'Se usa cuando solo se leen algunas fuentes, o todas menos algunas.',
    'settings.sections': 'Secciones',
    'settings.sections.hint':
      'Los temas en los que se ordenan las noticias, en este orden; se omiten las secciones en las que no encaja nada. Nombra una sección en cualquier idioma: su título se escribe en el de tu resumen. Sin ninguna, se usan las secciones predeterminadas.',
    'settings.sections.item.name': 'Nombre',
    'settings.sections.item.about': 'Qué va en ella',
    'settings.length': 'Extensión',
    'settings.length.hint': 'Los panoramas más largos cuestan más tokens.',
    'settings.length.option.brief': 'Breve: hasta 2 puntos cortos por sección',
    'settings.length.option.standard': 'Estándar: hasta 3 puntos por sección',
    'settings.length.option.detailed': 'Detallado: hasta 5 puntos más largos por sección',
    'settings.style': 'Mostrar los puntos como',
    'settings.style.option.paragraphs': 'Párrafos',
    'settings.style.option.bullets': 'Viñetas',
    'settings.lead': 'Empezar con una introducción a los temas comunes',
    'settings.instructions': 'Tus instrucciones',
    'settings.instructions.hint':
      'En qué centrarse, qué omitir o cómo escribir, como “Omite la prensa rosa; explica la jerga.” Hasta 1000 caracteres, enviados al modelo con tus artículos. No pueden cambiar lo que se envía ni el formato del panorama.',
    'action.estimate': 'Estimar el coste',
    'action.estimate.hint':
      'Lo que leería y costaría ahora el panorama de un resumen de prueba de tus artículos sin leer del último día, y con un modelo propio cuánto tardaría, sin enviarlo.',

    'text.test.usage':
      '{checked} Tokens este mes: los tuyos {mine} de {myLimit}, los del servidor {server} de {serverLimit}.',
    'text.settings.apiKey': 'Anthropic necesita una clave de API',
    'text.settings.bedrockApiKey': 'Bedrock necesita una clave de API',
    'text.settings.regionGlobal': 'Bedrock solo enruta las solicitudes de {region} globalmente',
    'text.settings.modelGlobal.us': 'Bedrock solo tiene {model} globalmente, no dentro de EE. UU.',
    'text.settings.modelGlobal.eu': 'Bedrock solo tiene {model} globalmente, no dentro de la UE',
    'text.settings.modelGlobal.au':
      'Bedrock solo tiene {model} globalmente, no dentro de Australia',
    'text.settings.modelGlobal.jp': 'Bedrock solo tiene {model} globalmente, no dentro de Japón',
    'text.settings.baseUrl': 'Un modelo propio necesita la URL de su servidor',
    'text.estimate.noDigest': 'No hay ningún resumen de prueba que estimar.',
    'text.estimate.nothing':
      'Ninguno de los artículos del resumen de prueba es de fuentes que lee, así que no añadiría nada.',
    'text.estimate.overBudget':
      'Un resumen de prueba ahora: {articles}, unos {tokens} tokens, más que los {left} que quedan del presupuesto de este mes, así que no añadiría nada.',
    'text.estimate.claude':
      'Un resumen de prueba ahora: {articles} en {requests} a {model}, unos {tokens} tokens, {cost}. La salida es una estimación.',
    'text.estimate.selfHosted':
      'Un resumen de prueba ahora: {articles} en {requests} a {model}, unos {tokens} tokens. Se ejecuta en tu propio servidor, sin coste por token.',
    'text.estimate.held.one':
      'Son los {count} más recientes de {chosen}, tantos como caben en {context} tokens de contexto en una solicitud.',
    'text.estimate.held.other':
      'Son los {count} más recientes de {chosen}, tantos como caben en {context} tokens de contexto en {parts} partes.',
    'text.estimate.minutes.one':
      'A la velocidad de su última respuesta, tardaría hasta unos {count} minuto.',
    'text.estimate.minutes.other':
      'A la velocidad de su última respuesta, tardaría hasta unos {count} minutos.',
    'text.estimate.tooLong':
      'Es más que los {limit} minutos que espera un resumen, así que se omitirían partes.',
    'text.count.articles.one': '{count} artículo',
    'text.count.articles.other': '{count} artículos',
    'text.count.requests.one': '{count} solicitud',
    'text.count.requests.other': '{count} solicitudes',
    'text.cost.under': 'menos de {amount}',
    'text.cost.about': 'unos {amount}',
    'text.partial.timedOut':
      'Este panorama abarca {read} de {given} artículos: de las {parts} partes en que se leyeron, {timedOut} se quedaron sin tiempo.',
    'text.partial.failed':
      'Este panorama abarca {read} de {given} artículos: de las {parts} partes en que se leyeron, {failed} fallaron.',
    'text.partial.both':
      'Este panorama abarca {read} de {given} artículos: de las {parts} partes en que se leyeron, {timedOut} se quedaron sin tiempo y {failed} fallaron.',
    'text.label.claude.low': '{model} con esfuerzo bajo',
    'text.label.claude.medium': '{model} con esfuerzo medio',
    'text.label.claude.high': '{model} con esfuerzo alto',
    'text.label.bedrock.low': '{model} con esfuerzo bajo en Bedrock {where}',
    'text.label.bedrock.medium': '{model} con esfuerzo medio en Bedrock {where}',
    'text.label.bedrock.high': '{model} con esfuerzo alto en Bedrock {where}',
    'text.label.ollama': '{model} en Ollama',
    'text.label.openai': '{model} en {host}',
    'text.where.region': 'en {region}',
    'text.where.us': 'en {region}, dentro de EE. UU.',
    'text.where.eu': 'en {region}, dentro de la UE',
    'text.where.au': 'en {region}, dentro de Australia',
    'text.where.jp': 'en {region}, dentro de Japón',
    'text.anthropic.unauthorized':
      'Se rechazó la clave de API (HTTP 401): revísala en los ajustes del servidor',
    'text.anthropic.forbidden': 'La clave de API no puede usar este modelo (HTTP 403)',
    'text.anthropic.notFound': 'No se encontró el modelo (HTTP 404)',
    'text.anthropic.rateLimited': 'La API limitó las solicitudes (HTTP 429)',
    'text.anthropic.timeout': 'La API no respondió a tiempo',
    'text.anthropic.unreachable': 'No se pudo conectar con la API',
    'text.anthropic.status': 'La API respondió HTTP {status}',
    'text.anthropic.works': 'La clave de API funciona con {model}.',
    'text.bedrock.unavailable':
      'La cuenta de AWS aún no puede usar {model} en Bedrock (HTTP 403): AWS reserva algunos modelos a las cuentas nuevas o poco usadas. Elige otro modelo o pide a AWS Support que lo habilite',
    'text.bedrock.marketplace':
      'La cuenta de AWS no ha activado {model} (HTTP 403): una persona que administre AWS lo activa una vez, como explica el README del complemento, ya que la clave no puede',
    'text.bedrock.notAuthorized':
      'El usuario de IAM de la clave de API de Bedrock no puede invocar {model} {where} (HTTP 403): su política necesita bedrock:InvokeModel en los perfiles de inferencia de {region} y bedrock:CallWithBearerToken',
    'text.bedrock.denied':
      'La clave de API de Bedrock no puede usar {model} {where} (HTTP 403): su usuario de IAM necesita bedrock:InvokeModel y bedrock:CallWithBearerToken, y la cuenta de AWS, acceso al modelo',
    'text.bedrock.unauthorized':
      'Bedrock rechazó la clave de API (HTTP 401): revísala en los ajustes del servidor',
    'text.bedrock.notFound': 'Bedrock no tiene {model} {where} (HTTP 404)',
    'text.bedrock.rateLimited':
      'Bedrock limitó las solicitudes (HTTP 429): la cuota de la cuenta para {model} {where} está agotada por ahora',
    'text.bedrock.status': 'Bedrock respondió HTTP {status}',
    'text.bedrock.works': 'La clave de API de Bedrock funciona con {model} {where}.',
    'text.reach.status': 'El servidor respondió HTTP {status}',
    'text.reach.timeout': '{host} no respondió a tiempo',
    'text.reach.notApproved':
      '{host} no está aprobado para este complemento: añádelo en Hosts aprobados',
    'text.reach.private':
      '{host} está en una red privada: quien opera el servidor debe añadirlo a PLUGIN_TRUSTED_HOSTS',
    'text.reach.unreachable': 'No se pudo conectar con {host}',
    'text.ollama.noUrl': 'Escribe la URL del servidor de Ollama.',
    'text.ollama.missingModel':
      '{model} no está en el servidor de Ollama de {host}: descárgalo allí con `ollama pull {model}`.',
    'text.ollama.contextTooLarge':
      '{model} admite como máximo {trained} tokens de contexto, menos que los {context} fijados: reduce Contexto.',
    'text.ollama.noThinking': '{model} no piensa: desactiva el pensamiento.',
    'text.ollama.works': 'Ollama en {host} tiene {model}, con {context} tokens de contexto.',
    'text.openai.noUrl': 'Escribe la URL del servidor, terminada en /v1.',
    'text.openai.refusedKey':
      '{host} rechazó la clave de API (HTTP {status}): revísala en los ajustes del servidor.',
    'text.openai.noList': '{host} no mostró sus modelos: comprueba que la URL termine en /v1.',
    'text.openai.noModel': '{host} no tiene el modelo {model}.',
    'text.openai.noModelHas': '{host} no tiene el modelo {model}; tiene {models}.',
    'text.openai.works': '{host} tiene {model}.',
  },
  it: {
    name: 'Panoramica del riepilogo',
    description:
      "Apre il tuo riepilogo via email con una panoramica di ciò di cui parlano i tuoi articoli non letti, scritta da un modello di IA: un'introduzione ai loro temi comuni, poi sezioni tematiche i cui punti rimandano agli articoli da cui traggono. Il titolo, il nome del feed e le prime righe degli articoli non letti dei feed che scegli vanno, con le tue sezioni e istruzioni, al modello scelto dall'amministrazione del server: Claude tramite Anthropic (api.anthropic.com), con la chiave API del server secondo i termini commerciali di Anthropic; Claude tramite Amazon Bedrock (bedrock-runtime.REGION.amazonaws.com, nella regione impostata dall'amministrazione), con la chiave API di Bedrock del server secondo i termini di quell'account AWS; oppure un modello eseguito da chi gestisce il server, all'indirizzo impostato dall'amministrazione. Gli articoli dei feed con credenziali e le pagine che hai pubblicato non vengono mai inviati, e nemmeno i link.",
    'settings.provider': 'Modello di',
    'settings.provider.hint':
      "Anthropic addebita ogni richiesta alla chiave API, Amazon Bedrock all'account AWS della sua chiave API. Un modello self-hosted gira su un server che gestisci tu, come l'Ollama dell'esempio Docker del plugin. Ognuno richiede che il suo host sia approvato qui sopra.",
    'settings.provider.option.anthropic': 'Anthropic (Claude)',
    'settings.provider.option.bedrock': 'Amazon Bedrock (Claude)',
    'settings.provider.option.ollama': 'Ollama, self-hosted',
    'settings.provider.option.openai':
      "Server self-hosted con l'API di OpenAI (llama.cpp, vLLM, LM Studio…)",
    'settings.apiKey': 'Chiave API di Anthropic',
    'settings.apiKey.hint':
      'Dalla Claude Console (platform.claude.com), in API keys: ogni richiesta le viene addebitata. Inviata solo ad Anthropic. Salvata come segreto.',
    'settings.model': 'Modello Claude',
    'settings.model.hint': 'Opus scrive meglio, Haiku costa meno. Gli stessi modelli su Bedrock.',
    'settings.model.option.claude-opus-5-5': 'Claude Opus 5.5',
    'settings.model.option.claude-sonnet-5-5': 'Claude Sonnet 5.5',
    'settings.model.option.claude-haiku-5-5': 'Claude Haiku 5.5',
    'settings.effort': 'Impegno di Claude',
    'settings.effort.hint':
      'Quanto Claude riflette prima di scrivere; di più costa più token e richiede più tempo, e un riepilogo aspetta al massimo cinque minuti.',
    'settings.effort.option.low': 'Basso',
    'settings.effort.option.medium': 'Medio',
    'settings.effort.option.high': 'Alto',
    'settings.bedrockApiKey': 'Chiave API di Bedrock',
    'settings.bedrockApiKey.hint':
      "Una chiave API di Amazon Bedrock a lungo termine, dalla console di Bedrock (API keys) o dall'utente IAM a cui appartiene, che richiede bedrock:InvokeModel e bedrock:CallWithBearerToken: ogni richiesta viene addebitata al suo account AWS. Dalle una scadenza e sostituiscila prima. Inviata solo a Bedrock. Salvata come segreto.",
    'settings.bedrockRegion': 'Regione di Bedrock',
    'settings.bedrockRegion.hint':
      'La regione AWS a cui vengono inviate le richieste, come us-east-1 o eu-west-1. Approva il suo host qui sopra: bedrock-runtime.REGION.amazonaws.com.',
    'settings.bedrockRouting': 'Instradamento di Bedrock',
    'settings.bedrockRouting.hint':
      "Dove Bedrock può eseguire ogni richiesta. Entro l'area geografica della regione (gli USA, che includono le regioni del Canada, l'UE, l'Australia o il Giappone) costa il 10% in più.",
    'settings.bedrockRouting.option.global': 'Qualsiasi regione del mondo',
    'settings.bedrockRouting.option.geography': "Entro l'area geografica della regione",
    'settings.baseUrl': 'URL del server self-hosted',
    'settings.baseUrl.hint':
      "Quello di Ollama, come http://ollama:11434, oppure quello dell'API di OpenAI, che termina in /v1, come http://llama:8080/v1. Il suo host deve essere approvato qui sopra e, su una rete privata, elencato in PLUGIN_TRUSTED_HOSTS del server.",
    'settings.localApiKey': 'Chiave del server self-hosted',
    'settings.localApiKey.hint':
      "Solo se il server ne chiede una, come un server con l'API di OpenAI avviato con una chiave, o un Ollama dietro un proxy che controlla un token bearer. Inviata come token bearer. Salvata come segreto.",
    'settings.localModel': 'Modello self-hosted',
    'settings.localModel.hint':
      'Come lo chiama il server, ad esempio qwen3:8b su Ollama. Scaricalo prima lì; Invia prova lo controlla.',
    'settings.contextTokens': 'Contesto, in token',
    'settings.contextTokens.hint':
      "Ciò che il modello legge e scrive in una richiesta: vengono letti gli articoli più recenti che ci stanno, in fino a 6 richieste più una per la panoramica. Inviato a Ollama con ogni richiesta; un server con l'API di OpenAI va avviato con almeno questo valore (-c di llama.cpp). Di più legge più articoli, usa più memoria e richiede più tempo.",
    'settings.parallelRequests': 'Richieste contemporanee',
    'settings.parallelRequests.hint':
      'Parti di un riepilogo grande lette insieme. Resta entro ciò che il server esegue contemporaneamente (OLLAMA_NUM_PARALLEL di Ollama), altrimenti aspettano il loro turno.',
    'settings.thinking': 'Lascia riflettere prima il modello self-hosted',
    'settings.thinking.hint':
      'Per i modelli Ollama che riflettono, come Qwen 3: il modello riflette prima di scrivere la panoramica (le parti di un riepilogo grande vengono lette senza), a spese dello spazio e del tempo della risposta, quindi le panoramiche richiedono più tempo. Disattivato in modo predefinito, che scrive più in fretta.',
    'settings.monthlyTokens': 'Token al mese, per il server',
    'settings.monthlyTokens.hint':
      'Una volta usati, non vengono scritte altre panoramiche fino alla fine del mese (UTC). Contano anche i modelli self-hosted. Invia prova mostra quanti ne sono stati usati.',
    'settings.userMonthlyTokens': 'Token al mese, per ogni account',
    'settings.userMonthlyTokens.hint':
      'Un riepilogo di 1.000 articoli non letti legge circa 100.000 token.',
    'settings.allowInstructions': 'Consenti istruzioni personali',
    'settings.allowInstructions.hint':
      'Se disattivato, le istruzioni scritte in Per me vengono conservate ma non inviate.',
    'settings.feedChoice': 'Feed da leggere',
    'settings.feedChoice.option.all': 'Tutti i miei feed',
    'settings.feedChoice.option.only': 'Solo i feed qui sotto',
    'settings.feedChoice.option.except': 'Tutti tranne i feed qui sotto',
    'settings.feeds': 'Feed',
    'settings.feeds.hint': 'Usato quando si leggono solo alcuni feed, o tutti tranne alcuni.',
    'settings.sections': 'Sezioni',
    'settings.sections.hint':
      'Gli argomenti in cui vengono ordinate le notizie, in questo ordine; le sezioni in cui non rientra nulla vengono omesse. Dai un nome a una sezione in qualsiasi lingua: il suo titolo viene scritto in quella del tuo riepilogo. Senza sezioni, si usano quelle predefinite.',
    'settings.sections.item.name': 'Nome',
    'settings.sections.item.about': 'Cosa contiene',
    'settings.length': 'Lunghezza',
    'settings.length.hint': 'Le panoramiche più lunghe costano più token.',
    'settings.length.option.brief': 'Breve: fino a 2 punti brevi per sezione',
    'settings.length.option.standard': 'Standard: fino a 3 punti per sezione',
    'settings.length.option.detailed': 'Dettagliata: fino a 5 punti più lunghi per sezione',
    'settings.style': 'Punti mostrati come',
    'settings.style.option.paragraphs': 'Paragrafi',
    'settings.style.option.bullets': 'Elenco puntato',
    'settings.lead': "Apri con un'introduzione ai temi comuni",
    'settings.instructions': 'Le tue istruzioni',
    'settings.instructions.hint':
      'Su cosa concentrarsi, cosa tralasciare o come scrivere, ad esempio “Salta il gossip; spiega il gergo.” Fino a 1.000 caratteri, inviati al modello con i tuoi articoli. Non possono cambiare ciò che viene inviato né il formato della panoramica.',
    'action.estimate': 'Stima il costo',
    'action.estimate.hint':
      "Cosa leggerebbe e costerebbe ora la panoramica di un riepilogo di prova dei tuoi articoli non letti dell'ultimo giorno, e con un modello self-hosted quanto tempo richiederebbe, senza inviarlo.",

    'text.test.usage':
      '{checked} Token di questo mese: i tuoi {mine} su {myLimit}, quelli del server {server} su {serverLimit}.',
    'text.settings.apiKey': 'Anthropic richiede una chiave API',
    'text.settings.bedrockApiKey': 'Bedrock richiede una chiave API',
    'text.settings.regionGlobal':
      'Bedrock instrada le richieste da {region} solo a livello globale',
    'text.settings.modelGlobal.us': 'Bedrock ha {model} solo a livello globale, non entro gli USA',
    'text.settings.modelGlobal.eu': "Bedrock ha {model} solo a livello globale, non entro l'UE",
    'text.settings.modelGlobal.au':
      "Bedrock ha {model} solo a livello globale, non entro l'Australia",
    'text.settings.modelGlobal.jp':
      'Bedrock ha {model} solo a livello globale, non entro il Giappone',
    'text.settings.baseUrl': "Un modello self-hosted richiede l'URL del suo server",
    'text.estimate.noDigest': 'Nessun riepilogo di prova da stimare.',
    'text.estimate.nothing':
      'Nessuno degli articoli del riepilogo di prova viene da feed che legge, quindi non aggiungerebbe nulla.',
    'text.estimate.overBudget':
      'Un riepilogo di prova ora: {articles}, circa {tokens} token, più dei {left} che restano del budget di questo mese, quindi non aggiungerebbe nulla.',
    'text.estimate.claude':
      "Un riepilogo di prova ora: {articles} in {requests} a {model}, circa {tokens} token, {cost}. L'output è stimato.",
    'text.estimate.selfHosted':
      'Un riepilogo di prova ora: {articles} in {requests} a {model}, circa {tokens} token. Gira sul tuo server, senza costi per token.',
    'text.estimate.held.one':
      'Sono i {count} più recenti su {chosen}, quanti ne contengono {context} token di contesto in una richiesta.',
    'text.estimate.held.other':
      'Sono i {count} più recenti su {chosen}, quanti ne contengono {context} token di contesto in {parts} parti.',
    'text.estimate.minutes.one':
      "Alla velocità dell'ultima risposta, richiederebbe fino a circa {count} minuto.",
    'text.estimate.minutes.other':
      "Alla velocità dell'ultima risposta, richiederebbe fino a circa {count} minuti.",
    'text.estimate.tooLong':
      'È più dei {limit} minuti che un riepilogo aspetta, quindi alcune parti verrebbero omesse.',
    'text.count.articles.one': '{count} articolo',
    'text.count.articles.other': '{count} articoli',
    'text.count.requests.one': '{count} richiesta',
    'text.count.requests.other': '{count} richieste',
    'text.cost.under': 'meno di {amount}',
    'text.cost.about': 'circa {amount}',
    'text.partial.timedOut':
      'Questa panoramica copre {read} articoli su {given}: delle {parts} parti in cui sono stati letti, per {timedOut} il tempo è scaduto.',
    'text.partial.failed':
      'Questa panoramica copre {read} articoli su {given}: delle {parts} parti in cui sono stati letti, non riuscite: {failed}.',
    'text.partial.both':
      'Questa panoramica copre {read} articoli su {given}: delle {parts} parti in cui sono stati letti, per {timedOut} il tempo è scaduto e {failed} non sono riuscite.',
    'text.label.claude.low': '{model} con impegno basso',
    'text.label.claude.medium': '{model} con impegno medio',
    'text.label.claude.high': '{model} con impegno alto',
    'text.label.bedrock.low': '{model} con impegno basso su Bedrock {where}',
    'text.label.bedrock.medium': '{model} con impegno medio su Bedrock {where}',
    'text.label.bedrock.high': '{model} con impegno alto su Bedrock {where}',
    'text.label.ollama': '{model} su Ollama',
    'text.label.openai': '{model} su {host}',
    'text.where.region': 'in {region}',
    'text.where.us': 'in {region}, entro gli USA',
    'text.where.eu': "in {region}, entro l'UE",
    'text.where.au': "in {region}, entro l'Australia",
    'text.where.jp': 'in {region}, entro il Giappone',
    'text.anthropic.unauthorized':
      'La chiave API è stata rifiutata (HTTP 401): controllala nelle impostazioni del server',
    'text.anthropic.forbidden': 'La chiave API non può usare questo modello (HTTP 403)',
    'text.anthropic.notFound': 'Modello non trovato (HTTP 404)',
    'text.anthropic.rateLimited': "Richieste limitate dall'API (HTTP 429)",
    'text.anthropic.timeout': "L'API non ha risposto in tempo",
    'text.anthropic.unreachable': "Impossibile raggiungere l'API",
    'text.anthropic.status': "L'API ha risposto HTTP {status}",
    'text.anthropic.works': 'La chiave API funziona con {model}.',
    'text.bedrock.unavailable':
      "L'account AWS non può ancora usare {model} su Bedrock (HTTP 403): AWS trattiene alcuni modelli per gli account nuovi o poco usati. Scegli un altro modello o chiedi ad AWS Support di abilitarlo",
    'text.bedrock.marketplace':
      "L'account AWS non ha attivato {model} (HTTP 403): un amministratore AWS lo attiva una volta, come spiega il README del plugin, perché la chiave non può farlo",
    'text.bedrock.notAuthorized':
      "L'utente IAM della chiave API di Bedrock non può invocare {model} {where} (HTTP 403): la sua policy richiede bedrock:InvokeModel sui profili di inferenza di {region} e bedrock:CallWithBearerToken",
    'text.bedrock.denied':
      "La chiave API di Bedrock non può usare {model} {where} (HTTP 403): il suo utente IAM richiede bedrock:InvokeModel e bedrock:CallWithBearerToken, e l'account AWS l'accesso al modello",
    'text.bedrock.unauthorized':
      'Bedrock ha rifiutato la chiave API (HTTP 401): controllala nelle impostazioni del server',
    'text.bedrock.notFound': 'Bedrock non ha {model} {where} (HTTP 404)',
    'text.bedrock.rateLimited':
      "Richieste limitate da Bedrock (HTTP 429): la quota dell'account per {model} {where} è esaurita per ora",
    'text.bedrock.status': 'Bedrock ha risposto HTTP {status}',
    'text.bedrock.works': 'La chiave API di Bedrock funziona con {model} {where}.',
    'text.reach.status': 'Il server ha risposto HTTP {status}',
    'text.reach.timeout': '{host} non ha risposto in tempo',
    'text.reach.notApproved':
      '{host} non è approvato per questo plugin: aggiungilo in Host approvati',
    'text.reach.private':
      '{host} è su una rete privata: chi gestisce il server deve aggiungerlo a PLUGIN_TRUSTED_HOSTS',
    'text.reach.unreachable': 'Impossibile raggiungere {host}',
    'text.ollama.noUrl': "Inserisci l'URL del server Ollama.",
    'text.ollama.missingModel':
      '{model} non è sul server Ollama di {host}: scaricalo lì con `ollama pull {model}`.',
    'text.ollama.contextTooLarge':
      '{model} accetta al massimo {trained} token di contesto, meno dei {context} impostati: riduci il contesto.',
    'text.ollama.noThinking': '{model} non riflette: disattiva la riflessione.',
    'text.ollama.works': 'Ollama su {host} ha {model}, con {context} token di contesto.',
    'text.openai.noUrl': "Inserisci l'URL del server, che termina in /v1.",
    'text.openai.refusedKey':
      '{host} ha rifiutato la chiave API (HTTP {status}): controllala nelle impostazioni del server.',
    'text.openai.noList':
      "{host} non ha elencato i suoi modelli: verifica che l'URL termini in /v1.",
    'text.openai.noModel': '{host} non ha il modello {model}.',
    'text.openai.noModelHas': '{host} non ha il modello {model}; ha {models}.',
    'text.openai.works': '{host} ha {model}.',
  },
} satisfies PluginMessages;

/** A message in the reader's language, as `context.message` gives it. */
export type Say = (key: string, params?: MessageParams) => string;

/** English, for code run outside a hook, such as the scripts. */
export const english: Say = (key, params) => pluginMessage(MESSAGES, 'en', key, params) ?? key;

/** Numbers as the reader writes them: `1,000` in English, `1.000` in German. */
export const numbers = (language: string) => new Intl.NumberFormat(language);

/** The message of `key` for `count`: `.one` for one, `.other` for any other, with `count` filled. */
export const counted = (say: Say, key: string, count: number, language: string) =>
  say(`${key}.${count === 1 ? 'one' : 'other'}`, { count: numbers(language).format(count) });
