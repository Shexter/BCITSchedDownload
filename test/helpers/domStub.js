/**
 * Minimal hand-rolled DOM stand-ins for testing parser.js / course-detail-parser.js
 * without a real DOM or a jsdom dependency. Each stub implements only the exact
 * properties/methods the code under test actually reads (enumerated by reading
 * parser.js and course-detail-parser.js) - this is not a general-purpose DOM.
 */

/** Matches what parseCourseAnchor / extractCourseLinks read off an anchor. */
function makeAnchor({ innerText = '', href = '' } = {}) {
  return { innerText, href };
}

/**
 * A single <td>. `cellIndex` must be set explicitly (a real DOM computes it
 * automatically from position; tests choose it directly to control day-column mapping).
 */
function makeCell({ text = '', anchor = null, cellIndex = 0 } = {}) {
  return {
    textContent: text,
    cellIndex,
    querySelector(sel) {
      return sel === 'a' ? anchor : null;
    },
  };
}

/** A single <tr>, given its cells in order. */
function makeRow({ cells = [] } = {}) {
  return {
    cells,
    querySelectorAll(sel) {
      // Only 'td' and 'th, td' are ever queried on a row in the code under test.
      if (sel === 'td' || sel === 'th, td') return cells;
      return [];
    },
    get textContent() {
      return cells.map((c) => c.textContent).join('');
    },
  };
}

/** A <table>, given its rows in order (rows[0] is treated as the header row). */
function makeTable({ rows = [] } = {}) {
  return {
    rows,
    querySelectorAll(sel) {
      const allCells = rows.flatMap((r) => r.cells);
      if (sel === 'td') return allCells;
      if (sel === 'a') return allCells.map((c) => c.querySelector('a')).filter(Boolean);
      if (sel === 'td a[href]') {
        return allCells.map((c) => c.querySelector('a')).filter((a) => a && a.href);
      }
      return [];
    },
    get textContent() {
      return rows.map((r) => r.textContent).join('');
    },
  };
}

/**
 * A minimal `document`, for the handful of functions that call bare `document.*`
 * (findScheduleTable, parseWeekDate). Every selector passed to querySelector /
 * querySelectorAll just returns from `tables` - these stubs don't implement real CSS
 * selector matching, since the tests control which table they want "found" directly.
 */
function makeDocument({ tables = [], bodyText = '' } = {}) {
  return {
    querySelector(_sel) {
      return tables[0] || null;
    },
    querySelectorAll(sel) {
      return sel === 'table' ? tables : [];
    },
    body: { textContent: bodyText },
  };
}

/**
 * Build a 7-day week grid table (Monday..Sunday, cellIndex 0..6 - see
 * ARCHITECTURE.md's note on why there is no separate leading time column). Each entry
 * in `daysWithClasses` is `{ dayIndex, anchor }` for a day that has a class block that
 * week; omitted days are empty cells (simulating either "doesn't meet that day" or,
 * for the holiday regression test, "meets that day, just not this particular week").
 * @param {Array<{dayIndex: number, anchor: object}>} daysWithClasses
 */
function buildWeekGrid(daysWithClasses) {
  const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const headerRow = makeRow({
    cells: dayNames.map((name, i) => makeCell({ text: name, cellIndex: i })),
  });

  const byIndex = new Map(daysWithClasses.map((d) => [d.dayIndex, d.anchor]));
  const dataRow = makeRow({
    cells: dayNames.map((_, i) => makeCell({
      text: byIndex.has(i) ? 'course block' : '',
      anchor: byIndex.get(i) || null,
      cellIndex: i,
    })),
  });

  return makeTable({ rows: [headerRow, dataRow] });
}

module.exports = { makeAnchor, makeCell, makeRow, makeTable, makeDocument, buildWeekGrid };
