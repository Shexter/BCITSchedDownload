/**
 * Background fetching module for course detail pages
 * Fetches HTML content from course detail pages in parallel
 */

/**
 * Heuristic check for a "successful" 200 response that actually landed on a login page
 * because the BCIT session had expired, rather than the requested course detail page.
 * Without this, an expired session silently produces 0 parsed events for every course
 * (indistinguishable from "no scheduled meetings"), which then silently degrades the
 * whole export to the single-week grid fallback with no indication of why.
 * @param {string} html - Response body
 * @param {string} finalUrl - response.url (post-redirect)
 * @param {string} requestedUrl - The URL that was requested
 * @returns {boolean}
 */
function looksLikeAuthRedirect(html, finalUrl, requestedUrl) {
  // Signal 1: the browser followed a redirect to a different origin+path (e.g. a login
  // page). Query-string-only differences are normal (Banner may append/normalize params).
  try {
    const finalNoQuery = finalUrl.split('?')[0];
    const requestedNoQuery = requestedUrl.split('?')[0];
    if (finalNoQuery !== requestedNoQuery) {
      return true;
    }
  } catch (e) {
    // Malformed URL - fall through to the content-based check
  }

  // Signal 2: the page has none of the markers a real course detail page would have,
  // and does have markers of a login page. Require all three conditions so a legitimate
  // page that merely mentions "sign in" somewhere (e.g. a footer) isn't misflagged.
  const hasScheduledMeetingTimes = /Scheduled Meeting Times/i.test(html);
  const hasCourseCode = /[A-Z]{2,4}\s+\d{4}/.test(html);
  const hasLoginMarker = /(sign in|log in|username|password)/i.test(html);

  return !hasScheduledMeetingTimes && !hasCourseCode && hasLoginMarker;
}

/**
 * Decide whether a tagged fetch error is worth retrying.
 * @param {Error} error - Error with a `.kind` set by fetchCourseDetailPageOnce
 * @returns {boolean}
 */
function isRetryableFetchError(error) {
  const kind = error && error.kind;
  if (kind === 'timeout' || kind === 'network' || kind === 'empty-body') {
    return true;
  }
  if (kind === 'http') {
    return typeof error.status === 'number' && error.status >= 500;
  }
  // 4xx won't succeed on retry, and an auth-redirect needs a fresh login, not a retry -
  // retrying it would just burn 3x the requests for the same expired-session result.
  return false;
}

/**
 * Fetch a single course detail page HTML, once, with a timeout. Throws a tagged Error
 * (`.kind`, and `.status` for HTTP failures) so callers can classify retryability.
 * @param {string} url - Course detail page URL
 * @param {number} timeoutMs - Timeout in milliseconds
 * @returns {Promise<string>} - HTML content of the page
 */
async function fetchCourseDetailPageOnce(url, timeoutMs) {
  // The timer has to be cleared on every exit path, not just the timeout one. Left
  // running it keeps a live handle per in-flight request (4 concurrent x every course),
  // and if anything before the race throws - fetch() itself being unavailable, for
  // instance - nothing is ever attached to timeoutPromise, so its rejection surfaces
  // later as an unhandled promise rejection with no caller left to attribute it to.
  let timeoutId;
  try {
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        const err = new Error(`Timeout: Failed to fetch ${url} within ${timeoutMs}ms`);
        err.kind = 'timeout';
        reject(err);
      }, timeoutMs);
    });

    // Create fetch promise
    const fetchPromise = fetch(url, {
      credentials: 'include', // Include cookies for authentication
      method: 'GET',
      headers: {
        'Accept': 'text/html'
      }
    }).catch((error) => {
      // A rejected fetch() (offline, DNS failure, CORS) has no HTTP status at all.
      if (!error.kind) error.kind = 'network';
      throw error;
    });

    // Race between fetch and timeout
    return await raceToHtml(fetchPromise, timeoutPromise, url);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Await the fetch/timeout race and validate the response body.
 * @param {Promise<Response>} fetchPromise
 * @param {Promise<never>} timeoutPromise
 * @param {string} url - The URL that was requested
 * @returns {Promise<string>} - HTML content of the page
 */
async function raceToHtml(fetchPromise, timeoutPromise, url) {
  const response = await Promise.race([fetchPromise, timeoutPromise]);

  if (!response.ok) {
    const err = new Error(`HTTP ${response.status}: Failed to fetch ${url}`);
    err.kind = 'http';
    err.status = response.status;
    throw err;
  }

  const html = await response.text();

  if (!html || html.length === 0) {
    const err = new Error(`Empty response from ${url}`);
    err.kind = 'empty-body';
    throw err;
  }

  if (looksLikeAuthRedirect(html, response.url, url)) {
    const err = new Error(`Auth redirect detected for ${url} (landed on ${response.url})`);
    err.kind = 'auth-redirect';
    throw err;
  }

  return html;
}

/**
 * Fetch a single course detail page HTML, retrying transient failures (timeouts,
 * network errors, 5xx, empty bodies) with backoff. Does not retry 4xx or auth-redirect
 * failures, since retrying those can't succeed.
 * @param {string} url - Course detail page URL
 * @param {number} timeoutMs - Timeout in milliseconds (default: 10000)
 * @param {number} maxRetries - Additional attempts after the first (default: 2)
 * @returns {Promise<string>} - HTML content of the page
 */
async function fetchCourseDetailPage(url, timeoutMs = 10000, maxRetries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fetchCourseDetailPageOnce(url, timeoutMs);
    } catch (error) {
      lastError = error;
      if (!isRetryableFetchError(error) || attempt === maxRetries) {
        console.error(`myBCIT Schedule Exporter: Error fetching ${url}:`, error.message);
        throw error;
      }
      const backoffMs = 300 * Math.pow(2, attempt); // 300ms, 600ms
      await new Promise(resolve => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}

/**
 * Fetch all course detail pages in parallel with concurrency limit
 * @param {Array<string>} urls - Array of course detail page URLs
 * @param {Function} progressCallback - Callback function(current, total) called after each fetch
 * @returns {Promise<Array<{url: string, html: string, error?: Error}>>} - Array of fetch results
 */
async function fetchAllCourseDetails(urls, progressCallback) {
  if (!urls || urls.length === 0) {
    return [];
  }

  const CONCURRENT_LIMIT = 4; // Limit concurrent fetches
  const results = [];
  const errors = [];

  // Process URLs in batches
  for (let i = 0; i < urls.length; i += CONCURRENT_LIMIT) {
    const batch = urls.slice(i, i + CONCURRENT_LIMIT);

    // Fetch batch in parallel
    const batchPromises = batch.map(async (url) => {
      try {
        const html = await fetchCourseDetailPage(url);
        return { url, html, error: null };
      } catch (error) {
        return { url, html: null, error };
      }
    });

    const batchResults = await Promise.all(batchPromises);
    results.push(...batchResults);

    // Call progress callback
    if (progressCallback) {
      const completed = results.length;
      progressCallback(completed, urls.length);
    }

    // Small delay between batches to avoid rate limiting
    if (i + CONCURRENT_LIMIT < urls.length) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  // Log summary
  const successful = results.filter(r => r.html && !r.error).length;
  const failed = results.filter(r => r.error).length;
  console.log(`myBCIT Schedule Exporter: Fetched ${successful}/${urls.length} course detail pages (${failed} failed)`);

  return results;
}
