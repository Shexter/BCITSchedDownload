## Purpose

Defines how installable Chrome and Firefox artifacts are produced from the shared source
tree, and what a contributor has to do to run the extension locally on either browser.

## ADDED Requirements

### Requirement: One command builds both browser artifacts

A single build command SHALL produce an installable Chrome package and an installable
Firefox package from the same source tree. The build SHALL run on macOS, Linux and
Windows.

The build SHALL fail with a clear message rather than emitting an artifact that is
missing files or carries an unconfigured client ID.

#### Scenario: Build produces both artifacts

- **WHEN** a contributor runs the build command
- **THEN** a Chrome package and a Firefox package are written to the build output
  directory
- **AND** each contains every runtime file the manifest references

#### Scenario: Build runs on a non-Windows host

- **WHEN** the build command is run on macOS or Linux
- **THEN** it completes successfully without requiring PowerShell

#### Scenario: Build refuses an unconfigured client ID

- **WHEN** the build runs with the OAuth configuration file absent, or still holding the
  example placeholder value
- **THEN** the build fails with a message naming the file to create and the value to set
- **AND** no artifact is written

#### Scenario: Build output excludes non-runtime files

- **WHEN** a produced artifact is inspected
- **THEN** it contains no version-control metadata, no documentation-only files, no
  OpenSpec planning files, and no previously built archives

### Requirement: Artifacts pass each browser's validation

The Firefox artifact SHALL pass Firefox add-on linting with no errors. The Chrome
artifact SHALL load in Chrome with no manifest errors.

#### Scenario: Firefox artifact lints clean

- **WHEN** the Firefox artifact is linted with the Firefox add-on linter
- **THEN** it reports no errors
- **AND** any remaining warnings are recorded with a stated reason for accepting them

#### Scenario: Chrome artifact loads clean

- **WHEN** the Chrome artifact is loaded in Chrome
- **THEN** no manifest errors are reported

### Requirement: The extension has a stable identity on each browser

The extension SHALL keep a stable identity across builds and reinstalls on both
browsers, so that a maintainer's registered OAuth redirect URIs stay valid and existing
users keep their stored authorization.

The Chrome extension ID SHALL be unchanged by this work, so existing Chrome users are
unaffected.

#### Scenario: Firefox identity is stable across reinstalls

- **WHEN** the Firefox artifact is loaded, removed and loaded again
- **THEN** it reports the same extension identity each time
- **AND** its OAuth redirect URI is unchanged

#### Scenario: Chrome identity and stored authorization survive the change

- **WHEN** an existing Chrome user updates to the version produced by this change
- **THEN** the extension ID and OAuth redirect URI are unchanged
- **AND** the user's stored Google authorization is still honored, with no new consent
  prompt

### Requirement: Local development is documented for both browsers

Project documentation SHALL describe, for each browser, how to load the extension
locally for development and how to register that browser's OAuth redirect URI with
Google.

#### Scenario: A contributor sets up Firefox from the docs alone

- **WHEN** a contributor follows the documented Firefox setup steps
- **THEN** they can load the extension, find the redirect URI to register, and reach a
  working Google Calendar export without consulting the source

#### Scenario: A contributor sets up Chrome from the docs alone

- **WHEN** a contributor follows the documented Chrome setup steps
- **THEN** they can load the extension and reach a working Google Calendar export
