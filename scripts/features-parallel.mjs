import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const featuresDirectory = resolve(root, 'features');
const logDirectory = resolve(root, '.feature-logs');
const durationsFile = resolve(root, '.feature-durations.json');
const coverageDirectory = resolve(root, 'coverage');
const coverageTemporary = resolve(coverageDirectory, 'tmp');
const cucumber = resolve(root, 'node_modules/@cucumber/cucumber/bin/cucumber.js');
const prisma = resolve(root, 'node_modules/prisma/build/index.js');
const c8 = resolve(root, 'node_modules/c8/bin/c8.js');

const HEAVY_TAGS = new Set(['needs-keycloak', 'needs-redis-cluster', 'needs-apm-server', 'needs-starrocks']);
const DEFAULT_DURATION_SECONDS = 30;
const LOG_TAIL_LINES = 40;
const FAILURE_SECTION = /^(?:Failures|[A-Z][a-z]+ scenarios):$/m;
const SUMMARY_START = /^\d+ (?:hooks?|scenarios?) \(/m;
const ANNOTATION_LIMIT = 10;
const ANNOTATION_BODY_LINES = 24;
const ANNOTATION_CHARACTERS = 4000;
const NOISE = /^\s*$|testcontainers|ryuk/i;
const SCENARIO_SUMMARY = /^(\d+) scenarios? \(([^)]*)\)/m;

const USAGE = `Usage: node scripts/features-parallel.mjs [-j N] [--heavy-jobs N] [--timeout SECONDS] [--coverage] [--sequential] [--exclude FEATURE ...] [FEATURE ...] [-- CUCUMBER_ARGS ...]`;

function fail(message) {
  console.error(message);
  console.error(USAGE);
  process.exit(2);
}

function positive(name, value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) fail(`${name} needs a positive integer, got "${value}"`);
  return number;
}

function parseArguments(argv) {
  const split = argv.indexOf('--');
  const own = split === -1 ? argv : argv.slice(0, split);
  const cucumberArguments = split === -1 ? [] : argv.slice(split + 1);
  const options = {
    features: [],
    exclude: [],
    jobs: positive('FEATURE_JOBS', process.env.FEATURE_JOBS ?? Math.min(8, availableParallelism())),
    heavyJobs: positive('FEATURE_HEAVY_JOBS', process.env.FEATURE_HEAVY_JOBS ?? 3),
    timeout: undefined,
    coverage: false,
    sequential: false,
    cucumberArguments,
  };
  for (let index = 0; index < own.length; index += 1) {
    const argument = own[index];
    const [flag, inline] = argument.startsWith('--') && argument.includes('=') ? [argument.slice(0, argument.indexOf('=')), argument.slice(argument.indexOf('=') + 1)] : [argument, undefined];
    const value = () => {
      if (inline !== undefined) return inline;
      index += 1;
      if (index >= own.length) fail(`${flag} needs a value`);
      return own[index];
    };
    if (flag === '-j' || flag === '--jobs') options.jobs = positive(flag, value());
    else if (flag === '--heavy-jobs') options.heavyJobs = positive(flag, value());
    else if (flag === '--timeout') options.timeout = positive(flag, value());
    else if (flag === '--exclude') options.exclude.push(value());
    else if (flag === '--coverage') options.coverage = true;
    else if (flag === '--sequential') options.sequential = true;
    else if (flag === '-h' || flag === '--help') {
      console.log(USAGE);
      process.exit(0);
    } else if (argument.startsWith('-')) fail(`Unknown option ${argument}`);
    else options.features.push(argument);
  }
  return options;
}

function splitLocation(argument) {
  const match = /^(.*?\.feature)((?::\d+)*)$/.exec(argument);
  return match === null ? { file: argument, suffix: '' } : { file: match[1], suffix: match[2] };
}

function featureTags(file) {
  const tags = new Set();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('@')) for (const tag of trimmed.split(/\s+/)) tags.add(tag.replace(/^@/, ''));
  }
  return tags;
}

function loadDurations() {
  try {
    const data = JSON.parse(readFileSync(durationsFile, 'utf8'));
    return Object.fromEntries(Object.entries(data).map(([name, seconds]) => [name, Number(seconds)]));
  } catch {
    return {};
  }
}

function saveDurations(runs, previous) {
  const durations = { ...previous };
  for (const run of runs) if (run.code !== undefined) durations[run.name] = Math.round(run.seconds * 10) / 10;
  const sorted = Object.fromEntries(Object.entries(durations).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(durationsFile, `${JSON.stringify(sorted, null, 2)}\n`);
}

function discover(paths, exclude) {
  const requested =
    paths.length > 0
      ? paths.map(splitLocation)
      : readdirSync(featuresDirectory)
          .filter((name) => name.endsWith('.feature'))
          .sort()
          .map((name) => ({ file: `features/${name}`, suffix: '' }));
  const excluded = new Set(exclude.map((path) => resolve(root, splitLocation(path).file)));
  const durations = loadDurations();
  const runs = [];
  for (const { file, suffix } of requested) {
    const absolute = resolve(root, file);
    if (excluded.has(absolute)) continue;
    if (!existsSync(absolute)) fail(`Feature file not found: ${file}`);
    const name = basename(absolute, '.feature');
    runs.push({
      name,
      argument: `${relative(root, absolute)}${suffix}`,
      heavy: [...featureTags(absolute)].some((tag) => HEAVY_TAGS.has(tag)),
      expected: durations[name] ?? DEFAULT_DURATION_SECONDS,
      logPath: resolve(logDirectory, `${name}.log`),
      code: undefined,
      seconds: 0,
      passed: 0,
      failed: 0,
      timedOut: false,
    });
  }
  return runs.sort((a, b) => b.expected - a.expected);
}

function generatePrismaClient() {
  const fixtures = resolve(root, 'packages/postgres-prisma/test/fixtures');
  const schema = resolve(fixtures, 'schema.prisma');
  const client = resolve(fixtures, 'generated/client.ts');
  if (!existsSync(schema)) return;
  if (existsSync(client) && statSync(client).mtimeMs >= statSync(schema).mtimeMs) return;
  const generated = spawnSync(process.execPath, [prisma, 'generate', '--config', 'packages/postgres-prisma/test/fixtures/prisma.config.ts'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (generated.status !== 0) {
    console.error(generated.stdout, generated.stderr);
    console.error('prisma generate failed for the test fixtures');
    process.exit(generated.status ?? 1);
  }
}

function childEnvironment(coverage) {
  const environment = { ...process.env, TSX_TSCONFIG_PATH: 'tsconfig.test.json' };
  if (coverage) environment.NODE_V8_COVERAGE = coverageTemporary;
  return environment;
}

function cucumberCommand(targets, cucumberArguments) {
  return [process.execPath, ['--import', 'tsx', cucumber, ...targets, ...cucumberArguments]];
}

function parseSummary(logPath) {
  let text;
  try {
    text = readFileSync(logPath, 'utf8');
  } catch {
    return { passed: 0, failed: 0 };
  }
  const match = SCENARIO_SUMMARY.exec(text);
  if (match === null) return { passed: 0, failed: 0 };
  const count = (word) => Number(new RegExp(`(\\d+) ${word}`).exec(match[2])?.[1] ?? 0);
  return { passed: count('passed'), failed: count('failed') + count('undefined') + count('ambiguous') + count('pending') };
}

function tail(logPath) {
  try {
    const lines = readFileSync(logPath, 'utf8').split('\n');
    return lines.filter((line) => !NOISE.test(line)).slice(-LOG_TAIL_LINES).join('\n');
  } catch {
    return '';
  }
}

function terminate(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    return;
  }
  setTimeout(() => {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      return;
    }
  }, 20000).unref();
}

function ok(run) {
  return run.code === 0 && !run.timedOut;
}

function statusOf(run) {
  if (run.timedOut) return 'timeout';
  return ok(run) ? 'ok' : 'FAILED';
}

class Runner {
  constructor(options) {
    this.options = options;
    this.children = new Set();
    this.stopped = false;
    this.running = 0;
    this.heavyRunning = 0;
  }

  say(message) {
    console.log(message);
  }

  execute(run) {
    return new Promise((done) => {
      this.say(`START  ${run.name}`);
      const started = Date.now();
      const [command, args] = cucumberCommand([run.argument], this.options.cucumberArguments);
      const child = spawn(command, args, {
        cwd: root,
        detached: true,
        env: { ...childEnvironment(this.options.coverage), FORCE_COLOR: '0', NO_COLOR: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      writeFileSync(run.logPath, '');
      const write = (chunk) => appendFileSync(run.logPath, chunk);
      child.stdout.on('data', write);
      child.stderr.on('data', write);
      this.children.add(child);
      let timer;
      if (this.options.timeout !== undefined) {
        timer = setTimeout(() => {
          run.timedOut = true;
          terminate(child);
        }, this.options.timeout * 1000);
      }
      const finish = (code) => {
        clearTimeout(timer);
        this.children.delete(child);
        run.code = code ?? 1;
        run.seconds = (Date.now() - started) / 1000;
        Object.assign(run, parseSummary(run.logPath));
        const label = run.timedOut ? 'TIMEOUT' : ok(run) ? 'PASS   ' : 'FAIL   ';
        this.say(`${label} ${run.name}  ${run.seconds.toFixed(1)}s  ${run.passed} passed, ${run.failed} failed`);
        if (!ok(run)) this.say(`----- tail of ${relative(root, run.logPath)} -----\n${tail(run.logPath)}\n-----`);
        done();
      };
      child.on('error', () => finish(1));
      child.on('close', (code) => finish(code));
    });
  }

  runAll(runs) {
    mkdirSync(logDirectory, { recursive: true });
    const queue = [...runs];
    return new Promise((resolveAll) => {
      const pump = () => {
        while (!this.stopped && this.running < this.options.jobs) {
          const index = queue.findIndex((run) => !run.heavy || this.heavyRunning < this.options.heavyJobs);
          if (index === -1) break;
          const [run] = queue.splice(index, 1);
          this.running += 1;
          if (run.heavy) this.heavyRunning += 1;
          void this.execute(run).then(() => {
            this.running -= 1;
            if (run.heavy) this.heavyRunning -= 1;
            pump();
          });
        }
        if (this.running === 0 && (queue.length === 0 || this.stopped)) resolveAll();
      };
      pump();
    });
  }

  interrupt() {
    this.stopped = true;
    for (const child of this.children) terminate(child);
  }
}

function summary(runs, wallSeconds) {
  const done = runs.filter((run) => run.code !== undefined);
  const width = Math.max(7, ...done.map((run) => run.name.length));
  const lines = ['', `${'feature'.padEnd(width)}  ${'time'.padStart(8)}  passed  failed  result`];
  for (const run of [...done].sort((a, b) => b.seconds - a.seconds)) {
    lines.push(`${run.name.padEnd(width)}  ${`${run.seconds.toFixed(1)}s`.padStart(8)}  ${String(run.passed).padStart(6)}  ${String(run.failed).padStart(6)}  ${statusOf(run)}`);
  }
  const sum = (key) => done.reduce((total, run) => total + run[key], 0);
  const notRun = runs.length - done.length;
  lines.push(`\n${done.length} features, ${sum('passed')} scenarios passed, ${sum('failed')} failed${notRun > 0 ? `, ${notRun} not run` : ''}`);
  lines.push(`wall time ${wallSeconds.toFixed(0)}s, sequential time would be about ${sum('seconds').toFixed(0)}s`);
  const failed = done.filter((run) => !ok(run)).map((run) => run.name);
  if (failed.length > 0) lines.push(`failed features: ${failed.join(', ')}`);
  return lines.join('\n');
}

function writeGithubSummary(runs, wallSeconds) {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  const done = runs.filter((run) => run.code !== undefined).sort((a, b) => b.seconds - a.seconds);
  const total = done.reduce((sum, run) => sum + run.seconds, 0);
  const lines = [
    '### Cucumber features',
    '',
    `${done.length} features in ${wallSeconds.toFixed(0)}s (about ${total.toFixed(0)}s one after another)`,
    '',
    '| feature | time | passed | failed | result |',
    '| --- | ---: | ---: | ---: | --- |',
    ...done.map((run) => `| ${run.name} | ${run.seconds.toFixed(1)}s | ${run.passed} | ${run.failed} | ${ok(run) ? 'ok' : `**${statusOf(run)}**`} |`),
  ];
  appendFileSync(path, `${lines.join('\n')}\n`);
}

function escapeAnnotation(text) {
  return text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

function failureBlocks(logPath) {
  let text;
  try {
    text = readFileSync(logPath, 'utf8');
  } catch {
    return [];
  }
  const start = FAILURE_SECTION.exec(text);
  if (start === null) return [];
  const section = text.slice(start.index);
  const end = SUMMARY_START.exec(section);
  return section
    .slice(0, end === null ? undefined : end.index)
    .split(/\n(?=\s*\d+\) )/)
    .map((block) => block.trim())
    .filter((block) => /^\d+\) /.test(block));
}

function condense(block) {
  const lines = block.split('\n');
  const failure = lines.findIndex((line) => /^\s*(✖|\?|x )/.test(line));
  const body = failure === -1 ? lines.slice(1) : lines.slice(failure);
  return [lines[0], ...body.slice(0, ANNOTATION_BODY_LINES)].join('\n');
}

function writeGithubAnnotations(runs) {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const failed = runs.filter((run) => run.code !== undefined && !ok(run));
  const perFeature = failed.map((run) => {
    const blocks = failureBlocks(run.logPath).map(condense);
    return { run, blocks: blocks.length > 0 ? blocks : [tail(run.logPath)] };
  });
  const limit = Math.max(1, Math.floor(ANNOTATION_LIMIT / Math.max(1, perFeature.length)));
  for (const { run, blocks } of perFeature) {
    const size = Math.ceil(blocks.length / limit);
    for (let index = 0; index < blocks.length; index += size) {
      const message = blocks.slice(index, index + size).join('\n\n').slice(0, ANNOTATION_CHARACTERS);
      console.log(`::error file=${run.argument.replace(/(:\d+)+$/, '')},title=${run.name}::${escapeAnnotation(message)}`);
    }
  }
}

function reportCoverage() {
  const reported = spawnSync(process.execPath, [c8, 'report', '--config', '.c8rc.json', '--temp-directory', 'coverage/tmp'], { cwd: root, stdio: 'inherit' });
  if (reported.status !== 0) {
    console.error(`c8 report failed with exit code ${reported.status}`);
    return false;
  }
  if (!existsSync(resolve(coverageDirectory, 'lcov.info'))) {
    console.error('c8 report did not write coverage/lcov.info');
    return false;
  }
  return true;
}

async function runSequential(options, runs) {
  const targets = runs.map((run) => run.argument);
  const [command, args] = cucumberCommand(targets, options.cucumberArguments);
  const child = spawn(command, args, { cwd: root, env: childEnvironment(options.coverage), stdio: 'inherit' });
  const code = await new Promise((done) => {
    child.on('error', () => done(1));
    child.on('close', (value, signal) => done(value ?? (signal === null ? 1 : 128)));
  });
  if (options.coverage && !reportCoverage()) return 1;
  return code;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const runs = discover(options.features, options.exclude);
  if (runs.length === 0) {
    console.error('No feature files found');
    return 2;
  }
  generatePrismaClient();
  if (options.coverage) {
    rmSync(coverageDirectory, { recursive: true, force: true });
    mkdirSync(coverageTemporary, { recursive: true });
  }
  if (options.sequential) return runSequential(options, runs);

  console.log(`Running ${runs.length} features, ${options.jobs} at a time (${options.heavyJobs} heavy at a time). Logs: ${relative(root, logDirectory)}/`);
  const runner = new Runner(options);
  const started = Date.now();
  let interrupted = false;
  const onSignal = () => {
    interrupted = true;
    console.log('Interrupted: stopping the running features');
    runner.interrupt();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  await runner.runAll(runs);
  const wallSeconds = (Date.now() - started) / 1000;
  saveDurations(runs, loadDurations());
  console.log(summary(runs, wallSeconds));
  if (interrupted) return 130;
  writeGithubSummary(runs, wallSeconds);
  writeGithubAnnotations(runs);
  if (options.coverage && !reportCoverage()) return 1;
  return runs.every(ok) ? 0 : 1;
}

process.exit(await main());
