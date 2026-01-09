/**
 * Parser for extracting schedule data from myBCIT schedule tables
 */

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
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:229',message:'isGridFormat entry',data:{tableExists:!!table,rowCount:table?.rows?.length||0},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
  // #endregion
  if (!table || table.rows.length < 2) {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:232',message:'isGridFormat early return false',data:{reason:'no table or <2 rows'},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
    // #endregion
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
  
  const result = dayCount >= 5 && timeSlotCount >= 3;
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:246',message:'isGridFormat result',data:{dayCount,timeSlotCount,result,headerText:headerText.substring(0,100)},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
  // #endregion
  return result;
}

/**
 * Parse grid format schedule (days as columns, times as rows)
 * @param {HTMLTableElement} table - The schedule table
 * @returns {Array} - Array of course data objects
 */
function parseGridSchedule(table) {
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:254',message:'parseGridSchedule entry',data:{tableExists:!!table,rowCount:table?.rows?.length||0},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'B'})}).catch(()=>{});
  // #endregion
  const courses = [];
  if (!table || table.rows.length < 2) return courses;
  
  // Find day column indices from header
  const headerRow = table.rows[0];
  const dayColumns = {};
  const dayMap = {
    'monday': 'MO', 'tuesday': 'TU', 'wednesday': 'WE', 
    'thursday': 'TH', 'friday': 'FR', 'saturday': 'SA', 'sunday': 'SU'
  };
  
  for (let i = 0; i < headerRow.cells.length; i++) {
    const cellText = headerRow.cells[i].textContent.toLowerCase().trim();
    for (const [dayName, dayCode] of Object.entries(dayMap)) {
      if (cellText.includes(dayName)) {
        dayColumns[i] = dayCode;
        break;
      }
    }
  }
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:274',message:'parseGridSchedule dayColumns mapped',data:{dayColumns,headerCellCount:headerRow.cells.length},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'B'})}).catch(()=>{});
  // #endregion
  
  // Parse week date from page
  const weekStart = parseWeekDate();
  const termStart = weekStart; // Use week start as term start for now
  const termEnd = new Date(weekStart);
  termEnd.setDate(termEnd.getDate() + 120); // Approximate term end (4 months)
  
  // Process each row (skip header)
  for (let i = 1; i < table.rows.length; i++) {
    const row = table.rows[i];
    if (row.cells.length === 0) continue;
    
    // Get time from first column
    const timeCell = row.cells[0];
    if (!timeCell) continue;
    
    const timeText = timeCell.textContent.trim();
    // Try to extract time range from cell (e.g., "8:30 AM - 9:20 AM" or just "800")
    let timeStart = null;
    let timeEnd = null;
    
    // Check for time range pattern
    const timeRange = parseTimeRange(timeText);
    if (timeRange) {
      timeStart = timeRange.start;
      timeEnd = timeRange.end;
    } else {
      // Try to parse single time slot (e.g., "800" = 8:00 AM)
      const timeMatch = timeText.match(/\b(\d{3,4})\b/);
      if (timeMatch) {
        const timeNum = parseInt(timeMatch[1], 10);
        timeStart = String(timeNum).padStart(4, '0');
        // Default to 50-minute class
        const hour = Math.floor(timeNum / 100);
        const minute = timeNum % 100;
        const endMinute = minute + 50;
        const endHour = hour + Math.floor(endMinute / 60);
        timeEnd = String(endHour * 100 + (endMinute % 60)).padStart(4, '0');
      }
    }
    
    if (!timeStart || !timeEnd) continue;
    
    // Process each day column
    for (let colIndex = 1; colIndex < row.cells.length; colIndex++) {
      if (!dayColumns[colIndex]) continue;
      
      const cell = row.cells[colIndex];
      if (!cell) continue;
      
      // Skip cells that are part of a rowspan (they won't have content, just empty space)
      // Check if cell has rowspan attribute - if so, only process if it's the first row of the span
      const cellRowspan = cell.getAttribute('rowspan') ? parseInt(cell.getAttribute('rowspan'), 10) : 1;
      // If this cell spans multiple rows, we only want to process it once (on the first row)
      // We can detect this by checking if the cell actually has meaningful content
      
      const cellText = cell.textContent.trim();
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:343',message:'parseGridSchedule processing cell',data:{rowIndex:i,colIndex,day:dayColumns[colIndex],cellTextLength:cellText.length,cellTextPreview:cellText.substring(0,150),rowspan:cellRowspan},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'B'})}).catch(()=>{});
      // #endregion
      
      // Skip empty cells or cells with very little content (likely rowspan placeholders)
      if (!cellText || cellText.length < 10) continue;
      
      // Structure based on actual BCIT schedule:
      // Line 1: Course Code + Name (e.g., "COMM 2218 Communication for Digital")
      // Line 2: CRN + Type (e.g., "CRN 90263 Lecture")
      // Line 3: Time Range (e.g., "830-920")
      // Line 4: Location (e.g., "SW03 3615")
      const lines = cellText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:356',message:'parseGridSchedule lines extracted',data:{lineCount:lines.length,lines},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'E'})}).catch(()=>{});
      // #endregion
      
      if (lines.length < 3) continue; // Need at least course code, CRN, and time
      
      let courseCode = null;
      let courseName = null;
      let location = null;
      let crn = null;
      let courseType = null;
      let cellTimeStart = null;
      let cellTimeEnd = null;
      
      // Line 1: Course Code + Name (e.g., "COMM 2218 Communication for Digital")
      const line1 = lines[0];
      const codeMatch = line1.match(/^([A-Z]{2,4}\s+\d{4})\s*(.+)?$/);
      if (codeMatch) {
        courseCode = codeMatch[1];
        courseName = codeMatch[2] ? codeMatch[2].trim() : '';
      } else {
        // Try just course code if name isn't on same line
        const codeOnlyMatch = line1.match(/^([A-Z]{2,4}\s+\d{4})$/);
        if (codeOnlyMatch) {
          courseCode = codeOnlyMatch[1];
          // Check if next line is course name (not CRN, not time)
          if (lines.length > 1 && !lines[1].match(/^CRN\s+\d+/i) && !parseTimeRange(lines[1])) {
            courseName = lines[1];
          }
        }
      }
      
      // Line 2: CRN + Type (e.g., "CRN 90263 Lecture" or "CRN 90285 Lab")
      for (let i = 1; i < lines.length; i++) {
        const crnMatch = lines[i].match(/^CRN\s+(\d{5})\s+(Lecture|Lab)/i);
        if (crnMatch) {
          crn = crnMatch[1];
          courseType = crnMatch[2];
          break;
        }
      }
      
      // Line 3: Time Range (e.g., "830-920" or "1130-1320")
      for (let i = 0; i < lines.length; i++) {
        const timeRange = parseTimeRange(lines[i]);
        if (timeRange) {
          cellTimeStart = timeRange.start;
          cellTimeEnd = timeRange.end;
          break;
        }
      }
      
      // Line 4: Location (e.g., "SW03 3615", "SE14 120") - usually the last line
      const lastLine = lines[lines.length - 1];
      if (lastLine && /^[A-Z]{2}\d{2}\s+\d{3,4}$/.test(lastLine.trim())) {
        // Exact match: "SW03 3615" format
        location = lastLine.trim();
      } else if (lastLine) {
        // Try to extract location pattern from last line
        const locationMatch = lastLine.match(/([A-Z]{2}\d{2}\s+\d{3,4})/);
        if (locationMatch) {
          location = locationMatch[1];
        }
      }
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:408',message:'parseGridSchedule extraction complete',data:{courseCode,courseName,location,crn,courseType,timeStart:cellTimeStart,timeEnd:cellTimeEnd},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'E'})}).catch(()=>{});
      // #endregion
      
      // Fallback: if time not found in cell, use row header time
      if (!cellTimeStart || !cellTimeEnd) {
        cellTimeStart = timeStart;
        cellTimeEnd = timeEnd;
      }
      
      if (courseCode) {
        const course = {
          courseCode: courseCode,
          courseName: courseName || '',
          timeStart: cellTimeStart,
          timeEnd: cellTimeEnd,
          days: [dayColumns[colIndex]],
          location: location || '',
          dateStart: termStart,
          dateEnd: termEnd,
          crn: crn || '',
          courseType: courseType || '' // "Lecture" or "Lab"
        };
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:420',message:'parseGridSchedule course extracted',data:{courseCode,courseName,location,crn,courseType,timeStart:cellTimeStart,timeEnd:cellTimeEnd,day:dayColumns[colIndex]},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'E'})}).catch(()=>{});
        // #endregion
        
        // Validate and add
        const isValid = validateCourseData(course);
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:432',message:'parseGridSchedule validation result',data:{courseCode,isValid,hasTimeStart:!!course.timeStart,hasTimeEnd:!!course.timeEnd,hasDays:!!course.days&&course.days.length>0,hasDateStart:!!course.dateStart,hasDateEnd:!!course.dateEnd},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'D'})}).catch(()=>{});
        // #endregion
        if (isValid) {
          courses.push(course);
        } else {
          console.warn('myBCIT Schedule Exporter: Course failed validation:', course);
        }
      } else {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:440',message:'parseGridSchedule no course code found',data:{cellTextPreview:cellText.substring(0,100),lines},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'E'})}).catch(()=>{});
        // #endregion
        console.warn('myBCIT Schedule Exporter: No course code found in cell:', cellText.substring(0, 100));
      }
    }
  }
  
  console.log(`myBCIT Schedule Exporter: Found ${courses.length} courses before combining`);
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:492',message:'parseGridSchedule before combining',data:{courseCount:courses.length,courses:courses.map(c=>({code:c.courseCode,location:c.location,day:c.days[0]}))},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'B'})}).catch(()=>{});
  // #endregion
  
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
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:505',message:'parseGridSchedule final result',data:{finalCount:finalCourses.length,finalCourses:finalCourses.map(c=>({code:c.courseCode,location:c.location,days:c.days}))},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'B'})}).catch(()=>{});
  // #endregion
  return finalCourses;
}

/**
 * Parse the schedule table and extract all course data
 * Supports both traditional table format and grid format
 * @returns {Array} - Array of course data objects
 */
function parseScheduleTable() {
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:463',message:'parseScheduleTable entry',data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
  // #endregion
  const table = findScheduleTable();
  if (!table) {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:466',message:'parseScheduleTable no table found',data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
    // #endregion
    console.warn('myBCIT Schedule Exporter: Could not find schedule table');
    return [];
  }
  
  // Try grid format first (more common for weekly view)
  const isGrid = isGridFormat(table);
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:473',message:'parseScheduleTable grid format check',data:{isGrid,tableRowCount:table.rows.length},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
  // #endregion
  if (isGrid) {
    console.log('myBCIT Schedule Exporter: Detected grid format, parsing...');
    const gridCourses = parseGridSchedule(table);
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/be0067ef-7e76-43c6-ba77-d0ab81dc8b3e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'parser.js:476',message:'parseScheduleTable grid courses parsed',data:{gridCourseCount:gridCourses.length},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
    // #endregion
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

