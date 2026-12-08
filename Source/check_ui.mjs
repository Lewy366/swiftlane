import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESKTOP_HTML = path.join(ROOT, 'Source/web/desktop.html');
const JS_DIR = path.join(ROOT, 'Source/web/js');

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function expandHex(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return clean.split('').map(c => c + c).join('');
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return clean;
  }
  throw new Error(`Invalid hex color: ${hex}`);
}

export function contrast(fg, bg) {
  const lum = hex => {
    const full = expandHex(hex);
    const [r, g, b] = [0, 2, 4]
      .map(i => parseInt(full.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = lum(fg);
  const l2 = lum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function parseCssRules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];

  function walk(start, end) {
    let i = start;
    while (i < end) {
      while (i < end && /\s/.test(clean[i])) i++;
      if (i >= end) break;

      const openIdx = findBlockOpen(i, end);
      if (openIdx === -1) break;
      const header = clean.slice(i, openIdx).trim();
      const closeIdx = findMatchingBrace(openIdx, end);
      if (closeIdx === -1) break;

      if (/^@(?:-webkit-)?keyframes\b/i.test(header)) {
        i = closeIdx + 1;
        continue;
      }
      if (/^@(?:media|supports|layer)\b/i.test(header)) {
        walk(openIdx + 1, closeIdx);
      } else if (header) {
        out.push({ selector: header, body: clean.slice(openIdx + 1, closeIdx) });
      }
      i = closeIdx + 1;
    }
  }

  function findBlockOpen(from, end) {
    let quote = null;
    for (let i = from; i < end; i++) {
      const ch = clean[i];
      if (quote) {
        if (ch === '\\') { i++; continue; }
        if (ch === quote) quote = null;
      } else {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '{') return i;
      }
    }
    return -1;
  }

  function findMatchingBrace(openIdx, end) {
    let depth = 0;
    let quote = null;
    for (let i = openIdx; i < end; i++) {
      const ch = clean[i];
      if (quote) {
        if (ch === '\\') { i++; continue; }
        if (ch === quote) quote = null;
      } else {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) return i;
        }
      }
    }
    return -1;
  }

  walk(0, clean.length);
  return out;
}

const KNOWN = new Set([
  'sEx', // created dynamically by field() helper in Source/web/js/calculator.js
  'sEy', // created dynamically by field() helper in Source/web/js/calculator.js
]);

export const rules = [
  {
    name: 'ids',
    run() {
      const html = readText(DESKTOP_HTML);
      const counts = new Map();
      for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
        counts.set(m[1], (counts.get(m[1]) || 0) + 1);
      }
      const errs = [];
      for (const [id, count] of counts) {
        if (count > 1) errs.push(`Duplicate id="${id}" found ${count} times in Source/web/desktop.html`);
      }
      return errs;
    },
  },
  {
    name: 'refs',
    run() {
      const html = readText(DESKTOP_HTML);
      const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
      const jsFiles = fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js')).sort();
      const jsCreated = new Set();
      const jsRefs = new Map();

      for (const file of jsFiles) {
        const src = readText(path.join(JS_DIR, file));
        for (const m of src.matchAll(/\.id\s*=\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
          jsCreated.add(m[1]);
        }
        for (const m of src.matchAll(/\bid=["']([a-zA-Z0-9_-]+)["']/g)) {
          jsCreated.add(m[1]);
        }
        for (const m of src.matchAll(/BADGE_IDS\s*=\s*\{([^}]+)\}/g)) {
          for (const v of m[1].matchAll(/:\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
            jsCreated.add(v[1]);
          }
        }
        for (const m of src.matchAll(/(?:(?<![\w$.])\$|\bgetElementById)\(\s*['"]([a-zA-Z0-9_-]+)['"]\s*\)/g)) {
          if (!jsRefs.has(m[1])) jsRefs.set(m[1], new Set());
          jsRefs.get(m[1]).add(file);
        }
        for (const m of src.matchAll(/querySelector(?:All)?\(\s*['"]#([a-zA-Z0-9_-]+)['"]\s*\)/g)) {
          if (!jsRefs.has(m[1])) jsRefs.set(m[1], new Set());
          jsRefs.get(m[1]).add(file);
        }
      }

      const errs = [];
      for (const [id, files] of jsRefs) {
        if (!htmlIds.has(id) && !jsCreated.has(id) && !KNOWN.has(id)) {
          errs.push(`Missing element id="${id}" referenced in ${[...files].join(', ')}`);
        }
      }
      return errs;
    },
  },
];

export function runChecks() {
  const failures = [];
  for (const rule of rules) {
    for (const msg of rule.run()) {
      failures.push(`[${rule.name}] ${msg}`);
    }
  }
  return failures;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const failures = runChecks();
  if (failures.length === 0) {
    console.log('ui ok');
    process.exit(0);
  }
  for (const line of failures) {
    console.error(line);
  }
  process.exit(1);
}
