const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { blankNonCodeOpaqueTemplates } = require('../../tools/lib/blank-non-code');

const ROOT = path.resolve(__dirname, '..', '..');

/**
 * Every top-level `function` and `const`/`let` name in this codebase's style starts at
 * column 0 (nested declarations are always indented) - good enough for a test helper,
 * where the worst case is exposing one extra/missing name, not a build gate.
 */
function extractTopLevelNames(source) {
  const blanked = blankNonCodeOpaqueTemplates(source);
  const names = new Set();
  const re = /^(?:(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(|(?:const|let)\s+([A-Za-z_$][\w$]*))/gm;
  let m;
  while ((m = re.exec(blanked)) !== null) {
    names.add(m[1] || m[2]);
  }
  return [...names];
}

/**
 * Concatenate and execute the given repo-root-relative script files, in order, inside a
 * fresh IIFE via vm.runInThisContext - reproducing the "one shared global scope, classic
 * <script> semantics" behavior manifest.json's content_scripts loading order produces in
 * the browser (including last-load-wins redeclaration collisions, deliberately, so
 * regression tests can assert against exactly that), while sharing THIS realm's
 * Array/Object/Date/etc. intrinsics with the calling test file.
 *
 * Two things this deliberately avoids:
 * - vm.createContext/runInContext creates a fully separate realm with its OWN
 *   Array/Object/Date - that silently breaks `instanceof Date` checks inside the loaded
 *   code against Date objects the test constructs, and makes assert.deepStrictEqual fail
 *   on returned arrays/objects even when their content is identical, because the
 *   prototypes belong to a different realm.
 * - Running the raw source directly with vm.runInThisContext (no wrapper) executes it in
 *   the process's persistent global lexical scope: a top-level `const`/`let` (utils.js
 *   has `const ext = ...`) becomes a global lexical binding that CANNOT be redeclared by
 *   a later loadScripts() call in the same test file/process, throwing "Identifier 'x'
 *   has already been declared" the second time any file with a top-level const is
 *   loaded. Wrapping the source in a fresh IIFE each call gives top-level `const`/`let`
 *   a new function-scoped home every time, with no cross-call redeclaration possible.
 *
 * A free identifier not declared inside the wrapped source (e.g. `document`, `fetch`)
 * still resolves outward to globalThis as normal, so sandboxOverrides (set on
 * globalThis just before running) work exactly as if this were a plain global.
 *
 * @param {string[]} fileNames - repo-root-relative paths, loaded in this order
 * @param {object} [sandboxOverrides] - globals to set on globalThis before running (e.g.
 *   a document stub, a fake fetch)
 * @returns {object} every top-level function/const/let the loaded source declared
 */
function loadScripts(fileNames, sandboxOverrides = {}) {
  const overrides = { fetch: undefined, ...sandboxOverrides };
  for (const [key, value] of Object.entries(overrides)) {
    globalThis[key] = value;
  }

  const source = fileNames
    .map((name) => fs.readFileSync(path.join(ROOT, name), 'utf8'))
    .join('\n;\n');

  const names = extractTopLevelNames(source);
  const wrapped = `(function () {\n${source}\nreturn { ${names.join(', ')} };\n})()`;
  return vm.runInThisContext(wrapped, { filename: fileNames.join('+') });
}

module.exports = { loadScripts, ROOT };
