/**
 * Google Calendar OAuth integration
 * Handles authentication and event insertion via Google Calendar API
 */

// Google OAuth configuration
// IMPORTANT: Replace with your actual OAuth 2.0 Client ID from Google Cloud Console
// See OAUTH_SETUP.md for detailed setup instructions
// const GOOGLE_CLIENT_ID is now defined in config.js
const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/calendar.events';
const GOOGLE_TOKEN_STORAGE_KEY = 'google_calendar_token';
const GOOGLE_API_BASE = 'https://www.googleapis.com/calendar/v3';

/**
 * Normalize redirect URI to ensure it matches Google Cloud Console format
 * Removes any query parameters or path components that Chrome might add
 * @param {string} uri - Raw redirect URI
 * @returns {string} - Normalized redirect URI
 */
function normalizeRedirectURI(uri) {
  if (!uri) return uri;
  
  try {
    const url = new URL(uri);
    // Return only the origin with trailing slash (standard format)
    return `${url.origin}/`;
  } catch (e) {
    // If URL parsing fails, try to extract just the base
    // Format: https://<extension-id>.chromiumapp.org/
    const match = uri.match(/^(https:\/\/[^\/]+\.chromiumapp\.org)\/?/);
    if (match) {
      return `${match[1]}/`;
    }
    return uri;
  }
}

/**
 * Get the redirect URI for OAuth
 * Uses message passing to background script since chrome.identity is not available in content scripts
 * @returns {Promise<string>} - Redirect URI (normalized)
 */
async function getRedirectURI() {
  try {
    // Check if extension context is still valid
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
      throw new Error('Extension context invalidated');
    }
    
    let redirectURI = null;
    
    // Try to get it from chrome.identity if available (background script context)
    if (typeof chrome !== 'undefined' && chrome.identity && chrome.identity.getRedirectURL) {
      redirectURI = chrome.identity.getRedirectURL();
    } else {
      // Use message passing to background script
      redirectURI = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          { action: 'getRedirectURI' },
          (response) => {
            if (chrome.runtime.lastError) {
              const errorMsg = chrome.runtime.lastError.message;
              if (isContextInvalidated({ message: errorMsg })) {
                reject(new Error('Extension context invalidated. Please refresh the page and try again.'));
                return;
              }
              // Fallback: construct from extension ID
              const extensionId = chrome.runtime.id;
              if (extensionId) {
                resolve(`https://${extensionId}.chromiumapp.org/`);
              } else {
                reject(new Error('Extension context invalidated'));
              }
              return;
            }
            
            if (response && response.success) {
              resolve(response.redirectURI);
            } else {
              // Fallback: construct from extension ID
              const extensionId = chrome.runtime.id;
              if (extensionId) {
                resolve(`https://${extensionId}.chromiumapp.org/`);
              } else {
                reject(new Error('Extension context invalidated'));
              }
            }
          }
        );
      });
    }
    
    // Normalize the redirect URI to remove any extra parameters
    const normalized = normalizeRedirectURI(redirectURI);
    
    // Log for debugging
    if (redirectURI !== normalized) {
      console.log('myBCIT Schedule Exporter: Normalized redirect URI:', redirectURI, '->', normalized);
    }
    
    return normalized;
  } catch (error) {
    if (isContextInvalidated(error)) {
      throw new Error('Extension context invalidated. Please refresh the page and try again.');
    }
    console.error('Error getting redirect URI:', error);
    // Fallback: construct from extension ID
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) {
      return `https://${chrome.runtime.id}.chromiumapp.org/`;
    }
    throw new Error('Extension context invalidated. Please refresh the page and try again.');
  }
}

/**
 * Get the OAuth authorization URL
 * @returns {Promise<string>} - OAuth authorization URL
 */
async function getAuthURL() {
  const redirectURI = await getRedirectURI();
  return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${GOOGLE_CLIENT_ID}&response_type=token&redirect_uri=${encodeURIComponent(redirectURI)}&scope=${encodeURIComponent(GOOGLE_SCOPES)}`;
}

// Security Safeguards
const MAX_EVENTS_LIMIT = 50; // Hard limit to prevent infinite loops/spam
const MIN_REQUEST_DELAY = 250; // ms to prevent hitting rate limits (Google limit is approx 10/sec/user)

/**
 * Sleep for a specified duration
 * @param {number} ms 
 * @returns {Promise<void>}
 */
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Validation check for Client ID
function checkConfiguration() {
    if (typeof GOOGLE_CLIENT_ID === 'undefined') {
        throw new Error('GOOGLE_CLIENT_ID is not defined. Please ensure config.js exists and is loaded.');
    }
    if (GOOGLE_CLIENT_ID === 'YOUR_CLIENT_ID_HERE') {
        throw new Error('Google Client ID not configured. Please see OAUTH_SETUP.md and update config.js.');
    }
}

/**
 * Check if extension context is invalidated
 * @param {Error} error - Error object
 * @returns {boolean} - True if context is invalidated
 */
function isContextInvalidated(error) {
    const errorMsg = error?.message || String(error);
    return errorMsg.includes('Extension context invalidated') || 
           errorMsg.includes('message port closed') ||
           (typeof chrome !== 'undefined' && chrome.runtime && !chrome.runtime.id);
}

/**
 * Get stored OAuth token
 * @returns {Promise<string|null>} - OAuth token or null
 */
async function getStoredToken() {
    try {
        // Check if extension context is still valid
        if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
            throw new Error('Extension context invalidated');
        }
        
        const result = await chrome.storage.local.get(GOOGLE_TOKEN_STORAGE_KEY);
        return result[GOOGLE_TOKEN_STORAGE_KEY] || null;
    } catch (error) {
        if (isContextInvalidated(error)) {
            throw new Error('Extension context invalidated. Please refresh the page and try again.');
        }
        console.error('Error getting stored token:', error);
        return null;
    }
}

/**
 * Store OAuth token
 * @param {string} token - OAuth token
 */
async function storeToken(token) {
    try {
        // Check if extension context is still valid
        if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
            throw new Error('Extension context invalidated');
        }
        
        await chrome.storage.local.set({ [GOOGLE_TOKEN_STORAGE_KEY]: token });
    } catch (error) {
        if (isContextInvalidated(error)) {
            throw new Error('Extension context invalidated. Please refresh the page and try again.');
        }
        console.error('Error storing token:', error);
    }
}

/**
 * Remove stored OAuth token
 */
async function removeToken() {
    try {
        // Check if extension context is still valid
        if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
            return; // Silently fail if context is invalidated
        }
        
        await chrome.storage.local.remove(GOOGLE_TOKEN_STORAGE_KEY);
    } catch (error) {
        if (!isContextInvalidated(error)) {
            console.error('Error removing token:', error);
        }
    }
}

/**
 * Check if user is authenticated
 * @returns {Promise<boolean>} - True if authenticated
 */
async function isAuthenticated() {
    const token = await getStoredToken();
    return token !== null;
}

/**
 * Initiate OAuth flow
 * @returns {Promise<string>} - OAuth token
 */
async function authenticate() {
    // Check if extension context is still valid
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
        throw new Error('Extension context invalidated. Please refresh the page and try again.');
    }
    
    checkConfiguration();
    const authURL = await getAuthURL();
    
    // Use message passing to background script for OAuth flow
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
            { action: 'launchAuthFlow', authURL: authURL },
            (response) => {
                if (chrome.runtime.lastError) {
                    const errorMsg = chrome.runtime.lastError.message;
                    
                    // Check for context invalidation
                    if (isContextInvalidated({ message: errorMsg })) {
                        reject(new Error('Extension context invalidated. Please refresh the page and try again.'));
                        return;
                    }
                    
                    // Check for user cancellation
                    if (errorMsg.includes('OAuth2') || errorMsg.includes('canceled') || errorMsg.includes('denied')) {
                        reject(new Error('The user did not approve access. Please try again and grant calendar permissions.'));
                    } else {
                        reject(new Error(errorMsg));
                    }
                    return;
                }
                
                if (!response) {
                    reject(new Error('No response from background script. The extension may have been reloaded. Please refresh the page.'));
                    return;
                }
                
                if (!response.success) {
                    // Check for user cancellation in error message
                    if (response.error && (response.error.includes('canceled') || response.error.includes('denied') || response.error.includes('did not approve'))) {
                        reject(new Error('The user did not approve access. Please try again and grant calendar permissions.'));
                    } else {
                        reject(new Error(response.error || 'Authentication failed'));
                    }
                    return;
                }
                
                // Store token
                storeToken(response.token).then(() => {
                    resolve(response.token);
                }).catch(reject);
            }
        );
    });
}

/**
 * Revoke OAuth token and disconnect
 * @returns {Promise<void>}
 */
async function disconnect() {
    const token = await getStoredToken();
    if (!token) {
        return;
    }

    try {
        // Revoke token with Google
        await fetch(`https://oauth2.googleapis.com/revoke?token=${token}`, {
            method: 'POST'
        });
    } catch (error) {
        console.warn('Error revoking token (may already be revoked):', error);
    }

    // Remove from storage
    await removeToken();
}

/**
 * Make authenticated request to Google Calendar API
 * @param {string} endpoint - API endpoint (relative to base)
 * @param {Object} options - Fetch options
 * @param {boolean} retryOnAuthError - Whether to retry with new token on auth error (default: true)
 * @returns {Promise<Response>} - API response
 */
async function apiRequest(endpoint, options = {}, retryOnAuthError = true) {
    let token = await getStoredToken();
    if (!token) {
        throw new Error('Not authenticated');
    }

    const url = `${GOOGLE_API_BASE}${endpoint}`;
    const headers = {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers
    };

    let response = await fetch(url, {
        ...options,
        headers
    });

    // If we get an authentication error and retry is enabled, try to re-authenticate
    if (!response.ok && retryOnAuthError && (response.status === 401 || response.status === 403)) {
        const errorData = await response.json().catch(() => ({ error: {} }));
        const errorMessage = errorData.error?.message || '';
        
        // Check if it's an authentication error
        if (errorMessage.includes('invalid') && errorMessage.includes('credential') || 
            errorMessage.includes('Invalid Credentials') ||
            response.status === 401) {
            
            console.log('myBCIT Schedule Exporter: Token expired or invalid, re-authenticating...');
            
            // Remove invalid token
            await removeToken();
            
            // Try to authenticate again
            try {
                token = await authenticate();
                
                // Retry the request with new token
                headers['Authorization'] = `Bearer ${token}`;
                response = await fetch(url, {
                    ...options,
                    headers
                });
            } catch (authError) {
                throw new Error(`Authentication failed: ${authError.message}`);
            }
        }
    }

    if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Unknown error' }));
        throw new Error(error.error?.message || `API error: ${response.status}`);
    }

    return response;
}



/**
 * Convert course data to Google Calendar event format
 * @param {Object} course - Course data object
 * @returns {Object} - Google Calendar event object
 */
function courseToGoogleEvent(course) {
    if (!course || !course.dateStart || !course.timeStart || !course.timeEnd) {
        return null;
    }

    // Find first occurrence date
    const firstDate = findFirstOccurrence(course.dateStart, course.days);
    if (!firstDate) {
        return null;
    }

    // Format start and end times
    const startDateTime = formatGoogleDateTime(firstDate, course.timeStart);
    const endDateTime = formatGoogleDateTime(firstDate, course.timeEnd);

    // Build event summary
    const summary = course.courseName
        ? `${course.courseCode} - ${course.courseName}`
        : course.courseCode;

    // Build event object
    const event = {
        summary: summary,
        start: {
            dateTime: startDateTime,
            timeZone: 'America/Vancouver'
        },
        end: {
            dateTime: endDateTime,
            timeZone: 'America/Vancouver'
        }
    };

    // Add location if available
    if (course.location) {
        event.location = course.location;
    }

    // Add description with CRN and course type (Lecture/Lab)
    let description = '';
    if (course.crn) {
        description = `CRN ${course.crn}`;
        if (course.courseType) {
            description += ` ${course.courseType}`;
        }
    }
    if (description) {
        event.description = description;
    }

    // Add recurrence rule if applicable
    const recurrence = buildGoogleRecurrence(course);
    if (recurrence && recurrence.length > 0) {
        event.recurrence = recurrence;
    }

    return event;
}

/**
 * Format date and time for Google Calendar API (RFC3339)
 * @param {Date} date - Date object
 * @param {string} time - Time in HHMM format
 * @returns {string} - RFC3339 formatted date-time
 */
function formatGoogleDateTime(date, time) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    // Parse time (HHMM format)
    const hour = time.substring(0, 2);
    const minute = time.substring(2, 4);

    return `${year}-${month}-${day}T${hour}:${minute}:00`;
}

/**
 * Build Google Calendar recurrence rule
 * @param {Object} course - Course data object
 * @returns {Array<string>} - Array of RRULE strings
 */
function buildGoogleRecurrence(course) {
    if (!course.days || course.days.length === 0) {
        return [];
    }

    // If start and end dates are the same, no recurrence needed
    if (course.dateStart && course.dateEnd &&
        course.dateStart.getTime() === course.dateEnd.getTime()) {
        return [];
    }

    const byDay = course.days.join(',');
    let rrule = `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`;

    // Add UNTIL if end date exists
    if (course.dateEnd) {
        const until = formatGoogleDate(course.dateEnd);
        rrule += `;UNTIL=${until}`;
    }

    return [rrule];
}

/**
 * Format date for Google Calendar RRULE UNTIL (YYYYMMDD)
 * @param {Date} date - Date object
 * @returns {string} - Formatted date
 */
function formatGoogleDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}${month}${day}`;
}

/**
 * Insert a single event into Google Calendar
 * @param {Object} event - Google Calendar event object
 * @param {string} calendarId - Calendar ID (defaults to primary)
 * @returns {Promise<Object>} - Created event object
 */
async function insertEvent(event, calendarId = 'primary') {
    const response = await apiRequest(`/calendars/${calendarId}/events`, {
        method: 'POST',
        body: JSON.stringify(event)
    });

    return response.json();
}

/**
 * Convert course data to Google Calendar events for a specific week (week-only mode)
 * @param {Object} course - Course data object
 * @param {Date} weekStart - Monday of the week
 * @returns {Array<Object>} - Array of Google Calendar event objects (one per day, no recurrence)
 */
function courseToGoogleWeekEvents(course, weekStart) {
    if (!course || !course.timeStart || !course.timeEnd || !course.days || course.days.length === 0) {
        return [];
    }

    const events = [];
    const dayMap = {
        'MO': 1, 'TU': 2, 'WE': 3, 'TH': 4, 'FR': 5, 'SA': 6, 'SU': 0
    };

    const courseDays = course.days.map(day => dayMap[day]).filter(d => d !== undefined);

    if (courseDays.length === 0) {
        return [];
    }

    const summary = course.courseName
        ? `${course.courseCode} - ${course.courseName}`
        : course.courseCode;

    // Build description with CRN and course type
    let description = '';
    if (course.crn) {
        description = `CRN ${course.crn}`;
        if (course.courseType) {
            description += ` ${course.courseType}`;
        }
    }

    // Create an event for each day the course meets within this week
    for (let i = 0; i < 7; i++) {
        const currentDate = new Date(weekStart);
        currentDate.setDate(weekStart.getDate() + i);
        const dayOfWeek = currentDate.getDay();

        // Check if this course meets on this day
        if (courseDays.includes(dayOfWeek)) {
            const startDateTime = formatGoogleDateTime(currentDate, course.timeStart);
            const endDateTime = formatGoogleDateTime(currentDate, course.timeEnd);

            const event = {
                summary: summary,
                start: {
                    dateTime: startDateTime,
                    timeZone: 'America/Vancouver'
                },
                end: {
                    dateTime: endDateTime,
                    timeZone: 'America/Vancouver'
                }
            };

            // NO recurrence - single events for this week only

            if (course.location) {
                event.location = course.location;
            }

            if (description) {
                event.description = description;
            }

            events.push(event);
        }
    }

    return events;
}

/**
 * Insert multiple events into Google Calendar
 * @param {Array<Object>} courses - Array of course data objects
 * @param {string} mode - 'term-long' or 'week-only'
 * @returns {Promise<{success: number, failed: number, errors: Array<string>}>} - Insertion results
 */
/**
 * Insert multiple events into Google Calendar
 * @param {Array<Object>} courses - Array of course data objects
 * @param {string} mode - 'term-long' or 'week-only'
 * @returns {Promise<{success: number, failed: number, errors: Array<string>}>} - Insertion results
 */
async function insertEvents(courses, mode = 'term-long') {
    if (!courses || courses.length === 0) {
        return { success: 0, failed: 0, errors: [] };
    }

    // SAFEGUARD 1: Check input course count
    if (courses.length > MAX_EVENTS_LIMIT) {
        throw new Error(`Security Limit: Cannot process more than ${MAX_EVENTS_LIMIT} courses at once.`);
    }

    // Ensure authenticated
    let token = await getStoredToken();
    if (!token) {
        token = await authenticate();
    }

    const results = {
        success: 0,
        failed: 0,
        errors: []
    };

    // Use primary calendar directly
    const calendarId = 'primary';

    // 1. Prepare all events first (Safeguard Check)
    const eventsToInsert = [];
    let weekStart = null;

    if (mode === 'week-only') {
        weekStart = parseWeekDate();
        if (!weekStart) {
            // Fallback to current week
            const today = new Date();
            const dayOfWeek = today.getDay();
            const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
            weekStart = new Date(today);
            weekStart.setDate(today.getDate() + mondayOffset);
            weekStart.setHours(0, 0, 0, 0);
        }
    }

    for (const course of courses) {
        if (mode === 'week-only') {
            const weekEvents = courseToGoogleWeekEvents(course, weekStart);
            if (weekEvents.length > 0) {
                eventsToInsert.push(...weekEvents);
            } else {
                results.failed++;
                results.errors.push(`Skipped ${course.courseCode || 'unknown'}: No events for this week`);
            }
        } else {
            // Term-long
            const event = courseToGoogleEvent(course);
            if (event) {
                eventsToInsert.push(event);
            } else {
                results.failed++;
                results.errors.push(`Skipped ${course.courseCode || 'unknown'}: Invalid course data`);
            }
        }
    }

    // SAFEGUARD 2: Check total event count (after expansion)
    if (eventsToInsert.length > MAX_EVENTS_LIMIT) {
        throw new Error(`Security Limit: Total events (${eventsToInsert.length}) exceeds maximum allowed (${MAX_EVENTS_LIMIT}). Try exporting fewer courses.`);
    }

    // 2. Execute insertions with Rate Limiting
    for (const event of eventsToInsert) {
        try {
            await delay(MIN_REQUEST_DELAY); // SAFEGUARD: Rate limit
            await insertEvent(event, calendarId);
            results.success++;
        } catch (error) {
            results.failed++;
            const errorMsg = error.message || String(error);
            results.errors.push(`Failed to insert ${event.summary || 'event'}: ${errorMsg}`);
            console.error('Error inserting event:', error);
            
            // If we get an authentication error, stop trying - token is invalid
            // The apiRequest function will have already tried to re-authenticate once
            if (errorMsg.includes('Authentication failed') || 
                errorMsg.includes('Not authenticated') ||
                (errorMsg.includes('invalid') && errorMsg.includes('credential'))) {
                // Clear the remaining errors and throw to stop processing
                throw new Error(`Authentication failed. Please try again: ${errorMsg}`);
            }
            
            // FAIL FAST: If we hit a rate limit error specifically (403/429), stopping might be wise,
            // but for now we just log and continue slowly, or we could break. 
            // Given "avoid infinite api calls", continuing to completion of a small batch (50) with delay is safe.
        }
    }

    return results;
}

