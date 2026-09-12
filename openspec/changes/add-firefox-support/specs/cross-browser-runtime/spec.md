## Purpose

Defines how the extension loads, executes and reaches browser APIs on both Chrome and
Firefox from a single shared source tree, so that a student on either browser gets
identical behavior and a maintainer never has to fix the same bug twice.

## ADDED Requirements

### Requirement: Single distributable source for both browsers

The extension SHALL be built from one source tree with one manifest that both Chrome
and Firefox accept. Browser-conditional behavior SHALL be resolved at runtime through
capability detection rather than by maintaining divergent copies of a file.

Schedule parsing, course-detail parsing and ICS generation SHALL remain
browser-agnostic and SHALL NOT contain any browser-conditional branching.

#### Scenario: Chrome loads the shared manifest

- **WHEN** the packaged extension is loaded as an unpacked extension in Chrome
- **THEN** it installs with no manifest errors
- **AND** the background context starts
- **AND** the content script runs on a BCIT schedule page

#### Scenario: Firefox loads the same shared manifest

- **WHEN** the same manifest and source files are loaded as a temporary add-on in
  Firefox 127 or later
- **THEN** it installs with no manifest errors
- **AND** the background context starts
- **AND** the content script runs on a BCIT schedule page

#### Scenario: Parsing logic has no browser branching

- **WHEN** the schedule parser, course-detail parser or ICS generator is inspected
- **THEN** none of them reference a browser-detection result or a browser-specific API

### Requirement: Background context starts on both browsers

The extension SHALL declare a background context that Chrome runs as a service worker
and that Firefox runs as an event page. Background code SHALL NOT depend on APIs
available in only one of those two execution environments.

#### Scenario: Chrome runs the background as a service worker

- **WHEN** the extension is installed in Chrome
- **THEN** the background context is registered as a service worker
- **AND** it responds to messages sent from the content script

#### Scenario: Firefox runs the background as an event page

- **WHEN** the extension is installed in Firefox
- **THEN** the background context starts as an event page, because Firefox does not
  implement service-worker backgrounds
- **AND** it responds to messages sent from the content script

#### Scenario: Background code avoids single-environment APIs

- **WHEN** the background context executes any of its message handlers
- **THEN** it uses no API that is unavailable in a Chrome service worker
- **AND** it uses no API that is unavailable in a Firefox event page

### Requirement: Browser API access uses promise semantics on both browsers

All extension-API calls SHALL be made through a namespace binding that yields
promise-returning APIs on both browsers. Extension-API calls SHALL NOT rely on the
callback-plus-last-error convention, which Chrome and Firefox do not implement
identically.

Firefox's `chrome` namespace is callback-only and returns `undefined` rather than a
promise, so any awaited `chrome.*` call is a latent failure and SHALL be treated as a
defect.

#### Scenario: Reading stored data resolves to a value on Firefox

- **WHEN** the extension reads a previously stored value from extension storage while
  running in Firefox
- **THEN** the call resolves to an object containing the stored value
- **AND** it does not resolve to `undefined`

#### Scenario: Reading stored data resolves to a value on Chrome

- **WHEN** the extension reads a previously stored value from extension storage while
  running in Chrome
- **THEN** the call resolves to an object containing the stored value

#### Scenario: A failed extension API call raises a catchable error

- **WHEN** an extension-API call fails on either browser
- **THEN** the failure surfaces as a rejected promise carrying a message
- **AND** the caller handles it without reading a last-error global

### Requirement: Extension context invalidation is detected on both browsers

When the extension has been reloaded, updated or disabled while a BCIT schedule page is
still open, the content script SHALL detect that its context is no longer valid and
SHALL tell the user to refresh the page, on both browsers.

#### Scenario: User acts on a stale page after the extension reloads

- **WHEN** the user triggers an export on a page whose extension context has been
  invalidated
- **THEN** the extension shows a message stating the context is invalid and the page
  must be refreshed
- **AND** it does not surface a raw browser error string

### Requirement: Host permissions are available before the content script acts

The extension SHALL require a Firefox version in which host permissions declared in the
manifest are presented at install time and granted on acceptance, so that the content
script runs on BCIT schedule pages without a separate manual grant.

Firefox versions before 127 did not grant Manifest V3 host permissions at install and
SHALL NOT be supported.

#### Scenario: Firefox install prompt requests site access

- **WHEN** the extension is installed on Firefox 127 or later
- **THEN** the install prompt lists access to the BCIT self-service site
- **AND** accepting the prompt grants that access

#### Scenario: Unsupported Firefox version is refused

- **WHEN** installation is attempted on a Firefox older than 127
- **THEN** the browser refuses the install rather than installing an extension whose
  content script would never run
