# BCIT Schedule Exporter - Bug Fix PRD

**Date:** 2026-01-09  
**Status:** Critical Issues Identified  
**Priority:** High

---

## Executive Summary

Two critical issues prevent the extension from functioning correctly:

1. **Schedule Parsing Bug**: Only MDIA courses are being detected, missing ~8+ other courses from the schedule
2. **OAuth Authentication Failure**: Google Calendar integration fails with `redirect_uri_mismatch` error

---

## Issue #1: Incomplete Course Detection

### Problem Statement

The schedule parser only detects MDIA courses (e.g., MDIA 2295, MDIA 2109) and fails to detect other courses such as:
- COMM 2218 (Communication for Digital)
- COMP 2170 (Frontend Web Development 1)
- MKTG 2020 (Digital Brands and Consumers)
- MDIA 2003 (Project 1)
- MDIA 2106 (Design 2)
- MDIA 2055 (Vector Graphics 2)

**Expected Behavior:** All ~10 courses should be detected and exported.

**Actual Behavior:** Only 2-3 MDIA courses are detected.

### Root Cause Analysis

Based on the actual BCIT schedule structure (grid format with rowspan cells):

1. **Cell Iteration Issue**: The parser iterates through rows and cells, but may be skipping cells that are part of a `rowspan`. When a course spans multiple time rows, the subsequent rows have empty cells in that column, which the parser might be incorrectly processing.

2. **Cell Content Detection**: The current logic checks `cellText.length < 10` to skip empty cells, but this might be too restrictive or not accounting for cells that are part of a rowspan (which may have whitespace but no actual content).

3. **Course Code Pattern Matching**: The regex pattern `^([A-Z]{2,4}\s+\d{4})` should match all course codes, but something in the iteration logic is preventing it from processing all cells.

### Technical Details

**Current Parser Flow:**
```
1. Find table
2. Detect grid format (days as columns, times as rows)
3. Map day columns from header
4. For each row (skip header):
   a. Get time from first column
   b. For each day column:
      - Get cell text
      - Skip if length < 10
      - Parse lines (split by \n)
      - Extract: course code, name, CRN, time, location
      - Validate and add course
5. Combine courses with same code/time
```

**Suspected Failure Points:**
- Row iteration may skip rows that contain rowspan cells
- Cell text extraction may return empty/whitespace for rowspan cells
- Validation may be rejecting valid courses due to missing fields

### Proposed Solution

#### Option A: Cell-First Iteration (Recommended)

Instead of iterating rows then cells, iterate all cells directly and check if they contain course data:

```javascript
function parseGridSchedule(table) {
  const courses = [];
  const dayColumns = mapDayColumns(table);
  
  // Get all cells in the table
  const allCells = table.querySelectorAll('td');
  
  for (const cell of allCells) {
    const cellText = cell.textContent.trim();
    
    // Skip if too short or doesn't contain course pattern
    if (cellText.length < 10) continue;
    if (!/[A-Z]{2,4}\s+\d{4}/.test(cellText)) continue;
    
    // Determine day from column index
    const row = cell.closest('tr');
    const colIndex = Array.from(row.cells).indexOf(cell);
    const day = dayColumns[colIndex];
    if (!day) continue; // Skip time column
    
    // Parse course data from cell text
    const course = parseCourseFromCell(cellText, day);
    if (course && validateCourseData(course)) {
      courses.push(course);
    }
  }
  
  return courses;
}
```

**Advantages:**
- Handles rowspan automatically (only processes cells with actual content)
- Simpler logic (no need to track rowspan state)
- More robust to HTML structure changes

#### Option B: Rowspan-Aware Row Iteration

Track which cells are part of a rowspan and skip them:

```javascript
// Track which cells are "consumed" by rowspan
const consumedCells = new Set();

for (let i = 1; i < table.rows.length; i++) {
  const row = table.rows[i];
  for (let j = 1; j < row.cells.length; j++) {
    const cell = row.cells[j];
    const cellKey = `${i}-${j}`;
    
    // Skip if this cell is part of a rowspan from above
    if (consumedCells.has(cellKey)) continue;
    
    // Check for rowspan
    const rowspan = parseInt(cell.getAttribute('rowspan') || '1', 10);
    if (rowspan > 1) {
      // Mark cells below as consumed
      for (let k = 1; k < rowspan; k++) {
        consumedCells.add(`${i + k}-${j}`);
      }
    }
    
    // Process cell...
  }
}
```

### Implementation Checklist

- [ ] Add debug logging to track which cells are being processed
- [ ] Log cell text content for each processed cell
- [ ] Log which cells are skipped and why
- [ ] Verify course code regex matches all course types (COMM, COMP, MKTG, MDIA)
- [ ] Test with actual BCIT schedule page
- [ ] Verify all ~10 courses are detected
- [ ] Ensure location is extracted for all courses
- [ ] Verify CRN and course type are extracted correctly

---

## Issue #2: OAuth Redirect URI Mismatch

### Problem Statement

When attempting to use "Add to Google Calendar" feature, Google OAuth returns:

```
Error 400: redirect_uri_mismatch
```

**Expected Behavior:** User should be able to authenticate with Google and add events to their calendar.

**Actual Behavior:** OAuth flow fails immediately with redirect URI mismatch error.

### Root Cause Analysis

The `redirect_uri_mismatch` error occurs when the redirect URI used in the OAuth request doesn't match any of the authorized redirect URIs configured in the Google Cloud Console.

**Current Implementation:**
- Extension uses `chrome.identity.getRedirectURL()` to get redirect URI
- This generates: `https://<extension-id>.chromiumapp.org/`
- The redirect URI must be added to Google Cloud Console OAuth credentials

**Possible Causes:**
1. Redirect URI not added to Google Cloud Console
2. Extension ID changed after adding redirect URI
3. Redirect URI format mismatch (trailing slash, protocol, etc.)
4. Background script not properly getting extension ID

### Technical Details

**Current OAuth Flow:**
1. Content script calls `getRedirectURI()` which sends message to background script
2. Background script calls `chrome.identity.getRedirectURL()`
3. Redirect URI is used in OAuth authorization URL
4. User is redirected to Google OAuth consent screen
5. Google redirects back to the redirect URI
6. Extension extracts token from redirect URL

**Failure Point:** Step 5 - Google rejects the redirect because the URI doesn't match configured URIs.

### Proposed Solution

#### Step 1: Verify Extension ID

1. Load extension in Chrome
2. Go to `chrome://extensions/`
3. Enable "Developer mode"
4. Find "myBCIT Schedule Exporter"
5. Copy the Extension ID (32-character string)

#### Step 2: Configure Redirect URI in Google Cloud Console

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Navigate to **APIs & Services** > **Credentials**
3. Find your OAuth 2.0 Client ID (the one configured in `config.js`)
4. Click to edit
5. Under **Authorized redirect URIs**, add:
   ```
   https://<YOUR_EXTENSION_ID>.chromiumapp.org/
   ```
   Replace `<YOUR_EXTENSION_ID>` with the actual extension ID from Step 1
6. **Important:** Include the trailing slash `/`
7. Save changes

#### Step 3: Verify Redirect URI Generation

Add logging to verify the redirect URI being generated:

```javascript
// In background.js
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getRedirectURI') {
    const redirectURI = chrome.identity.getRedirectURL();
    console.log('Generated redirect URI:', redirectURI);
    console.log('Extension ID:', chrome.runtime.id);
    sendResponse({ success: true, redirectURI: redirectURI });
    return true;
  }
  // ...
});
```

#### Step 4: Test OAuth Flow

1. Reload extension
2. Navigate to BCIT schedule page
3. Click "Add to Google Calendar"
4. Check browser console for redirect URI
5. Verify it matches the URI in Google Cloud Console (exact match required)

### Common Issues and Solutions

| Issue | Solution |
|-------|----------|
| Redirect URI has wrong extension ID | Re-copy extension ID and update Google Cloud Console |
| Missing trailing slash | Add `/` at end of redirect URI in Google Cloud Console |
| HTTP vs HTTPS mismatch | Ensure both use `https://` |
| Extension ID changed | Re-add redirect URI with new extension ID |
| Multiple redirect URIs | Ensure the exact one generated is in the list |

### Implementation Checklist

- [ ] Document current extension ID
- [ ] Verify redirect URI in Google Cloud Console matches generated URI exactly
- [ ] Add debug logging to show generated redirect URI
- [ ] Test OAuth flow end-to-end
- [ ] Update `OAUTH_SETUP.md` with troubleshooting section for this error
- [ ] Add validation to check redirect URI before OAuth flow starts

---

## Testing Requirements

### Schedule Parsing Tests

1. **Full Course Detection Test**
   - Load BCIT schedule page
   - Export schedule
   - Verify all courses are detected (expected: ~10 courses)
   - Verify no duplicate courses

2. **Data Extraction Test**
   - For each course, verify:
     - Course code extracted correctly
     - Course name extracted correctly
     - CRN extracted (5-digit number)
     - Course type extracted (Lecture/Lab)
     - Time range extracted correctly
     - Location extracted correctly (not "N/A")

3. **ICS File Validation**
   - Download ICS file
   - Import into calendar application
   - Verify all events appear
   - Verify location is populated for all events
   - Verify description contains CRN and type

### OAuth Tests

1. **Redirect URI Verification**
   - Check console log for generated redirect URI
   - Verify it matches Google Cloud Console exactly

2. **OAuth Flow Test**
   - Click "Add to Google Calendar"
   - Should redirect to Google sign-in
   - After authorization, should return to extension
   - Events should be added to Google Calendar

3. **Error Handling Test**
   - Test with invalid redirect URI (should show helpful error)
   - Test with missing OAuth credentials (should show setup instructions)

---

## Next Steps

### Immediate Actions

1. **Fix Schedule Parsing** (Priority 1)
   - Implement cell-first iteration approach
   - Add comprehensive debug logging
   - Test with actual BCIT schedule
   - Verify all courses detected

2. **Fix OAuth Redirect URI** (Priority 2)
   - Verify extension ID
   - Update Google Cloud Console with correct redirect URI
   - Add debug logging for redirect URI
   - Test OAuth flow

### Documentation Updates

- [ ] Update `OAUTH_SETUP.md` with redirect URI troubleshooting
- [ ] Add section on common OAuth errors
- [ ] Document how to find extension ID
- [ ] Add debugging guide for schedule parsing

### Code Improvements

- [ ] Add unit tests for course parsing
- [ ] Add error handling for OAuth failures
- [ ] Improve user-facing error messages
- [ ] Add validation for OAuth configuration

---

## References

- [Google OAuth 2.0 Documentation](https://developers.google.com/identity/protocols/oauth2)
- [Chrome Identity API](https://developer.chrome.com/docs/extensions/reference/identity/)
- [ICS File Format Specification](https://icalendar.org/)

---

## Notes

- Debug logging is currently active in `parser.js` - logs are sent to debug endpoint
- Extension ID may change when reloading in developer mode - always verify before OAuth setup
- BCIT schedule structure may vary between different schedule views - ensure parser handles grid format specifically

