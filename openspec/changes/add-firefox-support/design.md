## Context

See `proposal.md` — Why. This section records only what an implementer needs in order to
follow the decisions below.

The extension is ~4,500 lines of vanilla JS at the repo root, no build step, no modules.
Content scripts are a flat file list in the manifest and share one global scope; that is
how `config.js` hands `GOOGLE_CLIENT_ID` to `google-calendar.js`. Preserve that. The
current Chrome-specific surface is small and enumerable:

| Concern | Sites |
| --- | --- |
| `chrome.*` namespace | `background.js`, `content.js`, `google-calendar.js` |
| Awaited `chrome.storage` (silently `undefined` on Firefox) | `google-calendar.js:168,190,209`, `content.js:342,357` |
| `sendMessage` callback + `runtime.lastError` | `google-calendar.js:58,241` |
| `launchWebAuthFlow` callback + `runtime.lastError` | `background.js:44` |
| `chromiumapp.org` construction | `google-calendar.js:70,83,109` |
| `chromiumapp.org` regex | `background.js:20`, `google-calendar.js:30` |
| Content-script blob download | `content.js:592` |

Three external constraints shape everything below:

1. Firefox does not implement `background.service_worker`
   ([bug 1573659](https://bugzil.la/1573659)) and uses an event page instead. From
   Firefox 121 the background page starts correctly even when `service_worker` is also
   present in the manifest.
2. Firefox's `chrome` namespace is callback-only and returns `undefined`; only
   `browser.*` returns promises. Chrome MV3's `chrome.*` returns a promise when the
   callback is omitted.
3. Firefox's `identity.getRedirectURL()` returns
   `https://<sha1-hash-of-extension-id>.extensions.allizom.org/`. The host is a *hash*
   of the ID, so unlike Chrome's `chromiumapp.org` it cannot be computed locally.

## Goals / Non-Goals

**Goals:**

- One manifest and one source tree, with runtime capability detection rather than
  build-time file swapping.
- Chrome behavior byte-for-byte unchanged: same extension ID, same redirect URI, same
  stored-token key, no forced re-consent.
- Failures diagnosable from the console alone — particularly OAuth, where the default
  failure mode is an opaque `redirect_uri_mismatch`.

**Non-Goals:**

- Introducing a bundler, module system or transpiler. The port must not become a
  rewrite.
- Adding a runtime dependency. `web-ext` is a dev dependency only; the shipped package
  stays dependency-free.
- A browser-detection abstraction layer. One binding and one boolean is the whole
  abstraction budget.

## Decisions

### D1. One manifest carrying both background keys

Declare both:

```json
"background": { "service_worker": "background.js", "scripts": ["background.js"] }
```

Chrome reads `service_worker` and ignores `scripts`; Firefox reads `scripts` and ignores
`service_worker`. This is Mozilla's own documented cross-browser recommendation.

Add alongside it:

```json
"browser_specific_settings": {
  "gecko": { "id": "<stable-id>", "strict_min_version": "127.0" }
}
```

Chrome ignores `browser_specific_settings` (it may log an "unrecognized manifest key"
warning, which is expected and harmless).

`gecko.id` is load-bearing, not boilerplate: the Firefox redirect URI derives from the
extension ID, so without a pinned ID every temporary install produces a *different*
redirect URI and OAuth can never be registered. Use an email-style ID — a UUID form
would also work, but the email form is readable in logs.

`strict_min_version: "127.0"` encodes a real behavioral cliff. Before Firefox 127, MV3
`host_permissions` were neither shown at install nor granted, so the content script
would never run on `bss.bcit.ca` and the extension would appear installed but dead.
Refusing to install is the honest outcome.

*Alternative rejected:* per-browser manifests generated at build time. It removes one
warning line in Chrome's console and adds a build step plus a class of
manifests-drifted-apart bugs. Not worth it at this size.

### D2. `ext = globalThis.browser ?? globalThis.chrome`, then promises everywhere

Declare the binding once per execution scope — in `utils.js` for the content-script
scope (all content scripts share one global, so a single `const` is visible to the rest)
and again at the top of `background.js`, which is a separate scope.

Firefox resolves this to `browser` (promises), Chrome to `chrome` (promises in MV3 when
the callback is omitted). Both sides then speak promises, so every call site converts to
`await` inside `try`/`catch`.

The consequence to watch: `runtime.lastError` does not fire on the promise path — errors
arrive as rejections. Every `lastError` check being deleted must be replaced by a
`catch`, not simply dropped. The existing user-facing error strings and the
cancellation-detection substrings (`canceled`, `denied`, `did not approve`,
`access_denied`) should be preserved as-is so behavior does not drift.

*Alternative rejected:* `webextension-polyfill`. It is the more standard answer and
would work, but it means vendoring a third-party file into a currently
dependency-free extension to solve a problem that one `??` solves. Revisit only if the
API surface grows well beyond `storage`/`runtime`/`identity`.

One asymmetry does **not** convert: `runtime.onMessage`. Firefox accepts a returned
promise; Chrome MV3 does not. Keep the existing `sendResponse` + `return true` form,
which both browsers support. This is the one place the callback style stays.

### D3. Ask the browser for the redirect URI; delete the constructed fallbacks

`background.js` calls `ext.identity.getRedirectURL()` and messages the value to the
content script, exactly as today. What changes is the failure path: the three
`https://${runtime.id}.chromiumapp.org/` fallbacks are **deleted**, not adapted.

On Firefox those fallbacks produce a plausible-looking but wrong URI, and Google answers
with `redirect_uri_mismatch` — a failure that points at Google's console rather than at
our code, and can absorb an afternoon. Failing loudly at the point of the actual problem
is strictly better than guessing.

Widen the normalization regex, which is only the fallback path when `new URL()` throws:

```js
const match = uri.match(/^(https:\/\/[^\/]+\.(?:chromiumapp\.org|extensions\.allizom\.org))\/?/);
```

The primary path stays `new URL(uri).origin + '/'`, which is already host-agnostic.

Extend the existing redirect-URI banner in `background.js` to name the running browser.
That log is the only practical way a maintainer discovers the Firefox URI, since it
cannot be derived from the ID.

### D4. Same OAuth client, two registered redirect URIs

One Google "Web application" client holds both `https://<id>.chromiumapp.org/` and
`https://<hash>.extensions.allizom.org/`. No second project, no second client ID, no
change to `config.js`'s shape.

The implicit flow (`response_type=token`) is retained. It carries no client secret,
which is the property that makes shipping the client ID in the package acceptable. Do
not migrate to an authorization-code flow as part of this change — that would require a
secret or a PKCE rework and is a separate decision.

Registering the Firefox URI is a manual console step by the maintainer. Tasks must call
it out as a human step and treat it as a blocker for end-to-end Firefox OAuth testing.

### D5. Verify the existing download path before replacing it

`content.js:592` creates a blob URL in the content-script sandbox and clicks an anchor.
This usually works in Firefox. It is not guaranteed, because the blob is owned by the
sandbox principal rather than the page.

Test first, then decide. If it works, change nothing. If it fails, the fallback is:
content script messages the ICS text to the background context, which creates the blob
and calls `downloads.download()` — viable on Firefox precisely because its background is
an event page with `URL.createObjectURL`, which a Chrome service worker lacks.

This means the fallback is Firefox-only and gated on `IS_FIREFOX`, and it adds the
`downloads` permission. That asymmetry is the reason to confirm the failure before
paying for it, rather than implementing both paths speculatively.

Independent of which path is used, `downloadICS` must stop calling `showImportHelpModal`
unconditionally — today a failed download still shows "find the downloaded file in your
Downloads folder", which the `ics-export` spec forbids.

### D6. Node build script replacing `package_extension.ps1`

A small `build.js` run via `node build.js`, producing `build/chrome.zip` and
`build/firefox.xpi` from one explicit allow-list of runtime files. An allow-list, not an
exclude-list: it is the only form that cannot accidentally ship `config.js` history,
`openspec/`, `.cursor/debug.log` or the stale `myBCIT_Schedule_Exporter_v2.zip`.

The build hard-fails when `config.js` is missing or still holds
`YOUR_CLIENT_ID_HERE`. Shipping a placeholder client ID produces an extension that
installs cleanly and fails only at the consent screen; that is worth a build error.

A `package.json` appears for the first time, carrying `web-ext` as a devDependency and
`build` / `lint:firefox` / `run:firefox` scripts. It declares no runtime dependencies.
Delete `package_extension.ps1`; it does not run on the maintainer's macOS machine.

## Risks / Trade-offs

- **The `chrome.*` → `ext.*` sweep misses a call site.** On Chrome nothing breaks, so a
  miss is invisible until a Firefox user hits it. → After the sweep, `grep -rn 'chrome\.'
  *.js` must return only comments. Make that an explicit task with a stated expected
  output, not a review note.

- **Chrome regression from the callback-to-promise conversion.** The rewrite touches the
  working Chrome OAuth path, which is the riskiest code in the repo and has no test
  suite. → Re-verify the full Chrome flow before starting Firefox work, so any breakage
  is attributable to the conversion rather than discovered tangled with Firefox issues.

- **Firefox OAuth is blocked on a manual Google Console step.** → Sequence it early:
  pin `gecko.id`, load once, read the logged URI, register it. Everything else in the
  Firefox track can proceed in parallel.

- **`strict_min_version: "127.0"` excludes older Firefox and all current Firefox ESR
  below 128.** → Accepted. Installing on an unsupported version yields an extension
  whose content script silently never runs, which generates worse bug reports than a
  refused install.

- **The unsigned XPI cannot be installed in release Firefox**, only loaded temporarily
  via `about:debugging`, and it disappears on browser restart. → Accepted and documented;
  signing is explicitly out of scope for this change.

- **Two blob-download paths if D5's fallback is needed**, diverging Chrome and Firefox in
  the one place they otherwise agree. → Only take the fallback on a confirmed failure,
  and keep it behind a single `IS_FIREFOX` branch in `downloadICS`.

## Migration Plan

Ordering matters mainly in that the shim lands before anything that depends on it, and
Chrome is re-verified before Firefox work begins.

1. Manifest keys and `gecko.id` — enables loading in Firefox at all.
2. API shim and promise conversion across all four files.
3. **Re-verify Chrome end-to-end.** Gate: Chrome must be fully working before Firefox
   work starts.
4. Redirect URI resolution and log; load in Firefox; register the URI with Google.
5. Firefox end-to-end verification, including the download path (D5).
6. Build script, `package.json`, `web-ext lint`, delete `package_extension.ps1`.
7. Documentation.

**Rollback:** every code change is confined to four files with no data-format or storage
changes, so `git revert` is sufficient. The stored-token key is unchanged, so a revert
leaves existing Chrome users authorized. The added Google redirect URI can be left
registered harmlessly.

## Open Questions

- Does the existing content-script blob download work in Firefox as written? Resolved by
  testing during step 5; both outcomes are specified in D5, so neither the specs nor the
  task breakdown depend on the answer.
- Exact `gecko.id` string. Any stable value works; it only needs to be chosen once and
  then never changed, since the Firefox redirect URI hashes from it.
