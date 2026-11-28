// Sets up what the plugin needs to write overviews with Claude on Amazon Bedrock, asking for each
// choice: access to the Claude models in the region, an IAM user allowed to invoke only them, and
// a Bedrock API key of that user's that expires, kept in SSM Parameter Store; then it checks the key with the plugin's own
// request and says what to enter in Newses. It shows what it will change and asks first. Rerun
// it to rotate the key: it keeps the user, renews its policy, and offers to delete the old key.
//
//   npm run build && node scripts/bedrock-setup.mjs [--profile NAME] [--region us-east-1]
//     [--routing global|geography] [--model claude-opus-5-5] [--user newses-digest] [--days 90]
//     [--ssm NAME | --no-ssm] [--no-check] [--yes]
//
// Needs the AWS CLI 2.27.42 or later, signed in to the account that will pay for the overviews
// with permission to manage IAM users and Bedrock model access (AWS Marketplace subscriptions).
// Without a terminal, it takes the options and their defaults, and changes nothing unless --yes.
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';

const usage = `Usage: node scripts/bedrock-setup.mjs [options]   (after npm run build)

Sets up Claude on Amazon Bedrock for the digest summary plugin: model access, an IAM user
allowed to invoke only the Claude models, and a Bedrock API key that expires. Asks for each
value it is not given, shows what it will change, and asks before changing anything.

  --profile NAME   The AWS CLI profile to use (default: the CLI's own default)
  --region REGION  The region Newses sends requests to (default: us-east-1)
  --routing R      global (any region worldwide) or geography (within the region's geography,
                   10% more) (default: global)
  --model MODEL    The model the key is checked with: claude-opus-5-5, claude-sonnet-5-5, or
                   claude-haiku-5-5 (default: claude-opus-5-5); the key may use all three
  --user NAME      The IAM user the key belongs to (default: newses-digest)
  --days N         Days until the key expires, 1 to 36600 (default: 90)
  --ssm NAME       The SSM parameter the key is kept in, a SecureString in the region
                   (default: /newses/USER/bedrock-api-key)
  --no-ssm         Keep the key only where you copy it
  --no-check       Skip checking the new key with a request of a few tokens
  --yes            Make the changes without asking (needed without a terminal)
  -h, --help       Show this help`;

let values;
try {
  ({ values } = parseArgs({
    options: {
      profile: { type: 'string' },
      region: { type: 'string' },
      routing: { type: 'string' },
      model: { type: 'string' },
      user: { type: 'string' },
      days: { type: 'string' },
      ssm: { type: 'string' },
      'no-ssm': { type: 'boolean', default: false },
      'no-check': { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  }));
} catch (error) {
  console.error(`bedrock-setup: ${error.message}\n\n${usage}`);
  process.exit(2);
}
if (values.help) {
  console.log(usage);
  process.exit(0);
}

/** Stops with a message, without a stack. */
function die(message) {
  console.error(`\nbedrock-setup: ${message}`);
  process.exit(1);
}

let plugin;
try {
  plugin = {
    ...(await import('../dist/settings.js')),
    ...(await import('../dist/providers/bedrock.js')),
  };
} catch {
  die('build the plugin first: npm run build');
}
const {
  BEDROCK_GEOGRAPHIES,
  BEDROCK_ROUTINGS,
  MODELS,
  bedrockHost,
  bedrockModel,
  bedrockProvider,
} = plugin;
const { geographyOf, instanceSettings } = plugin;

const SERVICE = 'bedrock.amazonaws.com';
const POLICY_NAME = 'bedrock-digest';
/** AWS lets a user have this many keys for a service. */
const KEYS_PER_USER = 2;
/** The CLI version that has Bedrock's model access commands. */
const MIN_CLI = [2, 27, 42];

const interactive = process.stdin.isTTY && process.stdout.isTTY;
const prompts = interactive
  ? createInterface({ input: process.stdin, output: process.stdout })
  : null;

/** Asks for a value, with a default, until `check` accepts it (it returns a problem, or null). */
async function ask(question, fallback, check = () => null) {
  for (;;) {
    const answer = prompts
      ? (await prompts.question(`${question} [${fallback}]: `)).trim() || fallback
      : fallback;
    const problem = check(answer);
    if (!problem) return answer;
    if (!prompts) die(problem);
    console.log(`  ${problem}`);
  }
}

/** Asks yes or no; without a terminal, the answer is --yes. */
async function confirm(question, fallback = false) {
  if (values.yes) return true;
  if (!prompts) return false;
  const answer = (await prompts.question(`${question} [${fallback ? 'Y/n' : 'y/N'}]: `))
    .trim()
    .toLowerCase();
  return answer ? answer.startsWith('y') : fallback;
}

const run = promisify(execFile);

/** An AWS CLI command's JSON answer, or its error message (`code` is AWS's error code). */
async function aws(args, region) {
  const full = [
    ...args,
    ...(region ? ['--region', region] : []),
    ...(values.profile ? ['--profile', values.profile] : []),
    '--output',
    'json',
    '--no-cli-pager',
  ];
  try {
    const { stdout } = await run('aws', full, { maxBuffer: 4 * 1024 * 1024 });
    return stdout.trim() ? JSON.parse(stdout) : {};
  } catch (error) {
    if (error.code === 'ENOENT') die('needs the AWS CLI (aws)');
    const message = (error.stderr || error.message).trim();
    const failure = new Error(`aws ${args.slice(0, 2).join(' ')}: ${message}`);
    failure.code = /\(([A-Za-z]+)\)/.exec(message)?.[1];
    throw failure;
  }
}

/** The answer, or null when AWS says there is no such entity. */
async function awsMaybe(args, region) {
  try {
    return await aws(args, region);
  } catch (error) {
    if (['NoSuchEntity', 'ResourceNotFoundException', 'ParameterNotFound'].includes(error.code))
      return null;
    throw error;
  }
}

const dateOf = (value) => (value ? new Date(value).toISOString().slice(0, 10) : 'never');

// The AWS CLI and who it is signed in as.
let version;
try {
  ({ stdout: version } = await run('aws', ['--version']));
} catch {
  die('needs the AWS CLI (aws), version 2.27.42 or later');
}
const parts = /aws-cli\/(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number) ?? [0, 0, 0];
const older = MIN_CLI.findIndex((part, i) => parts[i] !== part);
if (older >= 0 && parts[older] < MIN_CLI[older])
  die(`needs the AWS CLI 2.27.42 or later for Bedrock's model access; this is ${parts.join('.')}`);

const identity = await aws(['sts', 'get-caller-identity']).catch(() =>
  die(
    `no AWS credentials${values.profile ? ` for the profile ${values.profile}` : ''}: sign in (aws sso login, aws configure) or pass --profile`,
  ),
);
const account = identity.Account;
console.log(`Signed in to AWS account ${account} as ${identity.Arn}.`);
console.log('Bedrock bills the overviews to this account.\n');

// What Newses will use, checked as the plugin's settings check it.
const region = (
  await ask('Region Newses sends requests to', values.region ?? 'us-east-1', (answer) =>
    instanceSettings
      .safeParse({ provider: 'bedrock', bedrockApiKey: 'checking', bedrockRegion: answer })
      .error?.issues.some((issue) => issue.path[0] === 'bedrockRegion')
      ? `${answer} is not an AWS region, such as us-east-1 or eu-west-1`
      : null,
  )
).toLowerCase();
const geography = geographyOf(region);
if (geography)
  console.log(
    `  Requests may run in any region (global), or only within ${BEDROCK_GEOGRAPHIES[geography].name}, for 10% more (geography).`,
  );
else console.log(`  Bedrock routes requests from ${region} only globally.`);
const routing = geography
  ? await ask('Routing, global or geography', values.routing ?? 'global', (answer) =>
      BEDROCK_ROUTINGS.includes(answer) ? null : 'Answer global or geography',
    )
  : 'global';
if (!geography && values.routing === 'geography')
  console.log('  Routing globally: there is no geography to stay within.');
const model = await ask(
  `Model to check the key with (${MODELS.join(', ')})`,
  values.model ?? MODELS[0],
  (answer) => {
    if (!MODELS.includes(answer)) return `Answer one of ${MODELS.join(', ')}`;
    const parsed = instanceSettings.safeParse({
      provider: 'bedrock',
      bedrockApiKey: 'checking',
      bedrockRegion: region,
      bedrockRouting: routing,
      model: answer,
    });
    return parsed.success ? null : parsed.error.issues.map((issue) => issue.message).join('; ');
  },
);
const user = await ask('IAM user the key belongs to', values.user ?? 'newses-digest', (answer) =>
  /^[\w+=,.@-]{1,64}$/.test(answer) ? null : 'An IAM user name: letters, digits, and +=,.@_-',
);
const days = Number(
  await ask('Days until the key expires', values.days ?? '90', (answer) =>
    /^\d+$/.test(answer) && Number(answer) >= 1 && Number(answer) <= 36600
      ? null
      : 'A number of days from 1 to 36600',
  ),
);
const ssmName = values['no-ssm']
  ? null
  : await ask(
      'SSM parameter to keep the key in ("none" for none)',
      values.ssm ?? `/newses/${user}/bedrock-api-key`,
      (answer) =>
        answer === 'none' || /^\/[\w.\-/]{1,1010}$/.test(answer)
          ? null
          : 'A parameter name starting with /, of letters, digits, and _.-/',
    ).then((answer) => (answer === 'none' ? null : answer));
const settings = instanceSettings.parse({
  provider: 'bedrock',
  bedrockApiKey: 'checking',
  bedrockRegion: region,
  bedrockRouting: routing,
  model,
});
const profile = bedrockModel(settings);

// What there is already: the inference profile, model access, the user, its policies and keys.
console.log('\nLooking at the account…');
const found = await awsMaybe(
  ['bedrock', 'get-inference-profile', '--inference-profile-identifier', profile],
  region,
);
if (!found) die(`Bedrock has no ${profile} in ${region}: choose another region or routing`);

const stored = ssmName ? await awsMaybe(['ssm', 'get-parameter', '--name', ssmName], region) : null;

const access = [];
for (const each of MODELS) {
  const modelId = `anthropic.${each}`;
  const availability = await aws(
    ['bedrock', 'get-foundation-model-availability', '--model-id', modelId],
    region,
  );
  const status = availability.agreementAvailability?.status ?? 'NOT_AVAILABLE';
  access.push({ model: each, modelId, status, availability });
  const notes = [
    availability.authorizationStatus === 'NOT_AUTHORIZED' &&
      'not authorized (an IAM or organization policy denies it)',
    availability.agreementAvailability?.errorMessage,
  ].filter(Boolean);
  console.log(
    `  ${each}: access ${status.toLowerCase()}${notes.length ? `, ${notes.join('; ')}` : ''}`,
  );
}
const toEnable = access.filter((each) => each.status === 'NOT_AVAILABLE');
const pending = access.filter((each) => each.status === 'PENDING');

const existing = await awsMaybe(['iam', 'get-user', '--user-name', user]);
let keys = [];
if (existing) {
  const attached = await aws(['iam', 'list-attached-user-policies', '--user-name', user]);
  const inline = await aws(['iam', 'list-user-policies', '--user-name', user]);
  const others = [
    ...(attached.AttachedPolicies ?? []).map((policy) => policy.PolicyName),
    ...(inline.PolicyNames ?? []).filter((name) => name !== POLICY_NAME),
  ];
  console.log(`  The IAM user ${user} exists.`);
  if (others.length)
    console.log(
      `  It also has ${others.join(', ')}: its key may do what those allow too. A user of its own for Newses is safer.`,
    );
  keys = (
    await aws([
      'iam',
      'list-service-specific-credentials',
      '--user-name',
      user,
      '--service-name',
      SERVICE,
    ])
  ).ServiceSpecificCredentials.sort((a, b) => a.CreateDate.localeCompare(b.CreateDate));
  for (const key of keys)
    console.log(
      `  It has the Bedrock key ${key.ServiceSpecificCredentialId}, ${key.Status.toLowerCase()}, created ${dateOf(key.CreateDate)}, expiring ${dateOf(key.ExpirationDate)}.`,
    );
}

// Each key may only invoke the Claude 5.5 models, through the region's inference profiles and the
// models they route to, in the region or elsewhere (geography) or anywhere (global).
const profiles = `arn:aws:bedrock:${region}:${account}:inference-profile/*.anthropic.claude-*-5-5`;
const policy = {
  Version: '2012-10-17',
  Statement: [
    { Effect: 'Allow', Action: 'bedrock:CallWithBearerToken', Resource: '*' },
    { Effect: 'Allow', Action: 'bedrock:InvokeModel', Resource: profiles },
    {
      Effect: 'Allow',
      Action: 'bedrock:InvokeModel',
      Resource: [
        'arn:aws:bedrock:*::foundation-model/anthropic.claude-*-5-5',
        'arn:aws:bedrock:::foundation-model/anthropic.claude-*-5-5',
      ],
      Condition: { StringLike: { 'bedrock:InferenceProfileArn': profiles } },
    },
  ],
};

// The plan. At AWS's limit, a key that no longer works goes first, else the oldest.
const oldest =
  keys.length >= KEYS_PER_USER ? (keys.find((each) => each.Status !== 'Active') ?? keys[0]) : null;
console.log('\nThis will:');
for (const each of toEnable)
  console.log(
    `  - Turn on access to ${each.model} for the account, accepting its license (https://aws.amazon.com/legal/bedrock/third-party-models/)`,
  );
if (!existing) console.log(`  - Create the IAM user ${user}, with no password or access keys`);
console.log(
  `  - ${existing ? 'Set' : 'Give it'} the inline policy ${POLICY_NAME}: invoke only the Claude 5.5 models through ${region}'s inference profiles`,
);
if (oldest)
  console.log(
    `  - Delete its Bedrock key ${oldest.ServiceSpecificCredentialId} (${oldest.Status.toLowerCase()}, created ${dateOf(oldest.CreateDate)}): AWS allows ${KEYS_PER_USER} a user`,
  );
console.log(`  - Create a Bedrock API key for ${user} that expires in ${days} days`);
if (ssmName)
  console.log(
    `  - ${stored ? 'Replace the key in' : 'Keep the key in'} the SSM parameter ${ssmName} in ${region}, a SecureString`,
  );
if (!values['no-check'])
  console.log(
    `  - Check the key with a request of a few tokens to ${profile}, billed to the account`,
  );
if (prompts && (await confirm('\nShow the policy?'))) console.log(JSON.stringify(policy, null, 2));
if (oldest?.Status === 'Active')
  console.log(
    `\nDeleting ${oldest.ServiceSpecificCredentialId} stops any Newses that still uses it from writing overviews.`,
  );
if (!(await confirm('\nMake these changes?'))) {
  console.log(
    prompts ? 'Nothing changed.' : 'Nothing changed: rerun with --yes to make these changes.',
  );
  prompts?.close();
  process.exit(0);
}

// The changes.
let step = 'starting';
let created;
try {
  for (const each of toEnable) {
    step = `turning on access to ${each.model}`;
    const { offers } = await aws(
      ['bedrock', 'list-foundation-model-agreement-offers', '--model-id', each.modelId],
      region,
    );
    if (!offers?.length)
      throw new Error(`Bedrock offers no agreement for ${each.model} in ${region}`);
    await aws(
      [
        'bedrock',
        'create-foundation-model-agreement',
        '--model-id',
        each.modelId,
        '--offer-token',
        offers[0].offerToken,
      ],
      region,
    );
    const now = await aws(
      ['bedrock', 'get-foundation-model-availability', '--model-id', each.modelId],
      region,
    );
    const status = now.agreementAvailability?.status ?? 'unknown';
    console.log(`Accepted the agreement for ${each.model}: access ${status.toLowerCase()}.`);
    if (status === 'PENDING') pending.push(each);
  }
  if (!existing) {
    step = `creating the IAM user ${user}`;
    await aws([
      'iam',
      'create-user',
      '--user-name',
      user,
      '--tags',
      'Key=newses-plugin,Value=digest-summary',
    ]);
    console.log(`Created the IAM user ${user}.`);
  }
  step = `setting the policy ${POLICY_NAME}`;
  await aws([
    'iam',
    'put-user-policy',
    '--user-name',
    user,
    '--policy-name',
    POLICY_NAME,
    '--policy-document',
    JSON.stringify(policy),
  ]);
  console.log(`Set the policy ${POLICY_NAME}.`);
  if (oldest) {
    step = `deleting the key ${oldest.ServiceSpecificCredentialId}`;
    await aws([
      'iam',
      'delete-service-specific-credential',
      '--user-name',
      user,
      '--service-specific-credential-id',
      oldest.ServiceSpecificCredentialId,
    ]);
    console.log(`Deleted the key ${oldest.ServiceSpecificCredentialId}.`);
    keys = keys.filter((each) => each !== oldest);
  }
  step = 'creating the key';
  ({ ServiceSpecificCredential: created } = await aws([
    'iam',
    'create-service-specific-credential',
    '--user-name',
    user,
    '--service-name',
    SERVICE,
    '--credential-age-days',
    String(days),
  ]));
} catch (error) {
  prompts?.close();
  die(`failed while ${step}; rerunning is safe.\n${error.message}`);
}

// The IAM API reference names the key ServiceCredentialSecret; the Bedrock guide, ServiceApiKeyValue.
const newId = created.ServiceSpecificCredentialId;
const key = created.ServiceCredentialSecret ?? created.ServiceApiKeyValue;
const profileArg = values.profile ? ` --profile ${values.profile}` : '';
if (typeof key !== 'string' || !key) {
  prompts?.close();
  die(`AWS created the key ${newId} but its answer has no key in it, only ${Object.keys(created).join(', ')}.
Delete that key, which nothing can use, and report this:
  aws iam delete-service-specific-credential --user-name ${user} --service-specific-credential-id ${newId}${profileArg}`);
}
const expires = created.ExpirationDate ?? new Date(Date.now() + days * 86_400_000).toISOString();
console.log(`\nCreated the Bedrock API key ${newId}, expiring ${dateOf(expires)}.`);

// Kept in SSM before anything else can fail. The value goes through a file of the user's own, not
// the command line, which other processes can read.
let kept = false;
if (ssmName) {
  const folder = await mkdtemp(join(tmpdir(), 'bedrock-setup-'));
  try {
    const file = join(folder, 'key');
    await writeFile(file, key, { mode: 0o600 });
    await aws(
      [
        'ssm',
        'put-parameter',
        '--name',
        ssmName,
        '--type',
        'SecureString',
        '--overwrite',
        '--value',
        `file://${file}`,
        '--description',
        `Bedrock API key ${newId} of the IAM user ${user}, for the Newses digest summary plugin; expires ${dateOf(expires)}`,
      ],
      region,
    );
    kept = true;
    console.log(`Kept it in the SSM parameter ${ssmName} (${region}). To read it back:
  aws ssm get-parameter --name ${ssmName} --with-decryption --query Parameter.Value --output text --region ${region}${profileArg}`);
  } catch (error) {
    console.log(`Could not keep it in SSM: ${error.message}`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
console.log(`${kept ? 'The key, to enter in Newses:' : 'AWS shows it only now: copy it into Newses, or a password manager, before you close this.'}

  ${key}
`);

// The key, checked with the plugin's own request. New keys and policies can take a minute to reach
// every region, so a refusal is retried for a while.
if (!values['no-check']) {
  if (pending.length)
    console.log(
      `Access to ${pending.map((each) => each.model).join(', ')} is still being set up; AWS emails when it is ready, and until then Bedrock refuses requests for it.`,
    );
  const provider = bedrockProvider({ ...settings, bedrockApiKey: key }, globalThis.fetch);
  process.stdout.write(`Checking the key with ${profile}…`);
  let result;
  for (let attempt = 1; ; attempt++) {
    result = await provider.check(AbortSignal.timeout(30_000));
    if (result.ok || attempt === 8 || !/HTTP 40[13]/.test(result.message)) break;
    process.stdout.write('.');
    await sleep(10_000);
  }
  console.log(result.ok ? ` ${result.message}` : `\n${result.message}`);
  // AWS holds back models from the account one by one, so the others may work meanwhile.
  if (!result.ok && result.message.startsWith('The AWS account may not use')) {
    console.log('Checking the other models…');
    for (const other of MODELS.filter((each) => each !== model)) {
      const otherSettings = instanceSettings.safeParse({ ...settings, model: other });
      if (!otherSettings.success) {
        console.log(`  ${other}: not within this geography`);
        continue;
      }
      const otherResult = await bedrockProvider(
        { ...otherSettings.data, bedrockApiKey: key },
        globalThis.fetch,
      ).check(AbortSignal.timeout(30_000));
      console.log(`  ${other}: ${otherResult.ok ? 'works' : otherResult.message}`);
    }
  }
  if (!result.ok)
    console.log(
      'The key was created: once the cause is fixed, "Send test" in Newses checks it again.',
    );
}

console.log(`
In Newses, Settings > Plugins > Digest summary, for the server:
  Model from       Amazon Bedrock (Claude)
  Bedrock API key  the key above
  Region           ${region}
  Routing          ${routing === 'global' ? 'Any region worldwide' : 'Within the region’s geography'}
  Model            ${model} (or another; the key may use all three)
  Approved hosts   ${bedrockHost(region)}
Then "Send test".`);

const earlier = keys.filter((each) => each.Status === 'Active');
if (earlier.length) {
  const ids = earlier.map((each) => each.ServiceSpecificCredentialId);
  console.log(
    `\n${user} still has the earlier key ${ids.join(', ')}. Delete it once Newses uses the new one.`,
  );
  if (prompts && (await confirm('Newses uses the new key: delete the earlier one now?'))) {
    for (const id of ids) {
      await aws([
        'iam',
        'delete-service-specific-credential',
        '--user-name',
        user,
        '--service-specific-credential-id',
        id,
      ]).catch((error) => die(error.message));
      console.log(`Deleted the key ${id}.`);
    }
  } else
    for (const id of ids)
      console.log(
        `  aws iam delete-service-specific-credential --user-name ${user} --service-specific-credential-id ${id}${profileArg}`,
      );
}
console.log(`\nBefore ${dateOf(expires)}, rerun this script to replace the key.`);
prompts?.close();
