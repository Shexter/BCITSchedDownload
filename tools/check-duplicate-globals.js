#!/usr/bin/env node
/**
 * Guard for the shared-global-scope invariant across content scripts.
 *
 * manifest.json's `content_scripts[].js` files are loaded as plain <script> tags into
 * ONE shared global scope (classic-script semantics, not ES modules). If two of those
 * files each declare a top-level `function` or `const`/`let` with the same name, the
 * one loaded last silently wins for the rest of the page's lifetime - with no error,
 * no warning, just whichever definition happened to load second overwriting the first
 * everywhere it's called, including from a THIRD file that expected the other one.
 *
 * This bit the codebase for real: utils.js and course-detail-parser.js both declared
 * `function parseDaysString`, and since course-detail-parser.js loads after utils.js,
 * its weaker version (no comma-separated day support) silently shadowed utils.js's
 * version for the whole page - including inside parser.js's extractCourseData, which
 * was written expecting utils.js's more capable implementation.
 *
 * Scope: only the files actually listed in manifest.json's content_scripts (which is
 * the authoritative source of "what shares one scope"), not every shipped .js file -
 * background.js is a separate realm (background.service_worker) and is correctly
 * exempt. A content script file that isn't present on disk (e.g. the gitignored,
 * developer-supplied config.js) is skipped rather than failing the build.
 *
 * Usage: node tools/check-duplicate-globals.js
 * Exit code 0 = clean, 1 = violations found.
 */

const fs = require('fs');
const path = require('path');
const { blankNonCodeOpaqueTemplates } = require('./lib/blank-non-code');

const ROOT = path.resolve(__dirname, '..');

/** @returns {string[]} repo-root-relative content script filenames from manifest.json */
function getSharedScopeFiles() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const files = [];
  for (const entry of manifest.content_scripts || []) {
    for (const js of entry.js || []) {
      if (!files.includes(js)) files.push(js);
    }
  }
  return files;
}

/**
 * Find top-level `function <name>(` and `const|let <name> =` declarations, i.e. only
 * ones sitting at brace-depth 0. This is a line-anchored regex scan over the
 * comment/string-blanked source, not a real parser - consistent with the sibling
 * check-browser-namespace.js guard. `var` is intentionally out of scope (unused today).
 * @param {string} file absolute path
 * @returns {Array<{name: string, line: number}>}
 */
function findTopLevelDeclarations(file) {
  const src = fs.readFileSync(file, 'utf8');
  const code = blankNonCodeOpaqueTemplates(src);
  const declarations = [];

  let depth = 0;
  let atStatementStart = true; // start of file counts as a statement boundary

  for (let i = 0; i < code.length; i++) {
    const c = code[i];

    if (c === '{') { depth++; atStatementStart = true; continue; }
    if (c === '}') { depth = Math.max(0, depth - 1); atStatementStart = true; continue; }
    if (c === ';' || c === '\n') { atStatementStart = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { continue; } // whitespace never changes state

    // First non-whitespace character since the last statement boundary: test exactly
    // once here, so a long run of blanked-comment spaces before it can't cause the
    // same declaration to be matched once per space character it was blanked into.
    if (depth === 0 && atStatementStart) {
      const rest = code.slice(i);
      const fnMatch = rest.match(/^function\s+([A-Za-z_$][\w$]*)\s*\(/);
      const varMatch = !fnMatch && rest.match(/^(?:const|let)\s+([A-Za-z_$][\w$]*)\b/);
      const match = fnMatch || varMatch;
      if (match) {
        const upto = code.slice(0, i + match[0].indexOf(match[1]));
        const line = upto.split('\n').length;
        declarations.push({ name: match[1], line });
      }
    }
    atStatementStart = false;
  }

  return declarations;
}

const sharedScopeFiles = getSharedScopeFiles();
/** @type {Map<string, Array<{file: string, line: number}>>} */
const byName = new Map();
let scannedCount = 0;

for (const relPath of sharedScopeFiles) {
  const absPath = path.join(ROOT, relPath);
  if (!fs.existsSync(absPath)) {
    console.log(`  (skipping ${relPath} - not present on disk, e.g. gitignored config.js)`);
    continue;
  }
  scannedCount++;
  for (const { name, line } of findTopLevelDeclarations(absPath)) {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push({ file: relPath, line });
  }
}

const violations = [...byName.entries()].filter(([, locs]) => locs.length > 1);

if (violations.length === 0) {
  console.log(`✓ duplicate-globals: clean (${byName.size} identifiers across ${scannedCount} shared-scope file(s))`);
  process.exit(0);
}

console.error(`✗ duplicate-globals: ${violations.length} identifier(s) declared in more than one shared-scope file\n`);
for (const [name, locs] of violations) {
  console.error(`  \`${name}\``);
  for (const { file, line } of locs) {
    console.error(`    ${file}:${line}`);
  }
}
console.error(`
  These files are loaded as plain <script> tags into ONE shared global scope per
  manifest.json's content_scripts order - the identifier declared last on that list
  silently wins everywhere, with no error. Rename one, or delete the duplicate and let
  every caller use the single remaining definition.`);
process.exit(1);
