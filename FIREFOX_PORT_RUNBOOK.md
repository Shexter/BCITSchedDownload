# Firefox Port Runbook

Companion to `openspec/changes/add-firefox-support/`. That change tells agents **what**
to build. This tells **you** how to run the three tasks that need a human, how to tell
whether they passed, and what to do when they don't.

Covers:

- [Task 2.5 — the namespace sweep gate](#task-25--namespace-sweep-gate)
- [Task 4.5 — the Chrome regression gate](#task-45--chrome-regression-gate) (including
  what to do when Chrome breaks)
- [Task 5.5 — registering the Firefox redirect URI](#task-55--register-the-firefox-redirect-uri)

---

## Task 2.5 — Namespace sweep gate

### Why this one is dangerous

Every other bug in this port announces itself. This one doesn't.

Chrome's `chrome.storage.local.get(key)` returns a promise. Firefox's returns
`undefined` — its `chrome` namespace is callback-only, and only `browser.*` is
promise-based. So a single missed call site behaves like this:

```js
const result = await chrome.storage.local.get(KEY);  // Firefox: undefined
return result[KEY];                                   // TypeError, three frames away
```

On Chrome it is correct. On Firefox it throws somewhere that doesn't obviously point
back at the real cause. You will not catch this by testing in Chrome, and you may not
catch it by testing in Firefox either, because the broken path might be the
token-refresh branch you don't exercise for another month.

There are **55 such sites** in the current code across three files. A manual grep run
once, by a tired person or a distracted agent, is not a good enough gate.

### The fix — automated, already built

`tools/check-browser-namespace.js` enforces the invariant:

> In executable code, the identifiers `chrome` and `browser` may appear **only** as
> `globalThis.chrome` / `globalThis.browser` — the shim declaration itself. Everything
> else must go through `ext`.

```bash
node tools/check-browser-namespace.js
```

It is a real parser, not a grep. It ignores mentions in comments and string literals,
and — the part that matters — it does **not** ignore `${...}` interpolations inside
template literals, because that is executable code. One of the 55 real violations lives
exactly there:

```js
return `https://${chrome.runtime.id}.chromiumapp.org/`;   // google-calendar.js:109
```

A comment-and-string stripper would call that a string and wave it through.

### Running it

Right now, against the unported code, it should report **55 violations in 3 files**:

```
✗ browser-namespace: 55 violation(s) in 3 file(s)

  background.js
       7:1   `chrome`  chrome.runtime.onMessage.addListener(...
  ...
```

That output is your worklist for tasks 2.4 and 3.x — file, line, column, and the source
line. Work top to bottom. When the sweep is done:

```
✓ browser-namespace: clean (9 files scanned)
```

Exit code is 0 on clean, 1 on violations, so it drops straight into a build step or a
pre-commit hook.

### Debugging the checker itself

It's the gate, so it needs to be trustworthy in both directions.

**If it reports something you believe is fine.** Check which of these it actually is:

| Looks like | Actually |
| --- | --- |
| A mention in a `//` or `/* */` comment | Ignored. If it's reported, it isn't a comment — check for an unterminated block comment above it. |
| A word inside a quoted string | Ignored. If reported, check for an unescaped quote earlier in the file. |
| `chromiumapp.org` | Never matches. The check is word-boundaried, so `chrome` ≠ `chromium…`. |
| Inside a `` `${...}` `` | **Correctly reported.** That is live code. |

**If it reports nothing but Firefox still misbehaves.** The checker only enforces the
namespace, not the semantics. It cannot see that you kept a `runtime.lastError` check
that will never fire, or that you left a callback where a promise is now expected. It
proves task 2.4 is complete; it says nothing about task group 3. If Firefox is failing
with the namespace clean, jump to the promise-conversion symptoms in task 3.

**Known limitation.** The scanner does not track regex literals, so a regex containing
the literal word `chrome` or `browser` would be a false positive. None exists today and
none is planned. If one appears, extend the scanner rather than adding a suppression
comment — a suppression mechanism on a gate this important is a way to lose the gate.

### After it passes

A green check is necessary, not sufficient. It means every call site now goes through
`ext`. Next you still need task 3 to make those call sites promise-shaped, and task 4
to prove Chrome survived. Do not treat green here as permission to skip task 4.

Wire it in permanently when you get to task 7.1:

```json
"scripts": {
  "check:namespace": "node tools/check-browser-namespace.js",
  "build": "npm run check:namespace && node build.js"
}
```

Making `build` depend on it means a regression can't reach an artifact.

---

## Task 4.5 — Chrome regression gate

### What this gate is for

Task group 3 rewrites the OAuth path. That is the riskiest code in the repo: no tests,
external dependency, and a failure mode (`redirect_uri_mismatch`) that points at Google's
console rather than at your code.

If you start Firefox work with Chrome quietly broken, every subsequent failure has two
candidate causes and you won't know which you're chasing. The gate exists to collapse
that ambiguity, not to be thorough for its own sake.

### Running it

On a real BCIT schedule page in Chrome — `bss.bcit.ca/.../P_ValGoToCrseSchd` or `.../P_CrseSchd` — with
DevTools open on both the page console and the service worker console
(`chrome://extensions` → your extension → "service worker"):

| # | Check | Pass |
| --- | --- | --- |
| 4.1 | Export to Google Calendar with a token already stored | Events appear in Google Calendar, no consent screen |
| 4.2 | Clear stored token, export again | Consent screen appears, authorization completes, events appear |
| 4.3 | Export and **deny** consent | "did not approve" message, ICS fallback offered, no token stored |
| 4.4 | Download the `.ics` | File saves, import-help modal appears |

To clear the stored token for 4.2, in the service worker console:

```js
await chrome.storage.local.remove('google_calendar_token');
```

Note that's `chrome.` — you're typing into DevTools, not into shipped code, so the
namespace rule doesn't apply. Use `ext.` if you'd rather; both work in Chrome.

### If Chrome breaks — what to do

**First: do not start Firefox work.** The whole point of the gate is that you're now
debugging one variable instead of two.

**Second: confirm it's actually a regression.** Stash your changes and re-run the failing
check against the pre-port code:

```bash
git stash
# reload the extension in chrome://extensions, re-test
git stash pop
```

If it fails on the stashed version too, it was already broken and it's not yours. Most
likely cause: an expired OAuth token or a BCIT page-structure change. Fix or note it
separately; don't let it block the port.

**Third: match the symptom.** Nearly every regression at this stage comes from one of
four things, all introduced by the callback-to-promise conversion.

| Symptom | Cause | Fix |
| --- | --- | --- |
| Silent failure, nothing in the console, button appears dead | An error is being thrown inside a `.then()` with no `.catch()`, or an `await` with no `try` | Every converted call site needs a `catch`. Deleting a `runtime.lastError` branch without replacing it with a `catch` deletes the error handling. |
| `Cannot read properties of undefined` after an `await` | The call resolved to `undefined` | You converted the call but left a callback argument on it. A call with a callback returns `undefined` in Chrome MV3 too. |
| "No response from background script" | `onMessage` was converted to return a promise | Revert it. Firefox accepts a returned promise; **Chrome MV3 does not**. This listener stays on `sendResponse` + `return true` (task 3.4). |
| Consent screen appears when it shouldn't | Token read is failing, so it looks unauthenticated | Check `google-calendar.js:168`. Log the raw result before indexing it. |

**Fourth: bisect by hunk, not by file.** Task 3 has five sub-tasks across three files.
Revert them one at a time — 3.5 first (smallest), then 3.3, 3.1, 3.2 — reloading and
re-testing after each. Reverting all of task 3 at once tells you only that task 3 is
implicated, which you already knew.

Useful narrowing question: **does 4.4 (ICS download) also fail?** That path never touches
OAuth. If 4.4 fails too, the problem is in the shim (task 2), not in the promise
conversion (task 3), and you're looking in the wrong file.

**Fifth: check the service worker is even alive.** Chrome MV3 service workers idle out.
A dead worker looks exactly like a broken message handler. `chrome://extensions` will
show "service worker (inactive)" — click it to wake it, then re-test. If it says
"Errored", the error is in the worker's top-level code: most likely the shim line
you added in task 2.2.

### After the gate passes

Commit before touching Firefox:

```bash
git add -A && git commit -m "Convert extension API calls to shared promise-based namespace"
```

This gives you a known-good rollback point where Chrome definitively works. Everything
from task 5 onward can then be reverted without putting Chrome's working state at risk —
which is the guarantee the migration plan's rollback story depends on.

Re-run this whole gate once more at the very end, after task 7. The build script changes
which files ship, and an allow-list with a missing entry produces an extension that
loads and then fails in an unrelated-looking way.

---

## Task 5.5 — Register the Firefox redirect URI

This is the only step that genuinely can't be automated: it needs your Google Cloud
Console access.

### Understanding the problem first

Chrome's redirect URI embeds the extension ID directly:

```
https://<extension-id>.chromiumapp.org/
```

Firefox's embeds a **SHA-1 hash** of the extension ID:

```
https://<40-hex-char-hash>.extensions.allizom.org/
```

You cannot compute the Firefox one. Not from the ID, not from anything on your machine.
The only way to obtain it is to run the extension and read what
`identity.getRedirectURL()` returns. This is why task 5.1 deletes the constructed
fallbacks rather than adapting them — there is nothing correct to adapt them to.

It also means **`gecko.id` must be pinned before you do this** (task 1.2). Without it,
Firefox assigns a random ID on every temporary load, the hash changes every time, and
whatever you register goes stale within minutes.

### Step 1 — Get the URI

1. Firefox → `about:debugging#/runtime/this-firefox`
2. **Load Temporary Add-on…** → select `manifest.json` in the repo root
   (the manifest file itself, not the folder)
3. Click **Inspect** next to the extension. This opens the background event page's
   console — a different console from the page's, and the one the banner logs to.
4. Go to a BCIT schedule page and click the extension's export button. That triggers the
   redirect-URI resolution.
5. In the Inspect console you'll see the banner from `background.js`:

```
==================================================
[BCIT Exporter] Browser: Firefox
[BCIT Exporter] Extension ID: mybcit-schedule-exporter@bcitscheddownload
[BCIT Exporter] Redirect URI (normalized): https://a1b2c3....extensions.allizom.org/
[BCIT Exporter] Add this EXACT URI to Google Cloud Console
==================================================
```

6. Copy the redirect URI. **Including the trailing slash.** Google does exact string
   matching; a missing slash is a mismatch.

If the banner doesn't appear, see [debugging](#debugging-task-55) below.

### Step 2 — Register it

1. [console.cloud.google.com](https://console.cloud.google.com) → select the project
   holding your **existing** OAuth client, the one whose ID is in `config.js`
2. **APIs & Services → Credentials**
3. Under *OAuth 2.0 Client IDs*, click your existing client — **do not create a new
   one.** One client holds both browsers' URIs. A second client means a second client ID,
   a second thing to configure, and a second thing to keep in sync.
4. Under **Authorized redirect URIs**, click **+ ADD URI**
5. Paste the Firefox URI. Leave the existing `chromiumapp.org` entry alone — removing it
   breaks every current Chrome user.
6. **SAVE**

You should end up with two entries:

```
https://<chrome-extension-id>.chromiumapp.org/
https://<firefox-hash>.extensions.allizom.org/
```

### Step 3 — Wait, then verify

Google's changes can take a few minutes to propagate, occasionally longer. If it fails
immediately after saving, wait five minutes before assuming it's wrong.

Then re-run the export in Firefox. The consent screen should appear and complete.

### Step 4 — Confirm the URI is stable (task 5.6)

This is the check people skip and regret.

1. In `about:debugging`, **Remove** the temporary add-on
2. Load it again
3. Trigger the export and read the banner

The redirect URI must be **identical**. If it changed, `gecko.id` isn't taking effect —
fix that now. Everything you just registered is worthless if the URI is regenerated per
load, and you'll rediscover this later at a much worse moment.

### Debugging task 5.5

**No banner in the Inspect console.**
Check you're in the *background event page* console, not the page console — they're
separate. Then confirm the extension actually loaded (task 1.4) and that the content
script is running on the page (task 6.1). If the content script never ran, nothing ever
asked for a redirect URI. Also check the console's filter isn't hiding logs, and that
"Persist Logs" is on — the event page can unload and clear the console.

**`redirect_uri_mismatch` from Google.**
The error page includes the URI that was actually sent — Google shows it. Compare it
character by character against what's registered. In order of likelihood:

1. Missing or extra trailing slash
2. You registered under the wrong OAuth client, or in the wrong Google project
3. Registered as an *Authorized JavaScript origin* instead of an *Authorized redirect
   URI* — they're different fields on the same page and it's an easy misclick
4. Changes haven't propagated yet — wait five minutes
5. `gecko.id` isn't pinned, so the URI has already changed since you registered it

**`redirect_uri_mismatch` where the sent URI is a `chromiumapp.org` address, in Firefox.**
Task 5.1 wasn't completed. One of the three constructed fallbacks in `google-calendar.js`
is still live and is manufacturing a Chrome-shaped URI on Firefox. Delete it.

**"This app is blocked" or an unverified-app warning.**
Unrelated to the port — that's your OAuth consent screen's publishing status. If the app
is in Testing mode, your Google account must be listed under **Test users** on the OAuth
consent screen page.

**Consent completes but no token arrives.**
The flow reached Google and came back, so the redirect URI is correct. The problem is
token extraction — check that `response_type=token` is still in the auth URL, and that
the fragment parsing in `background.js` survived the promise conversion.

**Works on Firefox, now broken on Chrome.**
You edited the `chromiumapp.org` entry instead of adding a second one. Re-add it. This is
the argument for verifying both browsers after touching the console, not just the one you
were working on.

### After task 5.5

Record the Firefox redirect URI somewhere durable — a comment in `OAUTH_SETUP.md` is
fine. It's derived from `gecko.id`, so it will never change unless someone changes that
ID, and having it written down turns a future mismatch into a five-second diff instead of
a re-derivation.

Then note the constraint plainly in `OAUTH_SETUP.md` (task 8.2): **`gecko.id` must never
change.** Changing it silently invalidates the registered redirect URI, and the resulting
failure surfaces as a Google console error with no obvious connection to a manifest edit.
That is the single worst trap this port leaves behind, and one sentence in the docs
defuses it.
