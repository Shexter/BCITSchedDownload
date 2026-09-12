/**
 * Parser for extracting schedule data from myBCIT schedule tables
 */

/**
 * Normalize time string to 4-digit HHMM format
 * @param {string} t - Time string (e.g., "930" or "1120")
 * @returns {string|null} - Normalized time in HHMM format
 */
function normalizeTime(t) {
  if (!t) return null;
  return t.length === 3
    ? `0${t[0]}${t.slice(1)}`  // "930" -> "0930"
    : t;                        // "1120" -> "1120"
}

/**
 * Parse course data from an anchor element (td.ddlabel > a)
 * Pure function that works on text lines extracted from innerText
 * @param {HTMLAnchorElement} anchor - The anchor element containing course data
 * @returns {Object|null} - Parsed course data object
 */
function parseCourseAnchor(anchor) {
  if (!anchor || !anchor.innerText) return null;

  const lines = anchor.innerText
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length < 3) return null; // Need at least course code, CRN, and time

  // Line 0: Course code (e.g., "MKTG 2020")
  const courseCode = lines[0];

  // Line 1: Title (e.g., "Digital Brands and Consumers")
  const title = lines[1];

  // Find CRN line (e.g., "CRN 90265 Lecture")
  const crnLine = lines.find(l => l.includes("CRN"));
  const crn = crnLine?.match(/CRN\s+(\d{5})/i)?.[1] ?? null;
  const type = crnLine?.match(/Lecture|Lab|Project/i)?.[0] ?? null;

  // Find time line (e.g., "930-1120")
  const timeLine = lines.find(l => /\d{3,4}-\d{3,4}/.test(l));
  const timeMatch = timeLine?.match(/(\d{3,4})-(\d{3,4})/);
  const startRaw = timeMatch?.[1];
  const endRaw = timeMatch?.[2];

  // Location is usually the last line (e.g., "SE06 204")
  const location = lines.at(-1);

  return {
    courseCode,
    title: title || '',
    crn: crn || '',
    type: type || '',
    startTime: normalizeTime(startRaw),
    endTime: normalizeTime(endRaw),
    location: location || '',
    href: anchor.href
  };
}

/**
 * Build a map of column indices to day codes (MO, TU, WE, etc.)
 * @param {HTMLTableElement} table - The schedule table
 * @returns {Object} - Map of column index to day code
 */
function buildDayColumnMap(table) {
  if (!table || !table.rows.length) return {};

  const headerRow = table.rows[0];
  const dayMap = {};
  const dayNames = {
    'monday': 'MO',
    'tuesday': 'TU',
    'wednesday': 'WE',
    'thursday': 'TH',
    'friday': 'FR',
    'saturday': 'SA',
    'sunday': 'SU'
  };

  for (let i = 0; i < headerRow.cells.length; i++) {
    const text = headerRow.cells[i].textContent.toLowerCase().trim();
    for (const [name, code] of Object.entries(dayNames)) {
      if (text.includes(name)) {
        dayMap[i] = code;
        break;
      }
    }
  }

  return dayMap;
}

/**
 * Find the schedule table in the DOM
 * Supports both traditional table format and grid format
 * @param {Document|Element} [root] - Root element or document to search (defaults to document)
 * @returns {HTMLTableElement|null} - The schedule table element
 */
function findScheduleTable(root = (typeof document !== 'undefined' ? document : null)) {
  if (!root) return null;

  // Try common Banner/Ellucian selectors
  const selectors = [
    '.datadisplaytable',
    '.dddefault',
    'table.datadisplaytable',
    'table[summary*="schedule" i]',
    'table[summary*="detail" i]'
  ];

  for (const selector of selectors) {
    const table = root.querySelector(selector);
    if (table && table.rows && table.rows.length > 1) {
      return table;
    }
  }

  // Fallback: find any table with schedule-like content
  const allTables = root.querySelectorAll('table');
  for (const table of allTables) {
    const text = (table.textContent || '').toLowerCase();
    // Check for grid format (days as columns, times as rows)
    const hasDayHeaders = text.includes('monday') || text.includes('tuesday') ||
      text.includes('wednesday') || text.includes('thursday') ||
      text.includes('friday') || text.includes('saturday') ||
      text.includes('sunday');
    const hasTimeSlots = /\b(800|900|1000|1100|1200|1300|1400|1500|1600|1700|1800)\b/.test(text);

    if ((text.includes('schedule') || text.includes('time') || text.includes('day') ||
      (hasDayHeaders && hasTimeSlots)) && table.rows && table.rows.length > 1) {
      return table;
    }
  }

  return null;
}

/**
 * Find adjacent week URLs (e.g. Next Week, Previous Week) from the schedule page
 * Used to discover courses that do not meet during the currently displayed week (e.g. Labour Day)
 * @param {Document} [doc] - Document to search (defaults to document)
 * @returns {Array<string>} - Array of adjacent week URLs
 */
function findAdjacentWeekUrls(doc = (typeof document !== 'undefined' ? document : null)) {
  if (!doc || !doc.querySelectorAll) return [];
  const urls = [];
  const currentUrl = (doc.defaultView?.location?.href) || (typeof window !== 'undefined' ? window.location?.href : '');
  const base = currentUrl || 'https://bss.bcit.ca/';

  const anchors = doc.querySelectorAll('a');
  for (const a of anchors) {
    const text = (a.textContent || a.innerText || '').trim().toLowerCase();
    const href = (typeof a.getAttribute === 'function' ? a.getAttribute('href') : a.href) || '';
    if (text.includes('next week') || text.includes('previous week') || (href.includes('P_CrseSchd') && href.includes('start_date_in'))) {
      try {
        const resolved = new URL(href, base).href;
        if (resolved !== currentUrl && !urls.includes(resolved)) {
          if (text.includes('next week')) {
            urls.unshift(resolved); // prioritize next week
          } else {
            urls.push(resolved);
          }
        }
      } catch (e) {
        if (href.startsWith('http') && href !== currentUrl && !urls.includes(href)) {
          urls.push(href);
        }
      }
    }
  }
  return urls;
}

/**
 * Find column indices by searching header row for keywords
 * @param {HTMLTableElement} table - The schedule table
 * @returns {Object} - Column index mapping
 */
function findTableColumns(table) {
  const columns = {
    courseCode: null,
    courseName: null,
    time: null,
    days: null,
    location: null,
    dateRange: null
  };

  if (!table || !table.rows.length) return columns;

  // Find header row (usually first row, but check for th elements)
  let headerRow = table.rows[0];
  let headerCells = headerRow.querySelectorAll('th, td');

  if (headerCells.length === 0) {
    // No explicit header, use first row
    headerCells = headerRow.cells;
  }

  // Search for column headers
  for (let i = 0; i < headerCells.length; i++) {
    const cellText = headerCells[i].textContent.trim().toLowerCase();

    if (!columns.courseCode && (cellText.includes('course') || cellText.includes('subject') || cellText.includes('crn'))) {
      columns.courseCode = i;
    }
    if (!columns.courseName && (cellText.includes('title') || cellText.includes('name'))) {
      columns.courseName = i;
    }
    if (!columns.time && (cellText.includes('time') || cellText.includes('hour'))) {
      columns.time = i;
    }
    if (!columns.days && (cellText.includes('day') || cellText.includes('meets'))) {
      columns.days = i;
    }
    if (!columns.location && (cellText.includes('location') || cellText.includes('room') || cellText.includes('building'))) {
      columns.location = i;
    }
    if (!columns.dateRange && (cellText.includes('date') || cellText.includes('period') || cellText.includes('term'))) {
      columns.dateRange = i;
    }
  }

  // If columns not found by header, try to infer from first data row
  if (table.rows.length > 1) {
    const firstDataRow = table.rows[1];
    const cells = firstDataRow.cells;

    for (let i = 0; i < cells.length; i++) {
      const cellText = cells[i].textContent.trim();

      // Check for time pattern
      if (!columns.time && /(\d{1,2}):(\d{2})\s*(am|pm)/i.test(cellText)) {
        columns.time = i;
      }

      // Check for days pattern
      if (!columns.days && /^[MTWRFSU\s,]+$/i.test(cellText)) {
        columns.days = i;
      }

      // Check for date range pattern
      if (!columns.dateRange && /[A-Za-z]{3}\s+\d{1,2}/.test(cellText) && cellText.includes('-')) {
        columns.dateRange = i;
      }

      // Check for location (usually contains building/room codes)
      if (!columns.location && (cellText.includes('SW') || cellText.includes('SE') ||
        cellText.includes('NE') || cellText.includes('NW') ||
        cellText.match(/\d{4}/))) {
        columns.location = i;
      }
    }
  }

  return columns;
}

/**
 * Extract course data from a table row
 * @param {HTMLTableRowElement} row - Table row element
 * @param {Object} columns - Column index mapping
 * @returns {Object|null} - Course data object
 */
function extractCourseData(row, columns) {
  if (!row || !columns) return null;

  const cells = row.cells;
  if (cells.length === 0) return null;

  const course = {};

  // Extract course code
  if (columns.courseCode !== null && cells[columns.courseCode]) {
    course.courseCode = cells[columns.courseCode].textContent.trim();
  }

  // Extract course name
  if (columns.courseName !== null && cells[columns.courseName]) {
    course.courseName = cells[columns.courseName].textContent.trim();
  }

  // If course code and name are in same cell, try to split them
  if (!course.courseCode && !course.courseName && cells[0]) {
    const firstCell = cells[0].textContent.trim();
    // Try pattern: "COMP 1850 - Web Development"
    const match = firstCell.match(/^([A-Z]{2,4}\s+\d{4})\s*[-–—]?\s*(.+)$/);
    if (match) {
      course.courseCode = match[1].trim();
      course.courseName = match[2].trim();
    } else {
      course.courseCode = firstCell;
      course.courseName = firstCell;
    }
  }

  // Extract time range
  if (columns.time !== null && cells[columns.time]) {
    const timeString = cells[columns.time].textContent.trim();
    const timeRange = parseTimeRange(timeString);
    if (timeRange) {
      course.timeStart = timeRange.start;
      course.timeEnd = timeRange.end;
    }
  }

  // Extract days
  if (columns.days !== null && cells[columns.days]) {
    const daysString = cells[columns.days].textContent.trim();
    course.days = parseDaysString(daysString);
  }

  // Extract location
  if (columns.location !== null && cells[columns.location]) {
    course.location = cells[columns.location].textContent.trim();
  }

  // Extract date range
  if (columns.dateRange !== null && cells[columns.dateRange]) {
    const dateRangeString = cells[columns.dateRange].textContent.trim();
    const dateRange = parseDateRange(dateRangeString);
    if (dateRange) {
      course.dateStart = dateRange.start;
      course.dateEnd = dateRange.end;
    }
  }

  // If date range not found in expected column, search all cells
  if (!course.dateStart || !course.dateEnd) {
    for (let i = 0; i < cells.length; i++) {
      const cellText = cells[i].textContent.trim();
      if (/[A-Za-z]{3}\s+\d{1,2}/.test(cellText) && cellText.includes('-')) {
        const dateRange = parseDateRange(cellText);
        if (dateRange) {
          course.dateStart = dateRange.start;
          course.dateEnd = dateRange.end;
          break;
        }
      }
    }
  }

  // Validate course data
  if (!validateCourseData(course)) {
    return null;
  }

  return course;
}

/**
 * Check if table is in grid format (days as columns, times as rows)
 * PRD Section 4: Grid Mode Detection
 * A table is considered a weekly grid if:
 * - It contains weekday headers (Monday–Sunday), AND
 * - It contains multiple rows representing time slots
 * @param {HTMLTableElement} table - The table to check
 * @returns {boolean} - True if grid format
 */
function isGridFormat(table) {
  if (!table || table.rows.length < 2) {
    return false;
  }

  // Check header row for day names
  const headerRow = table.rows[0];
  const headerText = headerRow.textContent.toLowerCase();
  const dayCount = (headerText.match(/(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/g) || []).length;

  // Check if table has multiple rows representing time slots
  const hasMultipleTimeSlots = table.rows.length > 1;

  return dayCount >= 5 && hasMultipleTimeSlots;
}

/**
 * Parse grid format schedule using strict HTML table semantics
 * PRD Section 5-11: Strict semantic table parser
 * - Weekday from td.cellIndex only (canonical mapping)
 * - Course detection via <a> presence
 * - Time from label text only
 * - Cell-centric parsing (ignore rowspan)
 * - Mandatory deduplication
 * @param {HTMLTableElement} table - The schedule table
 * @returns {Array} - Array of canonical course event objects
 */
function parseGridSchedule(table) {
  const courses = [];
  if (!table) return courses;

  console.log('myBCIT Schedule Exporter: Starting strict semantic table parsing (PRD-compliant)...');

  // PRD Section 5: Canonical weekday mapping from cellIndex
  // Weekday MUST be derived only from td.cellIndex
  const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  
  // PRD Section 8: Track parsed anchors to prevent rowspan duplicates
  const parsedAnchors = new Set();

  // PRD Section 9: Deduplication set
  const seen = new Set();

  // Parse term dates once
  const weekStart = parseWeekDate();
  const termStart = weekStart;
  const termEnd = new Date(weekStart);
  termEnd.setDate(termEnd.getDate() + 120);

  // PRD Section 8: Cell-centric parsing (not row-centric)
  // Iterate all cells in the table, ignoring rowspan visually
  // Note: querySelectorAll('td') gets all cells regardless of rowspan
  const allCells = table.querySelectorAll('td');
  
  for (const cell of allCells) {
    // PRD Section 5: Weekday from cellIndex only (canonical mapping)
    // DAYS[0]='MO', DAYS[1]='TU', etc.
    // If table has time column at index 0, it will be skipped by course detection rule
    // (time column cells don't have <a> tags)
    const dayCode = DAYS[cell.cellIndex];
    
    // Skip cells that don't map to a valid weekday (cellIndex >= 7)
    if (!dayCode) continue;

    // PRD Section 6: Course Detection Rule
    // A cell represents a real course if and only if it has an anchor
    const anchor = cell.querySelector('a');
    if (!anchor) continue; // Empty cell or non-course cell

    // PRD Section 8: Prevent parsing same anchor multiple times (rowspan handling)
    if (parsedAnchors.has(anchor)) continue;
    parsedAnchors.add(anchor);

    // PRD Section 7 & 10: Parse course data from anchor label text
    const parsed = parseCourseAnchor(anchor);
    if (!parsed || !parsed.courseCode || !parsed.startTime || !parsed.endTime) {
      console.warn('myBCIT Schedule Exporter: Failed to parse course anchor:', anchor);
      continue;
    }

    // PRD Section 10: Extract meetingType from CRN line
    let meetingType = null;
    if (parsed.type) {
      const typeUpper = parsed.type.toUpperCase();
      if (typeUpper.includes('LECTURE')) {
        meetingType = 'Lecture';
      } else if (typeUpper.includes('LAB')) {
        meetingType = 'Lab';
      } else if (typeUpper.includes('PROJECT')) {
        meetingType = 'Project';
      }
    }

    // PRD Section 9: Deduplication Rule
    // Event key: CRN-dayCode-startTime-endTime
    const eventKey = `${parsed.crn || 'NO-CRN'}-${dayCode}-${parsed.startTime}-${parsed.endTime}`;
    if (seen.has(eventKey)) {
      console.warn(`myBCIT Schedule Exporter: Duplicate event skipped: ${eventKey}`);
      continue;
    }
    seen.add(eventKey);

    // PRD Section 11: Canonical Event Model
    const course = {
      courseCode: parsed.courseCode,
      courseTitle: parsed.title || '',
      crn: parsed.crn || '',
      meetingType: meetingType || 'Lecture', // Default to Lecture if not specified
      weekday: dayCode, // Single weekday, not array
      startTime: parsed.startTime,
      endTime: parsed.endTime,
      location: parsed.location || ''
    };

    // Validate required fields (after deduplication per PRD Section 9)
    if (!course.courseCode || !course.startTime || !course.endTime || !course.weekday) {
      console.warn('myBCIT Schedule Exporter: Missing required fields:', course);
      continue;
    }

    // Convert to legacy format for compatibility with existing ICS generator
    // (ICS generator expects days array and dateStart/dateEnd)
    const legacyCourse = {
      courseCode: course.courseCode,
      courseName: course.courseTitle,
      timeStart: course.startTime,
      timeEnd: course.endTime,
      days: [course.weekday], // Convert single weekday to array for legacy code
      location: course.location,
      dateStart: termStart,
      dateEnd: termEnd,
      crn: course.crn,
      courseType: course.meetingType
    };

    console.log(`myBCIT Schedule Exporter: Parsed [${dayCode}] ${course.courseCode} ${course.startTime}-${course.endTime} (CRN: ${course.crn})`);

    courses.push(legacyCourse);
  }

  console.log(`myBCIT Schedule Exporter: Strict semantic parsing complete. Found ${courses.length} unique courses.`);

  return courses;
}

/**
 * Extract unique course detail page URLs from the schedule table
 * Used for course detail page parsing approach
 * @param {HTMLTableElement} table - The schedule table
 * @returns {Array<string>} - Array of unique course detail page URLs
 */
function extractCourseLinks(table) {
  if (!table) return [];
  
  const links = new Set();
  const anchors = table.querySelectorAll('td a[href]');
  
  for (const anchor of anchors) {
    if (anchor.href && (anchor.href.includes('my.bcit.ca') || anchor.href.includes('bcit.ca'))) {
      // Normalize URL (remove fragments, ensure it's a course detail page)
      const url = new URL(anchor.href);
      links.add(url.href);
    }
  }
  
  const uniqueLinks = Array.from(links);
  console.log(`myBCIT Schedule Exporter: Extracted ${uniqueLinks.length} unique course detail links`);
  return uniqueLinks;
}

/**
 * Parse schedule table using course detail pages (primary method)
 * @param {HTMLTableElement} table - The schedule table
 * @param {Function} progressCallback - Optional progress callback
 * @returns {Promise<Array|null>} - Array of course events or null if method not applicable
 */
async function parseScheduleTableFromDetailPages(table, progressCallback) {
  // Diagnostic for why the caller may be about to fall back to the grid parser - reset
  // on every call so a stale reason from a previous run can never leak through.
  parseScheduleTableFromDetailPages.lastFailureReason = null;
  parseScheduleTableFromDetailPages.lastLookaheadFailure = null;

  if (!table) return null;

  // Extract course links from current week's grid
  const linksSet = new Set(extractCourseLinks(table));

  // Look ahead to adjacent weeks (e.g. Next Week) to discover courses that do not meet in the
  // currently displayed week (e.g. Monday classes omitted during Week 1 due to Labour Day).
  // This is the only thing standing between a holiday week and a term-long export that is
  // silently missing a weekday, so when it cannot be completed we record why: the caller
  // warns instead of handing back a quietly incomplete schedule.
  try {
    const doc = table.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const adjacentUrls = findAdjacentWeekUrls(doc);
    const nextWeekUrl = adjacentUrls[0];
    if (!nextWeekUrl) {
      parseScheduleTableFromDetailPages.lastLookaheadFailure = 'no-adjacent-week-link';
      console.warn('myBCIT Schedule Exporter: No adjacent-week link found - cannot check for holiday-omitted courses');
    } else if (typeof fetchCourseDetailPage !== 'function' || typeof DOMParser === 'undefined') {
      parseScheduleTableFromDetailPages.lastLookaheadFailure = 'unavailable';
    } else {
      console.log('myBCIT Schedule Exporter: Checking adjacent week for holiday-omitted courses...', nextWeekUrl);
      const nextWeekHtml = await fetchCourseDetailPage(nextWeekUrl);
      const parser = new DOMParser();
      const nextDoc = nextWeekHtml ? parser.parseFromString(nextWeekHtml, 'text/html') : null;
      const nextTable = nextDoc ? findScheduleTable(nextDoc) : null;
      if (!nextTable) {
        parseScheduleTableFromDetailPages.lastLookaheadFailure = 'no-table-in-adjacent-week';
        console.warn('myBCIT Schedule Exporter: Adjacent week fetched but no schedule table found in it');
      } else {
        const nextLinks = extractCourseLinks(nextTable);
        const before = linksSet.size;
        for (const link of nextLinks) {
          linksSet.add(link);
        }
        console.log(`myBCIT Schedule Exporter: Found ${nextLinks.length} course links in adjacent week (${linksSet.size - before} new, total unique: ${linksSet.size})`);
      }
    }
  } catch (err) {
    parseScheduleTableFromDetailPages.lastLookaheadFailure = 'fetch-failed';
    console.warn('myBCIT Schedule Exporter: Could not check adjacent week for additional courses:', err.message);
  }

  const links = Array.from(linksSet);
  if (links.length === 0) {
    console.log('myBCIT Schedule Exporter: No course detail links found, cannot use detail page method');
    return null;
  }

  console.log(`myBCIT Schedule Exporter: Attempting to parse ${links.length} course detail pages...`);

  try {
    // Fetch all course detail pages (pass progress callback)
    const fetchResults = await fetchAllCourseDetails(links, progressCallback || null);

    // Check if we got any successful fetches
    const successfulFetches = fetchResults.filter(r => r.html && !r.error).length;
    if (successfulFetches === 0) {
      const allAuthRedirect = fetchResults.length > 0 &&
        fetchResults.every(r => r.error && r.error.kind === 'auth-redirect');
      if (allAuthRedirect) {
        parseScheduleTableFromDetailPages.lastFailureReason = 'auth-redirect';
      }
      console.warn('myBCIT Schedule Exporter: All course detail page fetches failed' +
        (allAuthRedirect ? ' (all appear to be auth/session redirects)' : '') +
        ', falling back to grid parser');
      return null; // Signal to use fallback
    }

    // Parse each page
    const allEvents = [];
    const parseErrors = [];
    
    for (const result of fetchResults) {
      if (result.error || !result.html) {
        console.warn(`myBCIT Schedule Exporter: Skipping ${result.url} due to fetch error:`, result.error?.message || 'No HTML content');
        parseErrors.push(result.url);
        continue;
      }
      
      try {
        const events = parseCourseDetailPage(result.html, result.url);
        if (events && events.length > 0) {
          allEvents.push(...events);
        } else {
          console.warn(`myBCIT Schedule Exporter: No events extracted from ${result.url}`);
        }
      } catch (error) {
        console.error(`myBCIT Schedule Exporter: Error parsing ${result.url}:`, error);
        parseErrors.push(result.url);
        // Continue with other courses
      }
    }
    
    if (allEvents.length === 0) {
      console.warn('myBCIT Schedule Exporter: No events extracted from course detail pages');
      if (parseErrors.length > 0) {
        console.warn(`myBCIT Schedule Exporter: Failed to parse ${parseErrors.length} course detail page(s)`);
      }
      return null; // Signal to use fallback
    }
    
    // Log summary
    const failedCount = parseErrors.length;
    if (failedCount > 0) {
      console.warn(`myBCIT Schedule Exporter: Successfully parsed ${allEvents.length} events, but ${failedCount} course(s) failed`);
    }
    
    // Convert to legacy format for ICS generator compatibility
    const legacyEvents = allEvents.map(event => ({
      courseCode: event.courseCode,
      courseName: event.courseTitle,
      timeStart: event.startTime,
      timeEnd: event.endTime,
      days: event.days, // Already an array
      location: event.location,
      dateStart: event.startDate,
      dateEnd: event.endDate,
      crn: event.crn,
      courseType: event.meetingType
    }));
    
    console.log(`myBCIT Schedule Exporter: Successfully parsed ${legacyEvents.length} events from course detail pages`);
    return legacyEvents;
    
  } catch (error) {
    console.error('myBCIT Schedule Exporter: Error in course detail page parsing:', error);
    return null; // Signal to use fallback
  }
}

/**
 * Parse the schedule table and extract all course data
 * Primary method: Course detail pages (authoritative source, term-wide "Days" field)
 * Fallback method: Grid parser (reads only the currently displayed week, so a
 * holiday that clears one day's column that week will look identical to that
 * day never meeting at all - callers should treat `usedFallbackGrid: true`
 * as a signal that a term-long recurrence built from this data may be missing days)
 * @param {Function} progressCallback - Optional progress callback for course detail fetching
 * @returns {Promise<{courses: Array, usedFallbackGrid: boolean, fallbackReason?: string}>}
 *   fallbackReason is only set when usedFallbackGrid is true and every detail-page fetch
 *   failed for the same diagnosable reason (currently just 'auth-redirect').
 *   lookaheadFailure is set when the adjacent-week cross-check could not be completed,
 *   which means a course hidden by a holiday in the displayed week may be missing entirely.
 */
async function parseScheduleTable(progressCallback) {
  const table = findScheduleTable();
  if (!table) {
    console.warn('myBCIT Schedule Exporter: Could not find schedule table');
    return { courses: [], usedFallbackGrid: false };
  }

  // Try course detail page approach first (primary method)
  const detailPageEvents = await parseScheduleTableFromDetailPages(table, progressCallback);
  if (detailPageEvents && detailPageEvents.length > 0) {
    return {
      courses: detailPageEvents,
      usedFallbackGrid: false,
      // Set when the adjacent-week cross-check could not be completed. The courses
      // returned here are authoritative for every course we found, but a course that
      // meets only on a day this week skips (a holiday) may never have been found at all.
      lookaheadFailure: parseScheduleTableFromDetailPages.lastLookaheadFailure || null,
    };
  }

  // Fallback to grid parser if detail pages failed or unavailable
  console.log('myBCIT Schedule Exporter: Falling back to grid parser');
  const fallbackReason = parseScheduleTableFromDetailPages.lastFailureReason || null;

  // PRD Section 3 & 4: Grid Mode Detection
  const isGrid = isGridFormat(table);
  if (isGrid) {
    console.log('myBCIT Schedule Exporter: Detected grid format - using grid parser');
    const gridCourses = parseGridSchedule(table);
    return { courses: gridCourses, usedFallbackGrid: true, fallbackReason };
  }

  // Only reach here if grid format was NOT detected
  // Fall back to traditional table format for non-grid tables
  console.log('myBCIT Schedule Exporter: Grid format not detected, using traditional table parser');
  const columns = findTableColumns(table);
  const courses = [];

  // Process each row (skip header row)
  for (let i = 1; i < table.rows.length; i++) {
    const row = table.rows[i];

    // Skip empty rows
    if (row.cells.length === 0) continue;

    const course = extractCourseData(row, columns);
    if (course) {
      courses.push(course);
    }
  }

  // Handle courses that meet on multiple days with same time
  // Banner often shows these as separate rows, but we want to combine them
  const combinedCourses = [];
  const courseMap = new Map();

  for (const course of courses) {
    const key = `${course.courseCode}_${course.timeStart}_${course.timeEnd}_${course.dateStart?.getTime()}_${course.dateEnd?.getTime()}`;

    if (courseMap.has(key)) {
      // Combine days
      const existing = courseMap.get(key);
      existing.days = [...new Set([...existing.days, ...course.days])];
    } else {
      courseMap.set(key, { ...course });
    }
  }

  return { courses: Array.from(courseMap.values()), usedFallbackGrid: false };
}

