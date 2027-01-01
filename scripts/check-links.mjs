// Checks that every Library resource URL, and every external link in the README and
// field guides, still resolves.
// Run with: npm run check:links   (needs network access)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { classifyResult, nextUnreachable, parseState } from './link-check-results.mjs';

const { resources } = await import(new URL('../src/data/resources.js', import.meta.url));

// External Markdown links, labelled by file, skipping any URL the Library already checks.
const docs = ['README.md', ...readdirSync(new URL('../docs/guides/', import.meta.url)).map((n) => `docs/guides/${n}`)].filter((p) => p.endsWith('.md'));
const seen = new Set(resources.map((r) => r.url));
const docLinks = docs.flatMap((file) => {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/```[\s\S]*?```/g, '');
  return [...text.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)].map(([, url]) => url)
    .filter((url) => !seen.has(url) && seen.add(url))
    .map((url) => ({ id: file, url }));
});
// Badges and the live site are generated or self-referential, not learning content.
const SKIP = /img\.shields\.io|\/actions\/workflows\/|mchittineni\.github\.io\/fde-from-scratch/;

const UA = 'Mozilla/5.0 (compatible; fde-from-scratch-link-check; +https://github.com/mchittineni/fde-from-scratch)';
const TIMEOUT_MS = 15000;
const CONCURRENCY = 6;

// YouTube answers 200 for any watch URL, even a deleted or mistyped video. Its oEmbed
// endpoint returns 404 / 400 / 401 instead, so check videos through it.
const probeUrl = (url) => {
  const { hostname } = new URL(url);
  return /(^|\.)youtube\.com$|^youtu\.be$/.test(hostname) && /watch\?v=|youtu\.be\//.test(url)
    ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`
    : url;
};

async function checkOnce(r) {
  const url = probeUrl(r.url);
  const youtube = url !== r.url;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: ctrl.signal, headers: { 'user-agent': UA } });
    return { r, status: res.status, ok: res.ok, youtube };
  } catch (e) {
    return { r, status: e.name === 'AbortError' ? 'timeout' : e.message, code: e.cause?.code ?? e.code, ok: false, youtube };
  } finally {
    clearTimeout(timer);
  }
}

// Retry server errors, timeouts and network failures before reporting them.
const RETRIES = 2;
const isTransient = (result) => classifyResult(result) === 'unreachable';

async function check(r) {
  let result = await checkOnce(r);
  for (let i = 1; i <= RETRIES && isTransient(result); i++) {
    await new Promise((resolve) => setTimeout(resolve, i * 2000));
    result = await checkOnce(r);
  }
  return result;
}

// State is supplied only by scheduled runs; local and PR checks must not count
// toward a weekly streak. Read the previous artifact before making requests.
const stateFile = process.env.LINK_CHECK_STATE_FILE;
const previousFile = process.env.LINK_CHECK_PREVIOUS_STATE;
let previous = {};
if (stateFile && previousFile) {
  try {
    previous = parseState(readFileSync(previousFile, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`Invalid link-check state: ${error.message}`);
      process.exit(1);
    }
  }
}

const queue = [...resources, ...docLinks.filter((l) => !SKIP.test(l.url))];
const results = [];
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) results.push(await check(queue.shift()));
}));

const broken = results.filter((x) => !x.ok);
const dead = broken.filter((x) => classifyResult(x) === 'dead');
const blocked = broken.filter((x) => classifyResult(x) === 'blocked');
const unreachable = broken.filter((x) => classifyResult(x) === 'unreachable');
const streaks = stateFile ? nextUnreachable(results, previous) : {};
const overdue = Object.entries(streaks).filter(([, count]) => count >= 3);

const detail = (x) => x.code ? `${x.status} (${x.code})` : x.status;
blocked.forEach((x) => console.warn(`! ${detail(x)}  ${x.r.id}  ${x.r.url}  (blocked or inconclusive — verify in a browser)`));
unreachable.forEach((x) => console.warn(`! ${detail(x)}  ${x.r.id}  ${x.r.url}  (unreachable)`));
dead.forEach((x) => console.error(`✗ ${detail(x)}  ${x.r.id}  ${x.r.url}`));
overdue.forEach(([url, count]) => console.error(`✗ ${url}  (unreachable for ${count} consecutive scheduled runs)`));

// Write even if dead or overdue URLs cause a nonzero exit, so the next
// scheduled check receives the current observations instead of stale state.
if (stateFile) writeFileSync(stateFile, JSON.stringify({ version: 1, unreachable: streaks }, null, 2) + '\n');

console.log(`\n${results.length - broken.length}/${results.length} links OK${blocked.length ? `, ${blocked.length} blocked or inconclusive` : ''}${unreachable.length ? `, ${unreachable.length} unreachable` : ''}${dead.length ? `, ${dead.length} broken` : ''}${overdue.length ? `, ${overdue.length} overdue` : ''}.`);
process.exit(dead.length || overdue.length ? 1 : 0);
