# BCITSchedDownload
A Chrome extension that exports your BCIT class schedule to Google Calendar or downloads it as an .ics file.

## Executive Summary
The myBCIT Schedule Exporter is a Chrome extension that bridges the gap between the rigid, read-only table view of the BCIT student portal and personal calendar apps. It injects export buttons directly into the "Student Detail Schedule" page, offering two options:

1. **Add to Google Calendar** (OAuth) - One-click integration that automatically adds your classes to Google Calendar
2. **Download .ics file** (Manual) - Download a calendar file to import into any calendar app (Google Calendar, Apple Calendar, Outlook, etc.)

It parses the raw HTML table to identify course codes, times, locations, and—crucially—date ranges, generating properly formatted calendar events with recurring rules for the entire term.

## Problem Statement
The Pain Point: Students logging into myBCIT can view their course times in a simple grid or list, but there is no native way to export this data.

The Consequence: Students must manually create recurring events in their phones for every single class, often leading to transcription errors (wrong room numbers, mixing up AM/PM) or missing start/end dates for the semester.

The Solution: A one-click extraction tool that scrapes the text directly from the myBCIT DOM and handles the complex logic of "recurring events" automatically.

## Features

- **Dual Export Options**: Choose between OAuth Google Calendar integration or manual .ics download
- **Flexible Export Modes**: 
  - **Term-long**: Creates recurring events for the entire term (for programs with fixed schedules)
  - **This week only**: Creates events only for the current week (for programs with weekly schedule changes)
- **Automatic Recurrence**: Handles complex schedules with different date ranges for different classes (term-long mode)
- **Privacy-First**: OAuth is opt-in; manual .ics export requires no authentication
- **Zero Server Storage**: All processing happens client-side; no data is sent to external servers (except Google Calendar API when using OAuth)

## Architecture & Scalability
This extension is architected as a **Client-Side Only** application. It does not require a backend (like Firebase or Supabase) to function at scale.

### Why this scales:
1.  **Distributed Processing**: parsing and logic happen on the user's machine, so 10,000 users = 10,000 computers doing the work, not one server.
2.  **Google Infrastructure**: The heavy lifting of storing events is handled by Google Calendar's massive infrastructure.
3.  **Cost Efficiency**: Zero hosting costs.
4.  **Privacy**: Timetables are sensitive data. By not having a backend database, we eliminate the risk of a mass data breach of student schedules.

### Limitations:
-   **API Quotas**: Google limits API calls per project (default 1M/day). If the extension goes viral (100k+ users), you may need to apply for a quota increase, but the architecture itself remains valid.
-   **Secrets in Client**: As a generic Chrome Extension pattern, the OAuth Client ID is public. This is standard for Implicit/PKCE flows in installed apps and is considered safe for this use case if scopes are restricted.

## User Stories

As a BCIT Student, I want to click a single button on my schedule page to automatically add all my classes to Google Calendar.

As a Privacy-Conscious User, I want to download a .ics file without signing in to any service.

As a Student with a complex schedule, I need the tool to understand that my "Monday" lab only runs from Jan 7th to March 12th, while my lecture runs until May, so I don't show up to empty classrooms.

As a User, I want the event title to include the Course Name (e.g., "COMP 1002") and the location to be in the "Location" field so I can click it for maps.

## Setup

### For Users
1. Install the extension from the Chrome Web Store (or load unpacked)
2. Navigate to your BCIT schedule page
3. Select your export mode:
   - **Term-long (recurring events)**: Use for programs with fixed schedules that don't change weekly
   - **This week only**: Use for programs with weekly schedule changes (room/time changes)
4. Choose your preferred export method:
   - **Add to Google Calendar**: Click the primary button and sign in with Google
   - **Download .ics file**: Click the secondary button to download

### For Developers
See `OAUTH_SETUP.md` for instructions on configuring Google OAuth for the "Add to Google Calendar" feature.

#### Extension Identity
- **Firefox Gecko ID**: `mybcit-schedule-exporter@bcitscheddownload`
  > **IMPORTANT:** This ID must never change. The Firefox OAuth redirect URI is derived directly from a SHA-1 hash of this ID. Changing the ID invalidates the registered OAuth redirect URI with Google.

