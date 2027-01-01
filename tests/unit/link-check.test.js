import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyResult, nextUnreachable, parseState } from '../../scripts/link-check-results.mjs';

const script = fileURLToPath(new URL('../../scripts/check-links.mjs', import.meta.url));
const target = 'https://15445.courses.cs.cmu.edu/';
const alternate = 'https://www.postgresql.org/docs/current/tutorial.html';
const mockFetch = `
const attempts = new Map();
const delay = globalThis.setTimeout;
globalThis.setTimeout = (callback, ms, ...args) => delay(callback, ms === 2000 || ms === 4000 ? 0 : ms, ...args);
globalThis.fetch = async (url) => {
  let result = JSON.parse(process.env.TEST_LINK_RESPONSES)[String(url)];
  if (result === undefined && String(url).startsWith('https://www.youtube.com/oembed?')) {
    result = JSON.parse(process.env.TEST_LINK_RESPONSES).youtube;
  }
  if (Array.isArray(result)) {
    const attempt = attempts.get(String(url)) ?? 0;
    attempts.set(String(url), attempt + 1);
    result = result[Math.min(attempt, result.length - 1)];
  }
  if (typeof result === 'string') throw new TypeError('fetch failed', { cause: { code: result } });
  const status = result ?? 200;
  return { status, ok: status >= 200 && status < 300 };
};`;
const preload = 'data:text/javascript,' + encodeURIComponent(mockFetch);

function run(responses, previous = '', output = '') {
  return spawnSync(process.execPath, ['--import', preload, script], {
    encoding: 'utf8',
    env: { ...process.env, TEST_LINK_RESPONSES: JSON.stringify(responses), LINK_CHECK_PREVIOUS_STATE: previous, LINK_CHECK_STATE_FILE: output }
  });
}

test('a network timeout warns with its cause but does not fail a PR', () => {
  const result = run({ [target]: 'UND_ERR_CONNECT_TIMEOUT' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /UND_ERR_CONNECT_TIMEOUT.*unreachable/);
});

test('500 is transient while 404 and DNS ENOTFOUND are clear failures', () => {
  const transient = run({ [target]: 500 });
  assert.equal(transient.status, 0, transient.stderr);
  assert.match(transient.stderr, /500.*unreachable/);
  for (const reason of [404, 410, 'ENOTFOUND']) {
    const dead = run({ [target]: reason });
    assert.equal(dead.status, 1, dead.stderr);
    assert.match(dead.stderr, /✗.*15445/);
  }
});

test('YouTube missing/invalid videos fail but oEmbed outages warn', () => {
  for (const status of [400, 401, 404]) {
    const dead = run({ youtube: status });
    assert.equal(dead.status, 1, dead.stderr);
  }
  const transient = run({ youtube: 503 });
  assert.equal(transient.status, 0, transient.stderr);
  assert.match(transient.stderr, /503.*unreachable/);
});

test('third consecutive scheduled outage fails; a recovery resets only that URL', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fde-link-state-'));
  try {
    const first = join(dir, 'first.json');
    const second = join(dir, 'second.json');
    const third = join(dir, 'third.json');
    const fourth = join(dir, 'fourth.json');
    const fifth = join(dir, 'fifth.json');
    const outages = { [target]: 500, [alternate]: 503 };
    assert.equal(run(outages, '', first).status, 0);
    assert.equal(run(outages, first, second).status, 0);
    const result = run(outages, second, third);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /3 consecutive scheduled runs/);
    assert.deepEqual(JSON.parse(readFileSync(third, 'utf8')).unreachable[target], 3);
    const recovered = run({ [alternate]: 503 }, third, fourth);
    const state = JSON.parse(readFileSync(fourth, 'utf8')).unreachable;
    assert.equal(state[target], undefined);
    assert.equal(state[alternate], 4);
    assert.equal(recovered.status, 1);
    assert.equal(run({ [target]: 500 }, fourth, fifth).status, 0);
    assert.equal(JSON.parse(readFileSync(fifth, 'utf8')).unreachable[target], 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('malformed scheduled state fails rather than silently forgetting the previous streak', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fde-link-state-'));
  try {
    const input = join(dir, 'bad.json');
    writeFileSync(input, '{"version":1,"unreachable":{"bad":-5}}');
    const result = run({}, input, join(dir, 'new.json'));
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Invalid link-check state/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test('a transient error is retried while a clear failure never gets retried into success', () => {
  const recovered = run({ [target]: [500, 200] });
  assert.equal(recovered.status, 0);
  assert.equal(recovered.stderr, '');
  const missing = run({ [target]: ['ENOTFOUND', 200] });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /ENOTFOUND/);
});

test('classification distinguishes blocked requests, timeouts and invalid video responses', () => {
  assert.equal(classifyResult({ ok: true, status: 200 }), 'ok');
  assert.equal(classifyResult({ status: 401, youtube: false }), 'blocked');
  assert.equal(classifyResult({ status: 401, youtube: true }), 'dead');
  for (const status of [403, 429]) assert.equal(classifyResult({ status, youtube: true }), 'blocked');
  for (const status of [408, 500, 503, 'timeout', 'fetch failed']) {
    assert.equal(classifyResult({ status }), 'unreachable');
  }
  assert.equal(classifyResult({ status: 'fetch failed', code: 'ENOTFOUND' }), 'dead');
  for (const status of [404, 410]) assert.equal(classifyResult({ status }), 'dead');
});

test('streak counts each URL once and drops recovered, blocked or removed URLs', () => {
  const failed = (url) => ({ r: { url }, status: 503 });
  const previous = { [target]: 2, [alternate]: 3, 'https://removed.example/': 4 };
  assert.deepEqual(nextUnreachable([failed(target), failed(target), { r: { url: alternate }, status: 429 }], previous), { [target]: 3 });
  assert.deepEqual(nextUnreachable([failed(target), { r: { url: target }, status: 200, ok: true }], previous), {});
  assert.deepEqual(parseState(JSON.stringify({ version: 1, unreachable: previous })), previous);
  assert.throws(() => parseState('{"version":1,"unreachable":[]}'), /Invalid link-check state/);
});
