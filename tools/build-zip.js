#!/usr/bin/env node
/**
 * Build the Chrome Web Store upload package.
 *
 * The file list is an explicit ALLOW-LIST, not an exclude-list. An exclude-list is the
 * form that eventually ships openspec/, .DS_Store, a stale nested .zip or the repo's
 * test tree, because it only omits what someone remembered to name.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

// Everything the extension needs at runtime, and nothing else.
const RUNTIME_FILES = [
  'manifest.json',
  'background.js',
  'config.js',
  'content.js',
  'course-detail-fetcher.js',
  'course-detail-parser.js',
  'google-calendar.js',
  'ics-generator.js',
  'parser.js',
  'utils.js',
  'styles.css',
  'icon16.png',
  'icon48.png',
  'icon128.png',
];

function fail(message) {
  console.error(`\n✗ build failed: ${message}\n`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const version = manifest.version;

// A manifest.json listing a file the package doesn't carry produces an extension that
// installs and then misbehaves in a way that looks unrelated to packaging.
const declared = [
  ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]),
  ...(manifest.background?.scripts || []),
  manifest.background?.service_worker,
  ...Object.values(manifest.icons || {}),
].filter(Boolean);

for (const file of declared) {
  if (!RUNTIME_FILES.includes(file)) {
    fail(`manifest.json references "${file}" but the build allow-list omits it`);
  }
}

for (const file of RUNTIME_FILES) {
  if (!fs.existsSync(path.join(ROOT, file))) fail(`missing runtime file: ${file}`);
}

const config = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
if (config.includes('YOUR_CLIENT_ID_HERE')) {
  fail('config.js still contains the YOUR_CLIENT_ID_HERE placeholder - set the real OAuth client ID before packaging');
}

const outDir = path.join(ROOT, 'build');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `myBCIT_Schedule_Exporter_v${version}.zip`);
fs.rmSync(outFile, { force: true });

// -X drops the resource forks / extra attributes macOS otherwise embeds. Paths are
// passed relative to ROOT so manifest.json lands at the archive root, which is where
// the Chrome Web Store requires it - a package with everything one folder deep is
// rejected with a message that does not mention nesting.
execFileSync('zip', ['-X', '-q', outFile, ...RUNTIME_FILES], { cwd: ROOT });

const contents = execFileSync('unzip', ['-Z1', outFile], { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);
const unexpected = contents.filter((f) => !RUNTIME_FILES.includes(f));
if (unexpected.length) fail(`unexpected entries in archive: ${unexpected.join(', ')}`);

const sizeKb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log(`✓ built ${path.relative(ROOT, outFile)}  (v${version}, ${contents.length} files, ${sizeKb} KB)`);
