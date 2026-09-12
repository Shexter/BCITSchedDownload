## Why

The extension is Chrome-only. Firefox students at BCIT cannot use it at all, and the
blockers are not conceptual — Firefox has supported Manifest V3, `identity`, `storage`
and content scripts for several releases. The gap is four concrete incompatibilities in
our code, only one of which is externally visible (a Google OAuth redirect URI on a
different domain).

Porting now, rather than after further feature work, keeps the port to a single
mechanical pass. Every feature added to the Chrome-only codebase first is a feature that
has to be ported twice.

## What Changes

- **Dual-target manifest.** One `manifest.json` serves both browsers: `background`
  declares `service_worker` (read by Chrome) and `scripts` (read by Firefox), and a new
  `browser_specific_settings.gecko` block pins a stable extension ID and a
  `strict_min_version` of `127.0`.
- **Browser API shim.** A single `ext = globalThis.browser ?? globalThis.chrome`
  binding replaces direct `chrome.*` access across all scripts. This is a correctness
  fix, not cosmetics: Firefox's `chrome` namespace is callback-only and returns
  `undefined`, so the existing `await chrome.storage.local.get(...)` calls silently
  resolve to `undefined` and then throw on property access.
- **Callback-to-promise conversion.** The `runtime.sendMessage` and
  `identity.launchWebAuthFlow` call sites move off the `callback` + `runtime.lastError`
  pattern onto promises with `try`/`catch`, which is the only form both browsers share.
- **Browser-agnostic OAuth redirect URI.** The redirect URI becomes whatever
  `identity.getRedirectURL()` returns, on both browsers. The hardcoded
  `https://<id>.chromiumapp.org/` *construction* fallbacks are removed — they produce a
  wrong value on Firefox, whose redirect host is a hash of the extension ID rather than
  the ID itself, and so cannot be derived locally.
- **Verified ICS download path on Firefox**, with a background-page download fallback
  if the content-script blob-URL anchor proves unreliable under Firefox's sandbox
  principal.
- **Cross-platform build tooling.** A Node-based build replaces
  `package_extension.ps1` (PowerShell, unusable on the maintainer's macOS machine) and
  emits both a Chrome `.zip` and a Firefox `.xpi` from the shared source.
- **Docs**: `README.md` and `OAUTH_SETUP.md` gain Firefox install and OAuth-registration
  instructions.

Not breaking for existing Chrome users: the same extension ID, the same
`chromiumapp.org` redirect URI, and the same stored-token key are all preserved.

## Capabilities

### New Capabilities

- `cross-browser-runtime`: How the extension loads and talks to browser APIs on both
  Chrome and Firefox — manifest targeting, background execution context, the API
  namespace shim and its promise semantics, extension-context-invalidation detection,
  and host-permission grant behavior.
- `google-calendar-auth`: Browser-agnostic resolution of the OAuth redirect URI, the
  `launchWebAuthFlow` exchange, access-token storage, and the error and cancellation
  paths — including surfacing the redirect URI a maintainer must register with Google.
- `ics-export`: Delivering the generated `.ics` file to the user's disk reliably on both
  browsers, including the fallback path when a content-script blob URL is refused.
- `extension-packaging`: Producing installable, validated Chrome and Firefox artifacts
  from the shared source tree on any host OS, and the local development loop for each
  browser.

### Modified Capabilities

None. This is the first OpenSpec change in the repo; `openspec/specs/` is empty, so
every capability above is introduced rather than modified.

## Impact

**Code**
- `manifest.json` — background keys, `browser_specific_settings`
- `background.js` — API shim, promise-based `launchWebAuthFlow`, redirect URI logging
- `google-calendar.js` — API shim, redirect URI resolution, removal of the
  `chromiumapp.org` construction fallbacks, widened normalization regex
- `content.js` — API shim, `storage.local` promise calls, ICS download path
- `utils.js` — hosts the shared `ext` binding for the content-script scope

**Not touched**: `parser.js`, `course-detail-parser.js`, `course-detail-fetcher.js`,
`ics-generator.js`, `styles.css`. The scraping and ICS-generation logic is
browser-agnostic already and must remain a single shared source of truth.

**External / infrastructure**
- Google Cloud Console: one additional Authorized Redirect URI on the *existing* OAuth
  client. No second project and no second client ID.
- New dev dependency on `web-ext` for linting, running and packaging. No new *runtime*
  dependencies — the shipped extension stays dependency-free vanilla JS.
- `package_extension.ps1` is replaced.

**Out of scope**
- Mozilla signing and AMO listing submission. The build produces an unsigned XPI
  suitable for `about:debugging` and for later signing; wiring up `web-ext sign`, AMO
  API credentials and listing metadata is deliberately deferred.
- Safari, or any third target.
