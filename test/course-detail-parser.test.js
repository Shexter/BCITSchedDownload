const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers/loadScripts');
const { makeCell, makeRow } = require('./helpers/domStub');

test('parseDaysString: utils.js is the only definition when loaded alongside course-detail-parser.js', () => {
  // utils.js and course-detail-parser.js used to BOTH declare `function parseDaysString`
  // - a duplicate top-level declaration across files that share one global scope. For
  // every day-string format Banner actually emits (bare letters, space-separated), both
  // old implementations happened to produce the same output, so this specific input
  // can't demonstrate a behavioral regression on its own - the real guard against this
  // class of bug is the structural one, tools/check-duplicate-globals.js (verified
  // separately: it fails when a second `parseDaysString` is reintroduced anywhere in a
  // shared-scope file, and passes on the current, deduplicated codebase). This test just
  // pins down that utils.js's implementation is what actually runs in the real
  // multi-file load order, including its comma-separated support, which the (deleted)
  // duplicate never had.
  const { parseDaysString } = loadScripts(['utils.js', 'course-detail-parser.js']);
  assert.deepStrictEqual(parseDaysString('M,W,F'), ['MO', 'WE', 'FR']);
});

test('parseTimeRangeFromDetail: parses "8:30 am - 9:20 am"', () => {
  const { parseTimeRangeFromDetail } = loadScripts(['utils.js', 'course-detail-parser.js']);
  assert.deepStrictEqual(parseTimeRangeFromDetail('8:30 am - 9:20 am'), { start: '0830', end: '0920' });
});

test('parseMeetingRow: extracts a full canonical event from a 6-column meeting row', () => {
  const { parseMeetingRow } = loadScripts(['utils.js', 'course-detail-parser.js']);
  const row = makeRow({
    cells: [
      makeCell({ text: 'Class' }),
      makeCell({ text: '8:30 am - 9:20 am' }),
      makeCell({ text: 'M W F' }),
      makeCell({ text: 'SE12 100' }),
      makeCell({ text: 'Jan 05, 2026 - Apr 06, 2026' }),
      makeCell({ text: 'Lecture' }),
    ],
  });
  const event = parseMeetingRow(row, { courseCode: 'COMP 1234', courseTitle: 'Intro', crn: '12345' });

  assert.strictEqual(event.courseCode, 'COMP 1234');
  assert.deepStrictEqual(event.days, ['MO', 'WE', 'FR']);
  assert.strictEqual(event.startTime, '0830');
  assert.strictEqual(event.endTime, '0920');
  assert.strictEqual(event.location, 'SE12 100');
  assert.strictEqual(event.meetingType, 'Lecture');
  assert.strictEqual(event.startDate.getFullYear(), 2026);
});

test('parseMeetingRow: a Banner "Exam" schedule type is not mislabeled as a Lecture', () => {
  // Banner lists the final exam as its own row in the same table, on a single day
  // (date range start === end). Confirmed against a live course detail page (both
  // Type and Schedule Type cells read exactly "Exam" - not "Final Exam" or "EXAM" -
  // and the row carries a 7th Instructors cell the regular rows also have). Before
  // the EXAM branch existed, meetingType's LAB/PROJECT/LECTURE checks all missed it
  // and fell through to the 'Lecture' default, so the exported event's description
  // read "<CRN> Lecture" - indistinguishable from the regular weekly class, even
  // though it lands on one day at a different time/room.
  const { parseMeetingRow } = loadScripts(['utils.js', 'course-detail-parser.js']);
  const row = makeRow({
    cells: [
      makeCell({ text: 'Exam' }),
      makeCell({ text: '3:30 pm - 5:30 pm' }),
      makeCell({ text: 'R' }),
      makeCell({ text: 'SE06 - 233' }),
      makeCell({ text: 'Dec 10, 2026 - Dec 10, 2026' }),
      makeCell({ text: 'Exam' }),
      makeCell({ text: 'Laura   Andrew (P)' }),
    ],
  });
  const event = parseMeetingRow(row, { courseCode: 'MKTG 3010', courseTitle: 'Marketing', crn: '49852' });

  assert.strictEqual(event.meetingType, 'Final Exam');
});

test('parseMeetingRow: returns null when days cannot be parsed', () => {
  const { parseMeetingRow } = loadScripts(['utils.js', 'course-detail-parser.js']);
  const row = makeRow({
    cells: [
      makeCell({ text: 'Class' }),
      makeCell({ text: '8:30 am - 9:20 am' }),
      makeCell({ text: '' }), // no days
      makeCell({ text: 'SE12 100' }),
      makeCell({ text: 'Jan 05, 2026 - Apr 06, 2026' }),
      makeCell({ text: 'Lecture' }),
    ],
  });
  assert.strictEqual(parseMeetingRow(row, { courseCode: 'COMP 1234' }), null);
});
