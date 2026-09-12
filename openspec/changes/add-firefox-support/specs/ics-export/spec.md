## Purpose

Defines how a generated calendar file reaches the user's disk on both browsers, so that
the download path — the extension's fallback whenever Google Calendar export is
unavailable or declined — is never itself a dead end.

## ADDED Requirements

### Requirement: The calendar file downloads on both browsers

Triggering the download SHALL save a calendar file to the user's device on both Chrome
and Firefox, with identical file content and an identical filename convention.

The download path is the fallback offered whenever Google Calendar export fails or is
declined, so it SHALL NOT itself depend on Google authorization.

#### Scenario: Download succeeds on Chrome

- **WHEN** the user triggers the calendar-file download in Chrome
- **THEN** a calendar file is saved to the user's device
- **AND** its name follows the schedule-plus-date convention

#### Scenario: Download succeeds on Firefox

- **WHEN** the user triggers the calendar-file download in Firefox
- **THEN** a calendar file is saved to the user's device
- **AND** its name follows the schedule-plus-date convention
- **AND** its content is byte-identical to what Chrome produces for the same schedule

#### Scenario: Download works without Google authorization

- **WHEN** the user has never authorized Google Calendar access, or has just declined it
- **THEN** the calendar-file download still succeeds on both browsers

### Requirement: Download failure is surfaced, never silent

If the calendar file cannot be delivered to the user, the extension SHALL report the
failure. It SHALL NOT report success, and SHALL NOT proceed to post-download guidance,
when no file was saved.

#### Scenario: Delivery is blocked by the browser

- **WHEN** the browser refuses the download
- **THEN** the extension reports that the download did not complete
- **AND** the post-download import instructions are not shown

#### Scenario: Delivery succeeds

- **WHEN** the calendar file is saved successfully
- **THEN** the post-download import instructions are shown

### Requirement: Post-download guidance matches the running browser

After a successful download, the extension SHALL show instructions for importing the
calendar file. Any instruction that names a browser SHALL name the browser the user is
actually running.

The user's preference to suppress these instructions SHALL persist across sessions on
both browsers.

#### Scenario: Instructions are shown on Firefox

- **WHEN** the import instructions are shown to a Firefox user
- **THEN** any browser-specific step describes Firefox
- **AND** no step instructs the user to use Chrome

#### Scenario: Suppression preference persists on Firefox

- **WHEN** a Firefox user chooses not to see the import instructions again, then reloads
  the schedule page and downloads once more
- **THEN** the instructions are not shown
