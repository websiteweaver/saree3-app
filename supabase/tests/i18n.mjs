// Every t('…') in the app must exist in both dictionaries, and the two
// dictionaries must carry exactly the same keys.
//
// This catches the quiet failure where a screen ships and shows a raw key
// like "admin.audit.title" to the customer instead of a sentence.
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const ROOT = new URL('../../', import.meta.url).pathname;

function load(file) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'module', out)(mod.exports, mod);
  return mod.exports.default;
}

const en = load('src/i18n/en.ts');
const ar = load('src/i18n/ar.ts');
const fr = load('src/i18n/fr.ts');

const flat = (o) => {
  const out = [];
  (function walk(v, p) {
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const k of Object.keys(v)) walk(v[k], p ? `${p}.${k}` : k);
    else out.push(p);
  })(o, '');
  return out;
};
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

const enKeys = flat(en);
const arKeys = flat(ar);
const frKeys = flat(fr);

// Every key used in the code, including list('…') and the literal halves of
// template keys like `status.${x}` (those are checked by prefix instead).
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', '.expo', '.git'].includes(entry.name)) continue;
      walk(rel);
    } else if (/\.(ts|tsx)$/.test(entry.name)) files.push(rel);
  }
})('src');
(function walk(dir) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(rel);
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(rel);
  }
})('app');

const used = new Set();
const prefixes = new Set();
for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of src.matchAll(/\b(?:t|list)\(\s*'([^'`$]+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/\b(?:t|list)\(\s*`([^`]*)`/g)) {
    const literal = m[1].split('${')[0];
    if (literal.includes('.')) prefixes.add(literal.replace(/\.$/, '').replace(/\.[^.]*$/, ''));
  }
}

const problems = [];
for (const k of [...used].sort()) {
  if (get(en, k) === undefined) problems.push(`used in code, missing from en: ${k}`);
  if (get(ar, k) === undefined) problems.push(`used in code, missing from ar: ${k}`);
}
for (const p of [...prefixes].sort()) {
  if (!enKeys.some((k) => k.startsWith(p + '.'))) problems.push(`template key prefix has nothing under it in en: ${p}`);
  if (!arKeys.some((k) => k.startsWith(p + '.'))) problems.push(`template key prefix has nothing under it in ar: ${p}`);
}
for (const k of enKeys) if (!arKeys.includes(k)) problems.push(`in en but not ar: ${k}`);
for (const k of arKeys) if (!enKeys.includes(k)) problems.push(`in ar but not en: ${k}`);
for (const k of enKeys) if (!frKeys.includes(k)) problems.push(`in en but not fr: ${k}`);
for (const k of frKeys) if (!enKeys.includes(k)) problems.push(`in fr but not en: ${k}`);
// The same {{blanks}} in every language, or a value would go missing on screen.
const blanks = (s) => (String(s).match(/\{\{?\w+\}?\}/g) ?? []).sort().join(',');
for (const k of enKeys) if (typeof get(en, k) === 'string' && blanks(get(en, k)) !== blanks(get(fr, k))) problems.push(`blanks differ in fr: ${k}`);

console.log(`checked ${used.size} keys used in ${files.length} files · ${enKeys.length} strings in each dictionary`);
if (problems.length) {
  console.error('\n' + problems.join('\n'));
  process.exit(1);
}
console.log('every string the app asks for exists in Arabic and English ✓');
