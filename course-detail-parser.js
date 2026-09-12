/**
 * Parser for course detail pages
 * Extracts scheduling information from "Scheduled Meeting Times" table
 */

// parseDaysString(daysString) is provided by utils.js (loads earlier per manifest.json
// content_scripts order) and is a strict superset of what this file used to implement here
// (it also handles comma-separated day strings). Do not redeclare it in this file - all
// content scripts share one global scope, so a second declaration would silently shadow
// utils.js's version depending on load order. tools/check-duplicate-globals.js fails the
// build if this happens again.

/**
 * Parse time range from 12-hour format to 24-hour HHMM
 * @param {string} timeString - Time string like "8:30 am - 9:20 am"
 * @returns {{start: string, end: string}|null} - Times in HHMM format
 */
function parseTimeRangeFromDetail(timeString) {
  if (!timeString) return null;
  
  // Use existing parseTimeRange from utils.js if available
  if (typeof parseTimeRange === 'function') {
    return parseTimeRange(timeString);
  }
  
  // Fallback implementation
  const cleaned = timeString.trim();
  const match = cleaned.match(/(\d{1,2}):(\d{2})\s*(am|pm)\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(am|pm)/i);
  
  if (match) {
    const [, startHour, startMin, startPeriod, endHour, endMin, endPeriod] = match;
    
    // Convert to 24-hour format
    let startH = parseInt(startHour, 10);
    let endH = parseInt(endHour, 10);
    
    if (startPeriod.toLowerCase() === 'pm' && startH !== 12) startH += 12;
    if (startPeriod.toLowerCase() === 'am' && startH === 12) startH = 0;
    
    if (endPeriod.toLowerCase() === 'pm' && endH !== 12) endH += 12;
    if (endPeriod.toLowerCase() === 'am' && endH === 12) endH = 0;
    
    const start = `${String(startH).padStart(2, '0')}${startMin}`;
    const end = `${String(endH).padStart(2, '0')}${endMin}`;
    
    return { start, end };
  }
  
  return null;
}

/**
 * Extract course metadata (code, title, CRN) from page
 * @param {string} html - HTML content of course detail page
 * @param {string} url - URL of the course detail page
 * @returns {{courseCode: string, courseTitle: string, crn: string}}
 */
function extractCourseMetadata(html, url) {
  const metadata = {
    courseCode: '',
    courseTitle: '',
    crn: ''
  };
  
  // Parse HTML into DOM for better extraction
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  
  // Try to extract from page title first
  const titleElement = doc.querySelector('title');
  if (titleElement) {
    const titleText = titleElement.textContent.trim();
    
    // Skip generic titles like "View Course Schedule"
    if (!titleText.match(/^(View|Course|Schedule|myBCIT)/i) || titleText.length > 20) {
      // Try format: "COMM 2218 - Communication for Digital - 0" (code first)
      let codeTitleMatch = titleText.match(/^([A-Z]{2,4}\s+\d{4})\s*[-–—]\s*(.+?)(?:\s*[-–—]\s*\d+)?$/);
      
      // Try format: "Communication for Digital - COMM 2218 - 0" (title first)
      if (!codeTitleMatch) {
        codeTitleMatch = titleText.match(/^(.+?)\s*[-–—]\s*([A-Z]{2,4}\s+\d{4})(?:\s*[-–—]\s*\d+)?$/);
        if (codeTitleMatch) {
          // Swap: title is first, code is second
          const extractedTitle = codeTitleMatch[1].trim();
          const extractedCode = codeTitleMatch[2].trim();
          
          // Only use if it's not a generic title
          if (!extractedTitle.match(/^(View|Course|Schedule)/i)) {
            metadata.courseTitle = extractedTitle;
            metadata.courseCode = extractedCode;
          }
        }
      } else {
        const extractedCode = codeTitleMatch[1].trim();
        const extractedTitle = codeTitleMatch[2].trim().replace(/\s*[-–—]\s*\d+\s*$/, '');
        
        // Only use if it's not a generic title
        if (!extractedTitle.match(/^(View|Course|Schedule)/i)) {
          metadata.courseCode = extractedCode;
          metadata.courseTitle = extractedTitle;
        }
      }
    }
  }
  
  // Also try to extract from h1 or main heading if title didn't work
  if (!metadata.courseCode || !metadata.courseTitle) {
    const h1 = doc.querySelector('h1, .page-title, .course-title');
    if (h1) {
      const h1Text = h1.textContent.trim();
      // Skip if it's just "View Course Schedule" or similar generic text
      if (!h1Text.match(/^(View|Course|Schedule)/i) && h1Text.length > 10) {
        // Try to extract course code and title from h1
        let codeTitleMatch = h1Text.match(/([A-Z]{2,4}\s+\d{4})\s*[-–—]\s*(.+?)(?:\s*[-–—]\s*\d+)?$/);
        if (!codeTitleMatch) {
          codeTitleMatch = h1Text.match(/^(.+?)\s*[-–—]\s*([A-Z]{2,4}\s+\d{4})(?:\s*[-–—]\s*\d+)?$/);
          if (codeTitleMatch) {
            if (!metadata.courseTitle) metadata.courseTitle = codeTitleMatch[1].trim();
            if (!metadata.courseCode) metadata.courseCode = codeTitleMatch[2].trim();
          }
        } else {
          if (!metadata.courseCode) metadata.courseCode = codeTitleMatch[1].trim();
          if (!metadata.courseTitle) metadata.courseTitle = codeTitleMatch[2].trim().replace(/\s*[-–—]\s*\d+\s*$/, '');
        }
      }
    }
  }
  
  // Try to extract from "Course Title:" label in the page (more reliable source)
  const courseTitleMatch = html.match(/Course\s+Title[:\s]+([^<\n]+)/i);
  if (courseTitleMatch) {
    const titleText = courseTitleMatch[1].trim();
    
    // Skip if it's generic
    if (!titleText.match(/^(View|Course|Schedule)/i) && titleText.length > 5) {
      // Extract course code if present
      const codeMatch = titleText.match(/([A-Z]{2,4}\s+\d{4})/);
      if (codeMatch) {
        if (!metadata.courseCode) metadata.courseCode = codeMatch[1];
        // Remove course code from title
        const cleanTitle = titleText.replace(/\s*[-–—]\s*[A-Z]{2,4}\s+\d{4}\s*[-–—]?\s*\d*\s*$/, '').trim();
        if (cleanTitle && !metadata.courseTitle) {
          metadata.courseTitle = cleanTitle;
        }
      } else if (!metadata.courseTitle) {
        // No course code in title, use as-is if it looks valid
        metadata.courseTitle = titleText;
      }
    }
  }
  
  // Also try to find course title in the main content area
  if (!metadata.courseTitle) {
    const mainContent = doc.querySelector('.pagebodydiv, .main-content, .content, main');
    if (mainContent) {
      // Look for text that contains course code pattern
      const contentText = mainContent.textContent || '';
      const titleCodeMatch = contentText.match(/([A-Z]{2,4}\s+\d{4})\s*[-–—]\s*([^\n]{10,80})/);
      if (titleCodeMatch) {
        if (!metadata.courseCode) metadata.courseCode = titleCodeMatch[1];
        const potentialTitle = titleCodeMatch[2].trim().split(/[-–—\n]/)[0].trim();
        if (potentialTitle && potentialTitle.length > 5 && !potentialTitle.match(/^(View|Course|Schedule)/i)) {
          metadata.courseTitle = potentialTitle;
        }
      }
    }
  }
  
  // Try to extract CRN from URL query parameters
  try {
    const urlObj = new URL(url);
    const crnParam = urlObj.searchParams.get('crn');
    if (crnParam) {
      metadata.crn = crnParam;
    }
  } catch (e) {
    // URL parsing failed, continue
  }
  
  // Try to extract CRN from page content (look for "CRN 90265" pattern in General Course Information)
  if (!metadata.crn) {
    // Look for CRN in a more structured way (often appears as "CRN: 90263" or "CRN 90263")
    const crnMatch = html.match(/CRN[:\s]+(\d{5})/i);
    if (crnMatch) {
      metadata.crn = crnMatch[1];
    }
  }
  
  // Fallback: if we still don't have course code, try to extract from any text containing pattern
  if (!metadata.courseCode) {
    const codeMatch = html.match(/\b([A-Z]{2,4}\s+\d{4})\b/);
    if (codeMatch) {
      metadata.courseCode = codeMatch[1];
    }
  }
  
  // Clean up course title - remove any trailing dashes, numbers, or "View Course Schedule" text
  if (metadata.courseTitle) {
    metadata.courseTitle = metadata.courseTitle
      .replace(/\s*[-–—]\s*\d+\s*$/, '') // Remove trailing " - 0"
      .replace(/\s*View\s+Course\s+Schedule\s*/gi, '') // Remove "View Course Schedule"
      .replace(/\s*[-–—]\s*$/, '') // Remove trailing dash
      .trim();
  }
  
  // Log extracted metadata for debugging
  if (metadata.courseCode || metadata.courseTitle) {
    console.log(`myBCIT Schedule Exporter: Extracted metadata - Code: "${metadata.courseCode}", Title: "${metadata.courseTitle}", CRN: "${metadata.crn}"`);
  }
  
  return metadata;
}

/**
 * Find the "Scheduled Meeting Times" table in HTML
 * @param {string} html - HTML content
 * @returns {HTMLTableElement|null} - The table element or null
 */
function findScheduledMeetingTimesTable(html) {
  // Create a temporary DOM to parse
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  
  // Look for table with "Scheduled Meeting Times" text
  const tables = doc.querySelectorAll('table');
  
  for (const table of tables) {
    const tableText = table.textContent || '';
    if (tableText.includes('Scheduled Meeting Times')) {
      return table;
    }
  }
  
  // Fallback: look for table with specific class or structure
  const datadisplayTable = doc.querySelector('table.datadisplaytable');
  if (datadisplayTable) {
    return datadisplayTable;
  }
  
  return null;
}

/**
 * Parse a single meeting row from the Scheduled Meeting Times table
 * @param {HTMLTableRowElement} row - Table row element
 * @param {{courseCode: string, courseTitle: string, crn: string}} courseMetadata - Course metadata
 * @returns {Object|null} - Parsed meeting data or null if invalid
 */
function parseMeetingRow(row, courseMetadata) {
  if (!row || !courseMetadata) return null;
  
  const cells = row.querySelectorAll('td');
  if (cells.length < 6) {
    // Need at least: Type, Time, Days, Where, Date Range, Schedule Type
    return null;
  }
  
  // Column mapping (based on confirmed structure):
  // 0: Type (can ignore)
  // 1: Time
  // 2: Days
  // 3: Where
  // 4: Date Range
  // 5: Schedule Type
  // 6: Instructors (optional)
  
  const timeCell = cells[1];
  const daysCell = cells[2];
  const whereCell = cells[3];
  const dateRangeCell = cells[4];
  const scheduleTypeCell = cells[5];
  
  // Parse time
  const timeText = timeCell?.textContent?.trim() || '';
  const timeRange = parseTimeRangeFromDetail(timeText);
  if (!timeRange) {
    console.warn('myBCIT Schedule Exporter: Could not parse time from:', timeText);
    return null;
  }
  
  // Parse days
  const daysText = daysCell?.textContent?.trim() || '';
  const days = parseDaysString(daysText);
  if (days.length === 0) {
    console.warn('myBCIT Schedule Exporter: Could not parse days from:', daysText);
    return null;
  }
  
  // Parse location
  const location = whereCell?.textContent?.trim() || '';
  
  // Parse date range
  const dateRangeText = dateRangeCell?.textContent?.trim() || '';
  let dateRange = null;
  if (typeof parseDateRange === 'function') {
    dateRange = parseDateRange(dateRangeText);
  } else {
    // Fallback: try to parse "Jan 05, 2026 - Mar 06, 2026"
    const match = dateRangeText.match(/([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})\s*[-–—]\s*([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})/);
    if (match) {
      const [, startMonth, startDay, startYear, endMonth, endDay, endYear] = match;
      const startDate = new Date(`${startMonth} ${startDay}, ${startYear}`);
      const endDate = new Date(`${endMonth} ${endDay}, ${endYear}`);
      if (!isNaN(startDate.getTime()) && !isNaN(endDate.getTime())) {
        dateRange = { start: startDate, end: endDate };
      }
    }
  }
  
  if (!dateRange || !dateRange.start || !dateRange.end) {
    console.warn('myBCIT Schedule Exporter: Could not parse date range from:', dateRangeText);
    return null;
  }
  
  // Parse schedule type
  const scheduleTypeText = scheduleTypeCell?.textContent?.trim() || '';
  let meetingType = 'Lecture'; // Default
  const typeUpper = scheduleTypeText.toUpperCase();
  if (typeUpper.includes('LAB')) {
    meetingType = 'Lab';
  } else if (typeUpper.includes('PROJECT')) {
    meetingType = 'Project';
  } else if (typeUpper.includes('EXAM')) {
    // Banner lists the final exam as its own row in the same "Scheduled Meeting
    // Times" table (Schedule Type cell reads exactly "Exam", confirmed against a
    // live course detail page), with a single-day date range (startDate === endDate,
    // so buildRRULE() naturally emits a one-off event instead of a weekly
    // recurrence). Without this branch it fell through to the 'Lecture' default and
    // was indistinguishable in the exported title/description from the regular class.
    meetingType = 'Final Exam';
  } else if (typeUpper.includes('LECTURE')) {
    meetingType = 'Lecture';
  }
  
  // Build canonical event
  return {
    courseCode: courseMetadata.courseCode,
    courseTitle: courseMetadata.courseTitle,
    crn: courseMetadata.crn,
    meetingType: meetingType,
    days: days,
    startTime: timeRange.start,
    endTime: timeRange.end,
    startDate: dateRange.start,
    endDate: dateRange.end,
    location: location
  };
}

/**
 * Parse course detail page HTML and extract all meeting events
 * @param {string} html - HTML content of course detail page
 * @param {string} url - URL of the course detail page
 * @returns {Array<Object>} - Array of canonical event objects
 */
function parseCourseDetailPage(html, url) {
  if (!html || !url) {
    console.warn('myBCIT Schedule Exporter: Invalid input to parseCourseDetailPage');
    return [];
  }
  
  try {
    // Extract course metadata
    const courseMetadata = extractCourseMetadata(html, url);
    
    if (!courseMetadata.courseCode) {
      console.warn('myBCIT Schedule Exporter: Could not extract course code from page', url);
      return [];
    }
    
    // Find the Scheduled Meeting Times table
    const table = findScheduledMeetingTimesTable(html);
    if (!table) {
      console.warn('myBCIT Schedule Exporter: Could not find Scheduled Meeting Times table', url);
      return [];
    }
    
    // Parse all rows (skip header row)
    const rows = table.querySelectorAll('tr');
    if (rows.length <= 1) {
      console.warn('myBCIT Schedule Exporter: No meeting rows found in table', url);
      return [];
    }
    
    const events = [];
    
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      
      // Skip empty rows
      if (!row || row.cells.length === 0) continue;
      
      try {
        const event = parseMeetingRow(row, courseMetadata);
        
        if (event) {
          events.push(event);
          console.log(`myBCIT Schedule Exporter: Parsed meeting: ${courseMetadata.courseCode} ${event.days.join(',')} ${event.startTime}-${event.endTime}`);
        }
      } catch (error) {
        console.warn(`myBCIT Schedule Exporter: Error parsing row ${i} for ${courseMetadata.courseCode}:`, error);
        // Continue with other rows
      }
    }
    
    if (events.length === 0) {
      console.warn(`myBCIT Schedule Exporter: No valid meetings extracted from ${courseMetadata.courseCode}`);
    } else {
      console.log(`myBCIT Schedule Exporter: Extracted ${events.length} meeting(s) from ${courseMetadata.courseCode}`);
    }
    
    return events;
  } catch (error) {
    console.error(`myBCIT Schedule Exporter: Error parsing course detail page ${url}:`, error);
    return [];
  }
}

