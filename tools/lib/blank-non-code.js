/**
 * Shared tokenizer for the tools/check-*.js build gates.
 *
 * Blanks out comments and string literals while preserving offsets, so that reported
 * line and column numbers still point at the real source position.
 *
 * Template-literal `${...}` interpolations are deliberately left intact, since they are
 * executable code.
 * @param {string} src
 * @returns {string} same-length source with non-code regions replaced by spaces
 */
function blankNonCode(src) {
  const out = src.split('');
  let i = 0;
  // Stack of template-literal brace depths, to know when `}` closes an interpolation.
  const tmplStack = [];

  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };

  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];

    // Line comment
    if (c === '/' && next === '/') {
      let j = i;
      while (j < src.length && src[j] !== '\n') j++;
      blank(i, j);
      i = j;
      continue;
    }

    // Block comment
    if (c === '/' && next === '*') {
      let j = i + 2;
      while (j < src.length && !(src[j] === '*' && src[j + 1] === '/')) j++;
      j = Math.min(j + 2, src.length);
      blank(i, j);
      i = j;
      continue;
    }

    // Single- or double-quoted string
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === c || src[j] === '\n') break;
        j++;
      }
      j = Math.min(j + 1, src.length);
      blank(i, j);
      i = j;
      continue;
    }

    // Template literal: blank the literal chunks, keep `${...}` as live code
    if (c === '`') {
      let j = i + 1;
      const start = j;
      while (j < src.length) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '`') break;
        if (src[j] === '$' && src[j + 1] === '{') {
          blank(start === j ? j : start, j);
          tmplStack.push(0);
          i = j + 2;
          break;
        }
        j++;
      }
      if (j < src.length && src[j] === '`') {
        blank(i, j + 1);
        i = j + 1;
        continue;
      }
      if (tmplStack.length) continue;
      // Unterminated template literal; blank the rest and stop.
      blank(i, src.length);
      break;
    }

    // Track braces so we know when an interpolation ends and the literal resumes
    if (tmplStack.length) {
      if (c === '{') tmplStack[tmplStack.length - 1]++;
      else if (c === '}') {
        if (tmplStack[tmplStack.length - 1] === 0) {
          tmplStack.pop();
          out[i] = ' ';
          // Resume scanning the literal portion after the interpolation
          let j = i + 1;
          const litStart = j;
          while (j < src.length) {
            if (src[j] === '\\') { j += 2; continue; }
            if (src[j] === '`') break;
            if (src[j] === '$' && src[j + 1] === '{') {
              blank(litStart, j);
              tmplStack.push(0);
              i = j + 2;
              break;
            }
            j++;
          }
          if (j < src.length && src[j] === '`') {
            blank(litStart, j + 1);
            i = j + 1;
            continue;
          }
          if (tmplStack.length) continue;
          blank(litStart, src.length);
          break;
        }
        tmplStack[tmplStack.length - 1]--;
      }
    }

    i++;
  }
  return out.join('');
}

/**
 * Like blankNonCode, but for consumers that need brace-depth to stay balanced across
 * the whole file (e.g. finding top-level declarations by tracking `{`/`}` nesting).
 * blankNonCode deliberately keeps a template literal's `${...}` interpolation live so
 * check-browser-namespace.js can scan inside it for banned identifiers - but it blanks
 * the closing `}` while leaving the opening `${` live, an asymmetry that's harmless for
 * a regex scan but corrupts brace counting. This variant blanks whole template literals,
 * including any interpolation, as one opaque unit instead - it doesn't need to preserve
 * anything inside them, since a top-level declaration can never legitimately appear
 * inside a template interpolation.
 *
 * Does not handle a template literal nested inside another one's interpolation
 * (e.g. `` `outer ${`inner`}` ``) - a rare pattern not worth the extra complexity for a
 * hand-rolled tokenizer; a stray backtick in that case may close the outer template
 * early. Comments and single/double-quoted strings are handled exactly as in
 * blankNonCode.
 * @param {string} src
 * @returns {string} same-length source with comments, strings, and templates blanked
 */
function blankNonCodeOpaqueTemplates(src) {
  const out = src.split('');
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  let i = 0;

  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];

    if (c === '/' && next === '/') {
      let j = i;
      while (j < src.length && src[j] !== '\n') j++;
      blank(i, j);
      i = j;
      continue;
    }

    if (c === '/' && next === '*') {
      let j = i + 2;
      while (j < src.length && !(src[j] === '*' && src[j + 1] === '/')) j++;
      j = Math.min(j + 2, src.length);
      blank(i, j);
      i = j;
      continue;
    }

    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === c || src[j] === '\n') break;
        j++;
      }
      j = Math.min(j + 1, src.length);
      blank(i, j);
      i = j;
      continue;
    }

    if (c === '`') {
      let j = i + 1;
      let interpDepth = 0; // brace depth once inside a ${...} interpolation
      while (j < src.length) {
        if (src[j] === '\\') { j += 2; continue; }
        if (interpDepth === 0 && src[j] === '`') { j++; break; }
        if (interpDepth === 0 && src[j] === '$' && src[j + 1] === '{') { interpDepth = 1; j += 2; continue; }
        if (interpDepth > 0) {
          if (src[j] === '{') interpDepth++;
          else if (src[j] === '}') interpDepth--;
        }
        j++;
      }
      blank(i, j);
      i = j;
      continue;
    }

    i++;
  }
  return out.join('');
}

module.exports = { blankNonCode, blankNonCodeOpaqueTemplates };
