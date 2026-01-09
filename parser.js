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
 * @returns {HTMLTableElement|null} - The schedule table element
 */
function findScheduleTable() {
  // Try common Banner/Ellucian selectors
  const selectors = [
    '.datadisplaytable',
    '.dddefault',
    'table.datadisplaytable',
    'table[summary*="schedule" i]',
    'table[summary*="detail" i]'
  ];
  
  for (const selector of selectors) {
    const table = document.querySelector(selector);
    if (table && table.rows.length > 1) {
      return table;
    }
  }
  
  // Fallback: find any table with schedule-like content
  const allTables = document.querySelectorAll('table');
  for (const table of allTables) {
    const text = table.textContent.toLowerCase();
    // Check for grid format (days as columns, times as rows)
    const hasDayHeaders = text.includes('monday') || text.includes('tuesday') || 
                          text.includes('wednesday') || text.includes('thursday') || 
                          text.includes('friday') || text.includes('saturday') || 
                          text.includes('sunday');
    const hasTimeSlots = /\b(800|900|1000|1100|1200|1300|1400|1500|1600|1700|1800)\b/.test(text);
    
    if ((text.includes('schedule') || text.includes('time') || text.includes('day') || 
         (hasDayHeaders && hasTimeSlots)) && table.rows.length > 1) {
      return table;
    }
  }
  
  return null;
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
  
  // Check if first column contains time slots
  let timeSlotCount = 0;
  for (let i = 1; i < Math.min(table.rows.length, 10); i++) {
    const firstCell = table.rows[i].cells[0];
    if (firstCell && /\b(800|900|1000|1100|1200|1300|1400|1500|1600|1700|1800)\b/.test(firstCell.textContent)) {
      timeSlotCount++;
    }
  }
  
  return dayCount >= 5 && timeSlotCount >= 3;
}

/**
 * Parse grid format schedule (days as columns, times as rows)
 * Uses the td.ddlabel > a selector to find all course blocks directly
 * @param {HTMLTableElement} table - The schedule table
 * @returns {Array} - Array of course data objects
 */
function parseGridSchedule(table) {
  const courses = [];
  if (!table || table.rows.length < 2) return courses;
  
  // Build day column map from header
  const dayColumns = buildDayColumnMap(table);
  
  // Parse week date from page for term dates
  const weekStart = parseWeekDate();
  const termStart = weekStart;
  const termEnd = new Date(weekStart);
  termEnd.setDate(termEnd.getDate() + 120); // Approximate term end (4 months)
  
  // Select ALL course anchors directly using the semantic selector
  const courseAnchors = table.querySelectorAll("td.ddlabel > a");
  
  for (const anchor of courseAnchors) {
    // Parse course data from anchor text
    const parsed = parseCourseAnchor(anchor);
    if (!parsed || !parsed.courseCode || !parsed.startTime || !parsed.endTime) {
      continue;
    }
    
    // Determine day from column position
    const td = anchor.closest("td");
    if (!td) continue;
    
    const tr = td.closest("tr");
    if (!tr) continue;
    
    // Get column index by finding position in row's children
    const colIndex = Array.from(tr.children).indexOf(td);
    const dayCode = dayColumns[colIndex];
    
    if (!dayCode) {
      // Skip if not a day column (might be time column)
      continue;
    }
    
    // Build course object matching expected format
    const course = {
      courseCode: parsed.courseCode,
      courseName: parsed.title,
      timeStart: parsed.startTime,
      timeEnd: parsed.endTime,
      days: [dayCode],
      location: parsed.location,
      dateStart: termStart,
      dateEnd: termEnd,
      crn: parsed.crn,
      courseType: parsed.type
    };
    
    // Validate and add
    if (validateCourseData(course)) {
      courses.push(course);
    } else {
      console.warn('myBCIT Schedule Exporter: Course failed validation:', course);
    }
  }
  
  console.log(`myBCIT Schedule Exporter: Found ${courses.length} courses before combining`);
  
  // Combine courses that meet on multiple days with same time
  const courseMap = new Map();
  for (const course of courses) {
    const key = `${course.courseCode}_${course.timeStart}_${course.timeEnd}`;
    if (courseMap.has(key)) {
      const existing = courseMap.get(key);
      existing.days = [...new Set([...existing.days, ...course.days])];
    } else {
      courseMap.set(key, { ...course });
    }
  }
  
  const finalCourses = Array.from(courseMap.values());
  console.log(`myBCIT Schedule Exporter: Final course count after combining: ${finalCourses.length}`);
  
  return finalCourses;
}

/**
 * Parse the schedule table and extract all course data
 * Supports both traditional table format and grid format
 * @returns {Array} - Array of course data objects
 */
function parseScheduleTable() {
  const table = findScheduleTable();
  if (!table) {
    console.warn('myBCIT Schedule Exporter: Could not find schedule table');
    return [];
  }
  
  // Try grid format first (more common for weekly view)
  const isGrid = isGridFormat(table);
  if (isGrid) {
    console.log('myBCIT Schedule Exporter: Detected grid format, parsing...');
    const gridCourses = parseGridSchedule(table);
    if (gridCourses.length > 0) {
      return gridCourses;
    }
  }
  
  // Fall back to traditional table format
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
  
  return Array.from(courseMap.values());
}

