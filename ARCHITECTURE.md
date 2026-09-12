# Architecture

## Two-tier schedule parsing

`parser.js`'s `parseScheduleTable()` gets course data one of two ways:

- **Primary: course detail pages** (`parseScheduleTableFromDetailPages`, using
  `course-detail-fetcher.js` + `course-detail-parser.js`). Each course's own detail page
  has a "Scheduled Meeting Times" table with a term-wide `Days` field (e.g. `"MWF"`) that
  doesn't depend on which week happens to be on screen. This is the authoritative source.
- **Fallback: the grid parser** (`parseGridSchedule`), used only when the detail-page
  method returns zero events. It infers which weekday a class meets purely from which
  day-column has a visible course link *in the currently displayed week's grid*.

## Known limitation: single-week grid fallback and holidays

The grid fallback has no way to tell "this class doesn't meet on this weekday" apart from
"this class meets on this weekday, but not this particular week" (a holiday, a schedule
change). If the displayed week has a holiday, that day's column is empty, and a
term-long recurring export built from grid data alone would silently miss that weekday
for the *entire term*.

`parseScheduleTable()` returns `{ courses, usedFallbackGrid, fallbackReason? }`, and
`content.js`'s `confirmUnreliableGridExport()` warns the user before building a
term-long export from grid data, rather than silently generating an incomplete calendar.

## Shared global scope across content scripts

`manifest.json`'s `content_scripts[].js` list - `utils.js`, `parser.js`,
`course-detail-fetcher.js`, `course-detail-parser.js`, `ics-generator.js`, `config.js`,
`google-calendar.js`, `content.js` - loads as plain `<script>` tags into **one shared
global scope**, not ES modules. A top-level `function`/`const`/`let` declared in two of
these files collides silently: whichever loads last wins for the rest of the page's
lifetime, with no error. This bit the codebase for real (`utils.js` and
`course-detail-parser.js` both declared `parseDaysString`).

`tools/check-duplicate-globals.js` (run via `npm run lint`) fails the build if this
happens again.

## Course detail fetching: retries and auth-redirect detection

`course-detail-fetcher.js` retries transient failures (timeouts, network errors, 5xx,
empty bodies) with backoff, and does not retry 4xx or auth-redirect failures. It also
flags a "successful" HTTP 200 response that actually landed on a login page because the
BCIT session expired (`looksLikeAuthRedirect`) - without this, an expired session
silently produces zero parsed events per course, indistinguishable from "no scheduled
meetings," and the export quietly degrades to the grid fallback with no indication why.
When every detail-page fetch fails for this specific reason, `confirmUnreliableGridExport()`'s
warning tells the user to reload and re-authenticate instead of showing a generic message.

## How to run checks

```
npm run check   # lint (both tools/check-*.js gates) + the full test suite
npm test        # just the tests
npm run lint    # just the lint gates
```

No install step is required - everything here is zero-dependency Node (`node:test`,
`node:assert`, `node:vm`).

## Known test-coverage gaps

`DOMParser`-dependent functions in `course-detail-parser.js` (`extractCourseMetadata`,
`findScheduledMeetingTimesTable`, and the full `parseCourseDetailPage`) are not covered
by the automated suite - building a faithful zero-dependency `DOMParser` stub was judged
disproportionate to the value here. Their pure sub-pieces (`parseMeetingRow`,
`parseTimeRangeFromDetail`) are covered directly instead, against hand-built row stubs
(see `test/helpers/domStub.js`).
