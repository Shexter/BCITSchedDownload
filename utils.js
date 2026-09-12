/**
 * Cross-browser extension API shim.
 * In Firefox, the `chrome` namespace is callback-only and returns `undefined`,
 * which breaks awaited promises like `await chrome.storage.local.get(...)`.
 * The `browser` namespace returns Promises in Firefox, while `chrome` returns
 * Promises in Chrome Manifest V3 when callbacks are omitted.
 * Routing calls through `ext` guarantees promise-returning behavior on both browsers.
 */
const ext = globalThis.browser ?? globalThis.chrome;

/**
 * Boolean flag indicating whether the extension is running in Firefox.
 * Used strictly for necessary browser-specific branching (e.g., download fallback and UI logs).
 */
const IS_FIREFOX = typeof globalThis.browser !== 'undefined';

/**
 * Utility functions for parsing dates, times, and day-of-week mappings
 */

/**
 * Parse a time range string like "10:30 am - 12:20 pm" or "1030-1220" into start and end times
 * @param {string} timeString - Time range string
 * @returns {{start: string, end: string}} - 24-hour format times in HHMM format
 */
function parseTimeRange(timeString) {
  if (!timeString) return null;
  
  // Remove extra whitespace and split by common separators
  const cleaned = timeString.trim();
  
  // Try format: "8:30 AM - 9:20 AM" or "10:30 am - 12:20 pm"
  let match = cleaned.match(/(\d{1,2}):(\d{2})\s*(am|pm)\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(am|pm)/i);
  
  if (match) {
    const [, startHour, startMin, startPeriod, endHour, endMin, endPeriod] = match;
    const start = convertTo24Hour(`${startHour}:${startMin} ${startPeriod}`);
    const end = convertTo24Hour(`${endHour}:${endMin} ${endPeriod}`);
    return { start, end };
  }
  
  // Try format: "830-920" or "1030-1220" (HHMM-HHMM format, no colons)
  match = cleaned.match(/^(\d{3,4})\s*[-–—]\s*(\d{3,4})$/);
  if (match) {
    const [, startTime, endTime] = match;
    // Pad to 4 digits if needed
    const start = String(parseInt(startTime, 10)).padStart(4, '0');
    const end = String(parseInt(endTime, 10)).padStart(4, '0');
    return { start, end };
  }
  
  return null;
}

/**
 * Convert 12-hour time format to 24-hour format
 * @param {string} time12h - Time in "HH:MM am/pm" format
 * @returns {string} - Time in "HHMM" format (24-hour)
 */
function convertTo24Hour(time12h) {
  if (!time12h) return null;
  
  const match = time12h.trim().match(/(\d{1,2}):(\d{2})\s*(am|pm)/i);
  if (!match) return null;
  
  let [, hour, minute, period] = match;
  hour = parseInt(hour, 10);
  minute = parseInt(minute, 10);
  
  if (period.toLowerCase() === 'pm' && hour !== 12) {
    hour += 12;
  } else if (period.toLowerCase() === 'am' && hour === 12) {
    hour = 0;
  }
  
  return `${hour.toString().padStart(2, '0')}${minute.toString().padStart(2, '0')}`;
}

/**
 * Parse a date range string like "Jan 06, 2026 - May 24, 2026"
 * @param {string} rangeString - Date range string
 * @returns {{start: Date, end: Date}} - Date objects
 */
function parseDateRange(rangeString) {
  if (!rangeString) return null;
  
  // Handle various formats: "Jan 06, 2026 - May 24, 2026" or "Start: Jan 06, End: May 22"
  const cleaned = rangeString.trim();
  
  // Try format: "Jan 06, 2026 - May 24, 2026"
  let match = cleaned.match(/([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})\s*[-–—]\s*([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})/);
  
  if (!match) {
    // Try format: "Start: Jan 06, 2026 End: May 24, 2026"
    match = cleaned.match(/Start:\s*([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4}).*?End:\s*([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})/i);
  }
  
  if (!match) {
    // Try format: "Jan 06 - May 24, 2026" (same year)
    match = cleaned.match(/([A-Za-z]{3})\s+(\d{1,2})\s*[-–—]\s*([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})/);
    if (match) {
      const year = parseInt(match[5], 10);
      match = [null, match[1], match[2], year, match[3], match[4], year];
    }
  }
  
  if (!match) return null;
  
  const [, startMonth, startDay, startYear, endMonth, endDay, endYear] = match;
  
  const startDate = parseDate(`${startMonth} ${startDay}, ${startYear}`);
  const endDate = parseDate(`${endMonth} ${endDay}, ${endYear}`);
  
  if (!startDate || !endDate) return null;
  
  return { start: startDate, end: endDate };
}

/**
 * Parse a date string in various Banner formats
 * @param {string} dateString - Date string (e.g., "Jan 06, 2026")
 * @returns {Date|null} - Parsed date object
 */
function parseDate(dateString) {
  if (!dateString) return null;
  
  // Try standard format first
  let date = new Date(dateString);
  
  // If invalid, try manual parsing
  if (isNaN(date.getTime())) {
    const match = dateString.trim().match(/([A-Za-z]{3})\s+(\d{1,2}),?\s*(\d{4})/);
    if (match) {
      const [, month, day, year] = match;
      date = new Date(`${month} ${day}, ${year}`);
    }
  }
  
  if (isNaN(date.getTime())) return null;
  
  return date;
}

/**
 * Map a single day letter to ICS BYDAY value
 * @param {string} letter - Day letter (M, T, W, R, F, S, U)
 * @returns {string|null} - ICS BYDAY value (MO, TU, WE, TH, FR, SA, SU)
 */
function mapDayLetterToBYDAY(letter) {
  const mapping = {
    'M': 'MO',
    'T': 'TU',
    'W': 'WE',
    'R': 'TH',
    'F': 'FR',
    'S': 'SA',
    'U': 'SU'
  };
  
  return mapping[letter.toUpperCase()] || null;
}

/**
 * Parse a days string like "M W" or "MWF" into array of ICS BYDAY values
 * @param {string} days - Days string
 * @returns {string[]} - Array of BYDAY values (e.g., ["MO", "WE"])
 */
function parseDaysString(days) {
  if (!days) return [];
  
  // Remove whitespace and split by space or comma, or parse consecutive letters
  const cleaned = days.trim().toUpperCase();
  
  // Handle space-separated: "M W F"
  if (cleaned.includes(' ')) {
    return cleaned.split(/\s+/)
      .map(letter => mapDayLetterToBYDAY(letter))
      .filter(day => day !== null);
  }
  
  // Handle comma-separated: "M,W,F"
  if (cleaned.includes(',')) {
    return cleaned.split(',')
      .map(letter => mapDayLetterToBYDAY(letter.trim()))
      .filter(day => day !== null);
  }
  
  // Handle consecutive letters: "MWF"
  return cleaned.split('')
    .map(letter => mapDayLetterToBYDAY(letter))
    .filter(day => day !== null);
}

/**
 * Validate that course data has all required fields
 * CRN and location are optional per PRD requirements
 * @param {Object} course - Course data object
 * @returns {boolean} - True if valid
 */
function validateCourseData(course) {
  if (!course) return false;
  
  // Required fields: course code, time, days, and date range
  const required = ['courseCode', 'timeStart', 'timeEnd', 'days', 'dateStart', 'dateEnd'];
  const hasRequired = required.every(field => {
    const value = course[field];
    // For arrays, check they exist and have length
    if (field === 'days') {
      return Array.isArray(value) && value.length > 0;
    }
    // For other fields, check they're not undefined/null/empty string
    return value !== undefined && value !== null && value !== '';
  });
  
  return hasRequired;
}

/**
 * Validate that a time range is valid (end > start)
 * @param {string} start - Start time in HHMM format
 * @param {string} end - End time in HHMM format
 * @returns {boolean} - True if valid
 */
function isValidTimeRange(start, end) {
  if (!start || !end) return false;
  
  const startNum = parseInt(start, 10);
  const endNum = parseInt(end, 10);
  
  return endNum > startNum;
}

/**
 * Parse the current week date from the schedule page
 * Looks for patterns like "Week of Jan 05, 2026" or "Week of January 5, 2026"
 * @returns {Date|null} - The Monday of the current week, or null if not found
 */
function parseWeekDate() {
  // Search the entire page for week indicators
  const pageText = document.body.textContent;
  
  // Try pattern: "Week of Jan 05, 2026" or "Week of January 5, 2026"
  const patterns = [
    /week\s+of\s+([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})/i,
    /week\s+of\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i,
    /week\s+of\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i
  ];
  
  for (const pattern of patterns) {
    const match = pageText.match(pattern);
    if (match) {
      let date;
      if (match[0].includes('/')) {
        // Format: MM/DD/YYYY
        date = new Date(`${match[1]}/${match[2]}/${match[3]}`);
      } else {
        // Format: "Jan 05, 2026" or "January 5, 2026"
        date = new Date(match[0].replace(/week\s+of\s+/i, '').trim());
      }
      
      if (!isNaN(date.getTime())) {
        // Get Monday of that week (week starts on Monday)
        const dayOfWeek = date.getDay(); // 0 = Sunday, 1 = Monday, etc.
        const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek; // Convert to Monday = 0
        const monday = new Date(date);
        monday.setDate(date.getDate() + mondayOffset);
        monday.setHours(0, 0, 0, 0);
        return monday;
      }
    }
  }
  
  // Fallback: use current date's Monday
  const today = new Date();
  const dayOfWeek = today.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

/**
 * Get the week range (Monday to Sunday) for a given week start date
 * @param {Date} weekStart - Monday of the week
 * @returns {{start: Date, end: Date}} - Week range
 */
function getWeekRange(weekStart) {
  const start = new Date(weekStart);
  const end = new Date(weekStart);
  end.setDate(start.getDate() + 6); // Sunday
  end.setHours(23, 59, 59, 999);
  return { start, end };
}




