const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers/loadScripts');

const SCHEDULED_MEETING_HTML = '<html><body>COMP 1234 Scheduled Meeting Times ...</body></html>';
const LOGIN_PAGE_HTML = '<html><body>Please sign in with your username and password</body></html>';

test('looksLikeAuthRedirect: matching URL and real course-detail content is not flagged', () => {
  const { looksLikeAuthRedirect } = loadScripts(['course-detail-fetcher.js']);
  const url = 'https://bss.bcit.ca/pls/PROD/bwskfshd.P_CrseSchdDetl?crn=12345';
  assert.strictEqual(looksLikeAuthRedirect(SCHEDULED_MEETING_HTML, url, url), false);
});

test('looksLikeAuthRedirect: redirected to a different origin/path is flagged', () => {
  const { looksLikeAuthRedirect } = loadScripts(['course-detail-fetcher.js']);
  const requested = 'https://bss.bcit.ca/pls/PROD/bwskfshd.P_CrseSchdDetl?crn=12345';
  const finalUrl = 'https://sso.bcit.ca/login?service=bss';
  assert.strictEqual(looksLikeAuthRedirect(LOGIN_PAGE_HTML, finalUrl, requested), true);
});

test('looksLikeAuthRedirect: login markers with no course code and no meeting-times marker is flagged', () => {
  const { looksLikeAuthRedirect } = loadScripts(['course-detail-fetcher.js']);
  const url = 'https://bss.bcit.ca/pls/PROD/bwskfshd.P_CrseSchdDetl?crn=12345';
  assert.strictEqual(looksLikeAuthRedirect(LOGIN_PAGE_HTML, url, url), true);
});

test('looksLikeAuthRedirect: "sign in" incidentally present but course code found is not flagged', () => {
  const { looksLikeAuthRedirect } = loadScripts(['course-detail-fetcher.js']);
  const url = 'https://bss.bcit.ca/pls/PROD/bwskfshd.P_CrseSchdDetl?crn=12345';
  const html = '<html><body>COMP 1234 - please sign in to your student portal for support</body></html>';
  assert.strictEqual(looksLikeAuthRedirect(html, url, url), false);
});

test('isRetryableFetchError: retries timeouts, network errors, empty bodies, and 5xx', () => {
  const { isRetryableFetchError } = loadScripts(['course-detail-fetcher.js']);
  assert.strictEqual(isRetryableFetchError({ kind: 'timeout' }), true);
  assert.strictEqual(isRetryableFetchError({ kind: 'network' }), true);
  assert.strictEqual(isRetryableFetchError({ kind: 'empty-body' }), true);
  assert.strictEqual(isRetryableFetchError({ kind: 'http', status: 500 }), true);
  assert.strictEqual(isRetryableFetchError({ kind: 'http', status: 503 }), true);
});

test('isRetryableFetchError: does not retry 4xx or auth-redirect', () => {
  const { isRetryableFetchError } = loadScripts(['course-detail-fetcher.js']);
  assert.strictEqual(isRetryableFetchError({ kind: 'http', status: 404 }), false);
  assert.strictEqual(isRetryableFetchError({ kind: 'http', status: 401 }), false);
  assert.strictEqual(isRetryableFetchError({ kind: 'auth-redirect' }), false);
});

function makeFakeFetch(responses) {
  let call = 0;
  return async function fakeFetch(url) {
    const r = responses[call++];
    if (!r) throw new Error('fakeFetch called more times than expected');
    if (r.networkError) throw new Error('simulated network failure');
    return {
      ok: r.status < 400,
      status: r.status,
      url: r.finalUrl || url,
      text: async () => r.body ?? 'ok',
    };
  };
}

test('fetchCourseDetailPage: retries a 500 then succeeds', async () => {
  const fetch = makeFakeFetch([
    { status: 500 },
    { status: 200, body: 'ok' },
  ]);
  const { fetchCourseDetailPage } = loadScripts(['course-detail-fetcher.js'], { fetch });
  const html = await fetchCourseDetailPage('https://bss.bcit.ca/x', 1000, 2);
  assert.strictEqual(html, 'ok');
});

test('fetchCourseDetailPage: does not retry a 404', async () => {
  let calls = 0;
  const fetch = async (url) => { calls++; return { ok: false, status: 404, url, text: async () => '' }; };
  const { fetchCourseDetailPage } = loadScripts(['course-detail-fetcher.js'], { fetch });

  await assert.rejects(
    () => fetchCourseDetailPage('https://bss.bcit.ca/x', 1000, 2),
    (err) => err.kind === 'http' && err.status === 404
  );
  assert.strictEqual(calls, 1);
});

test('fetchCourseDetailPage: an auth-redirect is not retried', async () => {
  let calls = 0;
  const fetch = async () => {
    calls++;
    return { ok: true, status: 200, url: 'https://sso.bcit.ca/login', text: async () => LOGIN_PAGE_HTML };
  };
  const { fetchCourseDetailPage } = loadScripts(['course-detail-fetcher.js'], { fetch });

  await assert.rejects(
    () => fetchCourseDetailPage('https://bss.bcit.ca/x', 1000, 2),
    (err) => err.kind === 'auth-redirect'
  );
  assert.strictEqual(calls, 1);
});
