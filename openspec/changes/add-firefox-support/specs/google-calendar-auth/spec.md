## Purpose

Defines how the extension obtains a Google Calendar access token on either browser,
including how the OAuth redirect URI is resolved for each browser's extension identity
scheme and how a maintainer discovers the URI they must register with Google.

## ADDED Requirements

### Requirement: Redirect URI is obtained from the browser, never constructed

The extension SHALL obtain its OAuth redirect URI by asking the browser's identity API
for it. The extension SHALL NOT construct a redirect URI from the extension ID.

Chrome's redirect host embeds the extension ID directly, but Firefox's embeds a hash of
it that cannot be derived locally. A constructed URI is therefore correct only on Chrome
and silently wrong on Firefox, producing an opaque `redirect_uri_mismatch` from Google
rather than a diagnosable failure.

#### Scenario: Chrome yields its extension-scheme redirect URI

- **WHEN** the redirect URI is resolved while running in Chrome
- **THEN** the value returned by the browser's identity API is used verbatim, subject
  only to normalization

#### Scenario: Firefox yields its extension-scheme redirect URI

- **WHEN** the redirect URI is resolved while running in Firefox
- **THEN** the value returned by the browser's identity API is used verbatim, subject
  only to normalization
- **AND** no value is derived from the extension ID

#### Scenario: Identity API is unavailable

- **WHEN** the redirect URI cannot be obtained from the browser
- **THEN** authentication fails with a message telling the user to refresh the page and
  try again
- **AND** no fabricated redirect URI is sent to Google

### Requirement: Redirect URI normalization preserves both browsers' hosts

Before use, a resolved redirect URI SHALL be normalized to its origin with a single
trailing slash, discarding any path or query component. Normalization SHALL preserve
Chrome's and Firefox's redirect hosts unchanged.

#### Scenario: A Chrome redirect URI normalizes to its origin

- **WHEN** a Chrome-issued redirect URI carrying an extra path or query component is
  normalized
- **THEN** the result is the origin followed by a single trailing slash
- **AND** the host is unchanged

#### Scenario: A Firefox redirect URI normalizes to its origin

- **WHEN** a Firefox-issued redirect URI carrying an extra path or query component is
  normalized
- **THEN** the result is the origin followed by a single trailing slash
- **AND** the host is unchanged

#### Scenario: An unrecognized host is passed through rather than rewritten

- **WHEN** normalization encounters a redirect URI whose host matches neither browser's
  known scheme
- **THEN** the origin is still returned with a trailing slash
- **AND** the host is not replaced with a guessed value

### Requirement: The redirect URI to register is discoverable by the maintainer

On resolving its redirect URI, the extension SHALL log the running browser, the
extension ID and the exact normalized redirect URI, so a maintainer can copy the value
into the Google Cloud Console without guessing it.

#### Scenario: Maintainer reads the URI to register from the log

- **WHEN** an authentication attempt begins on either browser
- **THEN** the background context logs the normalized redirect URI in a form that can be
  copied directly into Google's Authorized Redirect URIs field
- **AND** the log states which browser the value belongs to

### Requirement: A single Google OAuth client serves both browsers

The extension SHALL use one Google OAuth client ID across both browsers, with each
browser's redirect URI registered against that same client. A second client ID or
project SHALL NOT be required.

The client secret SHALL NOT be present anywhere in the shipped package on either
browser.

#### Scenario: Both browsers authenticate against one client ID

- **WHEN** a user authenticates on Chrome and another user authenticates on Firefox
- **THEN** both flows use the same configured Google client ID
- **AND** both succeed, provided both redirect URIs are registered on that client

#### Scenario: An unregistered redirect URI fails diagnosably

- **WHEN** a user authenticates on a browser whose redirect URI has not been registered
  with Google
- **THEN** the extension surfaces a message identifying the redirect URI that must be
  registered
- **AND** the message is not a bare `redirect_uri_mismatch`

#### Scenario: The package contains no client secret

- **WHEN** either the Chrome or the Firefox build artifact is inspected
- **THEN** it contains no Google OAuth client secret

### Requirement: The authorization flow behaves identically on both browsers

The extension SHALL launch the interactive authorization flow through the browser's
identity API, extract the access token from the returned redirect URL, and persist it
for reuse. Success, denial, cancellation and failure SHALL be reported the same way on
both browsers.

#### Scenario: User approves access

- **WHEN** the user completes the Google consent screen on either browser
- **THEN** the access token is extracted from the returned redirect URL and stored
- **AND** the export to Google Calendar proceeds

#### Scenario: User denies or cancels

- **WHEN** the user dismisses or denies the consent screen on either browser
- **THEN** the extension reports that access was not approved
- **AND** it offers the ICS download as an alternative
- **AND** no token is stored

#### Scenario: The redirect returns no token

- **WHEN** the flow completes but the returned URL carries no access token
- **THEN** the extension reports an authentication failure
- **AND** no token is stored

#### Scenario: A stored token is reused

- **WHEN** a user who has previously authorized exports again on the same browser
- **THEN** the stored token is used without showing the consent screen again

#### Scenario: A rejected token is discarded

- **WHEN** Google rejects the stored token as expired or invalid
- **THEN** the stored token is cleared on both browsers
- **AND** the user is able to re-authorize
