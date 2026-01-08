/**
 * Parser for extracting schedule data from myBCIT schedule tables
 */

/**
 * Find the schedule table in the DOM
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
    if ((text.includes('schedule') || text.includes('time') || text.includes('day')) && 
        table.rows.length > 1) {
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
 * Parse the schedule table and extract all course data
 * @returns {Array} - Array of course data objects
 */
function parseScheduleTable() {
  const table = findScheduleTable();
  if (!table) {
    console.warn('myBCIT Schedule Exporter: Could not find schedule table');
    return [];
  }
  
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

