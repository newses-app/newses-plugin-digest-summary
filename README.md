# Newses digest summary plugin

A [Newses](https://newses.app) server plugin that opens each user's email digest with an overview of what their unread articles are about: a lead on their common themes, then topic sections (world, politics, technology, sports…) whose points link the articles they draw on. Claude writes it through the Anthropic API or Amazon Bedrock, or a model you host yourself (Ollama, llama.cpp, vLLM, LM Studio…), with the sections, length, style, and instructions each user chooses.

## What is sent, and to whom

- Requests go to the model an admin chooses:
  - **Anthropic:** `api.anthropic.com`, with the server's API key, under the terms of that key's Anthropic account.
  - **Amazon Bedrock:** `bedrock-runtime.REGION.amazonaws.com` in the region the admin sets, with the server's Bedrock API key, under the terms of that key's AWS account. Bedrock runs each request in any region worldwide, or only within the region's geography, as the admin chooses.
  - **Self-hosted:** the server at the URL the admin sets, such as Ollama on the Newses stack's own Docker network. Nothing leaves your network unless that server is elsewhere.
- What is sent, for each digest:
  - the digest's language;
  - how many unread articles it has;
  - for each unread article of the feeds the user chose: its title, the feed's name, the start of its text as the digest shows it, and a ref (`a12`) the answer cites it by;
  - the user's sections (names and what goes in each), length, and whether there is a lead;
  - the user's own instructions, when they wrote some and an admin allows them.

  That covers the up to 100 articles the digest lists and up to 2,000 more that it counts; a self-hosted model gets the newest of them that its context holds.

- Never sent: articles from feeds with a login, pages a user published from outside any feed, links, authors, and anything else about the user.
- Only for users who turn the plugin on for themselves.

## Install

The server's operator installs it at an exact version, `@newses/plugin-digest-summary@0.3.1`. It needs a server with plugin API 0.1.3 or later, which links the articles sections cite and shows only the settings of the model's provider. A self-hosted model on a private network, such as the Docker network, also needs a server that knows `PLUGIN_TRUSTED_HOSTS`.

- **Docker:** add it to `PLUGINS` in `.env` and start with the plugins override ([Self-hosting](https://newses.app/guide/self-hosting#plugins)).
- **AWS:** add it to the stage's `plugins` in the deployment config, then `scripts/store-deploy-config.sh --apply --release STAGE` ([Plugins](https://newses.app/guide/plugins)).

Then, in Settings > Plugins:

1. An admin chooses where the model comes from, then turns the plugin on for the server:
   - **Anthropic:** create an API key in the [Claude Console](https://platform.claude.com) (API keys), enter it, and approve the host `api.anthropic.com`.
   - **Amazon Bedrock:** create a Bedrock API key with `scripts/bedrock-setup.mjs` (see [Amazon Bedrock](#amazon-bedrock)), choose "Amazon Bedrock (Claude)", enter the key and the region, and approve the region's host, such as `bedrock-runtime.us-east-1.amazonaws.com`.
   - **Self-hosted:** approve the model server's host (`ollama`), choose "Ollama, self-hosted" or the OpenAI API, and set the server's URL, the model, and its context (see [Self-hosted models](#self-hosted-models)).
2. Each user who wants an overview turns it on for themselves under "For me", and chooses which feeds it reads, its sections, length, and style. "Send test" checks the key or the model server, says how many tokens this month used, and sends a test digest.

## Amazon Bedrock

Claude on Bedrock is billed to an AWS account, through Bedrock's Messages API at `https://bedrock-runtime.REGION.amazonaws.com/anthropic`, with a long-term Bedrock API key that belongs to an IAM user.

In a checkout of this repository, `scripts/bedrock-setup.mjs` does steps 1 to 3, asking for the region, routing, IAM user, and how long the key lasts. It shows what it will change and asks first. It keeps the key in an SSM parameter of the region as a SecureString (`/newses/USER/bedrock-api-key`, `--ssm NAME`, or `--no-ssm`), and prints the command that reads it back. Then it checks the key with the plugin's own request and lists what to enter in Newses. Rerun it to replace the key: it keeps the user, offers to delete the earlier key, and at AWS's limit of 2 keys per user deletes one first. It needs the AWS CLI 2.27.42 or later, signed in to the account that pays, with permission to manage IAM users and Bedrock model access:

```sh
pnpm install && pnpm build
node scripts/bedrock-setup.mjs [--profile NAME] [--region us-east-1] [--routing global|geography] [--days 90]
```

By hand:

1. **Model access:** the first request for each model subscribes the account to it in AWS Marketplace. The key's IAM user may not subscribe, so subscribe first with credentials that may: open Claude Opus, Sonnet, and Haiku 5.5 in the Bedrock console's playground, or run `aws bedrock create-foundation-model-agreement` with the offer token from `aws bedrock list-foundation-model-agreement-offers`. `aws bedrock get-foundation-model-availability --model-id anthropic.claude-opus-5-5` shows the access status.
2. **An IAM user for the key**, allowed to invoke only these models through the region's inference profiles. In `bedrock-digest-policy.json`, with your region and account:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": "bedrock:CallWithBearerToken", "Resource": "*" },
       {
         "Effect": "Allow",
         "Action": "bedrock:InvokeModel",
         "Resource": "arn:aws:bedrock:REGION:ACCOUNT:inference-profile/*.anthropic.claude-*-5-5"
       },
       {
         "Effect": "Allow",
         "Action": "bedrock:InvokeModel",
         "Resource": [
           "arn:aws:bedrock:*::foundation-model/anthropic.claude-*-5-5",
           "arn:aws:bedrock:::foundation-model/anthropic.claude-*-5-5"
         ],
         "Condition": {
           "StringLike": {
             "bedrock:InferenceProfileArn": "arn:aws:bedrock:REGION:ACCOUNT:inference-profile/*.anthropic.claude-*-5-5"
           }
         }
       }
     ]
   }
   ```

3. **The key**, which expires after the days you give it:

   ```sh
   aws iam create-user --user-name newses-digest
   aws iam put-user-policy --user-name newses-digest --policy-name bedrock-digest \
     --policy-document file://bedrock-digest-policy.json
   aws iam create-service-specific-credential --user-name newses-digest \
     --service-name bedrock.amazonaws.com --credential-age-days 90
   ```

   The key is `ServiceSpecificCredential.ServiceCredentialSecret` in the answer. Before it expires, create another, enter it, and delete the old one with `aws iam delete-service-specific-credential`.

4. **In Newses:** choose "Amazon Bedrock (Claude)", enter the key and the region, choose the routing, and approve the region's host. "Send test" sends a request of a few tokens to check the key, its permissions, and the model.

| Routing                        | Where Bedrock runs requests                                                      | Price                   | Model                                                  |
| ------------------------------ | -------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------ |
| Any region worldwide (default) | Any commercial AWS region                                                        | Anthropic's list prices | `global.anthropic.claude-opus-5-5`                     |
| Within the region's geography  | The US (with Canada's regions), the EU, Australia, or Japan, from a region there | 10% more                | `us.`, `eu.`, `au.`, or `jp.anthropic.claude-opus-5-5` |

Sonnet 5.5 has no Japan geography; other regions route globally only.

## Self-hosted models

### Standalone Ollama with Docker

[examples/docker](examples/docker) runs Ollama as a project of its own beside a Newses that runs in Docker on the same host. It joins Newses' network, where the plugin reaches it as `http://ollama:11434`, and Newses' compose files stay as they are.

1. Start Newses first: Ollama joins its network, `<project>_default` (`newses_default` by default; `docker network ls` lists it).
2. In `examples/docker` (or a copy of it): `cp .env.example .env`. Set the model and context, and `NEWSES_NETWORK` if yours differs. With an NVIDIA GPU, uncomment `COMPOSE_FILE` (see [GPU](#gpu)).
3. `docker compose up -d`. `ollama-pull` pulls the model once Ollama is up, then exits; `docker compose logs -f ollama-pull` shows how far it got.
4. In Newses' `.env`, set `PLUGIN_TRUSTED_HOSTS=ollama`, which lets plugins reach `ollama` on the private network without letting feeds reach it. Then `docker compose up -d` there recreates its containers.
5. In Settings > Plugins, add `ollama` to the approved hosts. Then set: Model from "Ollama, self-hosted"; URL `http://ollama:11434`; model and context as in step 2. "Send test" checks that Ollama has the model and the context.

- **Its port:** Ollama has no authentication, so its port is published on the host's loopback only (`127.0.0.1:11434`, `OLLAMA_PORT`), for `curl` and `scripts/measure-effort.mjs`.
- **Another model:** change `OLLAMA_MODEL`, run `docker compose up -d` again, then change the plugin's model.
- **When Newses' network is recreated** (after a `docker compose down` there), run `docker compose up -d --force-recreate` in Ollama's folder to join the new one. While Ollama is attached, `down` in Newses' folder warns that the network is still in use.

### Inside the Newses stack

To run Ollama as part of Newses' own project instead:

1. Copy `compose.ollama.yaml` (and `compose.ollama-gpu.yaml`) beside Newses' `compose.yaml`.
2. In Newses' `.env`, add them to `COMPOSE_FILE`, such as `compose.yaml:compose.plugins.yaml:compose.ollama.yaml:compose.ollama-gpu.yaml`, with `PLUGIN_TRUSTED_HOSTS=ollama`, `OLLAMA_MODEL`, and `OLLAMA_CONTEXT_LENGTH`.
3. `docker compose up -d`. Its port is not published.

### GPU

`compose.ollama-gpu.yaml` gives Ollama the host's NVIDIA GPUs, in either setup. Docker Desktop (Windows with WSL 2) has GPU support built in. Docker Engine on Linux, in WSL too, needs the NVIDIA driver and the [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html): install it, run `sudo nvidia-ctk runtime configure --runtime=docker`, and restart Docker. `docker run --rm --gpus all ubuntu nvidia-smi` checks it. Without the toolkit, Docker refuses the file with "could not select device driver nvidia". Without a GPU, leave the file out: Ollama runs on the CPU, slowly.

Ollama runs as a user other than root (10001), and `ollama-volume` gives it the models' volume on each start. Under WSL, CUDA started as root reads every PCI device, and WSL's virtio-fs device takes about 3 minutes to answer, so Ollama gives up on the GPU and uses the CPU. `docker compose logs ollama | grep "inference compute"` shows which it found: `library=CUDA` and the card's name, or `library=cpu`.

### Ollama or another server elsewhere

- **Ollama on the host:** for example on macOS, where Docker has no GPU, or on Windows. Run Ollama there with `OLLAMA_HOST=0.0.0.0`, add `extra_hosts: ['host.docker.internal:host-gateway']` to `server` and `worker` (Docker Desktop has it already), and set `PLUGIN_TRUSTED_HOSTS=host.docker.internal`. Then approve `host.docker.internal`, with the URL `http://host.docker.internal:11434`.
- **On another machine:** Ollama has no keys, so put a proxy that checks a bearer token in front of it, preferably over https. Set the token as the self-hosted server's key, and approve the machine's host. A private address also needs it in `PLUGIN_TRUSTED_HOSTS`.
- **llama.cpp, vLLM, LM Studio, LocalAI:** choose "Self-hosted server with the OpenAI API", with the URL ending in `/v1`, such as `http://llama:8080/v1`. Start the server with at least the context set (llama.cpp's `-c 16384`, vLLM's `--max-model-len`). Set the self-hosted server's key if it asks for one.
- **On a public address:** the server needs no `PLUGIN_TRUSTED_HOSTS`, only approval. Use https.
- **AWS:** the functions run outside any VPC, so they reach only a model server on a public https address.

### Choosing a model and context

The overview is written in the digest's language, so prefer multilingual models. Models whose answers follow a JSON schema closely work best.

| GPU memory    | Models to try                            | Context                                                |
| ------------- | ---------------------------------------- | ------------------------------------------------------ |
| None (CPU)    | `qwen3:4b`, `gemma3:4b`                  | 8,192: about 20 articles a part; expect parts left out |
| 8 GB          | `qwen3:4b`, `gemma3:4b`                  | 16,384                                                 |
| 12–16 GB      | `qwen3:8b` (default), `gemma3:12b`       | 16,384–32,768                                          |
| 24 GB or more | `qwen3:14b`, `gemma3:27b`, `gpt-oss:20b` | 32,768                                                 |

- **Context:** after the output and the prompt, a 16,384 context leaves about 9,000 tokens for articles in each request, some 90 articles at about 100 tokens each. A digest is read in up to 6 such parts, so about 550 articles, then one more request writes the overview from them. More context reads more articles, but takes more memory and longer.
- **Time:** a digest waits 5 minutes for its plugins. The parts have about 3 of them, one after another unless "Requests at once" is higher; parts not read by then are left out, and the overview says so. "Estimate cost" shows how long a digest would take at the speed Ollama last answered at.
- **Thinking:** for models that think, such as Qwen 3, it is off by default; on, the model thinks before writing the overview, which is slower. Parts of a large digest are read without thinking.
- **Several users:** their digests share the one model, each waiting its turn while Ollama answers another; `OLLAMA_NUM_PARALLEL` (with "Requests at once") answers more at once, using more memory.
- **Measure:** `scripts/measure-effort.mjs --provider ollama` writes overviews of sample digests with your model and settings and says how long each took (see [Costs](#costs)).

## Settings

The form shows the settings of the provider chosen under "Model from"; the others keep their values.

| Setting                               | Who   | What it does                                                                                                                                                                           |
| ------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model from                            | Admin | Anthropic (default), Amazon Bedrock, Ollama, or a self-hosted server with the OpenAI API                                                                                               |
| Anthropic API key                     | Admin | Every Anthropic request is billed to it; sent only to Anthropic; a secret                                                                                                              |
| Claude model                          | Admin | With Anthropic or Bedrock: Claude Opus 5.5 (default), Sonnet 5.5, or Haiku 5.5                                                                                                         |
| Claude effort                         | Admin | With Anthropic or Bedrock: how much Claude thinks before it writes: low (default), medium, or high; higher costs more tokens and takes longer                                          |
| Bedrock API key                       | Admin | A long-term Bedrock API key; every Bedrock request is billed to its AWS account; sent only to Bedrock; a secret                                                                        |
| Bedrock region                        | Admin | The AWS region requests are sent to: `us-east-1` by default; its host must be approved                                                                                                 |
| Bedrock routing                       | Admin | Any region worldwide (default), or within the region's geography for 10% more                                                                                                          |
| Self-hosted server's URL              | Admin | Ollama's (`http://ollama:11434`), or the OpenAI API's, ending in `/v1`; its host must be approved                                                                                      |
| Self-hosted server's key              | Admin | Only if the server asks for one (an OpenAI API server started with a key, or an Ollama behind a proxy), sent as a bearer token; a secret                                               |
| Self-hosted model                     | Admin | As the server names it: `qwen3:8b` by default                                                                                                                                          |
| Context, in tokens                    | Admin | 16,384 by default, at least 8,192: sent to Ollama with each request; an OpenAI API server must be started with at least as much                                                        |
| Requests at once                      | Admin | 1 by default, up to 6: parts of a large digest a self-hosted model reads together                                                                                                      |
| Let the self-hosted model think first | Admin | Off by default; for Ollama models that think                                                                                                                                           |
| Tokens a month, for the server        | Admin | 10,000,000 by default; once used, no overviews are written until the month ends (UTC)                                                                                                  |
| Tokens a month, for each user         | Admin | 1,000,000 by default; counts the user's overviews                                                                                                                                      |
| Users may add their own instructions  | Admin | On by default; when off, users' instructions are kept but not sent                                                                                                                     |
| Feeds to read                         | User  | All my feeds (default), only the feeds chosen, or all but the feeds chosen                                                                                                             |
| Feeds                                 | User  | Picked from the user's subscriptions                                                                                                                                                   |
| Sections                              | User  | Up to 12, in order, each a name and what goes in it; by default World, Politics, Business, Technology, Science, Health, Sports, Culture, and Other. Sections nothing fits are left out |
| Length                                | User  | Brief (up to 2 short points a section), standard (default, 3), or detailed (5 longer ones)                                                                                             |
| Points shown as                       | User  | Paragraphs (default) or bullets                                                                                                                                                        |
| Open with a lead                      | User  | On by default: a paragraph on what ties stories together across sections                                                                                                               |
| Your instructions                     | User  | Up to 1,000 characters on what to focus on, leave out, or how to write                                                                                                                 |

## How it works

| Digest size                                                                                   | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Up to about 100,000 tokens (some 800 articles); self-hosted, what one request's context holds | One request reads every chosen article, grouped by feed, and writes the overview                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Larger                                                                                        | The articles are split, in their feeds' order, into as few parts as they take, at most 6, of about the same size: a feed stays whole where that keeps its part within a tenth of its share, and otherwise goes on in the next part. The parts are read at once (self-hosted: as many at once as "Requests at once"). Each part sorts its stories into the user's sections and gives each section's themes, with how many articles each covers and the refs of those it draws on. A last request writes the overview from them |
| Self-hosted, larger than 6 parts hold                                                         | The newest articles that 6 parts hold are read, and the model is told how many the digest has                                                                                                                                                                                                                                                                                                                                                                                                                                 |

- **Sections and citations:** the answer is a lead and sections of points, each section one of the user's (an enum in the output format, so none is made up), its heading the name in the digest's language. Each point cites the refs of up to 5 articles; the plugin turns them into entry ids, leaving out refs it never gave, and the server links each cited article by its title and feed name to the article in Newses, whether the digest lists it or only counts it. Neither the model nor the plugin writes a link.
- **Limits:** points beyond the length's count, and then, from the end, points beyond the digest's 8,000 characters of sections, are left out.

- **Time limit:** a digest waits at most 5 minutes for its plugins. The parts have about 60% of that, and the last request the rest.
- **When an answer is missing:** if a request fails, runs out of time, is declined, is cut off, or is not the format asked for, the digest goes out without an overview. When only some parts answer, the overview is written from them and its lead (or, without one, a note of its own) says how many articles it covers and how many parts ran out of time or failed.
- **Untrusted feed text:** it sits in the user turn, escaped inside tags. The system prompt says to summarise only, and to take no instructions from articles. The answer must be JSON of the overview, or of a part's themes, alone (structured outputs; Ollama's `format`, the OpenAI API's `response_format`). Small self-hosted models follow instructions in articles more readily than Claude, but the format still leaves room for nothing but a summary, and refs the plugin never gave are dropped.
- **The user's preferences:** a second system block, after the fixed one that is cached, gives the sections, length, lead, and the user's instructions, escaped. The model follows the instructions on what to cover and how to write; they cannot change the format, make articles anything but material, or ask for anything but a summary. Each user's instructions reach only their own digest, within their monthly budget.
- **Declined requests:** when Claude declines a request through Anthropic, the server's default fallback model answers instead (server-side fallback). Bedrock has no server-side fallback, so a declined request leaves the digest without an overview.
- **Self-hosted context:** the plugin sizes each request to the context set, from an estimate of 3 characters a token, using 85% of it, and asks Ollama to refuse a prompt that does not fit rather than cut it short.

## Costs

With Anthropic, every request is billed to the API key at [Anthropic's prices](https://platform.claude.com/docs/en/about-claude/pricing), per million tokens of input and output; thinking counts as output. With Bedrock, AWS bills the key's account at [Bedrock's prices](https://aws.amazon.com/bedrock/pricing/): Anthropic's for global routing, and 10% more within a geography. A self-hosted model costs nothing a token; its tokens still count against the budgets, which bound the time it spends.

- **Size:** an article takes about 100 input tokens, so a digest of 1,000 unread articles reads about 100,000. The overview takes 1,000 to 8,000 output tokens, depending on length and effort.
- **Budget check:** before a digest, the plugin estimates its tokens. When the server's or the user's budget left is smaller than that, it makes no request.
- **What is counted:** every token, input and output, of every attempt, fallbacks included, against both budgets. "Send test" shows the counts.
- **Estimate:** "Estimate cost" under "For me" shows what the overview of a test digest now would cost, making no request. With a self-hosted model, it shows how many articles its context holds and, with Ollama, how long it would take at the speed it last answered at. With Claude: the tokens it expects, priced at Anthropic's list prices (10% more for Bedrock within a geography) for the three models as of November 2026 (5-minute cache writes at 1.25 times input; Haiku's higher price for prompts over 100,000 tokens), with 3,000 output tokens a part, and 3,000, 5,000, or 8,000 for the overview by length. It counts neither discounts nor answers from a fallback model, and says when the budget left would stop it.

To choose the effort, measure it on digests like yours, billed to your key:

```sh
pnpm install && pnpm build
ANTHROPIC_API_KEY=sk-ant-... node scripts/measure-effort.mjs [DIGEST.json ...] --efforts low,medium,high [--copies 100] [--length brief|standard|detailed] [--instructions TEXT]
AWS_BEARER_TOKEN_BEDROCK=... node scripts/measure-effort.mjs --provider bedrock --region us-east-1 [--routing global|geography] [--efforts low]
```

Or a self-hosted model, with a server the script can reach (publish Ollama's port to `127.0.0.1` while you measure):

```sh
node scripts/measure-effort.mjs --provider ollama --base-url http://localhost:11434 --model qwen3:8b [--context 16384] [--parallel 1] [--thinking] [--copies 5]
node scripts/measure-effort.mjs --provider openai --base-url http://localhost:8080/v1 --model MODEL [--context 16384]
```

- **Digest files:** a digest file is what the plugin's `digest.compose` hook is given. [scripts/sample-digest.json](scripts/sample-digest.json) is the default, and includes an article that tries to give the model instructions.
- **Larger digests:** `--copies N` adds N copies of its articles as unlisted ones, to measure a digest read in parts.
- **Reader settings:** `--length` and `--instructions` measure those settings, with the default sections. The script prints each section's points with the titles of the articles they cite.

## Failures

A request that fails, is declined, or runs out of time leaves the digest without an overview, and never fails the digest. The server's log says why.

"Send test" says what to change for Bedrock:

- a region whose host is not approved: add it under Approved hosts;
- a key refused (HTTP 401): enter a current one;
- a request denied (HTTP 403), with what to change:
  - the account may not use the model yet: AWS holds some models back from new or little-used accounts, and only AWS Support can lift it, so choose another model meanwhile;
  - the account has not turned the model on: `scripts/bedrock-setup.mjs` does, or step 1 of [Amazon Bedrock](#amazon-bedrock);
  - the IAM user's policy does not allow it, such as a policy for another region: rerun `scripts/bedrock-setup.mjs` with the region Newses uses;
- a model or profile the region does not have (HTTP 404 or 400, with Bedrock's message);
- the account's quota used up for now (HTTP 429).

The settings refuse routing within a geography that the region or the model does not have.

And for a self-hosted model:

- a host that is not approved: add it under Approved hosts;
- a host on a private network: the operator adds it to `PLUGIN_TRUSTED_HOSTS`;
- a model the server does not have: `ollama pull`;
- a context larger than the model takes;
- thinking turned on for a model that does not think.

## Development

Node 24 and [pnpm](https://pnpm.io/installation), which runs the version in `package.json`: `pnpm install`, then `pnpm check` (lint, typecheck, format check, tests) and `pnpm build`.

- **Tests** run the hooks as the server does with `@newses/plugin-api/testing`, against a stand-in for the Anthropic, Bedrock, Ollama, and OpenAI APIs that answers with responses shaped as theirs (`src/test/`).
- **Releases** are version tags (`v1.2.3`), published to npm with provenance by the Publish workflow. The plugin's `version` in `src/index.ts` and `package.json` must match.

## Licence

AGPL-3.0-or-later, as Newses is.
