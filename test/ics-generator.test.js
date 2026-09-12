const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers/loadScripts');

test('findFirstOccurrence: dateStart already on a matching day returns it unchanged', () => {
  const { findFirstOccurrence } = loadScripts(['ics-generator.js']);
  const monday = new Date(2026, 0, 5); // confirmed Monday
  const result = findFirstOccurrence(monday, ['MO', 'WE']);
  assert.strictEqual(result.getTime(), monday.getTime());
});

test('findFirstOccurrence: wraps forward to the next matching day', () => {
  const { findFirstOccurrence } = loadScripts(['ics-generator.js']);
  const tuesday = new Date(2026, 0, 6); // confirmed Tuesday
  const result = findFirstOccurrence(tuesday, ['MO']);
  // Next Monday after Tuesday Jan 6, 2026 is Jan 12, 2026.
  assert.strictEqual(result.getFullYear(), 2026);
  assert.strictEqual(result.getMonth(), 0);
  assert.strictEqual(result.getDate(), 12);
  assert.strictEqual(result.getDay(), 1);
});

test('buildRRULE: weekly recurrence with UNTIL', () => {
  const { buildRRULE } = loadScripts(['ics-generator.js']);
  const course = {
    days: ['MO', 'WE'],
    dateStart: new Date(2026, 0, 5),
    dateEnd: new Date(2026, 3, 6),
  };
  assert.strictEqual(buildRRULE(course), 'FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260406T235959Z');
});

test('buildRRULE: no days returns null', () => {
  const { buildRRULE } = loadScripts(['ics-generator.js']);
  assert.strictEqual(buildRRULE({ days: [] }), null);
});

test('buildRRULE: dateStart === dateEnd (single-day) returns null', () => {
  const { buildRRULE } = loadScripts(['ics-generator.js']);
  const day = new Date(2026, 0, 5);
  assert.strictEqual(buildRRULE({ days: ['MO'], dateStart: day, dateEnd: new Date(day) }), null);
});

test('generateICS: every VEVENT carries the RFC 5545 required UID and DTSTAMP, and lines are CRLF', () => {
  // Google Calendar accepts a VEVENT with neither property and an LF-only file, so the
  // OAuth path masked this for a long time - but UID and DTSTAMP are REQUIRED by
  // RFC 5545 3.6.1 and CRLF by 3.1, and the strict clients this button actually targets
  // (Apple Calendar, iOS, Outlook) are the ones that choke on their absence.
  const { generateICS } = loadScripts(['ics-generator.js']);
  const ics = generateICS([
    {
      courseCode: 'COMP 3170', crn: '49844', courseType: 'Lab', days: ['MO'],
      timeStart: '0930', timeEnd: '1220',
      dateStart: new Date(2026, 8, 8), dateEnd: new Date(2026, 11, 4), location: 'SE14 - 121',
    },
  ]);

  const eventBlocks = ics.split('BEGIN:VEVENT').slice(1);
  assert.strictEqual(eventBlocks.length, 1);
  for (const block of eventBlocks) {
    assert.match(block, /\r\nUID:[^\r\n]+@mybcit-schedule-exporter\r\n/);
    assert.match(block, /\r\nDTSTAMP:\d{8}T\d{6}Z\r\n/);
  }

  // No bare LF anywhere: every \n must be preceded by a \r.
  assert.strictEqual(/[^\r]\n/.test(ics), false);
});

test('buildEventUID: same course exports to the same UID twice, different meetings differ', () => {
  // Stable UIDs are what make re-importing a corrected export replace the old events
  // instead of doubling them up - a random UUID per run would silently duplicate.
  const { buildEventUID } = loadScripts(['ics-generator.js']);
  const lab = { crn: '49852', courseType: 'Lab' };
  const exam = { crn: '49852', courseType: 'Final Exam' };

  assert.strictEqual(buildEventUID(lab, '20260909T133000'), buildEventUID(lab, '20260909T133000'));
  assert.notStrictEqual(buildEventUID(lab, '20260909T133000'), buildEventUID(exam, '20261210T153000'));
});

test('formatICSDate: pads month/day to two digits', () => {
  const { formatICSDate } = loadScripts(['ics-generator.js']);
  assert.strictEqual(formatICSDate(new Date(2026, 0, 5)), '20260105');
});

test('escapeICSText: escapes commas, semicolons, backslashes, newlines', () => {
  const { escapeICSText } = loadScripts(['ics-generator.js']);
  assert.strictEqual(escapeICSText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
});
