/**
 * ICS file generator with RRULE support for recurring events
 */

/**
 * Format a Date object to ICS date format (YYYYMMDD)
 * @param {Date} date - Date object
 * @returns {string} - ICS formatted date
 */
function formatICSDate(date) {
  if (!date || !(date instanceof Date)) return '';

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}${month}${day}`;
}

/**
 * Format a time string (HHMM) to ICS time format (HHMMSS)
 * @param {string} time - Time in HHMM format
 * @returns {string} - Time in HHMMSS format
 */
function formatICSTime(time) {
  if (!time) return '000000';

  // Ensure 4 digits
  const padded = time.padStart(4, '0');

  // Add seconds
  return `${padded}00`;
}

/**
 * Format a date-time for ICS with timezone
 * @param {Date} date - Date object
 * @param {string} time - Time in HHMM format
 * @returns {string} - ICS formatted date-time with timezone
 */
function formatICSDateTime(date, time) {
  const icsDate = formatICSDate(date);
  const icsTime = formatICSTime(time);

  return `${icsDate}T${icsTime}`;
}

/**
 * Convert an assembled calendar's line breaks to CRLF. RFC 5545 section 3.1 specifies
 * CRLF, and strict parsers (Outlook in particular) reject or mis-read an LF-only file.
 * Safe to apply to the whole document: escapeICSText() has already turned any newline
 * inside a property value into a literal backslash-n, so no raw LF survives in content.
 * @param {string} ics - Assembled ICS content with LF line breaks
 * @returns {string} - Same content with CRLF line breaks
 */
function toCRLF(ics) {
  return ics.replace(/\r\n|\r|\n/g, '\r\n');
}

/**
 * Current UTC timestamp in ICS format (YYYYMMDDTHHMMSSZ), for DTSTAMP.
 * @param {Date} [date] - Date to format (defaults to now)
 * @returns {string} - UTC timestamp
 */
function formatICSTimestamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Build a stable UID for an event. RFC 5545 requires UID on every VEVENT, and a
 * calendar that sees a UID it already holds updates that event rather than adding a
 * duplicate - so this is derived from the course's own identifying fields (CRN,
 * meeting type, start instant) instead of being randomly generated, which makes
 * re-exporting and re-importing the same term idempotent.
 * @param {Object} course - Course data object
 * @param {string} dtStart - The event's ICS start date-time
 * @returns {string} - Globally unique, deterministic UID
 */
function buildEventUID(course, dtStart) {
  const slug = [course.crn || course.courseCode || 'course', course.courseType || '', dtStart]
    .join('-')
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

  return `${slug}@mybcit-schedule-exporter`;
}

/**
 * Build RRULE string for recurring event
 * @param {Object} course - Course data object
 * @returns {string|null} - RRULE string or null for single-day events
 */
function buildRRULE(course) {
  if (!course.days || course.days.length === 0) return null;

  // If start and end dates are the same, no recurrence needed
  if (course.dateStart && course.dateEnd &&
    course.dateStart.getTime() === course.dateEnd.getTime()) {
    return null;
  }

  const byDay = course.days.join(',');
  const until = course.dateEnd ? formatICSDate(course.dateEnd) + 'T235959Z' : null;

  if (until) {
    return `FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${until}`;
  } else {
    return `FREQ=WEEKLY;BYDAY=${byDay}`;
  }
}

/**
 * Escape text for ICS format (escape commas, semicolons, backslashes)
 * @param {string} text - Text to escape
 * @returns {string} - Escaped text
 */
function escapeICSText(text) {
  if (!text) return '';

  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Create a VEVENT block for a single course
 * Note: Courses with multiple date ranges (e.g., before/after reading break) should be
 * passed as separate course objects, each with its own dateStart and dateEnd.
 * Each will generate a separate event with its own RRULE and UNTIL date.
 * @param {Object} course - Course data object with dateStart, dateEnd, days, times, etc.
 * @returns {string} - VEVENT block string
 */
function createEvent(course) {
  if (!course || !course.dateStart || !course.timeStart || !course.timeEnd) {
    console.warn('myBCIT Schedule Exporter: createEvent - Missing required fields:', {
      hasCourse: !!course,
      hasDateStart: !!course?.dateStart,
      hasTimeStart: !!course?.timeStart,
      hasTimeEnd: !!course?.timeEnd,
      course: course
    });
    return '';
  }

  // Find first occurrence date (first day of the week that matches)
  const firstDate = findFirstOccurrence(course.dateStart, course.days);
  if (!firstDate) {
    console.warn('myBCIT Schedule Exporter: createEvent - Could not find first occurrence:', {
      dateStart: course.dateStart,
      days: course.days
    });
    return '';
  }

  const dtStart = formatICSDateTime(firstDate, course.timeStart);
  const dtEnd = formatICSDateTime(firstDate, course.timeEnd);

  // Build summary, but filter out generic titles like "View Course Schedule"
  let courseName = course.courseName;
  if (courseName && (courseName.match(/^(View\s+Course\s+Schedule|Course|Schedule)$/i) || courseName.length < 3)) {
    courseName = null; // Don't use generic or too-short titles
  }
  
  const summary = courseName
    ? `${course.courseCode} - ${courseName}`
    : course.courseCode;

  let event = 'BEGIN:VEVENT\n';
  event += `UID:${buildEventUID(course, dtStart)}\n`;
  event += `DTSTAMP:${formatICSTimestamp()}\n`;
  event += `SUMMARY:${escapeICSText(summary)}\n`;
  event += `DTSTART;TZID=America/Vancouver:${dtStart}\n`;
  event += `DTEND;TZID=America/Vancouver:${dtEnd}\n`;

  // Add RRULE if this is a recurring event
  // The UNTIL date in RRULE uses course.dateEnd, so each date range gets its own event
  const rrule = buildRRULE(course);
  if (rrule) {
    event += `RRULE:${rrule}\n`;
  }

  if (course.location) {
    event += `LOCATION:${escapeICSText(course.location)}\n`;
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
    event += `DESCRIPTION:${escapeICSText(description)}\n`;
  }

  event += 'END:VEVENT\n';

  return event;
}

/**
 * Find the first occurrence date for a course based on start date and days
 * @param {Date} startDate - Course start date
 * @param {Array} days - Array of BYDAY values (e.g., ["MO", "WE"])
 * @returns {Date|null} - First occurrence date
 */
function findFirstOccurrence(startDate, days) {
  if (!startDate || !days || days.length === 0) return null;

  const dayMap = {
    'MO': 1,
    'TU': 2,
    'WE': 3,
    'TH': 4,
    'FR': 5,
    'SA': 6,
    'SU': 0
  };

  const targetDays = days.map(day => dayMap[day]).filter(d => d !== undefined);
  if (targetDays.length === 0) return startDate;

  // Get day of week for start date (0 = Sunday, 1 = Monday, etc.)
  let currentDay = startDate.getDay();

  // Find the first matching day
  let daysToAdd = 0;
  for (let i = 0; i < 7; i++) {
    const checkDay = (currentDay + i) % 7;
    if (targetDays.includes(checkDay)) {
      daysToAdd = i;
      break;
    }
  }

  const firstDate = new Date(startDate);
  firstDate.setDate(firstDate.getDate() + daysToAdd);

  return firstDate;
}

/**
 * Generate complete ICS file content from array of courses
 * Supports courses with multiple date ranges - each course object with a different
 * date range will generate a separate event with its own RRULE and UNTIL date.
 * @param {Array} courses - Array of course data objects (may include multiple entries
 *                          for same course with different date ranges)
 * @returns {string} - Complete ICS file content
 */
function generateICS(courses) {
  if (!courses || courses.length === 0) {
    console.warn('myBCIT Schedule Exporter: No courses provided to generateICS');
    return '';
  }

  console.log(`myBCIT Schedule Exporter: Generating ICS for ${courses.length} course entries`);

  let ics = 'BEGIN:VCALENDAR\n';
  ics += 'VERSION:2.0\n';
  ics += 'PRODID:-//BCIT Schedule Exporter//EN\n';
  ics += 'CALSCALE:GREGORIAN\n';
  ics += 'METHOD:PUBLISH\n';

  // Add timezone definition for America/Vancouver
  ics += 'BEGIN:VTIMEZONE\n';
  ics += 'TZID:America/Vancouver\n';
  ics += 'BEGIN:STANDARD\n';
  ics += 'DTSTART:20071104T020000\n';
  ics += 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU\n';
  ics += 'TZOFFSETFROM:-0700\n';
  ics += 'TZOFFSETTO:-0800\n';
  ics += 'TZNAME:PST\n';
  ics += 'END:STANDARD\n';
  ics += 'BEGIN:DAYLIGHT\n';
  ics += 'DTSTART:20070311T020000\n';
  ics += 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\n';
  ics += 'TZOFFSETFROM:-0800\n';
  ics += 'TZOFFSETTO:-0700\n';
  ics += 'TZNAME:PDT\n';
  ics += 'END:DAYLIGHT\n';
  ics += 'END:VTIMEZONE\n';

  // Add events (each course entry becomes one event, supporting multiple date ranges)
  let eventCount = 0;
  for (const course of courses) {
    const dateRange = course.dateStart && course.dateEnd 
      ? `${formatICSDate(course.dateStart)} to ${formatICSDate(course.dateEnd)}`
      : 'no date range';
    console.log(`myBCIT Schedule Exporter: Creating event for ${course.courseCode} (${dateRange})...`);
    const event = createEvent(course);
    if (event) {
      ics += event;
      eventCount++;
      console.log(`myBCIT Schedule Exporter: ✓ Event created for ${course.courseCode}`);
    } else {
      console.warn(`myBCIT Schedule Exporter: ✗ Failed to create event for ${course.courseCode}`, course);
    }
  }

  console.log(`myBCIT Schedule Exporter: Generated ${eventCount} events out of ${courses.length} course entries`);

  ics += 'END:VCALENDAR\n';

  return toCRLF(ics);
}

/**
 * Create individual VEVENT blocks for a course within a specific week (week-only mode)
 * @param {Object} course - Course data object
 * @param {Date} weekStart - Monday of the week
 * @returns {string} - VEVENT blocks string (one per day, no recurrence)
 */
function createWeekEvents(course, weekStart) {
  if (!course || !course.timeStart || !course.timeEnd || !course.days || course.days.length === 0) {
    return '';
  }

  const events = [];

  // Day mapping: MO=1, TU=2, WE=3, TH=4, FR=5, SA=6, SU=0
  const dayMap = {
    'MO': 1, 'TU': 2, 'WE': 3, 'TH': 4, 'FR': 5, 'SA': 6, 'SU': 0
  };

  // Get day numbers for this course
  const courseDays = course.days.map(day => dayMap[day]).filter(d => d !== undefined);

  if (courseDays.length === 0) {
    return '';
  }

  // Build summary, but filter out generic titles like "View Course Schedule"
  let courseName = course.courseName;
  if (courseName && (courseName.match(/^(View\s+Course\s+Schedule|Course|Schedule)$/i) || courseName.length < 3)) {
    courseName = null; // Don't use generic or too-short titles
  }
  
  const summary = courseName
    ? `${course.courseCode} - ${courseName}`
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
      const dtStart = formatICSDateTime(currentDate, course.timeStart);
      const dtEnd = formatICSDateTime(currentDate, course.timeEnd);

      let event = 'BEGIN:VEVENT\n';
      event += `UID:${buildEventUID(course, dtStart)}\n`;
      event += `DTSTAMP:${formatICSTimestamp()}\n`;
      event += `SUMMARY:${escapeICSText(summary)}\n`;
      event += `DTSTART;TZID=America/Vancouver:${dtStart}\n`;
      event += `DTEND;TZID=America/Vancouver:${dtEnd}\n`;

      // NO RRULE - these are single events for this week only

      if (course.location) {
        event += `LOCATION:${escapeICSText(course.location)}\n`;
      }

      if (description) {
        event += `DESCRIPTION:${escapeICSText(description)}\n`;
      }

      event += 'END:VEVENT\n';
      events.push(event);
    }
  }

  return events.join('');
}

/**
 * Generate ICS file content for a specific week only (week-only mode)
 * @param {Array} courses - Array of course data objects
 * @param {Date} weekStart - Monday of the week to export
 * @returns {string} - Complete ICS file content
 */
function generateWeekICS(courses, weekStart) {
  if (!courses || courses.length === 0) {
    return '';
  }

  if (!weekStart) {
    weekStart = parseWeekDate();
    if (!weekStart) {
      console.warn('Could not determine week date, using current week');
      const today = new Date();
      const dayOfWeek = today.getDay();
      const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      weekStart = new Date(today);
      weekStart.setDate(today.getDate() + mondayOffset);
      weekStart.setHours(0, 0, 0, 0);
    }
  }

  let ics = 'BEGIN:VCALENDAR\n';
  ics += 'VERSION:2.0\n';
  ics += 'PRODID:-//BCIT Schedule Exporter//EN\n';
  ics += 'CALSCALE:GREGORIAN\n';
  ics += 'METHOD:PUBLISH\n';

  // Add timezone definition for America/Vancouver
  ics += 'BEGIN:VTIMEZONE\n';
  ics += 'TZID:America/Vancouver\n';
  ics += 'BEGIN:STANDARD\n';
  ics += 'DTSTART:20071104T020000\n';
  ics += 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU\n';
  ics += 'TZOFFSETFROM:-0700\n';
  ics += 'TZOFFSETTO:-0800\n';
  ics += 'TZNAME:PST\n';
  ics += 'END:STANDARD\n';
  ics += 'BEGIN:DAYLIGHT\n';
  ics += 'DTSTART:20070311T020000\n';
  ics += 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\n';
  ics += 'TZOFFSETFROM:-0800\n';
  ics += 'TZOFFSETTO:-0700\n';
  ics += 'TZNAME:PDT\n';
  ics += 'END:DAYLIGHT\n';
  ics += 'END:VTIMEZONE\n';

  // Add events for this week only
  for (const course of courses) {
    const events = createWeekEvents(course, weekStart);
    if (events) {
      ics += events;
    }
  }

  ics += 'END:VCALENDAR\n';

  return toCRLF(ics);
}




