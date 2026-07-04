// Robust extraction of Gradle project dependencies from a build.gradle.kts.
// String-and-comment aware via a single-pass scanner:
//  - a `/*` or `//` inside a string literal is NOT a comment (so a glob like
//    "**/*.kotlin_module" can't open a phantom block comment and blank real code);
//  - a `project(...)` / `projects.x` reference is counted only when its keyword sits
//    in REAL CODE (a ref that appears only inside a description / log / raw string is
//    blanked in the code-only scan and skipped), and not when it is CHAINED
//    (`project(":x").layout…` is cross-project task wiring, not a dependency).
// The configuration name (for the api()-only gates) is read by look-back, so the
// sugar `api(project(…))`, the `add("api", project(…))` form, and the string-invoke
// `"api"(project(…))` form are all recognized. Extra project() args
// (`project(":x", configuration = "…")`) and trailing commas are tolerated.
//
// Known limits (all regex-level, rare, and absent from idiomatic `implementation(
// project(":x"))` deps): a `.apply { … }`-configured project dep is treated as
// chained and skipped; a reversed named-arg `project(configuration = …, path = …)`
// isn't matched; and a chained type-safe accessor used for property access in task
// wiring (`from(projects.a.b.buildDirectory)`) folds the trailing member into the
// notation (harmless under the default suffix layerRules; only mis-classifies under
// a prefix-style override). Precise resolution of these needs block-context parsing.

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

// Single-pass scanner. Always blanks comments (→ spaces, preserving offsets/lines);
// skips over string/char literals, optionally blanking their interiors too.
function scan(text, blankStrings) {
  const out = text.split('');
  const n = text.length;
  let i = 0;
  const blankTo = (s, e) => {
    for (let k = s; k < e; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (c === '"' && d === '"' && text[i + 2] === '"') {
      const s = i;
      i += 3;
      while (i < n && !(text[i] === '"' && text[i + 1] === '"' && text[i + 2] === '"')) i++;
      i = Math.min(n, i + 3);
      if (blankStrings) blankTo(s, i);
    } else if (c === '"' || c === "'") {
      const s = i;
      i++;
      while (i < n && text[i] !== c) {
        if (text[i] === '\\') i++;
        i++;
      }
      i = Math.min(n, i + 1);
      if (blankStrings) blankTo(s, i);
    } else if (c === '/' && d === '/') {
      const s = i;
      while (i < n && text[i] !== '\n') i++;
      blankTo(s, i);
    } else if (c === '/' && d === '*') {
      const s = i;
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i = Math.min(n, i + 2);
      blankTo(s, i);
    } else {
      i++;
    }
  }
  return out.join('');
}

/** Blank comments, KEEP string literals (dep notations live inside strings). */
export const stripComments = (text) => scan(text, false);
/** Blank comments AND string/char literals (for code-only token scans). */
export const stripNonCode = (text) => scan(text, true);

/** `projects.a.b` → `:a:b` (Gradle camelCases kebab in accessors; see canonicalModule). */
const accessorToNotation = (dotted) => ':' + dotted.split('.').join(':');

/** Fold a kebab notation to its type-safe-accessor spelling: `:a:b-c` → `:a:bC`. */
export const canonicalModule = (notation) => notation.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());

// A project reference is `project("…"|path="…"[, …])` or a `projects.a.b` accessor.
// It counts as a dependency only when it is REAL CODE (not inside a string/comment)
// and not chained (`project(":x").layout…` is task wiring, not a dep).
const RE_STR = /project\s*\(\s*(?:path\s*=\s*)?"([^"]+)"\s*(?:,[^)]*)?\)/g;
const RE_ACC = /(?<![.\w])projects\.([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)/g;

// A ref is CHAINED (a receiver, not a dependency) when — after optional whitespace —
// it is followed by `.member`, `?.member`, or a `(` call. `project(":x").layout…`,
// `project(":x")\n  .layout`, and `projects.x.tasks.named(…)` are task wiring, not
// deps. (The char-after heuristic can't tell a `.apply { }`-configured real dep from
// `.layout` task wiring; the rare `.apply`-on-a-project-dep is treated as chained.)
function isChained(kept, end) {
  let i = end;
  while (i < kept.length && /\s/.test(kept[i])) i++;
  return kept[i] === '.' || (kept[i] === '?' && kept[i + 1] === '.') || kept[i] === '(';
}

// Best-effort configuration name for the api()-only gates. Walks BACK over whitespace
// (comments are already blanked to spaces) to the wrapping call — `api(project(…))`,
// `"api"(project(…))`, or `add("api", project(…))`. Token-based, not a fixed-width
// window, so a rationale comment between the config and project() keeps the
// attribution. Only a real `add("cfg", …)` is honored after a comma (a stray
// `listOf("api", project(…))` yields null, not a bogus api tag).
function configBefore(kept, index) {
  let i = index - 1;
  const skipWs = () => {
    while (i >= 0 && /\s/.test(kept[i])) i--;
  };
  skipWs();
  if (kept[i] === ',') {
    const seg = kept.slice(Math.max(0, index - 400), index);
    const m = seg.match(/\badd\s*\(\s*["']([A-Za-z][A-Za-z0-9]*)["']\s*,[\s\S]*$/);
    return m ? m[1] : null;
  }
  if (kept[i] !== '(') return null;
  i--; // step over the wrapping '('
  skipWs();
  if (kept[i] === '"' || kept[i] === "'") {
    const q = kept[i];
    const e = i;
    i--;
    while (i >= 0 && kept[i] !== q) i--;
    const nm = kept.slice(i + 1, e);
    return /^[A-Za-z][A-Za-z0-9]*$/.test(nm) ? nm : null;
  }
  const e = i;
  while (i >= 0 && /[A-Za-z0-9]/.test(kept[i])) i--;
  const nm = kept.slice(i + 1, e + 1);
  return /^[A-Za-z]/.test(nm) ? nm : null;
}

/** [{ config, notation, line }] for every project dependency declared in the file. */
export function extractProjectDeps(text) {
  const kept = stripComments(text); // comments blanked, strings kept (the notation lives in a string)
  const code = stripNonCode(text); // comments AND strings blanked — to test "is this ref real code?"
  const out = [];
  const inString = (i) => code[i] === ' '; // ref keyword blanked in code ⇒ it sits inside a string literal

  for (const m of kept.matchAll(RE_STR)) {
    if (inString(m.index) || isChained(kept, m.index + m[0].length)) continue;
    out.push({ config: configBefore(kept, m.index), notation: m[1].trim(), line: lineAt(text, m.index) });
  }
  for (const m of kept.matchAll(RE_ACC)) {
    if (inString(m.index) || isChained(kept, m.index + m[0].length)) continue;
    out.push({ config: configBefore(kept, m.index), notation: accessorToNotation(m[1]), line: lineAt(text, m.index) });
  }
  return out;
}

/** All project deps (any configuration). */
export const extractAllProjectRefs = (text) => extractProjectDeps(text);
/** Only deps declared via the `api(...)` configuration. */
export const extractApiProjectRefs = (text) => extractProjectDeps(text).filter((d) => d.config === 'api');
