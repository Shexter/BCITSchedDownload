const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers/loadScripts');

test('parseTimeRange: "8:30 am - 9:20 am" format', () => {
  const { parseTimeRange } = loadScripts(['utils.js']);
  assert.deepStrictEqual(parseTimeRange('8:30 am - 9:20 am'), { start: '0830', end: '0920' });
});

test('parseTimeRange: "1030-1220" HHMM-dash format', () => {
  const { parseTimeRange } = loadScripts(['utils.js']);
  assert.deepStrictEqual(parseTimeRange('1030-1220'), { start: '1030', end: '1220' });
});

test('parseTimeRange: garbage input returns null', () => {
  const { parseTimeRange } = loadScripts(['utils.js']);
  assert.strictEqual(parseTimeRange('not a time'), null);
  assert.strictEqual(parseTimeRange(''), null);
});

test('parseDateRange: "Jan 06, 2026 - May 24, 2026"', () => {
  const { parseDateRange } = loadScripts(['utils.js']);
  const result = parseDateRange('Jan 06, 2026 - May 24, 2026');
  assert.strictEqual(result.start.getFullYear(), 2026);
  assert.strictEqual(result.start.getMonth(), 0); // January
  assert.strictEqual(result.start.getDate(), 6);
  assert.strictEqual(result.end.getMonth(), 4); // May
  assert.strictEqual(result.end.getDate(), 24);
});

test('parseDateRange: "Start: ... End: ..." format', () => {
  const { parseDateRange } = loadScripts(['utils.js']);
  const result = parseDateRange('Start: Jan 06, 2026 End: May 22, 2026');
  assert.strictEqual(result.start.getDate(), 6);
  assert.strictEqual(result.end.getDate(), 22);
});

test('parseDateRange: same-year-omitted "Jan 06 - May 24, 2026"', () => {
  const { parseDateRange } = loadScripts(['utils.js']);
  const result = parseDateRange('Jan 06 - May 24, 2026');
  assert.strictEqual(result.start.getFullYear(), 2026);
  assert.strictEqual(result.end.getFullYear(), 2026);
});

test('parseDaysString: space-separated', () => {
  const { parseDaysString } = loadScripts(['utils.js']);
  assert.deepStrictEqual(parseDaysString('M W F'), ['MO', 'WE', 'FR']);
});

test('parseDaysString: consecutive letters', () => {
  const { parseDaysString } = loadScripts(['utils.js']);
  assert.deepStrictEqual(parseDaysString('MWF'), ['MO', 'WE', 'FR']);
});

test('parseDaysString: comma-separated', () => {
  const { parseDaysString } = loadScripts(['utils.js']);
  assert.deepStrictEqual(parseDaysString('M,W,F'), ['MO', 'WE', 'FR']);
});

test('validateCourseData: missing days fails', () => {
  const { validateCourseData } = loadScripts(['utils.js']);
  assert.strictEqual(validateCourseData({
    courseCode: 'COMP 1234', timeStart: '0930', timeEnd: '1020',
    days: [], dateStart: new Date(), dateEnd: new Date(),
  }), false);
});

test('validateCourseData: fully populated object passes, CRN/location optional', () => {
  const { validateCourseData } = loadScripts(['utils.js']);
  assert.strictEqual(validateCourseData({
    courseCode: 'COMP 1234', timeStart: '0930', timeEnd: '1020',
    days: ['MO'], dateStart: new Date(), dateEnd: new Date(),
  }), true);
});

test('isValidTimeRange: end must be after start', () => {
  const { isValidTimeRange } = loadScripts(['utils.js']);
  assert.strictEqual(isValidTimeRange('0930', '1020'), true);
  assert.strictEqual(isValidTimeRange('1020', '0930'), false);
  assert.strictEqual(isValidTimeRange('0930', '0930'), false);
});

test('isSchedulePage: recognizes P_ValGoToCrseSchd and P_CrseSchd, rejects P_CrseSchdDetl and non-schedule URLs', () => {
  const sandbox = loadScripts(['content.js'], {
    window: { location: { href: '' } },
    document: {
      readyState: 'complete',
      getElementById: () => null,
      querySelector: () => null,
      addEventListener: () => {},
    },
    MutationObserver: class {
      observe() {}
    },
  });
  const { isSchedulePage } = sandbox;

  // Landing page
  assert.strictEqual(
    isSchedulePage('https://bss.bcit.ca/owa_prod/bzskschm.P_ValGoToCrseSchd'),
    true
  );

  // Next/previous week navigation
  assert.strictEqual(
    isSchedulePage('https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchd?start_date_in=09/14/2026'),
    true
  );

  // Bare schedule URL
  assert.strictEqual(
    isSchedulePage('https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchd'),
    true
  );

  // Single course detail page
  assert.strictEqual(
    isSchedulePage('https://bss.bcit.ca/owa_prod/bwskfshd.P_CrseSchdDetl?crn=12345'),
    false
  );

  // Non-schedule BCIT page
  assert.strictEqual(
    isSchedulePage('https://bss.bcit.ca/owa_prod/twbkwbis.P_GenMenu?name=bmenu.P_MainMnu'),
    false
  );

  // Non-BCIT domain
  assert.strictEqual(
    isSchedulePage('https://example.com/bwskfshd.P_CrseSchd?start_date_in=09/14/2026'),
    false
  );
});

test('updateProgress: updates only the target button when provided, or both buttons when omitted', () => {
  const oauthBtn = { textContent: 'Add to Google Calendar' };
  const icsBtn = { textContent: 'Download .ics (Apple / iOS / Outlook)' };

  const sandbox = loadScripts(['content.js'], {
    window: { location: { href: '' } },
    document: {
      readyState: 'complete',
      getElementById: (id) => {
        if (id === 'bcit-schedule-oauth-btn') return oauthBtn;
        if (id === 'bcit-schedule-ics-btn') return icsBtn;
        return null;
      },
      querySelector: () => null,
      addEventListener: () => {},
    },
    MutationObserver: class {
      observe() {}
    },
  });
  const { updateProgress } = sandbox;

  // Targeted update: only oauthBtn should change
  updateProgress(3, 10, oauthBtn);
  assert.strictEqual(oauthBtn.textContent, 'Fetching course details (3/10)...');
  assert.strictEqual(icsBtn.textContent, 'Download .ics (Apple / iOS / Outlook)');

  // Targeted update: only icsBtn should change
  updateProgress(4, 10, icsBtn);
  assert.strictEqual(oauthBtn.textContent, 'Fetching course details (3/10)...');
  assert.strictEqual(icsBtn.textContent, 'Fetching course details (4/10)...');

  // Untargeted update: both buttons change
  updateProgress(5, 10);
  assert.strictEqual(oauthBtn.textContent, 'Fetching course details (5/10)...');
  assert.strictEqual(icsBtn.textContent, 'Fetching course details (5/10)...');
});



test('requireCompleteLookahead: blocks a term-long export when the adjacent-week check failed', () => {
  // The lookahead is what catches a course that meets solely on a day the displayed
  // week skips (a Monday during a long weekend). When it cannot run, the export can be
  // missing that class for the entire term - and every other signal looks healthy, so
  // without this stop the user gets a confident-looking but incomplete calendar.
  // It blocks outright because the fix is one click ("Next Week") and an "export
  // anyway" option would mostly be taken by people who don't know what they're risking.
  const alerts = [];
  const sandbox = loadScripts(['content.js'], {
    window: { location: { href: '' } },
    document: {
      readyState: 'complete',
      getElementById: () => null,
      querySelector: () => null,
      addEventListener: () => {},
    },
    MutationObserver: class { observe() {} },
    alert: (message) => { alerts.push(message); },
  });
  const { requireCompleteLookahead } = sandbox;

  // No failure -> never interrupts, regardless of mode.
  assert.strictEqual(requireCompleteLookahead(null, 'term-long'), true);
  assert.strictEqual(requireCompleteLookahead(null, 'week-only'), true);

  // A failure in week-only mode is irrelevant: that export only covers the week on
  // screen, so a course hidden this week is legitimately not part of it.
  assert.strictEqual(requireCompleteLookahead('fetch-failed', 'week-only'), true);
  assert.strictEqual(alerts.length, 0);

  // A failure on a term-long export stops the export and says what to do instead.
  assert.strictEqual(requireCompleteLookahead('fetch-failed', 'term-long'), false);
  assert.strictEqual(alerts.length, 1);
  assert.match(alerts[0], /switch to a different week/i);
  assert.match(alerts[0], /Next Week/);

  assert.strictEqual(requireCompleteLookahead('no-adjacent-week-link', 'term-long'), false);
  assert.strictEqual(alerts.length, 2);
});
