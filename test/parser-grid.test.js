const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers/loadScripts');
const { makeAnchor, makeCell, makeRow, makeTable, makeDocument, buildWeekGrid } = require('./helpers/domStub');

function courseAnchor({ code = 'COMP 1234', crn = '12345', time = '1030-1120', location = 'SE12 100', href = '' } = {}) {
  return makeAnchor({
    innerText: [code, 'Intro to Something', `CRN ${crn} Lecture`, time, location].join('\n'),
    href,
  });
}

test('parseGridSchedule: a holiday-emptied Monday column is reported as "did not meet this week" (known, documented limitation)', () => {
  const { parseGridSchedule } = loadScripts(['utils.js', 'parser.js'], {
    document: makeDocument({ bodyText: 'Week of Sep 01, 2025' }),
  });

  // Monday (dayIndex 0) has no anchor - simulating Labour Day, a holiday with no class -
  // while Wednesday (2) and Friday (4) do. The grid parser has no way to distinguish
  // "holiday this week" from "never meets Monday" from a single week's DOM alone; that
  // is by design the caller's (parseScheduleTable / confirmUnreliableGridExport) job,
  // not this function's. This test locks in that division of responsibility.
  const table = buildWeekGrid([
    { dayIndex: 2, anchor: courseAnchor() },
    { dayIndex: 4, anchor: courseAnchor() },
  ]);

  const courses = parseGridSchedule(table);
  const daysFound = new Set(courses.map((c) => c.days[0]));
  assert.deepStrictEqual(daysFound, new Set(['WE', 'FR']));
  assert.ok(!daysFound.has('MO'), 'grid parser cannot see a day with no anchor this week');
});

test('parseScheduleTable: sets usedFallbackGrid=true when the detail-page method finds nothing', async () => {
  const table = buildWeekGrid([
    { dayIndex: 2, anchor: courseAnchor({ href: '' }) }, // no href -> extractCourseLinks finds nothing
  ]);
  const { parseScheduleTable } = loadScripts(
    ['utils.js', 'parser.js', 'course-detail-fetcher.js', 'course-detail-parser.js'],
    { document: makeDocument({ tables: [table], bodyText: 'Week of Sep 01, 2025' }) }
  );

  const result = await parseScheduleTable(null);
  assert.strictEqual(result.usedFallbackGrid, true);
  assert.strictEqual(result.courses.length, 1);
});

test('parseGridSchedule: finds courses in different rows/columns even when one cell carries a rowSpan attribute', () => {
  // Regression for the historical rowspan/cell-iteration bug (BUGS_AND_FIXES.md): the
  // parser must iterate every <td> in the table directly (querySelectorAll('td')), not
  // walk row-by-row in a way that can skip or duplicate cells around a rowspan. A real
  // DOM only ever returns a given <td> node once from querySelectorAll regardless of its
  // rowSpan attribute - rowSpan affects rendering, not DOM node count - so the stub
  // doesn't need to model that attribute specially; this test's job is to prove the
  // parser still finds a SECOND, unrelated course sitting in a different row/column
  // rather than stopping or getting confused after the first.
  const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const headerRow = makeRow({ cells: dayNames.map((t, i) => makeCell({ text: t, cellIndex: i })) });

  const wedAnchor = courseAnchor({ code: 'COMP 2170', crn: '11111' });
  const wedCell = makeCell({ text: 'course block', anchor: wedAnchor, cellIndex: 2 });
  wedCell.rowSpan = 2; // cosmetic only - not read by parseGridSchedule
  const row1 = makeRow({
    cells: dayNames.map((_, i) => (i === 2 ? wedCell : makeCell({ text: '', cellIndex: i }))),
  });

  const friAnchor = courseAnchor({ code: 'COMM 2218', crn: '22222' });
  const row2 = makeRow({
    cells: dayNames.map((_, i) => (i === 4
      ? makeCell({ text: 'course block', anchor: friAnchor, cellIndex: i })
      : makeCell({ text: '', cellIndex: i }))),
  });

  const table = makeTable({ rows: [headerRow, row1, row2] });
  const { parseGridSchedule } = loadScripts(['utils.js', 'parser.js'], {
    document: makeDocument({ bodyText: 'Week of Sep 01, 2025' }),
  });

  const courses = parseGridSchedule(table);
  assert.strictEqual(courses.length, 2);
  assert.deepStrictEqual(courses.map((c) => c.courseCode).sort(), ['COMM 2218', 'COMP 2170']);
});

test('parseScheduleTable: records lookaheadFailure when the page has no adjacent-week link', async () => {
  // Regression guard for the week-1 failure mode. The adjacent-week cross-check is the
  // only thing that finds a course hidden by a holiday in the displayed week, and it
  // used to fail silently - a swallowed catch, a console.warn, and an export quietly
  // missing a class. The reason code is what lets the UI say so out loud.
  const table = buildWeekGrid([
    { dayIndex: 2, anchor: courseAnchor({ href: 'https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchdDetl?crn=12345' }) },
  ]);
  const doc = makeDocument({ tables: [table], bodyText: 'Week of Sep 07, 2026' });
  // No anchors match "next week"/"previous week", so findAdjacentWeekUrls returns [].
  doc.querySelectorAll = (sel) => (sel === 'table' ? [table] : []);

  const { parseScheduleTable, parseScheduleTableFromDetailPages } = loadScripts(
    ['utils.js', 'parser.js', 'course-detail-fetcher.js', 'course-detail-parser.js'],
    { document: doc }
  );

  await parseScheduleTable(null);
  assert.strictEqual(parseScheduleTableFromDetailPages.lastLookaheadFailure, 'no-adjacent-week-link');
});
