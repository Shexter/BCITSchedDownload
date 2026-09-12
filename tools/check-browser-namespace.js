#!/usr/bin/env node
/**
 * Guard for the cross-browser API namespace invariant.
 *
 * Firefox's `chrome` namespace is callback-only and returns `undefined` where Chrome's
 * returns a promise. A single missed `chrome.storage.local.get(...)` therefore keeps
 * working perfectly on Chrome and silently resolves to `undefined` on Firefox, throwing
 * only later at the property access. That failure is invisible to anyone testing in
 * Chrome, which is why this is a build gate and not a code-review note.
 *
 * Invariant: in executable code, the identifiers `chrome` and `browser` may appear ONLY
 * as `globalThis.chrome` / `globalThis.browser`, which is the shim declaration itself.
 * Everything else must go through `ext`.
 *
 * Occurrences inside comments and string literals are ignored. Occurrences inside a
 * template literal's `${...}` interpolation are NOT ignored — that is executable code,
 * and it is exactly where one of the real violations lives.
 *
 * Usage: node tools/check-browser-namespace.js
 * Exit code 0 = clean, 1 = violations found.
 */

const fs = require('fs');
const path = require('path');
const { blankNonCode } = require('./lib/blank-non-code');

const ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'build', 'openspec', 'tools', '.git', '.claude', '.agents', '.cursor', 'myBCIT_Schedule_Exporter_v2']);
const BANNED = ['chrome', 'browser'];

/**
 * @param {string} file absolute path
 * @returns {Array<{file: string, line: number, col: number, ident: string, text: string}>}
 */
function scanFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  const code = blankNonCode(src);
  const rawLines = src.split('\n');
  const violations = [];

  for (const ident of BANNED) {
    const re = new RegExp(`\\b${ident}\\b`, 'g');
    let m;
    while ((m = re.exec(code)) !== null) {
      const before = code.slice(Math.max(0, m.index - 11), m.index);
      if (/globalThis\.\s*$/.test(before)) continue; // the shim declaration itself

      const upto = code.slice(0, m.index);
      const line = upto.split('\n').length;
      const col = m.index - (upto.lastIndexOf('\n') + 1) + 1;
      violations.push({
        file: path.relative(ROOT, file),
        line,
        col,
        ident,
        text: (rawLines[line - 1] || '').trim(),
      });
    }
  }
  return violations.sort((a, b) => a.line - b.line || a.col - b.col);
}

/** @returns {string[]} absolute paths of shipped .js files */
function collect(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collect(full));
    else if (entry.name.endsWith('.js')) found.push(full);
  }
  return found;
}

const files = collect(ROOT).sort();
const all = files.flatMap(scanFile);

if (all.length === 0) {
  console.log(`✓ browser-namespace: clean (${files.length} files scanned)`);
  process.exit(0);
}

console.error(`✗ browser-namespace: ${all.length} violation(s) in ${new Set(all.map((v) => v.file)).size} file(s)\n`);
let current = null;
for (const v of all) {
  if (v.file !== current) {
    current = v.file;
    console.error(`  ${current}`);
  }
  console.error(`    ${String(v.line).padStart(4)}:${String(v.col).padEnd(3)} \`${v.ident}\`  ${v.text}`);
}
console.error(`
  Direct \`chrome\`/\`browser\` use is banned in shipped code. Route every extension-API
  call through the \`ext\` binding:

      const ext = globalThis.browser ?? globalThis.chrome;

  Firefox's \`chrome\` namespace is callback-only and returns undefined, so an awaited
  \`chrome.*\` call fails on Firefox while working perfectly on Chrome.`);
process.exit(1);
