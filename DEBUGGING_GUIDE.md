# Debugging Guide: Missing Courses Issue

## Problem
Not all courses are being added to the ICS file. Some courses are missing from the exported calendar.

## Changes Made

I've added comprehensive debug logging to help identify where courses are being lost in the pipeline. The logging tracks three key stages:

### 1. **Parser Stage** (`parser.js`)
Logs when courses are found and parsed from the HTML table:
- Number of course anchor elements found
- Each course's parsed data (code, title, times, location, CRN)
- Which courses pass/fail validation
- Missing fields for failed courses
- Column-to-day mapping

### 2. **ICS Generator Stage** (`ics-generator.js`)
Logs when courses are converted to calendar events:
- Number of courses received for conversion
- Each event creation attempt
- Which events succeed/fail
- Why events fail (missing fields, date issues)

### 3. **Event Creation Stage** (`ics-generator.js` - `createEvent`)
Logs detailed reasons for event creation failures:
- Missing required fields (dateStart, timeStart, timeEnd)
- First occurrence calculation failures

## How to Debug

### Step 1: Load the Extension
1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked" and select the extension directory
4. OR click "Reload" if already loaded

### Step 2: Open the Schedule Page
1. Navigate to your BCIT schedule page (the one with the grid view)
2. Open Chrome DevTools (F12 or Right-click → Inspect)
3. Go to the **Console** tab

### Step 3: Export the Schedule
1. Click either "Download .ics file" or "Add to Google Calendar"
2. Watch the console output

### Step 4: Analyze the Logs

Look for these key indicators:

#### ✅ **Good Signs:**
```
myBCIT Schedule Exporter: Found X course anchor elements
myBCIT Schedule Exporter: ✓ Course validated and added: COMP 2170
myBCIT Schedule Exporter: ✓ Event created for COMP 2170
```

#### ⚠️ **Warning Signs:**

**Parser Issues:**
```
myBCIT Schedule Exporter: Found 0 course anchor elements
→ The selector `td.ddlabel > a` isn't finding courses
→ The HTML structure might be different than expected
```

```
myBCIT Schedule Exporter: ✗ Course failed validation: {...}
myBCIT Schedule Exporter: Missing fields: ['dateStart', 'dateEnd']
→ Courses are found but missing required data
→ Date parsing might be failing
```

```
myBCIT Schedule Exporter: Skipping - column X is not a day column
→ Day-to-column mapping might be incorrect
→ Check the header row parsing
```

**ICS Generator Issues:**
```
myBCIT Schedule Exporter: ✗ Failed to create event for COMP 2170
→ Event creation is failing
→ Check the detailed error in createEvent logs
```

```
myBCIT Schedule Exporter: createEvent - Missing required fields
→ Courses passed validation but are missing fields needed for events
→ Data might be getting lost between parser and generator
```

## Common Issues and Solutions

### Issue 1: No Courses Found
**Symptom:** `Found 0 course anchor elements`

**Possible Causes:**
- The HTML structure uses different classes or selectors
- The schedule is not in grid format
- The table selector is wrong

**Solution:**
- Check if alternative selectors find anchors
- Inspect the HTML structure manually
- Update the selector in `parseGridSchedule()`

### Issue 2: Courses Found But Not Validated
**Symptom:** `Course failed validation` with missing fields

**Possible Causes:**
- Date parsing is failing (no `dateStart`/`dateEnd`)
- Time parsing is failing (no `timeStart`/`timeEnd`)
- Day mapping is incorrect (empty `days` array)

**Solution:**
- Check the `parseWeekDate()` function
- Verify the time format in `parseCourseAnchor()`
- Check day column mapping in `buildDayColumnMap()`

### Issue 3: Courses Validated But Events Not Created
**Symptom:** Courses pass validation but `Failed to create event`

**Possible Causes:**
- Date objects are invalid
- First occurrence calculation fails
- Time format is incorrect

**Solution:**
- Check that `dateStart` and `dateEnd` are valid Date objects
- Verify `days` array contains valid day codes (MO, TU, WE, etc.)
- Check `findFirstOccurrence()` logic

## Next Steps

After reviewing the console logs, you should be able to identify:

1. **Where courses are being lost** (parser, validator, or ICS generator)
2. **Why they're being lost** (missing fields, wrong format, etc.)
3. **Which specific courses are affected** (all courses, specific types, etc.)

Share the console output with me, and I can help pinpoint the exact issue and create a fix.

## Example Console Output

Here's what successful parsing looks like:

```
myBCIT Schedule Exporter: Found 15 course anchor elements
myBCIT Schedule Exporter: Parsed anchor: {courseCode: "COMP 2170", title: "Frontend Web Development 1", ...}
myBCIT Schedule Exporter: Column index 2 maps to day: MO
myBCIT Schedule Exporter: ✓ Course validated and added: COMP 2170
...
myBCIT Schedule Exporter: Found 15 courses before combining
myBCIT Schedule Exporter: Final course count after combining: 10
myBCIT Schedule Exporter: Generating ICS for 10 courses
myBCIT Schedule Exporter: Creating event for COMP 2170...
myBCIT Schedule Exporter: ✓ Event created for COMP 2170
...
myBCIT Schedule Exporter: Generated 10 events out of 10 courses
```

If you see different numbers at each stage, that tells you where the problem is!
