const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers/loadScripts');
const { makeCell, makeRow, makeTable } = require('./helpers/domStub');

function buildTraditionalTable() {
  const headerRow = makeRow({
    cells: ['Course', 'Title', 'Time', 'Days', 'Location', 'Date Range'].map((t) => makeCell({ text: t })),
  });
  const dataRow = makeRow({
    cells: [
      makeCell({ text: 'COMP 1234' }),
      makeCell({ text: 'Intro to Something' }),
      makeCell({ text: '8:30 am - 9:20 am' }),
      makeCell({ text: 'M W F' }),
      makeCell({ text: 'SE12 100' }),
      makeCell({ text: 'Jan 05, 2026 - Apr 06, 2026' }),
    ],
  });
  return makeTable({ rows: [headerRow, dataRow] });
}

test('findTableColumns: locates columns by header text', () => {
  const { findTableColumns } = loadScripts(['utils.js', 'parser.js']);
  const columns = findTableColumns(buildTraditionalTable());
  assert.strictEqual(columns.courseCode, 0);
  assert.strictEqual(columns.courseName, 1);
  assert.strictEqual(columns.time, 2);
  assert.strictEqual(columns.days, 3);
  assert.strictEqual(columns.location, 4);
  assert.strictEqual(columns.dateRange, 5);
});

test('extractCourseData: builds a course object from a row + column map', () => {
  const sandbox = loadScripts(['utils.js', 'parser.js']);
  const table = buildTraditionalTable();
  const columns = sandbox.findTableColumns(table);
  const course = sandbox.extractCourseData(table.rows[1], columns);

  assert.strictEqual(course.courseCode, 'COMP 1234');
  assert.strictEqual(course.timeStart, '0830');
  assert.strictEqual(course.timeEnd, '0920');
  assert.deepStrictEqual(course.days, ['MO', 'WE', 'FR']);
  assert.strictEqual(course.location, 'SE12 100');
  assert.strictEqual(course.dateStart.getFullYear(), 2026);
});

test('buildDayColumnMap: maps header column index to ICS day code', () => {
  const { buildDayColumnMap } = loadScripts(['utils.js', 'parser.js']);
  const headerRow = makeRow({
    cells: ['Time', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((t) => makeCell({ text: t })),
  });
  const table = makeTable({ rows: [headerRow] });
  const map = buildDayColumnMap(table);
  assert.deepStrictEqual(map, { 1: 'MO', 2: 'TU', 3: 'WE', 4: 'TH', 5: 'FR' });
});

test('findAdjacentWeekUrls: extracts Next Week link prioritizing next week', () => {
  const { findAdjacentWeekUrls } = loadScripts(['utils.js', 'parser.js']);
  const fakeDoc = {
    querySelectorAll(sel) {
      if (sel === 'a') {
        return [
          { textContent: 'Next Week', href: 'https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchd?start_date_in=09/14/2026', getAttribute: () => 'https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchd?start_date_in=09/14/2026' },
          { textContent: 'Previous Week', href: 'https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchd?start_date_in=08/31/2026', getAttribute: () => 'https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchd?start_date_in=08/31/2026' },
        ];
      }
      return [];
    },
    defaultView: { location: { href: 'https://bss.bcit.ca/owa_prod/bzskschm.P_ValGoToCrseSchd' } },
  };
  const urls = findAdjacentWeekUrls(fakeDoc);
  assert.strictEqual(urls.length, 2);
  assert.strictEqual(urls[0], 'https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchd?start_date_in=09/14/2026');
  assert.strictEqual(urls[1], 'https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchd?start_date_in=08/31/2026');
});

test('findScheduleTable: accepts custom root document/element', () => {
  const { findScheduleTable } = loadScripts(['utils.js', 'parser.js']);
  const table = buildTraditionalTable();
  const fakeRoot = {
    querySelector(sel) {
      return sel.includes('datadisplaytable') ? table : null;
    },
    querySelectorAll() {
      return [table];
    },
  };
  const found = findScheduleTable(fakeRoot);
  assert.strictEqual(found, table);
});

