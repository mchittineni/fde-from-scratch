// The distinction is deliberate: a failed request is not proof the page is gone.
export function classifyResult({ ok, status, code, youtube }) {
  if (ok) return 'ok';
  if (code === 'ENOTFOUND' || [404, 410].includes(status) || (youtube && [400, 401].includes(status))) {
    return 'dead';
  }
  if (typeof status !== 'number' || status >= 500 || status === 408) return 'unreachable';
  // A site may require authentication, rate-limit, or block automation.
  return 'blocked';
}

// Persist only currently unreachable URLs. Count a URL once per scheduled run,
// and drop its streak when it recovers, is removed, or gives a definite response.
export function nextUnreachable(results, previous = {}) {
  const unreachable = new Set();
  const answered = new Set();
  for (const result of results) {
    const urls = classifyResult(result) === 'unreachable' ? unreachable : answered;
    urls.add(result.r.url);
  }
  return Object.fromEntries([...unreachable].sort()
    .filter((url) => !answered.has(url))
    .map((url) => [url, (Object.hasOwn(previous, url) ? previous[url] : 0) + 1]));
}

export function parseState(text) {
  const data = JSON.parse(text);
  if (data?.version !== 1 || !data.unreachable || typeof data.unreachable !== 'object' || Array.isArray(data.unreachable)
      || Object.entries(data.unreachable).some(([url, count]) => !/^https:\/\//.test(url) || !Number.isSafeInteger(count) || count < 1 || count === Number.MAX_SAFE_INTEGER)) {
    throw new Error('Invalid link-check state');
  }
  return data.unreachable;
}
