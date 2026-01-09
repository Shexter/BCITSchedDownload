/**
 * Background fetching module for course detail pages
 * Fetches HTML content from course detail pages in parallel
 */

/**
 * Fetch a single course detail page HTML with timeout
 * @param {string} url - Course detail page URL
 * @param {number} timeoutMs - Timeout in milliseconds (default: 10000)
 * @returns {Promise<string>} - HTML content of the page
 */
async function fetchCourseDetailPage(url, timeoutMs = 10000) {
  try {
    // Create a timeout promise
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`Timeout: Failed to fetch ${url} within ${timeoutMs}ms`)), timeoutMs);
    });
    
    // Create fetch promise
    const fetchPromise = fetch(url, {
      credentials: 'include', // Include cookies for authentication
      method: 'GET',
      headers: {
        'Accept': 'text/html'
      }
    });
    
    // Race between fetch and timeout
    const response = await Promise.race([fetchPromise, timeoutPromise]);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: Failed to fetch ${url}`);
    }
    
    const html = await response.text();
    
    if (!html || html.length === 0) {
      throw new Error(`Empty response from ${url}`);
    }
    
    return html;
  } catch (error) {
    console.error(`myBCIT Schedule Exporter: Error fetching ${url}:`, error.message);
    throw error;
  }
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

