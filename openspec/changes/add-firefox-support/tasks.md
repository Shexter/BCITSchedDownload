Reference: `design.md` D1–D6 for the how, `specs/` for the acceptance criteria, and
`FIREFOX_PORT_RUNBOOK.md` (repo root) for the human-run tasks 2.5, 4.5 and 5.5.
There is no test suite; every verification step here is manual and in-browser.

**Human-blocked tasks are marked 👤** — they need the maintainer's Google Cloud Console
access and cannot be completed by an agent.

## 1. Manifest and extension identity

- [x] 1.1 In `manifest.json`, add `"scripts": ["background.js"]` alongside the existing
      `"service_worker"` key under `background` (D1).
- [x] 1.2 Add a `browser_specific_settings.gecko` block with
      `"id": "mybcit-schedule-exporter@bcitscheddownload"` and
      `"strict_min_version": "127.0"`. Record the chosen id in `README.md`; it must
      never change afterward, because the Firefox OAuth redirect URI hashes from it.
- [ ] 1.3 Verify Chrome still loads the extension unpacked with no manifest *errors*
      (an "unrecognized manifest key: browser_specific_settings" warning is expected —
      note it and move on).
- [ ] 1.4 Verify Firefox loads it via `about:debugging#/runtime/this-firefox` →
      Load Temporary Add-on → select `manifest.json`, with no manifest errors, and that
      the background event page appears in the Inspect view.

## 2. Browser API shim

- [x] 2.1 Add `const ext = globalThis.browser ?? globalThis.chrome;` at the top of
      `utils.js`, with a JSDoc block explaining why (Firefox's `chrome` namespace is
      callback-only and returns `undefined`). This one binding covers the whole
      content-script scope, which is shared across all content-script files.
- [x] 2.2 Add the same binding at the top of `background.js` — a separate execution
      scope that does not see `utils.js`.
- [x] 2.3 Also export an `IS_FIREFOX` boolean from `utils.js` for the two places that
      genuinely need to branch (the download fallback in task 6.3 and the browser name
      in logs and UI copy). Do not use it anywhere else.
- [x] 2.4 Replace every `chrome.` reference with `ext.` in `background.js`,
      `content.js` and `google-calendar.js`.
- [x] 2.5 Verify the sweep is complete: `node tools/check-browser-namespace.js` must
      exit 0. The checker already exists and currently reports **55 violations in 3
      files** — that output is the worklist for 2.4. It ignores comments and strings but
      deliberately does not ignore `${...}` template interpolations, which is where
      `google-calendar.js:109` hides. This is the gate for task group 2: a missed site is
      invisible on Chrome and only breaks for Firefox users. See
      `FIREFOX_PORT_RUNBOOK.md` — Task 2.5.

## 3. Callback-to-promise conversion

- [x] 3.1 Convert `getRedirectURI` in `google-calendar.js:43` to
      `await ext.runtime.sendMessage(...)` inside `try`/`catch`. Delete the
      `runtime.lastError` branch — it does not fire on the promise path.
- [x] 3.2 Convert `authenticate` in `google-calendar.js:230` the same way. Preserve the
      existing cancellation-detection substrings (`canceled`, `denied`,
      `did not approve`) and the existing user-facing error strings verbatim, so
      behavior does not drift.
- [x] 3.3 Convert `launchWebAuthFlow` in `background.js:44` to the promise form:
      `.then(...)` / `.catch(...)`, keeping the existing token-extraction and
      `error=` parsing logic unchanged.
- [x] 3.4 Leave the `runtime.onMessage` listener on `sendResponse` + `return true`.
      Do **not** convert it to a returned promise — Firefox accepts that form but
      Chrome MV3 does not (D2).
- [x] 3.5 Drop the no-op callback from `ext.storage.local.remove('google_calendar_token', () => {})`
      at `content.js:227`.
- [x] 3.6 Confirm the five awaited storage calls now resolve correctly:
      `google-calendar.js:168,190,209` and `content.js:342,357`.

## 4. Chrome regression gate

- [ ] 4.1 On a real BCIT schedule page in Chrome, run the full Google Calendar export
      end-to-end with an already-stored token. Events must appear in Google Calendar.
- [ ] 4.2 Clear the stored token, re-run, and confirm the consent screen appears and
      authorization completes.
- [ ] 4.3 Run the export and *deny* consent; confirm the "did not approve" message and
      the ICS-download fallback offer both still appear.
- [ ] 4.4 Download the `.ics` and confirm the import-help modal still appears.
- [ ] 4.5 **Gate: do not start task group 5 until 4.1–4.4 pass.** If Chrome broke, see
      `FIREFOX_PORT_RUNBOOK.md` — Task 4.5 for the symptom table and the bisect order.
      Commit once green; that is the rollback point the migration plan depends on. These paths worked
      before the conversion; verifying now keeps any breakage attributable to task
      group 3 rather than entangled with Firefox issues.

## 5. Browser-agnostic OAuth redirect URI

- [ ] 5.1 Delete the three constructed `https://${runtime.id}.chromiumapp.org/`
      fallbacks at `google-calendar.js:70`, `:83` and `:109`. Replace each with a thrown
      error carrying the existing "Extension context invalidated. Please refresh the
      page and try again." message. They must be removed, not adapted — on Firefox they
      produce a wrong-but-plausible URI (D3).
- [ ] 5.2 Widen the normalization regex in `google-calendar.js:30` and
      `background.js:20` to
      `/^(https:\/\/[^\/]+\.(?:chromiumapp\.org|extensions\.allizom\.org))\/?/`.
      Leave the primary `new URL(uri).origin + '/'` path alone; it is already
      host-agnostic.
- [ ] 5.3 Extend the redirect-URI banner in `background.js:26-34` to name the running
      browser and state which Google Cloud Console field the value goes in. This log is
      the only way to discover the Firefox URI, since it is a hash of the extension ID.
- [ ] 5.4 Load the extension in Firefox, trigger an export, and copy the logged redirect
      URI. Confirm it has the shape
      `https://<hash>.extensions.allizom.org/`.
- [ ] 5.5 👤 Full walkthrough in `FIREFOX_PORT_RUNBOOK.md` — Task 5.5.
      In Google Cloud Console → APIs & Services → Credentials → the **existing**
      OAuth 2.0 client, add that URI as a second Authorized Redirect URI. Do not create
      a new client or project. Leave the `chromiumapp.org` entry in place.
- [ ] 5.6 Confirm the Firefox redirect URI is stable: remove the temporary add-on,
      reload it, and check the logged URI is unchanged. If it changed, `gecko.id` is not
      being applied — fix that before continuing.

## 6. Firefox end-to-end verification

- [ ] 6.1 On a real BCIT schedule page in Firefox, confirm the content script injects
      its UI and the schedule parses — same course count and same times as Chrome
      produces for the same page.
- [ ] 6.2 Run the full Google Calendar export in Firefox: consent screen, token storage,
      events created. Then re-run and confirm the stored token is reused with no second
      consent prompt.
- [ ] 6.3 Test the `.ics` download in Firefox as currently written
      (`content.js:592`, content-script blob URL + anchor click). **If it works, change
      nothing and mark 6.4 not-needed.** If the file does not save, implement the D5
      fallback: message the ICS text to the background page, build the blob there, call
      `downloads.download()`, add the `downloads` permission, and gate the whole branch
      on `IS_FIREFOX`.
- [ ] 6.4 If 6.3 required the fallback, re-verify the Chrome download path is untouched.
- [ ] 6.5 Fix `downloadICS` so `showImportHelpModal` runs only on a confirmed successful
      download. Today a failed download still tells the user to look in their Downloads
      folder, which the `ics-export` spec forbids.
- [ ] 6.6 Audit the import-help modal copy in `showImportHelpModal` (`content.js:368`) for Chrome-specific
      instructions and branch on `IS_FIREFOX` where a step names a browser.
- [ ] 6.7 Confirm the "don't show again" preference persists in Firefox across a page
      reload — this exercises the awaited `storage.local` path from task 3.6.
- [ ] 6.8 Confirm the deny-consent path in Firefox shows the same message and the same
      ICS fallback offer as Chrome.

## 7. Build tooling

- [ ] 7.1 Add `package.json` with `web-ext` as the only devDependency and no runtime
      dependencies. Add `build`, `lint:firefox`, `run:firefox` and
      `check:namespace` scripts, and make `build` depend on `check:namespace` so a
      namespace regression can never reach an artifact.
- [ ] 7.2 Write `build.js` (plain Node, no deps) emitting `build/chrome.zip` and
      `build/firefox.xpi` from an explicit **allow-list** of runtime files. An
      allow-list, not an exclude-list — it is the only form that cannot accidentally
      ship `openspec/`, `.cursor/debug.log`, `.DS_Store` or the stale
      `myBCIT_Schedule_Exporter_v2.zip` (D6).
- [ ] 7.3 Make the build hard-fail when `config.js` is absent or still contains
      `YOUR_CLIENT_ID_HERE`, with a message naming the file to create and the value to
      set.
- [ ] 7.4 Verify `npx web-ext lint` reports zero errors. Record any remaining warnings
      and why each is acceptable.
- [ ] 7.5 Verify both artifacts install: `build/chrome.zip` unpacked in Chrome,
      `build/firefox.xpi` via `about:debugging` in Firefox.
- [ ] 7.6 Delete `package_extension.ps1`. Add `build/` and `node_modules/` to
      `.gitignore`.
- [ ] 7.7 Delete the checked-in `myBCIT_Schedule_Exporter_v2.zip`; it is now a build
      output.

## 8. Documentation

- [ ] 8.1 Update `README.md` with Firefox install steps (`about:debugging` → Load
      Temporary Add-on → select `manifest.json`), the supported-version floor of
      Firefox 127+, and the note that a temporary add-on disappears on browser restart.
- [ ] 8.2 Update `OAUTH_SETUP.md` to cover both redirect URIs on one client, and how to
      find the Firefox one from the background console log. State explicitly that the
      Firefox URI cannot be derived from the extension ID and must be read from the log.
- [ ] 8.3 Replace the `package_extension.ps1` references in the docs with the new
      `npm run build`.
- [ ] 8.4 Note in `README.md` that the XPI is unsigned and therefore temporary-load
      only, and that Mozilla signing / AMO listing is deliberately out of scope for
      this change.
